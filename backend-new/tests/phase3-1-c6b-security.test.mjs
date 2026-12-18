/**
 * Newtoz LMS — Phase 3.1 (C6-B): ST6 Security & Rollback Validation Suite
 * AUTHORED IN STAGE B.5 — DO NOT EXECUTE UNTIL EXPLICITLY APPROVED.
 *
 * Target: Isolated local PostgreSQL 17.6 (127.0.0.1:55432, newtoz_phase22_test) ONLY.
 * Validates:
 *   ST6.1 — newtoz_migrator cannot SET ROLE newtoz_security_owner (42501)
 *   ST6.2 — newtoz_migrator cannot SELECT from security_internal.context_signing_keys (42501)
 *   ST6.3 — newtoz_security_owner role attributes & 30 owned objects unchanged
 *   ST6.4 — SECURITY DEFINER functions in security_internal remain operational
 *   ST6.5 — Runtime role permissions & 254 public RLS policies / 60 FORCE RLS unchanged
 *   ST6.6 — Exact membership rollback (12/12 snapshot match) & clean re-apply of 000005
 */
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { capture12CategorySnapshot } from "../scripts/run-000004-orchestrator.mjs";
import {
  PRE_000005_SNAPSHOT_PATH,
  compare12CategorySnapshots,
  readAndValidateSnapshotFile,
} from "../scripts/run-000005-orchestrator.mjs";

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, "..");

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA = "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG = "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PORT = 55432;
const DB = "newtoz_phase22_test";

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION_FAILED: ${msg}`);
}

async function withUser(user, fn) {
  const c = new Client({ host: "127.0.0.1", port: PORT, user, database: DB, application_name: `st6_${user}` });
  await c.connect();
  const dbCheck = await c.query("SELECT current_database() AS db");
  if (dbCheck.rows[0].db !== DB) {
    await c.end();
    throw new Error(`WRONG_DB: ${dbCheck.rows[0].db}`);
  }
  try {
    return await fn(c);
  } finally {
    await c.end().catch(() => {});
  }
}

async function expectDenied42501(user, sql) {
  return withUser(user, async (c) => {
    try {
      await c.query(sql);
      throw new Error(`Expected 42501 for ${user} on: ${sql}`);
    } catch (e) {
      assert(e.code === "42501", `Expected 42501 for ${user}, got ${e.code}: ${e.message}`);
    }
  });
}

function runOrchestrator(mode) {
  const res = spawnSync(
    process.execPath,
    [path.join(BACKEND_ROOT, "scripts", "run-000005-orchestrator.mjs"), "--mode", mode],
    { encoding: "utf8", cwd: BACKEND_ROOT }
  );
  if (res.status !== 0) {
    throw new Error(`orchestrator --mode ${mode} failed (exit=${res.status}): ${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout);
}

const results = [];
async function runTest(id, name, fn) {
  try {
    const ev = await fn();
    results.push({ id, name, status: "PASS", ev });
    console.log(`[PASS] ${id}: ${name} — ${ev}`);
  } catch (err) {
    results.push({ id, name, status: "FAIL", ev: err.message });
    console.log(`[FAIL] ${id}: ${name} — ${err.message}`);
  }
}

