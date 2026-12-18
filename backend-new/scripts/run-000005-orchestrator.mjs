/**
 * Newtoz LMS — Phase 3.1 (C6-B): Migration 000005 Orchestrator
 * Revokes newtoz_security_owner membership from newtoz_migrator with:
 *   - Strict target database lock (newtoz_phase22_test unless --allow-non-local)
 *   - Static SQL linting for BOTH migration 000005 and rollback-000005 (lintMigrationSql)
 *   - Crash-safe atomic snapshot persistence (tmp + rename) with PRE_APPLY / APPLIED states
 *   - Canonical snapshot SHA-256 tamper detection, database identity binding,
 *     exact 12-category validation, and symmetric key equality
 *   - Strict LIFO rollback enforcement (rollback-000005 before rollback-000004)
 *
 * Modes: --mode verify-only | dry-run | apply | rollback
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { capture12CategorySnapshot, lintMigrationSql } from "./run-000004-orchestrator.mjs";

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, "..");

export const MIGRATION_000005_PATH = path.join(
  BACKEND_ROOT,
  "prisma",
  "migrations",
  "000005_revoke_migrator_security_owner_membership",
  "migration.sql"
);
export const ROLLBACK_000005_PATH = path.join(__dirname, "rollback-000005.sql");
export const PRE_000005_SNAPSHOT_PATH = path.join(__dirname, ".pre_000005_snapshot.json");

export const EXPECTED_12_CATEGORIES = Object.freeze([
  "01_public_tables_rls",
  "02_table_acls",
  "03_column_acls",
  "04_schema_privileges",
  "05_public_rls_policies",
  "06_functions_and_acls",
  "07_roles_and_memberships",
  "08_default_privileges",
  "09_triggers",
  "10_db_connect_acls",
  "11_auth_internal_rls_policies",
  "12_type_ownership_and_acls",
]);

export function canonicalizeJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(value[k])}`).join(",")}}`;
}

export function assertExact12Categories(snap, label = "snapshot") {
  if (!snap || typeof snap !== "object" || Array.isArray(snap)) {
    throw new Error(`SNAPSHOT_INVALID_OBJECT (${label})`);
  }
  const actualKeys = Object.keys(snap).sort();
  if (actualKeys.length !== EXPECTED_12_CATEGORIES.length) {
    throw new Error(
      `SNAPSHOT_CATEGORY_COUNT_FAIL (${label}): expected ${EXPECTED_12_CATEGORIES.length}, got ${actualKeys.length}`
    );
  }
  for (let i = 0; i < EXPECTED_12_CATEGORIES.length; i++) {
    const expKey = EXPECTED_12_CATEGORIES[i];
    if (actualKeys[i] !== expKey) {
      throw new Error(`SNAPSHOT_CATEGORY_KEY_MISMATCH (${label}): expected ${expKey}, got ${actualKeys[i]}`);
    }
    const val = snap[expKey];
    if (typeof val !== "string" || !/^[0-9a-f]{64}$/.test(val)) {
      throw new Error(`SNAPSHOT_INVALID_DIGEST (${label}.${expKey})`);
    }
  }
}

export function compare12CategorySnapshots(expectedSnap, actualSnap, { allowedDiffKeys = [] } = {}) {
  assertExact12Categories(expectedSnap, "expectedSnap");
  assertExact12Categories(actualSnap, "actualSnap");
  const allowedSet = new Set(allowedDiffKeys);
  const mismatches = [];
  for (const key of EXPECTED_12_CATEGORIES) {
    if (!allowedSet.has(key) && expectedSnap[key] !== actualSnap[key]) {
      mismatches.push(key);
    }
  }
  return {
    matchedCount: EXPECTED_12_CATEGORIES.length - mismatches.length,
    mismatches,
  };
}

export function computeSnapshotDigest(payloadWithoutDigest) {
  return crypto.createHash("sha256").update(canonicalizeJson(payloadWithoutDigest), "utf8").digest("hex");
}

export function buildSnapshotEnvelope({
  status,
  capturedAt = new Date().toISOString(),
  target,
  migrationSha256,
  rollbackSha256,
  origMembership,
  preSnap,
}) {
  if (status !== "PRE_APPLY" && status !== "APPLIED") {
    throw new Error(`SNAPSHOT_INVALID_STATUS: ${status}`);
  }
  if (!target || !target.host || !Number.isInteger(target.port) || !target.database) {
    throw new Error("SNAPSHOT_INVALID_TARGET_METADATA");
  }
  if (
    !origMembership ||
    typeof origMembership.grantor_name !== "string" ||
    !/^[a-z_][a-z0-9_]*$/i.test(origMembership.grantor_name) ||
    typeof origMembership.grantor_oid !== "string" ||
    !/^\d+$/.test(origMembership.grantor_oid) ||
    origMembership.admin_option !== false ||
    origMembership.inherit_option !== true ||
    origMembership.set_option !== true
  ) {
    throw new Error(`SNAPSHOT_INVALID_ORIG_MEMBERSHIP: ${JSON.stringify(origMembership)}`);
  }
  assertExact12Categories(preSnap, "preSnap");

  const body = {
    snapshotVersion: 1,
    status,
    capturedAt,
    target: { host: target.host, port: target.port, database: target.database },
    migrationSha256,
    rollbackSha256,
    origMembership: {
      grantor_oid: origMembership.grantor_oid,
      grantor_name: origMembership.grantor_name,
      admin_option: origMembership.admin_option,
      inherit_option: origMembership.inherit_option,
      set_option: origMembership.set_option,
    },
    preSnap: Object.fromEntries(EXPECTED_12_CATEGORIES.map((k) => [k, preSnap[k]])),
  };

  return {
    ...body,
    snapshotSha256: computeSnapshotDigest(body),
  };
}

export function writeSnapshotAtomic(filePath, envelope) {
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.tmp_snap_${process.pid}_${crypto.randomUUID().replace(/-/g, "")}.json`);
  const content = `${JSON.stringify(envelope, null, 2)}\n`;
  fs.writeFileSync(tmpPath, content, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function validateSnapshotEnvelope(rawEnvelope, expectedTarget) {
  if (!rawEnvelope || typeof rawEnvelope !== "object" || Array.isArray(rawEnvelope)) {
    throw new Error("SNAPSHOT_TAMPERED: not a JSON object");
  }
  const { snapshotSha256, ...body } = rawEnvelope;
  if (typeof snapshotSha256 !== "string" || !/^[0-9a-f]{64}$/.test(snapshotSha256)) {
    throw new Error("SNAPSHOT_TAMPERED: missing or malformed snapshotSha256");
  }
  if (body.snapshotVersion !== 1) {
    throw new Error(`SNAPSHOT_UNSUPPORTED_VERSION: ${body.snapshotVersion}`);
  }
  if (body.status !== "PRE_APPLY" && body.status !== "APPLIED") {
    throw new Error(`SNAPSHOT_INVALID_STATUS: ${body.status}`);
  }
  if (typeof body.capturedAt !== "string" || Number.isNaN(Date.parse(body.capturedAt))) {
    throw new Error("SNAPSHOT_INVALID_CAPTURED_AT");
  }
  if (!body.target || typeof body.target !== "object") {
    throw new Error("SNAPSHOT_MISSING_TARGET");
  }
  if (
    expectedTarget &&
    (body.target.database !== expectedTarget.database ||
      body.target.host !== expectedTarget.host ||
      body.target.port !== expectedTarget.port)
  ) {
    throw new Error(
      `SNAPSHOT_TARGET_MISMATCH: snapshot=${body.target.host}:${body.target.port}/${body.target.database} expected=${expectedTarget.host}:${expectedTarget.port}/${expectedTarget.database}`
    );
  }
  if (
    !body.origMembership ||
    typeof body.origMembership.grantor_name !== "string" ||
    !/^[a-z_][a-z0-9_]*$/i.test(body.origMembership.grantor_name) ||
    typeof body.origMembership.grantor_oid !== "string" ||
    !/^\d+$/.test(body.origMembership.grantor_oid) ||
    body.origMembership.admin_option !== false ||
    body.origMembership.inherit_option !== true ||
    body.origMembership.set_option !== true
  ) {
    throw new Error("SNAPSHOT_INVALID_ORIG_MEMBERSHIP");
  }
  assertExact12Categories(body.preSnap, "saved.preSnap");

  const recomputed = computeSnapshotDigest(body);
  if (recomputed !== snapshotSha256) {
    throw new Error(`SNAPSHOT_TAMPERED: digest mismatch (expected ${snapshotSha256}, computed ${recomputed})`);
  }
  return rawEnvelope;
}

export function readAndValidateSnapshotFile(filePath, expectedTarget) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`SNAPSHOT_MISSING: ${filePath}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    throw new Error(`SNAPSHOT_CORRUPT_JSON: ${err.message}`);
  }
  return validateSnapshotEnvelope(parsed, expectedTarget);
}

async function readTargetMembership(client) {
  const { rows } = await client.query(`
    SELECT
      m.grantor::text AS grantor_oid,
      pg_catalog.pg_get_userbyid(m.grantor) AS grantor_name,
      m.admin_option,
      m.inherit_option,
      m.set_option
    FROM pg_catalog.pg_auth_members m
    WHERE m.roleid = 'newtoz_security_owner'::regrole
      AND m.member = 'newtoz_migrator'::regrole
    ORDER BY grantor_name
  `);
  return rows;
}

async function runCli() {
  const args = process.argv.slice(2);
  const getArg = (flag, fallback) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
  };

  const mode = getArg("--mode", "dry-run");
  const host = getArg("--host", "127.0.0.1");
  const port = Number(getArg("--port", "55432"));
  const user = getArg("--user", "postgres");
  const database = getArg("--db", "newtoz_phase22_test");
  const psqlBin = getArg("--psql", "C:\\Program Files\\PostgreSQL\\17\\bin\\psql.exe");
  const allowNonLocal = args.includes("--allow-non-local");

  if (!allowNonLocal && database !== "newtoz_phase22_test") {
    throw new Error(`SAFETY_ABORT: refusing to run against database '${database}' without --allow-non-local`);
  }

  const migrationSql = fs.readFileSync(MIGRATION_000005_PATH, "utf8");
  const migrationSha256 = lintMigrationSql(migrationSql);
  const rollbackSql = fs.readFileSync(ROLLBACK_000005_PATH, "utf8");
  const rollbackSha256 = lintMigrationSql(rollbackSql);
  const target = { host, port, database };

  const client = new Client({ host, port, user, database, application_name: "newtoz_000005_preflight" });
  await client.connect();
  let preSnap;
  let preMemberships;
  try {
    const dbCheck = await client.query("SELECT current_database() AS db");
    if (dbCheck.rows[0].db !== database) {
      throw new Error(`TARGET_DB_MISMATCH: expected ${database}, got ${dbCheck.rows[0].db}`);
    }
    preSnap = await capture12CategorySnapshot(client);
    assertExact12Categories(preSnap, "live.preSnap");
    preMemberships = await readTargetMembership(client);
  } finally {
    await client.end();
  }

  if (mode === "verify-only") {
    console.log(
      JSON.stringify({ mode, target, migrationSha256, rollbackSha256, preMemberships, preSnap }, null, 2)
    );
    return;
  }

  if (mode === "dry-run" || mode === "apply") {
    if (preMemberships.length !== 1) {
      throw new Error(
        `PREFLIGHT_MEMBERSHIP_COUNT_FAIL: expected 1 (newtoz_security_owner -> newtoz_migrator) row, got ${preMemberships.length}`
      );
    }

    const capturedAt = new Date().toISOString();
    if (mode === "apply") {
      // Crash-safe ordering: persist & validate PRE_APPLY snapshot atomically BEFORE psql executes
      const preEnvelope = buildSnapshotEnvelope({
        status: "PRE_APPLY",
        capturedAt,
        target,
        migrationSha256,
        rollbackSha256,
        origMembership: preMemberships[0],
        preSnap,
      });
      writeSnapshotAtomic(PRE_000005_SNAPSHOT_PATH, preEnvelope);
      readAndValidateSnapshotFile(PRE_000005_SNAPSHOT_PATH, target);
    }

    const runUuid = crypto.randomUUID().replace(/-/g, "");
    const appName = `newtoz_000005_${runUuid}`;
    let sqlFileToRun = MIGRATION_000005_PATH;
    let tempDryRunFile = null;

    if (mode === "dry-run") {
      const dryRunSql = migrationSql.replace(/^COMMIT;\s*$/m, "ROLLBACK;");
      tempDryRunFile = path.join(BACKEND_ROOT, `.tmp_000005_dryrun_${runUuid}.sql`);
      fs.writeFileSync(tempDryRunFile, dryRunSql, "utf8");
      sqlFileToRun = tempDryRunFile;
    }

    try {
      const res = spawnSync(
        psqlBin,
        ["-h", host, "-p", String(port), "-U", user, "-d", database, "-v", "ON_ERROR_STOP=1", "-f", sqlFileToRun],
        {
          shell: false,
          encoding: "utf8",
          env: { ...process.env, PGAPPNAME: appName },
        }
      );

      if (res.status !== 0) {
        console.error(res.stdout);
        console.error(res.stderr);
        throw new Error(`PSQL_000005_FAILED (exit=${res.status})`);
      }

      const verifyClient = new Client({ host, port, user, database, application_name: "newtoz_000005_postcheck" });
      await verifyClient.connect();
      try {
        const postSnap = await capture12CategorySnapshot(verifyClient);
        const postMemberships = await readTargetMembership(verifyClient);

        if (mode === "dry-run") {
          const cmp = compare12CategorySnapshots(preSnap, postSnap);
          if (cmp.mismatches.length > 0 || postMemberships.length !== 1) {
            throw new Error(`DRYRUN_000005_MISMATCH: categories=${cmp.mismatches.join(",")}, mems=${postMemberships.length}`);
          }
          console.log(
            JSON.stringify(
              { mode: "dry-run", status: "PASS_12_OF_12_UNCHANGED", migrationSha256, rollbackSha256 },
              null,
              2
            )
          );
        } else {
          if (postMemberships.length !== 0) {
            throw new Error(`POSTFLIGHT_000005_MEMBERSHIP_REMAINS: ${postMemberships.length}`);
          }
          const cmp = compare12CategorySnapshots(preSnap, postSnap, {
            allowedDiffKeys: ["07_roles_and_memberships"],
          });
          if (cmp.mismatches.length > 0) {
            throw new Error(`POSTFLIGHT_000005_UNEXPECTED_DRIFT: ${cmp.mismatches.join(", ")}`);
          }
          if (preSnap["07_roles_and_memberships"] === postSnap["07_roles_and_memberships"]) {
            throw new Error("POSTFLIGHT_000005_ROLE_SNAPSHOT_UNCHANGED");
          }
          const appliedEnvelope = buildSnapshotEnvelope({
            status: "APPLIED",
            capturedAt,
            target,
            migrationSha256,
            rollbackSha256,
            origMembership: preMemberships[0],
            preSnap,
          });
          writeSnapshotAtomic(PRE_000005_SNAPSHOT_PATH, appliedEnvelope);
          console.log(
            JSON.stringify(
              {
                mode: "apply",
                status: "APPLIED_AND_VERIFIED",
                unchangedNonRoleCategories: 11,
                origGrantorCaptured: preMemberships[0].grantor_name,
                migrationSha256,
                snapshotSha256: appliedEnvelope.snapshotSha256,
                snapshotSaved: PRE_000005_SNAPSHOT_PATH,
              },
              null,
              2
            )
          );
        }
      } finally {
        await verifyClient.end();
      }
    } finally {
      if (tempDryRunFile && fs.existsSync(tempDryRunFile)) {
        fs.unlinkSync(tempDryRunFile);
      }
    }
    return;
  }

  if (mode === "rollback") {
    const saved = readAndValidateSnapshotFile(PRE_000005_SNAPSHOT_PATH, target);
    const origGrantor = saved.origMembership.grantor_name;

    const res = spawnSync(
      psqlBin,
      [
        "-h", host,
        "-p", String(port),
        "-U", user,
        "-d", database,
        "-v", "ON_ERROR_STOP=1",
        "-v", `orig_grantor=${origGrantor}`,
        "-f", ROLLBACK_000005_PATH,
      ],
      { shell: false, encoding: "utf8" }
    );
    if (res.status !== 0) {
      console.error(res.stdout);
      console.error(res.stderr);
      throw new Error(`ROLLBACK_000005_PSQL_FAILED (exit=${res.status})`);
    }

    const verifyClient = new Client({ host, port, user, database, application_name: "newtoz_000005_rollback_check" });
    await verifyClient.connect();
    try {
      const postSnap = await capture12CategorySnapshot(verifyClient);
      const postMemberships = await readTargetMembership(verifyClient);
      const cmp = compare12CategorySnapshots(saved.preSnap, postSnap);
      if (cmp.mismatches.length > 0 || cmp.matchedCount !== 12) {
        throw new Error(`ROLLBACK_000005_12CAT_MISMATCH: ${cmp.mismatches.join(", ")}`);
      }
      if (
        postMemberships.length !== 1 ||
        postMemberships[0].grantor_name !== saved.origMembership.grantor_name ||
        postMemberships[0].grantor_oid !== saved.origMembership.grantor_oid ||
        postMemberships[0].admin_option !== false ||
        postMemberships[0].inherit_option !== true ||
        postMemberships[0].set_option !== true
      ) {
        throw new Error(`ROLLBACK_000005_MEMBERSHIP_MISMATCH: ${JSON.stringify(postMemberships)}`);
      }
      console.log(
        JSON.stringify(
          {
            mode: "rollback",
            status: "ROLLBACK_VERIFIED_12_OF_12",
            matchedCategories: cmp.matchedCount,
            snapshotStatusBeforeRollback: saved.status,
            restoredMembership: postMemberships[0],
          },
          null,
          2
        )
      );
    } finally {
      await verifyClient.end();
    }
    return;
  }

  throw new Error(`UNKNOWN_MODE: ${mode}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  runCli().catch((err) => {
    console.error(`[ORCHESTRATOR_000005_ERROR] ${err.message}`);
    process.exit(1);
  });
}
