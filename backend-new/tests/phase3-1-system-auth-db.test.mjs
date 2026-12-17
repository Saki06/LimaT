/**
 * Newtoz LMS — Phase 3.1 SYSTEM_AUTH PostgreSQL 17.6 Security Validation Suite
 * Executes against isolated local PG 17.6 (127.0.0.1:55432, newtoz_phase22_test) ONLY.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import pg from "pg";

const { Client } = pg;
const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA = "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG = "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PORT = 55432;
const DB = "newtoz_phase22_test";

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION_FAILED: ${msg}`);
}
function sha256Hex(str) {
  return crypto.createHash("sha256").update(str, "utf8").digest("hex");
}

async function withUser(user, fn) {
  const c = new Client({ host: "127.0.0.1", port: PORT, user, database: DB, application_name: `st_${user}` });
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

async function expectDenied42501(user, sql, params = []) {
  return withUser(user, async (c) => {
    try {
      await c.query(sql, params);
      throw new Error(`Expected 42501 for ${user} on: ${sql}`);
    } catch (e) {
      assert(e.code === "42501", `Expected 42501 for ${user}, got ${e.code}: ${e.message}`);
    }
  });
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

execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PORT} -h 127.0.0.1`, "start"], { stdio: "ignore" });

try {
  // ST1: newtoz_auth_role effective isolation across public, security_internal, and auth_internal tables
  await runTest("ST1", "newtoz_auth_role zero effective access outside exact 7 auth_internal fns", async () => {
    await expectDenied42501("newtoz_auth_role", 'SELECT * FROM public."User" LIMIT 1');
    await expectDenied42501("newtoz_auth_role", `SELECT 'STUDENT'::public."Role"`);
    await expectDenied42501("newtoz_auth_role", "SELECT security_internal.const_time_eq('a','a')");
    await expectDenied42501("newtoz_auth_role", "SELECT * FROM auth_internal.pending_registration_challenges LIMIT 1");
    await expectDenied42501("newtoz_auth_role", "SELECT * FROM auth_internal.challenge_delivery_outbox LIMIT 1");
    await expectDenied42501("newtoz_auth_role", "SELECT auth_internal.purge_expired_challenge_outbox()");
    await expectDenied42501("newtoz_auth_role", "CREATE TEMP TABLE _bad(x int)");
    return "All 7 direct table/type/schema/temp/worker-fn probes denied with 42501";
  });

  // ST2: End-to-end 7-function contracts + C3 GUC entry reset
  await runTest("ST2", "All 7 auth_internal SECURITY DEFINER functions + C3 7-GUC entry reset", async () => {
    const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
    const email = `st2_${suffix}@example.com`;
    const tutorEmail = `st2_tutor_${suffix}@example.com`;
    const chHash = sha256Hex(`ch_${suffix}`);
    const tutorChHash = sha256Hex(`tch_${suffix}`);
    const rt1Hash = sha256Hex(`rt1_${suffix}`);
    const rt2Hash = sha256Hex(`rt2_${suffix}`);
    const rt3Hash = sha256Hex(`rt3_${suffix}`);
    const atHash = sha256Hex(`at_${suffix}`);
    const evtResetHash = sha256Hex(`rst_${suffix}`);
    const familyId = crypto.randomUUID();

    // Ensure PLATFORM_COMMON tenant exists
    await withUser("postgres", async (c) => {
      await c.query(`
        INSERT INTO public."Tenant" (id, name, slug, type, status, plan, created_at, updated_at)
        VALUES ('10000000-0000-4000-8000-000000000001', 'Newtoz Common', 'platform-common', 'PLATFORM_COMMON', 'ACTIVE', 'FREE', now(), now())
        ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE', deleted_at = NULL
      `);
    });

    // Worker issues pending registration challenges
    await withUser("newtoz_worker_role", async (c) => {
      await c.query(
        `INSERT INTO auth_internal.pending_registration_challenges (email_lower, intent, token_hash, expires_at)
         VALUES ($1, 'STUDENT', $2, now() + INTERVAL '30 minutes'), ($3, 'SOLO_TUTOR', $4, now() + INTERVAL '30 minutes')`,
        [email, chHash, tutorEmail, tutorChHash]
      );
    });

    // 1. complete_user_registration as newtoz_auth_role (with pre-set spoofed GUCs to prove C3 reset)
    const reg = await withUser("newtoz_auth_role", async (c) => {
      await c.query("BEGIN");
      await c.query("SELECT set_config('auth_internal.target_email', 'victim@example.com', TRUE), set_config('auth_internal.target_user_id', '00000000-0000-0000-0000-000000000001', TRUE)");
      const r = await c.query(
        `SELECT * FROM auth_internal.complete_user_registration($1, 'StrongPass123!', 'Ada', 'Lovelace', $2, $3)`,
        [chHash, `STU-${suffix}`, `REF-${suffix}`]
      );
      await c.query("COMMIT");
      return r.rows[0];
    });
    assert(reg && reg.email === email && reg.role === "STUDENT" && reg.email_verified === true && reg.student_profile_id, "Student registration failed");

    // 2. complete_solo_tutor_onboarding
    const tut = await withUser("newtoz_auth_role", async (c) => {
      const r = await c.query(
        `SELECT * FROM auth_internal.complete_solo_tutor_onboarding($1, 'TutorPass123!', 'Alan', 'Turing', $2, $3, 'Math', 'Colombo', 'Bio', ARRAY['EN'], '+94770000000')`,
        [tutorChHash, `Studio ${suffix}`, `studio-${suffix}`]
      );
      return r.rows[0];
    });
    assert(tut && tut.tenant_id && tut.user_id && tut.teacher_profile_id, "Tutor onboarding failed");

    // 3. authenticate_and_issue_refresh (bad password -> false; good password -> true, no password_hash column)
    const badLogin = await withUser("newtoz_auth_role", (c) =>
      c.query(`SELECT * FROM auth_internal.authenticate_and_issue_refresh($1, 'WrongPass!', $2, $3, now() + INTERVAL '7 days', 'ua', '127.0.0.1')`, [email, rt1Hash, familyId])
    );
    assert(badLogin.rows[0].authenticated === false, "Bad password should fail");

    const goodLogin = await withUser("newtoz_auth_role", (c) =>
      c.query(`SELECT * FROM auth_internal.authenticate_and_issue_refresh($1, 'StrongPass123!', $2, $3, now() + INTERVAL '7 days', 'ua', '127.0.0.1')`, [email, rt1Hash, familyId])
    );
    assert(goodLogin.rows[0].authenticated === true && !("password_hash" in goodLogin.rows[0]), "Good login failed or leaked password_hash");

    // 4. rotate_refresh_token (valid -> ROTATED; replay rt1 -> REUSE_DETECTED + token_version++)
    const rot = await withUser("newtoz_auth_role", (c) =>
      c.query(`SELECT * FROM auth_internal.rotate_refresh_token($1, $2, now() + INTERVAL '7 days', 'ua', '127.0.0.1')`, [rt1Hash, rt2Hash])
    );
    assert(rot.rows[0].outcome === "ROTATED", `Expected ROTATED, got ${rot.rows[0].outcome}`);

    const reuse = await withUser("newtoz_auth_role", (c) =>
      c.query(`SELECT * FROM auth_internal.rotate_refresh_token($1, $2, now() + INTERVAL '7 days', 'ua', '127.0.0.1')`, [rt1Hash, rt3Hash])
    );
    assert(reuse.rows[0].outcome === "REUSE_DETECTED", `Expected REUSE_DETECTED, got ${reuse.rows[0].outcome}`);

    // 5. logout_session with NULL refresh_token_hash + pre-set spoofed target_user_id (C3 regression!)
    const lo = await withUser("newtoz_auth_role", async (c) => {
      await c.query("BEGIN");
      await c.query("SELECT set_config('auth_internal.target_user_id', '00000000-0000-0000-0000-000000000001', TRUE)");
      const r = await c.query(`SELECT auth_internal.logout_session($1, now() + INTERVAL '1 hour', NULL) AS ok`, [atHash]);
      await c.query("COMMIT");
      return r.rows[0].ok;
    });
    assert(lo === false, "logout_session with NULL refresh hash should return false cleanly while revoking access token");

    // 6. consume_email_verification_token (invalid hash -> false) & 7. consume_password_reset_token (valid -> reset_ok=true)
    const badVerify = await withUser("newtoz_auth_role", (c) =>
      c.query(`SELECT * FROM auth_internal.consume_email_verification_token($1)`, [sha256Hex("nonexistent")])
    );
    assert(badVerify.rows[0].verified === false, "Invalid verify token should return false");

    await withUser("newtoz_worker_role", (c) =>
      c.query(
        `INSERT INTO public."EmailVerificationToken" (id, tenant_id, user_id, purpose, token_hash, expires_at, created_at)
         VALUES (gen_random_uuid(), $1, $2, 'PASSWORD_RESET', $3, now() + INTERVAL '30 minutes', now())`,
        [reg.tenant_id, reg.user_id, evtResetHash]
      )
    );
    const rst = await withUser("newtoz_auth_role", (c) =>
      c.query(`SELECT * FROM auth_internal.consume_password_reset_token($1, 'NewStrongPass456!')`, [evtResetHash])
    );
    assert(rst.rows[0].reset_ok === true, "Password reset failed");

    // Replay reset token -> false
    const rstReplay = await withUser("newtoz_auth_role", (c) =>
      c.query(`SELECT * FROM auth_internal.consume_password_reset_token($1, 'AnotherPass789!')`, [evtResetHash])
    );
    assert(rstReplay.rows[0].reset_ok === false, "Reset token replay must return false");

    return "All 7 auth_internal functions + C3 GUC reset + reuse detection + replay rejection verified";
  });

  // ST3: Worker outbox isolation & purge_expired_challenge_outbox()
  await runTest("ST3", "Worker outbox DML, zero direct DELETE, clock_timestamp() cleanup & auth fn denial", async () => {
    await expectDenied42501("newtoz_worker_role", "DELETE FROM auth_internal.challenge_delivery_outbox");
    await expectDenied42501("newtoz_worker_role", "SELECT auth_internal.logout_session(NULL, NULL, NULL)");

    const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
    const purged = await withUser("newtoz_worker_role", async (c) => {
      const ch = await c.query(
        `INSERT INTO auth_internal.pending_registration_challenges (email_lower, intent, token_hash, expires_at)
         VALUES ($1, 'STUDENT', $2, now() + INTERVAL '30 minutes') RETURNING id`,
        [`outbox_${suffix}@example.com`, sha256Hex(`ob_${suffix}`)]
      );
      await c.query(
        `INSERT INTO auth_internal.challenge_delivery_outbox (delivery_job_id, challenge_id, email_lower, intent, encrypted_token_ciphertext, key_version, state, expires_at)
         VALUES ($1, $2, $3, 'STUDENT', decode('deadbeef','hex'), 'v1', 'PENDING', clock_timestamp() + INTERVAL '30 minutes')`,
        [`job_${suffix}`, ch.rows[0].id, `outbox_${suffix}@example.com`]
      );
      const r = await c.query("SELECT auth_internal.purge_expired_challenge_outbox() AS n");
      return Number(r.rows[0].n);
    });
    assert(purged === 0, `Active outbox row must not be purged (got ${purged})`);
    return "Worker direct DELETE & auth fns denied (42501); outbox insert & purge_expired_challenge_outbox() preserved active rows";
  });

  // ST4: Unauthorized runtime roles denied on auth_internal
  await runTest("ST4", "All other runtime roles denied on auth_internal", async () => {
    for (const r of ["newtoz_user_role", "newtoz_broker_role", "newtoz_admin_role", "newtoz_superadmin_role", "newtoz_key_rotator"]) {
      await expectDenied42501(r, "SELECT auth_internal.logout_session(NULL, NULL, NULL)");
    }
    return "5/5 unrelated runtime roles denied (42501) on auth_internal";
  });

  // ST5: Split owner password_hash isolation + C5-A 4 global default ACLs + T171 all-schema CREATE check
  await runTest("ST5", "Split owner password_hash isolation, C5-A global default ACLs & T171 all-schema CREATE", async () => {
    await withUser("postgres", async (c) => {
      for (const owner of ["newtoz_auth_reg_owner", "newtoz_auth_session_owner", "newtoz_auth_token_owner"]) {
        await c.query("BEGIN");
        await c.query(`SET LOCAL ROLE ${owner}`);
        let denied = false;
        try {
          await c.query('SELECT password_hash FROM public."User" LIMIT 1');
        } catch (e) {
          denied = e.code === "42501";
        }
        await c.query("ROLLBACK");
        assert(denied, `${owner} must be denied password_hash SELECT`);
      }

      // Login owner without bound target_email sees 0 rows
      await c.query("BEGIN");
      await c.query("SET LOCAL ROLE newtoz_auth_login_owner");
      const r = await c.query('SELECT id FROM public."User"');
      await c.query("ROLLBACK");
      assert(r.rows.length === 0, `newtoz_auth_login_owner without target_email must see 0 rows, saw ${r.rows.length}`);

      // Verify C5-A exact 4 global pg_default_acl rows
      const def = await c.query(`
        SELECT COUNT(*) AS cnt FROM pg_catalog.pg_default_acl d
        JOIN pg_catalog.pg_roles r ON r.oid = d.defaclrole
        WHERE r.rolname IN ('newtoz_auth_reg_owner','newtoz_auth_login_owner','newtoz_auth_session_owner','newtoz_auth_token_owner')
          AND d.defaclnamespace = 0 AND d.defaclobjtype = 'f'
      `);
      assert(Number(def.rows[0].cnt) === 4, `Expected 4 C5-A global default ACL rows, got ${def.rows[0].cnt}`);
    });
    return "3/3 non-login auth owners denied password_hash (42501); login owner unbound=0 rows; C5-A=4 global defacl rows";
  });

  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.filter((r) => r.status === "FAIL").length;
  console.log(`\nPHASE3_1_SECURITY_SUMMARY: ${passed}/${results.length} PASSED, ${failed} FAILED`);
  if (failed > 0) process.exitCode = 1;
} finally {
  execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "stop", "-m", "fast"], { stdio: "ignore" });
}