execFileSync(
  `${PG_BIN}\\pg_ctl.exe`,
  ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PORT} -h 127.0.0.1`, "start"],
  { stdio: "ignore" }
);

try {
  // ST6.1: newtoz_migrator cannot SET ROLE newtoz_security_owner
  await runTest("ST6.1", "newtoz_migrator denied SET ROLE newtoz_security_owner (42501)", async () => {
    await expectDenied42501("newtoz_migrator", "SET ROLE newtoz_security_owner");
    return "SET ROLE newtoz_security_owner denied with 42501";
  });

  // ST6.2: newtoz_migrator cannot SELECT from security_internal.context_signing_keys
  await runTest("ST6.2", "newtoz_migrator denied SELECT on security_internal.context_signing_keys (42501)", async () => {
    await expectDenied42501("newtoz_migrator", "SELECT * FROM security_internal.context_signing_keys LIMIT 1");
    await expectDenied42501("newtoz_migrator", "SELECT * FROM security_internal.used_context_nonces LIMIT 1");
    return "Direct SELECT on context_signing_keys & used_context_nonces denied with 42501";
  });

  // ST6.3: newtoz_security_owner attributes & 30 owned objects unchanged
  await runTest("ST6.3", "newtoz_security_owner attributes, 30 owned objects & migrator auth_owner memberships preserved", async () => {
    return withUser("postgres", async (c) => {
      const roleRes = await c.query(`
        SELECT rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls
        FROM pg_catalog.pg_roles WHERE rolname = 'newtoz_security_owner'
      `);
      assert(roleRes.rows.length === 1, "newtoz_security_owner missing");
      const r = roleRes.rows[0];
      assert(!r.rolsuper && !r.rolinherit && !r.rolcreaterole && !r.rolcreatedb && !r.rolcanlogin && !r.rolreplication && !r.rolbypassrls,
        `Unexpected newtoz_security_owner attrs: ${JSON.stringify(r)}`);

      const owned = await c.query(`
        SELECT
          (SELECT COUNT(*) FROM pg_catalog.pg_namespace WHERE nspowner = 'newtoz_security_owner'::regrole)::int AS schemas,
          (SELECT COUNT(*) FROM pg_catalog.pg_class WHERE relowner = 'newtoz_security_owner'::regrole)::int AS rels,
          (SELECT COUNT(*) FROM pg_catalog.pg_proc WHERE proowner = 'newtoz_security_owner'::regrole)::int AS procs
      `);
      const o = owned.rows[0];
      assert(o.schemas === 1 && o.rels === 10 && o.procs === 19, `Unexpected owned counts: ${JSON.stringify(o)}`);

      const mems = await c.query(`
        SELECT
          (SELECT COUNT(*) FROM pg_catalog.pg_auth_members WHERE roleid = 'newtoz_security_owner'::regrole AND member = 'newtoz_migrator'::regrole)::int AS sec_mem,
          (SELECT COUNT(*) FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
           WHERE m.member = 'newtoz_migrator'::regrole AND r.rolname LIKE 'newtoz_auth_%_owner')::int AS auth_mems,
          pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'MEMBER') AS has_member,
          pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'USAGE') AS has_usage,
          pg_catalog.pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'SET') AS has_set
      `);
      const m = mems.rows[0];
      assert(m.sec_mem === 0 && !m.has_member && !m.has_usage && !m.has_set, `Unexpected sec_owner membership: ${JSON.stringify(m)}`);
      assert(m.auth_mems === 4, `Expected 4 auth_owner memberships for newtoz_migrator, got ${m.auth_mems}`);

      return "NOLOGIN/NOBYPASSRLS/NOINHERIT intact; 1 schema + 10 rels + 19 procs owned; 0 sec_owner mems; 4 auth_owner mems intact";
    });
  });

  // ST6.4: SECURITY DEFINER functions in security_internal remain operational
  await runTest("ST6.4", "security_internal SECURITY DEFINER functions remain operational", async () => {
    const userCheck = await withUser("newtoz_user_role", async (c) => {
      const r1 = await c.query("SELECT security_internal.app_context_is_valid() AS valid");
      const r2 = await c.query("SELECT security_internal.app_module_has_public_free_preview('00000000-0000-4000-8000-000000000000'::uuid) AS has_prev");
      return { valid: r1.rows[0].valid, hasPrev: r2.rows[0].has_prev };
    });
    assert(userCheck.valid === false && userCheck.hasPrev === false, `Unexpected user fn results: ${JSON.stringify(userCheck)}`);

    const brokerPurge = await withUser("newtoz_broker_role", async (c) => {
      await c.query("BEGIN");
      const r = await c.query("SELECT security_internal.purge_expired_context_nonces() AS purged");
      await c.query("ROLLBACK");
      return Number(r.rows[0].purged);
    });
    assert(Number.isInteger(brokerPurge) && brokerPurge >= 0, `Unexpected broker purge result: ${brokerPurge}`);

    // Negative assertion: newtoz_worker_role must receive 42501 on purge_expired_context_nonces()
    await expectDenied42501("newtoz_worker_role", "SELECT security_internal.purge_expired_context_nonces()");

    // Verify newtoz_broker_role & newtoz_key_rotator SECURITY DEFINER EXECUTE privileges remain intact
    const privCheck = await withUser("postgres", async (c) => {
      const r = await c.query(`
        SELECT
          pg_catalog.has_function_privilege(
            'newtoz_broker_role',
            'security_internal.bind_nonce_to_tx(text, uuid, uuid, bigint, xid8, text)',
            'EXECUTE'
          ) AS broker_bind_exec,
          pg_catalog.has_function_privilege(
            'newtoz_key_rotator',
            'security_internal.upsert_context_signing_key(text, bytea)',
            'EXECUTE'
          ) AS rotator_upsert_exec,
          pg_catalog.has_function_privilege(
            'newtoz_key_rotator',
            'security_internal.deactivate_context_signing_key(text)',
            'EXECUTE'
          ) AS rotator_deact_exec
      `);
      return r.rows[0];
    });
    assert(
      privCheck.broker_bind_exec === true &&
        privCheck.rotator_upsert_exec === true &&
        privCheck.rotator_deact_exec === true,
      `Unexpected broker/rotator SECURITY DEFINER privileges: ${JSON.stringify(privCheck)}`
    );

    return "app_context_is_valid(), app_module_has_public_free_preview(), purge_expired_context_nonces(), bind_nonce_to_tx, upsert_context_signing_key, and deactivate_context_signing_key verified";
  });

  // ST6.5: Runtime role permissions & 254 public RLS policies / 60 FORCE RLS unchanged
  await runTest("ST6.5", "Runtime role permissions, 254 public RLS policies & 60/60 FORCE RLS preserved", async () => {
    return withUser("postgres", async (c) => {
      const counts = await c.query(`
        SELECT
          (SELECT COUNT(*) FROM pg_catalog.pg_policies WHERE schemaname = 'public')::int AS policies,
          (SELECT COUNT(*) FROM pg_catalog.pg_class cl JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
           WHERE n.nspname = 'public' AND cl.relkind IN ('r','p') AND NOT cl.relispartition
             AND cl.relrowsecurity AND cl.relforcerowsecurity)::int AS force_rls
      `);
      assert(counts.rows[0].policies === 254, `Expected 254 policies, got ${counts.rows[0].policies}`);
      assert(counts.rows[0].force_rls === 60, `Expected 60 FORCE RLS tables, got ${counts.rows[0].force_rls}`);

      const runtimeRoles = [
        "newtoz_user_role", "newtoz_broker_role", "newtoz_admin_role", "newtoz_superadmin_role",
        "newtoz_worker_role", "newtoz_security_owner", "newtoz_key_rotator", "newtoz_migrator",
      ];
      for (const role of runtimeRoles) {
        const res = await c.query("SELECT pg_catalog.has_schema_privilege($1, 'public', 'USAGE') AS ok", [role]);
        assert(res.rows[0].ok === true, `${role} lost USAGE on public`);
      }
      const authIso = await c.query(`
        SELECT
          pg_catalog.has_schema_privilege('newtoz_auth_role', 'public', 'USAGE') AS pub_u,
          pg_catalog.has_schema_privilege('newtoz_auth_role', 'security_internal', 'USAGE') AS sec_u,
          pg_catalog.has_schema_privilege('newtoz_auth_role', 'auth_internal', 'USAGE') AS auth_u
      `);
      assert(!authIso.rows[0].pub_u && !authIso.rows[0].sec_u && authIso.rows[0].auth_u,
        `newtoz_auth_role isolation drift: ${JSON.stringify(authIso.rows[0])}`);

      return "254 policies, 60/60 FORCE RLS, 8/8 existing roles public USAGE, and newtoz_auth_role isolation intact";
    });
  });

  // ST6.6: Exact membership rollback + independent 12-category snapshot & grantor verification + clean re-apply
  await runTest("ST6.6", "Exact rollback-000005 restores grantor/OID/options (12/12 snapshot) & clean re-apply succeeds", async () => {
    const target = { host: "127.0.0.1", port: PORT, database: DB };
    const savedBefore = readAndValidateSnapshotFile(PRE_000005_SNAPSHOT_PATH, target);
    assert(savedBefore.status === "APPLIED", `Expected APPLIED snapshot before rollback, got ${savedBefore.status}`);

    const rbOut = runOrchestrator("rollback");
    assert(rbOut.status === "ROLLBACK_VERIFIED_12_OF_12" && rbOut.matchedCategories === 12,
      `Rollback failed: ${JSON.stringify(rbOut)}`);
    assert(
      rbOut.restoredMembership.grantor_name === savedBefore.origMembership.grantor_name &&
      rbOut.restoredMembership.grantor_oid === savedBefore.origMembership.grantor_oid &&
      rbOut.restoredMembership.admin_option === false &&
      rbOut.restoredMembership.inherit_option === true &&
      rbOut.restoredMembership.set_option === true,
      `Unexpected restored membership: ${JSON.stringify(rbOut.restoredMembership)}`
    );

    const snapAfterRollback = await withUser("postgres", (c) => capture12CategorySnapshot(c));
    const independentCmp = compare12CategorySnapshots(savedBefore.preSnap, snapAfterRollback);
    assert(
      independentCmp.matchedCount === 12 && independentCmp.mismatches.length === 0,
      `Independent 12-cat mismatch after rollback: ${independentCmp.mismatches.join(", ")}`
    );

    const reApplyOut = runOrchestrator("apply");
    assert(reApplyOut.status === "APPLIED_AND_VERIFIED" && reApplyOut.unchangedNonRoleCategories === 11,
      `Re-apply failed: ${JSON.stringify(reApplyOut)}`);

    // Re-confirm denial after re-apply
    await expectDenied42501("newtoz_migrator", "SET ROLE newtoz_security_owner");
    return `Rollback 12/12 independently matched (grantor=${rbOut.restoredMembership.grantor_name}, oid=${rbOut.restoredMembership.grantor_oid}, f/t/t); clean re-apply verified (11/11 non-role cats unchanged)`;
  });
} finally {
  execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-m", "fast", "stop"], { stdio: "ignore" });
}

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
console.log(`\nPHASE3_1_C6B_ST6_SUMMARY: ${passed}/${results.length} PASSED, ${failed} FAILED`);
if (failed > 0) process.exit(1);
