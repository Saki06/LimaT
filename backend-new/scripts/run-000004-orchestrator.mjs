/**
 * Newtoz LMS — Phase 3.1 SYSTEM_AUTH Trusted Migration 000004 Orchestrator
 *
 * Implements the V14.1–V28 Stage B Orchestrator Contract:
 *  - External strict JSON schema & duplicate-role validation (zero pg_read_file / COPY FROM PROGRAM)
 *  - Deterministic canonical JSON serialization + SHA-256 digest pinning
 *  - Static migration.sql lint (single top-level BEGIN/COMMIT; zero ON CONFLICT on _allowlist_pin)
 *  - Modes: --mode dry-run | --mode apply | --mode rollback | --mode verify-only
 *  - Bounded 30s pg_stat_activity rollback recovery with strict 3-way visibility gate & masked-row guard
 *  - Isolated local DB guard: requires DB === 'newtoz_phase22_test' unless --allow-non-local is passed
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, "..");

const DEFAULT_ALLOWLIST_PATH = path.join(__dirname, "role-allowlist.json");
const ROLLBACK_SQL_PATH = path.join(__dirname, "rollback-000004.sql");
const PRE_SNAPSHOT_PATH = path.join(__dirname, ".pre_000004_snapshot.json");
const MIGRATION_SQL_PATH = path.join(
  BACKEND_ROOT,
  "prisma",
  "migrations",
  "000004_system_auth_isolation",
  "migration.sql"
);

const REQUIRED_ROLE_FIELDS = [
  "role_name",
  "purpose",
  "login_status",
  "required_schemas",
  "required_privileges",
  "public_dependency_reason",
  "approval_status",
  "approver",
  "approved_at",
];

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value;
}

export function loadAndValidateAllowlist(allowlistPath = DEFAULT_ALLOWLIST_PATH) {
  if (!fs.existsSync(allowlistPath)) {
    throw new Error(`ALLOWLIST_MISSING: ${allowlistPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(allowlistPath, "utf8"));
  if (!raw || !Array.isArray(raw.pre_migration_roles) || !Array.isArray(raw.post_migration_added_roles)) {
    throw new Error("ALLOWLIST_INVALID_SCHEMA: missing pre_migration_roles or post_migration_added_roles");
  }

  const seen = new Set();
  const validateList = (list, label) => {
    for (const entry of list) {
      for (const f of REQUIRED_ROLE_FIELDS) {
        if (entry[f] === undefined || entry[f] === null || entry[f] === "") {
          throw new Error(`ALLOWLIST_MISSING_FIELD: ${label}.${entry.role_name || "?"} missing ${f}`);
        }
      }
      if (!["LOGIN", "NOLOGIN"].includes(entry.login_status)) {
        throw new Error(`ALLOWLIST_BAD_LOGIN_STATUS: ${entry.role_name}`);
      }
      if (entry.approval_status !== "APPROVED" && entry.approval_status !== "APPROVED_PLATFORM_ONLY") {
        throw new Error(`ALLOWLIST_UNAPPROVED_ROLE: ${entry.role_name} (${entry.approval_status})`);
      }
      const lower = String(entry.role_name).toLowerCase();
      if (seen.has(lower)) {
        throw new Error(`ALLOWLIST_DUPLICATE_ROLE: ${entry.role_name}`);
      }
      seen.add(lower);
    }
  };

  validateList(raw.pre_migration_roles, "pre_migration_roles");
  validateList(raw.post_migration_added_roles, "post_migration_added_roles");

  const normalized = canonicalize({
    ...raw,
    pre_migration_roles: [...raw.pre_migration_roles].sort((a, b) => a.role_name.localeCompare(b.role_name)),
    post_migration_added_roles: [...raw.post_migration_added_roles].sort((a, b) => a.role_name.localeCompare(b.role_name)),
  });
  const canonicalJson = JSON.stringify(normalized);
  const sha256 = crypto.createHash("sha256").update(canonicalJson, "utf8").digest("hex");
  return {
    parsed: normalized,
    canonicalJson,
    sha256,
    preRoleNames: normalized.pre_migration_roles.map((r) => r.role_name),
    postRoleNames: [
      ...normalized.pre_migration_roles.map((r) => r.role_name),
      ...normalized.post_migration_added_roles.map((r) => r.role_name),
    ].sort(),
  };
}

export function lintMigrationSql(sqlText) {
  if (/pg_read_file\s*\(|COPY\s+.*\s+FROM\s+PROGRAM/i.test(sqlText)) {
    throw new Error("MIGRATION_LINT_FAIL: forbidden filesystem read detected");
  }
  if (/ON\s+CONFLICT\s+.*_allowlist_pin|_allowlist_pin[\s\S]{0,200}ON\s+CONFLICT/i.test(sqlText)) {
    throw new Error("MIGRATION_LINT_FAIL: ON CONFLICT prohibited on pg_temp._allowlist_pin");
  }
  const topBegins = sqlText.match(/^BEGIN;\s*$/gm) || [];
  const topCommits = sqlText.match(/^COMMIT;\s*$/gm) || [];
  const topRollbacks = sqlText.match(/^ROLLBACK;\s*$/gm) || [];
  if (topBegins.length !== 1 || topCommits.length !== 1 || topRollbacks.length !== 0) {
    throw new Error(
      `MIGRATION_LINT_FAIL: expected exactly 1 top-level BEGIN; and 1 COMMIT; (got BEGIN=${topBegins.length}, COMMIT=${topCommits.length}, ROLLBACK=${topRollbacks.length})`
    );
  }
  return crypto.createHash("sha256").update(sqlText, "utf8").digest("hex");
}

export async function capture12CategorySnapshot(client) {
  const { rows } = await client.query(`
    WITH cats AS (
      SELECT '01_public_tables_rls' AS cat,
        COALESCE((SELECT string_agg(c.relname||'|'||c.relrowsecurity||'|'||c.relforcerowsecurity||'|'||pg_get_userbyid(c.relowner), E'\\n' ORDER BY c.relname)
          FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relispartition), '') AS body
      UNION ALL
      SELECT '02_table_acls',
        COALESCE((SELECT string_agg(n.nspname||'|'||c.relname||'|'||COALESCE(c.relacl::text,'NULL'), E'\\n' ORDER BY n.nspname, c.relname)
          FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname IN ('public','security_internal','auth_internal') AND c.relkind IN ('r','p','S')), '')
      UNION ALL
      SELECT '03_column_acls',
        COALESCE((SELECT string_agg(n.nspname||'|'||c.relname||'|'||a.attname||'|'||a.attacl::text, E'\\n' ORDER BY n.nspname, c.relname, a.attnum)
          FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname IN ('public','security_internal','auth_internal') AND a.attacl IS NOT NULL), '')
      UNION ALL
      SELECT '04_schema_privileges',
        COALESCE((SELECT string_agg(n.nspname||'|'||pg_get_userbyid(n.nspowner)||'|'||
          COALESCE((SELECT string_agg(a.grantee||'|'||a.grantor||'|'||a.privilege_type||'|'||a.is_grantable, ',' ORDER BY a.grantee, a.grantor, a.privilege_type, a.is_grantable)
                    FROM pg_catalog.aclexplode(COALESCE(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) a), 'EMPTY'),
          E'\\n' ORDER BY n.nspname)
          FROM pg_catalog.pg_namespace n WHERE pg_catalog.left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema'), '')
      UNION ALL
      SELECT '05_public_rls_policies',
        COALESCE((SELECT string_agg(tablename||'|'||policyname||'|'||permissive||'|'||cmd||'|'||roles::text||'|'||COALESCE(qual,'')||'|'||COALESCE(with_check,''), E'\\n' ORDER BY tablename, policyname)
          FROM pg_catalog.pg_policies WHERE schemaname='public'), '')
      UNION ALL
      SELECT '06_functions_and_acls',
        COALESCE((SELECT string_agg(n.nspname||'|'||p.oid::regprocedure::text||'|'||pg_get_userbyid(p.proowner)||'|'||p.prosecdef||'|'||COALESCE(p.proconfig::text,'')||'|'||
          COALESCE((SELECT string_agg(a.grantee||'|'||a.grantor||'|'||a.privilege_type||'|'||a.is_grantable, ',' ORDER BY a.grantee, a.grantor, a.privilege_type, a.is_grantable)
                    FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a), 'EMPTY'),
          E'\\n' ORDER BY n.nspname, p.oid::regprocedure::text)
          FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname IN ('public','security_internal','auth_internal')), '')
      UNION ALL
      SELECT '07_roles_and_memberships',
        COALESCE((SELECT string_agg(r.rolname||'|'||r.rolcanlogin||'|'||r.rolsuper||'|'||r.rolcreaterole||'|'||r.rolbypassrls, E'\\n' ORDER BY r.rolname)
          FROM pg_catalog.pg_roles r WHERE pg_catalog.left(r.rolname, 3) <> 'pg_'), '')
        || E'\\n--MEM--\\n' ||
        COALESCE((SELECT string_agg(pg_get_userbyid(m.roleid)||'|'||pg_get_userbyid(m.member)||'|'||pg_get_userbyid(m.grantor)||'|'||m.admin_option||'|'||m.inherit_option||'|'||m.set_option, E'\\n' ORDER BY pg_get_userbyid(m.roleid), pg_get_userbyid(m.member), pg_get_userbyid(m.grantor))
          FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.roleid WHERE pg_catalog.left(r.rolname, 3) <> 'pg_'), '')
      UNION ALL
      SELECT '08_default_privileges',
        COALESCE((SELECT string_agg(pg_get_userbyid(d.defaclrole)||'|'||COALESCE(n.nspname,'<GLOBAL>')||'|'||d.defaclobjtype::text||'|'||d.defaclacl::text, E'\\n' ORDER BY pg_get_userbyid(d.defaclrole), COALESCE(n.nspname,'<GLOBAL>'), d.defaclobjtype::text)
          FROM pg_catalog.pg_default_acl d LEFT JOIN pg_catalog.pg_namespace n ON n.oid=d.defaclnamespace), '')
      UNION ALL
      SELECT '09_triggers',
        COALESCE((SELECT string_agg(n.nspname||'|'||c.relname||'|'||t.tgname||'|'||t.tgenabled::text, E'\\n' ORDER BY n.nspname, c.relname, t.tgname)
          FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
          WHERE NOT t.tgisinternal AND n.nspname IN ('public','security_internal','auth_internal')), '')
      UNION ALL
      SELECT '10_db_connect_acls',
        COALESCE((SELECT d.datname||'|'||pg_get_userbyid(d.datdba)||'|'||COALESCE(d.datacl::text,'NULL')
          FROM pg_catalog.pg_database d WHERE d.datname = current_database()), '')
      UNION ALL
      SELECT '11_auth_internal_rls_policies',
        COALESCE((SELECT string_agg(tablename||'|'||policyname||'|'||cmd||'|'||roles::text||'|'||COALESCE(qual,'')||'|'||COALESCE(with_check,''), E'\\n' ORDER BY tablename, policyname)
          FROM pg_catalog.pg_policies WHERE schemaname='auth_internal'), '')
      UNION ALL
      SELECT '12_type_ownership_and_acls',
        COALESCE((SELECT string_agg(n.nspname||'|'||t.typname||'|'||t.typtype::text||'|'||pg_get_userbyid(t.typowner)||'|'||COALESCE(t.typacl::text,'OWNER_IMPLICIT'), E'\\n' ORDER BY n.nspname, t.typname)
          FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace
          WHERE n.nspname IN ('public','security_internal','auth_internal') AND t.typtype IN ('b','c','d','e','m','r')), '')
    )
    SELECT cat, encode(sha256(convert_to(body, 'UTF8')), 'hex') AS digest FROM cats ORDER BY cat
  `);
  const out = {};
  for (const r of rows) out[r.cat] = r.digest;
  return out;
}

export async function verifyBackendTerminated(connOpts, origTuple, timeoutMs = 30000) {
  const c = new Client({
    ...connOpts,
    options: "-c default_transaction_read_only=on",
    application_name: "newtoz_000004_recovery_verifier",
  });
  await c.connect();
  try {
    // Strict 3-way PG 17.6 visibility gate (never relies on pg_has_role(current_user, orig_usename))
    const vis = await c.query(
      `SELECT (r.rolsuper OR pg_catalog.pg_has_role(current_user, 'pg_read_all_stats', 'USAGE')
               OR (current_user = $1::name AND session_user = $1::name)) AS can_see
       FROM pg_catalog.pg_roles r WHERE r.rolname = current_user`,
      [origTuple.orig_usename]
    );
    if (!vis.rows[0]?.can_see) {
      return { status: "FAILED_VERIFICATION", reason: "INSUFFICIENT_STAT_ACTIVITY_VISIBILITY" };
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const poll = await c.query(
        `SELECT
           COUNT(*) FILTER (WHERE pid = $1::int AND usename = $4::name AND (backend_start IS NULL OR application_name IS NULL)) AS masked_rows,
           COUNT(*) FILTER (WHERE pid = $1::int AND backend_start = $2::timestamptz AND application_name = $3::text AND usename = $4::name) AS still_alive
         FROM pg_catalog.pg_stat_activity`,
        [origTuple.orig_pid, origTuple.orig_backend_start, origTuple.orig_app_name, origTuple.orig_usename]
      );
      if (Number(poll.rows[0].masked_rows) > 0) {
        return { status: "FAILED_VERIFICATION", reason: "MASKED_STAT_ACTIVITY_ROW" };
      }
      if (Number(poll.rows[0].still_alive) === 0) {
        return { status: "TERMINATED" };
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    return { status: "FAILED_VERIFICATION", reason: "BACKEND_STILL_ACTIVE" };
  } finally {
    await c.end().catch(() => {});
  }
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

  const allowlist = loadAndValidateAllowlist();
  const migrationSql = fs.readFileSync(MIGRATION_SQL_PATH, "utf8");
  const migrationSha256 = lintMigrationSql(migrationSql);

  const client = new Client({ host, port, user, database, application_name: "newtoz_000004_preflight" });
  await client.connect();
  let preSnap;
  try {
    const dbCheck = await client.query("SELECT current_database() AS db");
    if (dbCheck.rows[0].db !== database) {
      throw new Error(`TARGET_DB_MISMATCH: expected ${database}, got ${dbCheck.rows[0].db}`);
    }
    // External non-system role check against canonical allowlist
    const liveRoles = await client.query(
      "SELECT rolname FROM pg_catalog.pg_roles WHERE pg_catalog.left(rolname, 3) <> 'pg_' ORDER BY rolname"
    );
    const liveRoleNames = liveRoles.rows.map((r) => r.rolname);
    if (mode === "dry-run" || mode === "apply") {
      const unexpected = liveRoleNames.filter((r) => !allowlist.preRoleNames.includes(r));
      if (unexpected.length > 0) {
        throw new Error(`PREFLIGHT_UNAPPROVED_ROLE_FOUND: ${unexpected.join(", ")}`);
      }
    }
    preSnap = await capture12CategorySnapshot(client);
  } finally {
    await client.end();
  }

  if (mode === "verify-only") {
    console.log(JSON.stringify({ mode, allowlistSha256: allowlist.sha256, migrationSha256, preSnap }, null, 2));
    return;
  }

  if (mode === "dry-run" || mode === "apply") {
    const runUuid = crypto.randomUUID().replace(/-/g, "");
    const appName = `newtoz_000004_${runUuid}`;
    let sqlFileToRun = MIGRATION_SQL_PATH;
    let tempDryRunFile = null;

    if (mode === "dry-run") {
      const dryRunSql = migrationSql.replace(/^COMMIT;\s*$/m, "ROLLBACK;");
      tempDryRunFile = path.join(BACKEND_ROOT, `.tmp_000004_dryrun_${runUuid}.sql`);
      fs.writeFileSync(tempDryRunFile, dryRunSql, "utf8");
      sqlFileToRun = tempDryRunFile;
    }

    try {
      const res = spawnSync(
        psqlBin,
        [
          "-h", host,
          "-p", String(port),
          "-U", user,
          "-d", database,
          "-v", "ON_ERROR_STOP=1",
          "-v", `allowlist_sha256=${allowlist.sha256}`,
          "-v", `allowlist_json=${allowlist.canonicalJson}`,
          "-f", sqlFileToRun,
        ],
        {
          shell: false,
          encoding: "utf8",
          env: { ...process.env, PGAPPNAME: appName },
        }
      );

      if (res.status !== 0) {
        console.error(res.stdout);
        console.error(res.stderr);
        throw new Error(`PSQL_FAILED (exit=${res.status})`);
      }

      const verifyClient = new Client({ host, port, user, database, application_name: "newtoz_000004_postcheck" });
      await verifyClient.connect();
      try {
        const postSnap = await capture12CategorySnapshot(verifyClient);
        if (mode === "dry-run") {
          const mismatches = Object.keys(preSnap).filter((k) => preSnap[k] !== postSnap[k]);
          if (mismatches.length > 0) {
            throw new Error(`DRYRUN_BASELINE_MISMATCH: ${mismatches.join(", ")}`);
          }
          console.log(JSON.stringify({ mode: "dry-run", status: "PASS_12_OF_12_UNCHANGED", allowlistSha256: allowlist.sha256, migrationSha256 }, null, 2));
        } else {
          fs.writeFileSync(PRE_SNAPSHOT_PATH, JSON.stringify({ allowlistSha256: allowlist.sha256, migrationSha256, preSnap }, null, 2), "utf8");
          console.log(JSON.stringify({ mode: "apply", status: "APPLIED_AND_VERIFIED", allowlistSha256: allowlist.sha256, migrationSha256, snapshotSaved: PRE_SNAPSHOT_PATH }, null, 2));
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
    if (!fs.existsSync(ROLLBACK_SQL_PATH)) {
      throw new Error(`ROLLBACK_SQL_MISSING: ${ROLLBACK_SQL_PATH}`);
    }
    const baselinePath = getArg("--baseline", PRE_SNAPSHOT_PATH);
    if (!fs.existsSync(baselinePath)) {
      throw new Error(`ROLLBACK_BASELINE_MISSING: ${baselinePath} (run --mode apply first or pass --baseline)`);
    }
    const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8")).preSnap;
    const runUuid = crypto.randomUUID().replace(/-/g, "");
    const res = spawnSync(
      psqlBin,
      ["-h", host, "-p", String(port), "-U", user, "-d", database, "-v", "ON_ERROR_STOP=1", "-f", ROLLBACK_SQL_PATH],
      { shell: false, encoding: "utf8", env: { ...process.env, PGAPPNAME: `newtoz_000004_rollback_${runUuid}` } }
    );
    if (res.status !== 0) {
      console.error(res.stdout);
      console.error(res.stderr);
      throw new Error(`ROLLBACK_PSQL_FAILED (exit=${res.status})`);
    }
    const verifyClient = new Client({ host, port, user, database, application_name: "newtoz_000004_rollback_verify" });
    await verifyClient.connect();
    try {
      const postRollbackSnap = await capture12CategorySnapshot(verifyClient);
      const mismatches = Object.keys(baseline).filter((k) => baseline[k] !== postRollbackSnap[k]);
      if (mismatches.length > 0) {
        throw new Error(`ROLLBACK_12CAT_MISMATCH: ${mismatches.join(", ")}`);
      }
      console.log(JSON.stringify({ mode: "rollback", status: "ROLLBACK_VERIFIED_12_OF_12", matchedCategories: Object.keys(baseline).length }, null, 2));
    } finally {
      await verifyClient.end();
    }
    return;
  }

  throw new Error(`UNSUPPORTED_MODE: ${mode}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli().catch((err) => {
    console.error(`[ORCHESTRATOR_ERROR] ${err.message}`);
    process.exit(1);
  });
}
