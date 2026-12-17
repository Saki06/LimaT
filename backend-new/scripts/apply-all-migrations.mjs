#!/usr/bin/env node
/**
 * Newtoz LMS — Unified PostgreSQL 17 Migration & Security Catalog Verification Runner
 *
 * Applies migrations 000001–000013 in strict order and verifies mandatory PostgreSQL 17
 * security invariants (61/61 FORCE RLS, 0 USING (TRUE), V14.1 C1 password_hash isolation,
 * C6-B migrator separation, and required SECURITY DEFINER function ACLs).
 *
 * Usage:
 *   node scripts/apply-all-migrations.mjs --mode=dry-run
 *   node scripts/apply-all-migrations.mjs --mode=apply --database-url=postgresql://postgres:...@127.0.0.1:55432/dbname
 *   node scripts/apply-all-migrations.mjs --mode=verify-only --database-url=postgresql://postgres:...@127.0.0.1:55432/dbname
 *
 * Safety:
 *   - Refuses non-loopback database hosts unless --allow-remote=true is explicitly supplied.
 *   - Never drops databases, never uses CASCADE / DROP OWNED.
 */

import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const MIGRATIONS_DIR = path.join(ROOT_DIR, "prisma", "migrations");
const SCRIPTS_DIR = path.join(ROOT_DIR, "scripts");

export const ORDERED_MIGRATIONS = [
  "000001_initial_greenfield_schema",
  "000002_indexes_triggers_rls_and_checks",
  "000003_fix_rls_recursion_and_entitlement_grants",
  "000004_system_auth_isolation",
  "000005_revoke_migrator_security_owner_membership",
  "000006_fix_outbox_cleanup_rls_and_cascade_fk",
  "000007_b71_bank_ref_canonicalization",
  "000008_b72_commerce_slip_uniqueness",
  "000009_b75_composite_tenant_fks",
  "000010_b73_quiz_attempt_session",
  "000011_b74_transactional_audit_persistence",
  "000012_c2_file_asset_reference_guard",
  "000013_auth_broker_tenant_and_anonymization",
];

function parseArgs(argv) {
  const args = {
    mode: "dry-run",
    databaseUrl: process.env.ADMIN_MIGRATION_DATABASE_URL || "",
    psqlBin: process.env.PSQL_BIN || (process.platform === "win32" ? "C:\\Program Files\\PostgreSQL\\17\\bin\\psql.exe" : "psql"),
    allowRemote: false,
  };
  for (const raw of argv) {
    if (raw.startsWith("--mode=")) args.mode = raw.slice("--mode=".length);
    else if (raw.startsWith("--database-url=")) args.databaseUrl = raw.slice("--database-url=".length);
    else if (raw.startsWith("--psql-bin=")) args.psqlBin = raw.slice("--psql-bin=".length);
    else if (raw === "--allow-remote=true" || raw === "--allow-remote") args.allowRemote = true;
  }
  return args;
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function assertTargetSafety(databaseUrl, allowRemote) {
  if (!databaseUrl) {
    throw new Error("Missing --database-url (or ADMIN_MIGRATION_DATABASE_URL)");
  }
  const parsed = new URL(databaseUrl);
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
    throw new Error(`Unsupported database protocol: ${parsed.protocol}`);
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (!isLoopback && !allowRemote) {
    throw new Error(
      `SAFETY_ABORT: Refusing to connect to non-loopback host '${host}' without explicit --allow-remote=true`
    );
  }
  return { host, port: parsed.port || "5432", database: parsed.pathname.replace(/^\//, "") };
}

function runPsql(psqlBin, databaseUrl, extraArgs, input) {
  return execFileSync(psqlBin, [databaseUrl, "-v", "ON_ERROR_STOP=1", "-X", ...extraArgs], {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function collectManifest() {
  const manifest = [];
  for (const dirName of ORDERED_MIGRATIONS) {
    const filePath = path.join(MIGRATIONS_DIR, dirName, "migration.sql");
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing migration file: ${filePath}`);
    }
    manifest.push({ name: dirName, filePath, sha256: sha256File(filePath) });
  }
  const allowlistPath = path.join(SCRIPTS_DIR, "role-allowlist.json");
  if (!fs.existsSync(allowlistPath)) {
    throw new Error(`Missing role-allowlist.json at ${allowlistPath}`);
  }
  return { manifest, allowlistPath };
}

const VERIFY_CATALOG_SQL = `
DO $$
DECLARE
  v_total_tables INTEGER;
  v_forced_tables INTEGER;
  v_using_true INTEGER;
  v_migrator_is_sec_owner BOOLEAN;
  v_token_owner_pw_select BOOLEAN;
BEGIN
  SELECT count(*),
         count(*) FILTER (WHERE c.relrowsecurity AND c.relforcerowsecurity)
    INTO v_total_tables, v_forced_tables
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition;

  IF v_total_tables <> 61 OR v_forced_tables <> 61 THEN
    RAISE EXCEPTION 'VERIFY_FAILED: Expected 61/61 FORCE RLS public tables, got %/%', v_forced_tables, v_total_tables;
  END IF;

  SELECT count(*) INTO v_using_true
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public'
    AND pg_catalog.lower(pg_catalog.regexp_replace(COALESCE(qual, ''), '\\s+', '', 'g')) IN ('true', '(true)');

  IF v_using_true <> 0 THEN
    RAISE EXCEPTION 'VERIFY_FAILED: Found % USING (TRUE) policies on public.*', v_using_true;
  END IF;

  SELECT pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'MEMBER')
    INTO v_migrator_is_sec_owner;
  IF v_migrator_is_sec_owner THEN
    RAISE EXCEPTION 'VERIFY_FAILED: C6-B violated — newtoz_migrator is still a member of newtoz_security_owner';
  END IF;

  SELECT pg_catalog.has_column_privilege('newtoz_auth_token_owner', 'public."User"', 'password_hash', 'SELECT')
    INTO v_token_owner_pw_select;
  IF v_token_owner_pw_select THEN
    RAISE EXCEPTION 'VERIFY_FAILED: V14.1 C1 violated — newtoz_auth_token_owner has SELECT on User.password_hash';
  END IF;

  IF NOT pg_catalog.has_function_privilege('newtoz_auth_role', 'auth_internal.change_user_password(uuid, text, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'VERIFY_FAILED: newtoz_auth_role missing EXECUTE on auth_internal.change_user_password';
  END IF;

  IF NOT pg_catalog.has_function_privilege('newtoz_worker_role', 'security_internal.anonymize_expired_deleted_users(integer, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'VERIFY_FAILED: newtoz_worker_role missing EXECUTE on security_internal.anonymize_expired_deleted_users';
  END IF;

  IF pg_catalog.to_regprocedure('security_internal.append_audit_log(uuid,text,uuid,uuid,text,text,text,text,jsonb,text,text)') IS NULL THEN
    -- Also verify B7.4 audit_idempotency_keys table exists
    IF to_regclass('security_internal.audit_idempotency_keys') IS NULL THEN
      RAISE EXCEPTION 'VERIFY_FAILED: security_internal.audit_idempotency_keys missing';
    END IF;
  END IF;

  IF to_regclass('public."QuizAttemptSession"') IS NULL THEN
    RAISE EXCEPTION 'VERIFY_FAILED: public."QuizAttemptSession" missing (000010)';
  END IF;
END
$$;
SELECT current_database() AS database_name,
       current_setting('server_version') AS pg_version,
       (SELECT count(*) FROM pg_catalog.pg_policies WHERE schemaname = 'public') AS public_policy_count;
`;

function main() {
  const args = parseArgs(process.argv.slice(2));
  const { manifest, allowlistPath } = collectManifest();

  if (args.mode === "dry-run") {
    console.log(
      JSON.stringify(
        {
          mode: "dry-run",
          migrationCount: manifest.length,
          migrations: manifest.map((m) => ({ name: m.name, sha256: m.sha256 })),
        },
        null,
        2
      )
    );
    return;
  }

  const target = assertTargetSafety(args.databaseUrl, args.allowRemote);

  if (args.mode === "apply") {
    const allowlistRaw = fs.readFileSync(allowlistPath, "utf8");
    const allowlistSha = crypto.createHash("sha256").update(allowlistRaw, "utf8").digest("hex");

    for (const item of manifest) {
      const extraArgs =
        item.name === "000004_system_auth_isolation"
          ? ["-v", `allowlist_sha256=${allowlistSha}`, "-v", `allowlist_json=${allowlistRaw}`, "-f", item.filePath]
          : ["-f", item.filePath];
      runPsql(args.psqlBin, args.databaseUrl, extraArgs);
      console.log(`[APPLIED] ${item.name} (${item.sha256.slice(0, 12)})`);
    }
  } else if (args.mode !== "verify-only") {
    throw new Error(`Unsupported --mode=${args.mode}. Expected dry-run | apply | verify-only`);
  }

  const verifyOut = runPsql(args.psqlBin, args.databaseUrl, ["-At", "-F", "|"], VERIFY_CATALOG_SQL).trim();
  const [databaseName, pgVersion, publicPolicyCount] = verifyOut.split("|");

  console.log(
    JSON.stringify(
      {
        mode: args.mode,
        status: "VERIFIED",
        target,
        databaseName,
        pgVersion,
        forceRlsTables: "61/61",
        usingTruePolicies: 0,
        publicPolicyCount: Number(publicPolicyCount),
      },
      null,
      2
    )
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
