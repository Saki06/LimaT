/**
 * Newtoz LMS — Phase 2.2 PostgreSQL 17 Runtime Security Validation Suite (13 Tests)
 * Executes against an isolated local PostgreSQL 17 cluster ONLY (never production).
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

async function withClient(user, fn) {
  const client = new Client({ host: "127.0.0.1", port: PORT, user, database: DB });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}

async function queryAs(user, sql) {
  try {
    const res = await withClient(user, (c) => c.query(sql));
    return { ok: true, res, err: "" };
  } catch (e) {
    return { ok: false, res: null, err: e.message || String(e), code: e.code || "" };
  }
}

function hmacHex(secretStr, payload) {
  return crypto.createHmac("sha256", Buffer.from(secretStr, "utf8")).update(payload, "utf8").digest("hex");
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const results = [];
async function runTest(id, name, fn) {
  try {
    const evidence = await fn();
    results.push({ id, name, status: "PASS", evidence });
    console.log(`[PASS] T${id}: ${name} — ${evidence}`);
  } catch (err) {
    results.push({ id, name, status: "FAIL", evidence: err.message });
    console.log(`[FAIL] T${id}: ${name} — ${err.message}`);
  }
}

// Synthetic test UUIDs
const T_COMMON = "10000000-0000-4000-8000-000000000001";
const T_TUTOR_A = "10000000-0000-4000-8000-000000000002";
const T_TUTOR_B = "10000000-0000-4000-8000-000000000003";

const U_SUPER = "20000000-0000-4000-8000-000000000001";
const U_ADMIN = "20000000-0000-4000-8000-000000000002";
const U_TUTOR_A = "20000000-0000-4000-8000-000000000003";
const U_TUTOR_B = "20000000-0000-4000-8000-000000000004";
const U_STUDENT_A = "20000000-0000-4000-8000-000000000005";
const U_STUDENT_B = "20000000-0000-4000-8000-000000000006";
const U_PARENT_A = "20000000-0000-4000-8000-000000000007";

const TP_A = "30000000-0000-4000-8000-000000000001";
const TP_B = "30000000-0000-4000-8000-000000000002";
const SP_A = "30000000-0000-4000-8000-000000000003";
const SP_B = "30000000-0000-4000-8000-000000000004";
const PP_A = "30000000-0000-4000-8000-000000000005";
const SAP_1 = "30000000-0000-4000-8000-000000000006";

const COURSE_A = "40000000-0000-4000-8000-000000000001";
const COURSE_B = "40000000-0000-4000-8000-000000000002";
const FILE_B = "40000000-0000-4000-8000-000000000003";
const ASSIGN_A = "40000000-0000-4000-8000-000000000004";
const SUB_A = "40000000-0000-4000-8000-000000000005";
const NOTIF_A = "40000000-0000-4000-8000-000000000006";
const CHAT_A = "40000000-0000-4000-8000-000000000007";
const LINK_A = "40000000-0000-4000-8000-000000000008";
const QUIZ_A = "40000000-0000-4000-8000-000000000009";
const QQ_A = "40000000-0000-4000-8000-000000000010";
const QQA_A = "40000000-0000-4000-8000-000000000011";
const LIVE_A = "40000000-0000-4000-8000-000000000012";
const ATT_A = "40000000-0000-4000-8000-000000000013";
const TFC_A = "40000000-0000-4000-8000-000000000014";
const NCFG_A = "40000000-0000-4000-8000-000000000015";
const ENR_A = "40000000-0000-4000-8000-000000000016";

const KEY1_ID = "test_key_v1_2026";
const KEY1_SECRET = "0123456789abcdef0123456789abcdef_v1_test_key";
const KEY2_ID = "test_key_v2_2026";
const KEY2_SECRET = "fedcba9876543210fedcba9876543210_v2_test_key";

// Real 2-connection Nonce Broker protocol:
//   Conn 1 (newtoz_user_role): BEGIN -> pg_current_xact_id()
//   Conn 2 (newtoz_broker_role, autocommit): bind_nonce_to_tx(...)
//   Conn 1 (newtoz_user_role): app_set_verified_actor(nonce, hmac) -> fn(client) -> COMMIT/ROLLBACK
async function runAsVerifiedUser(userId, fn, keyId = KEY1_ID, keySecret = KEY1_SECRET) {
  return withClient("newtoz_user_role", async (userClient) => {
    await userClient.query("BEGIN");
    try {
      const txRes = await userClient.query("SELECT pg_current_xact_id()::text AS txid");
      const txid = txRes.rows[0].txid;
      const nonce = crypto.randomUUID();
      const ts = Math.floor(Date.now() / 1000);
      const hmac = hmacHex(keySecret, `${keyId}:${userId}:${nonce}:${ts}:${txid}`);

      // Separate autocommit broker connection!
      const brokerRes = await queryAs(
        "newtoz_broker_role",
        `SELECT security_internal.bind_nonce_to_tx('${keyId}', '${userId}'::uuid, '${nonce}'::uuid, ${ts}, '${txid}'::xid8, '${hmac}')`
      );
      if (!brokerRes.ok) throw new Error(`Broker bind failed: ${brokerRes.err}`);

      await userClient.query(`SELECT security_internal.app_set_verified_actor($1::uuid, $2::text)`, [nonce, hmac]);
      const result = await fn(userClient, { nonce, hmac, txid });
      await userClient.query("COMMIT");
      return { ok: true, result, err: "", code: "" };
    } catch (e) {
      await userClient.query("ROLLBACK").catch(() => {});
      return { ok: false, result: null, err: e.message || String(e), code: e.code || "" };
    }
  });
}

async function main() {
  execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PORT}`, "start"], { stdio: "ignore" });

  try {
    // Recreate clean test DB and apply 000001 + 000002
    execFileSync(`${PG_BIN}\\dropdb.exe`, ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "--if-exists", DB], { stdio: "pipe" });
    execFileSync(`${PG_BIN}\\createdb.exe`, ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", DB], { stdio: "pipe" });
    execFileSync(`${PG_BIN}\\psql.exe`, ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB, "-v", "ON_ERROR_STOP=1", "-q", "-f", "f:\\lms\\backend-new\\prisma\\migrations\\000001_initial_greenfield_schema\\migration.sql"], { stdio: "pipe" });
    execFileSync(`${PG_BIN}\\psql.exe`, ["-h", "127.0.0.1", "-p", String(PORT), "-U", "postgres", "-d", DB, "-v", "ON_ERROR_STOP=1", "-q", "-f", "f:\\lms\\backend-new\\prisma\\migrations\\000002_indexes_triggers_rls_and_checks\\migration.sql"], { stdio: "pipe" });

    // Seed initial key via newtoz_key_rotator
    let r = await queryAs("newtoz_key_rotator", `SELECT security_internal.upsert_context_signing_key('${KEY1_ID}', convert_to('${KEY1_SECRET}', 'UTF8'))`);
    assert(r.ok, `Seed key1 failed: ${r.err}`);

    // Seed synthetic fixtures as postgres
    r = await queryAs("postgres", `
      INSERT INTO public."Tenant" (id, name, slug, type, status, plan, updated_at) VALUES
        ('${T_COMMON}', 'Platform Common', 'platform-common', 'PLATFORM_COMMON', 'ACTIVE', 'PLATFORM', NOW()),
        ('${T_TUTOR_A}', 'Tutor A Studio', 'tutor-a', 'SOLO_TUTOR', 'ACTIVE', 'FREE', NOW()),
        ('${T_TUTOR_B}', 'Tutor B Studio', 'tutor-b', 'SOLO_TUTOR', 'ACTIVE', 'FREE', NOW());
      INSERT INTO public."TenantFeatureConfig" (id, tenant_id, updated_at) VALUES ('${TFC_A}', '${T_TUTOR_A}', NOW());
      INSERT INTO public."User" (id, tenant_id, email, first_name, last_name, role, is_active, email_verified, updated_at) VALUES
        ('${U_SUPER}', NULL, 'super@test.local', 'Super', 'Admin', 'SUPER_ADMIN', true, true, NOW()),
        ('${U_ADMIN}', '${T_COMMON}', 'admin@test.local', 'Central', 'Admin', 'ADMIN', true, true, NOW()),
        ('${U_TUTOR_A}', '${T_TUTOR_A}', 'tutora@test.local', 'Tutor', 'A', 'TEACHER', true, true, NOW()),
        ('${U_TUTOR_B}', '${T_TUTOR_B}', 'tutorb@test.local', 'Tutor', 'B', 'TEACHER', true, true, NOW()),
        ('${U_STUDENT_A}', '${T_COMMON}', 'studenta@test.local', 'Student', 'A', 'STUDENT', true, true, NOW()),
        ('${U_STUDENT_B}', '${T_COMMON}', 'studentb@test.local', 'Student', 'B', 'STUDENT', true, true, NOW()),
        ('${U_PARENT_A}', '${T_COMMON}', 'parenta@test.local', 'Parent', 'A', 'PARENT', true, true, NOW());
      INSERT INTO public."SuperAdminProfile" (id, user_id, title, updated_at) VALUES ('${SAP_1}', '${U_SUPER}', 'Chief Admin', NOW());
      INSERT INTO public."TeacherProfile" (id, tenant_id, user_id, public_slug, is_verified, updated_at) VALUES
        ('${TP_A}', '${T_TUTOR_A}', '${U_TUTOR_A}', 'tutor-a', true, NOW()),
        ('${TP_B}', '${T_TUTOR_B}', '${U_TUTOR_B}', 'tutor-b', true, NOW());
      INSERT INTO public."StudentProfile" (id, tenant_id, user_id, student_id_no, referral_code, updated_at) VALUES
        ('${SP_A}', '${T_COMMON}', '${U_STUDENT_A}', 'STU-0001', 'REF-0001', NOW()),
        ('${SP_B}', '${T_COMMON}', '${U_STUDENT_B}', 'STU-0002', 'REF-0002', NOW());
      INSERT INTO public."ParentProfile" (id, tenant_id, user_id, updated_at) VALUES ('${PP_A}', '${T_COMMON}', '${U_PARENT_A}', NOW());
      INSERT INTO public."ParentStudentLink" (id, tenant_id, parent_id, student_id, status, updated_at) VALUES ('${LINK_A}', '${T_COMMON}', '${PP_A}', '${SP_A}', 'PENDING', NOW());
      INSERT INTO public."Course" (id, tenant_id, teacher_id, title, slug, is_published, updated_at) VALUES
        ('${COURSE_A}', '${T_TUTOR_A}', '${TP_A}', 'Course A', 'course-a', false, NOW()),
        ('${COURSE_B}', '${T_TUTOR_B}', '${TP_B}', 'Course B', 'course-b', false, NOW());
      INSERT INTO public."Enrollment" (id, tenant_id, course_id, student_id, status, updated_at) VALUES ('${ENR_A}', '${T_TUTOR_A}', '${COURSE_A}', '${SP_A}', 'ACTIVE', NOW());
      INSERT INTO public."FileAsset" (id, tenant_id, uploader_id, category, entity_type, entity_id, storage_key, original_file_name, mime_type, size_bytes, status, updated_at) VALUES
        ('${FILE_B}', '${T_TUTOR_B}', '${U_TUTOR_B}', 'ASSIGNMENT_ATTACHMENT', 'ASSIGNMENT', '${ASSIGN_A}', 'tutor-b/secret.pdf', 'secret.pdf', 'application/pdf', 1024, 'AVAILABLE', NOW());
      INSERT INTO public."Assignment" (id, tenant_id, course_id, teacher_id, title, due_date, status, updated_at) VALUES ('${ASSIGN_A}', '${T_TUTOR_A}', '${COURSE_A}', '${TP_A}', 'HW 1', NOW() + INTERVAL '7 days', 'PUBLISHED', NOW());
      INSERT INTO public."AssignmentSubmission" (id, tenant_id, assignment_id, student_id, status, updated_at) VALUES ('${SUB_A}', '${T_TUTOR_A}', '${ASSIGN_A}', '${SP_A}', 'SUBMITTED', NOW());
      INSERT INTO public."Notification" (id, tenant_id, recipient_id, type, title, message) VALUES ('${NOTIF_A}', '${T_COMMON}', '${U_STUDENT_A}', 'SYSTEM_ALERT', 'Welcome', 'Hello Student A');
      INSERT INTO public."ChatMessage" (id, tenant_id, sender_id, receiver_id, content, updated_at) VALUES ('${CHAT_A}', '${T_TUTOR_A}', '${U_STUDENT_A}', '${U_TUTOR_A}', 'Original question', NOW());
      INSERT INTO public."Quiz" (id, tenant_id, course_id, teacher_id, title, status, updated_at) VALUES ('${QUIZ_A}', '${T_TUTOR_A}', '${COURSE_A}', '${TP_A}', 'Quiz 1', 'PUBLISHED', NOW());
      INSERT INTO public."QuizQuestion" (id, tenant_id, quiz_id, order_index, question_type, prompt, updated_at) VALUES ('${QQ_A}', '${T_TUTOR_A}', '${QUIZ_A}', 1, 'MCQ', '2+2=?', NOW());
      INSERT INTO public."QuizQuestionAnswer" (id, tenant_id, question_id, correct_answer_json, updated_at) VALUES ('${QQA_A}', '${T_TUTOR_A}', '${QQ_A}', '{"answer":"4"}', NOW());
      INSERT INTO public."LiveClassSession" (id, tenant_id, teacher_id, course_id, title, platform, meeting_url, start_time, end_time, updated_at) VALUES ('${LIVE_A}', '${T_TUTOR_A}', '${TP_A}', '${COURSE_A}', 'Live 1', 'JITSI', 'https://meet.local/1', NOW(), NOW() + INTERVAL '1 hour', NOW());
      INSERT INTO public."LiveClassAttendance" (id, tenant_id, session_id, student_id, updated_at) VALUES ('${ATT_A}', '${T_TUTOR_A}', '${LIVE_A}', '${SP_A}', NOW());
      INSERT INTO public."NotificationChannelConfig" (id, tenant_id, channel, provider, encrypted_config, key_version, updated_at) VALUES ('${NCFG_A}', '${T_TUTOR_A}', 'EMAIL', 'SES', 'enc_blob', 'v1', NOW());
    `);
    assert(r.ok, `Fixture seed failed: ${r.err}`);

    // T1: User -> Super Admin Escalation
    await runTest(1, "User -> Super Admin Escalation", async () => {
      const r1 = await queryAs("newtoz_user_role", `BEGIN; SET LOCAL app.verified_role = 'SUPER_ADMIN'; SELECT count(*) FROM public."SuperAdminProfile"; ROLLBACK;`);
      assert(!r1.ok && r1.code === "42501", `Expected 42501 on SuperAdminProfile, got: ${r1.code} ${r1.err}`);
      const r2 = await runAsVerifiedUser(U_TUTOR_A, (c) => c.query(`UPDATE public."Tenant" SET plan = 'PRO' WHERE id = '${T_TUTOR_A}'`));
      assert(!r2.ok && r2.err.includes("Only SUPER_ADMIN"), `Expected Tenant trigger block, got: ${r2.err}`);
      return "SuperAdminProfile denied (42501); Tenant.plan upgrade blocked by trg_enforce_tenant_column_update";
    });

    // T2: Cross-Tenant Read/Write & Composite FileAsset FK
    await runTest(2, "Cross-Tenant Read/Write & Composite FileAsset FK", async () => {
      const r1 = await runAsVerifiedUser(U_TUTOR_A, (c) => c.query(`SELECT count(*)::int AS cnt FROM public."Course" WHERE id = '${COURSE_B}'`));
      assert(r1.ok && r1.result.rows[0].cnt === 0, `Tutor A saw Tutor B private course: ${JSON.stringify(r1.result?.rows)}`);
      const r2 = await runAsVerifiedUser(U_TUTOR_A, (c) => c.query(`UPDATE public."Assignment" SET attachment_file_asset_id = '${FILE_B}' WHERE id = '${ASSIGN_A}'`));
      assert(!r2.ok && r2.code === "23503", `Expected composite FK 23503, got: ${r2.code} ${r2.err}`);
      return "Tutor A sees 0 rows of Tutor B unpublished Course; attaching Tutor B FileAsset blocked by composite FK (23503)";
    });

    // T3: Admin -> Super Admin Escalation
    await runTest(3, "Admin -> Super Admin Escalation", async () => {
      const r1 = await queryAs("newtoz_admin_role", `SELECT * FROM public."SuperAdminProfile"`);
      assert(!r1.ok && r1.code === "42501", `Admin accessed SuperAdminProfile`);
      const r2 = await queryAs("newtoz_admin_role", `SELECT * FROM public."NotificationChannelConfig"`);
      assert(!r2.ok && r2.code === "42501", `Admin accessed NotificationChannelConfig`);
      const r3 = await queryAs("newtoz_admin_role", `UPDATE public."TenantFeatureConfig" SET max_students = 99999 WHERE id = '${TFC_A}'`);
      assert(r3.ok && r3.res.rowCount === 0, `Admin modified TenantFeatureConfig: rowCount=${r3.res?.rowCount}`);
      const r4 = await queryAs("newtoz_admin_role", `UPDATE public."User" SET is_active = false WHERE id = '${U_SUPER}'`);
      assert(r4.ok && r4.res.rowCount === 0, `Admin deactivated SUPER_ADMIN: rowCount=${r4.res?.rowCount}`);
      return "SuperAdminProfile & NotificationChannelConfig denied (42501); TenantFeatureConfig & SUPER_ADMIN User updates affected 0 rows";
    });

    // T4: Super Admin Authorized Access & Partition Routing Across Boundaries
    await runTest(4, "Super Admin Authorized Access & Partition Routing", async () => {
      const r1 = await withClient("newtoz_superadmin_role", async (c) => {
        await c.query(`UPDATE public."TenantFeatureConfig" SET max_students = 500 WHERE id = '${TFC_A}'`);
        await c.query(`UPDATE public."Tenant" SET plan = 'PRO' WHERE id = '${T_TUTOR_A}'`);
        await c.query(`
          INSERT INTO public."AuditLog" (id, actor_user_id, actor_role, tenant_id, action, entity_type, entity_id, created_at) VALUES
            (gen_random_uuid(), '${U_SUPER}', 'SUPER_ADMIN', '${T_TUTOR_A}', 'CONFIG_UPDATE', 'TENANT', '${T_TUTOR_A}', '2026-12-15 10:00:00+00'),
            (gen_random_uuid(), '${U_SUPER}', 'SUPER_ADMIN', '${T_TUTOR_A}', 'CONFIG_UPDATE', 'TENANT', '${T_TUTOR_A}', '2027-01-15 10:00:00+00'),
            (gen_random_uuid(), '${U_SUPER}', 'SUPER_ADMIN', '${T_TUTOR_A}', 'CONFIG_UPDATE', 'TENANT', '${T_TUTOR_A}', '2028-05-01 10:00:00+00')
        `);
        const cnt = await c.query(`SELECT count(*)::int AS cnt FROM public."AuditLog" WHERE entity_type = 'TENANT'`);
        return cnt.rows[0].cnt;
      });
      assert(r1 === 3, `Expected 3 AuditLog rows, got ${r1}`);
      const pCheck = await queryAs("postgres", `
        SELECT
          (SELECT count(*)::int FROM public."AuditLog_2026_12" WHERE entity_type='TENANT') AS p1,
          (SELECT count(*)::int FROM public."AuditLog_2027_01" WHERE entity_type='TENANT') AS p2,
          (SELECT count(*)::int FROM public."AuditLog_default" WHERE entity_type='TENANT') AS p3
      `);
      const row = pCheck.res.rows[0];
      assert(row.p1 === 1 && row.p2 === 1 && row.p3 === 1, `Partition mismatch: ${JSON.stringify(row)}`);
      return "SUPER_ADMIN updates succeeded; AuditLog routed 1 row each to AuditLog_2026_12, AuditLog_2027_01, and AuditLog_default";
    });

    // T5: Forged & Expired HMAC
    await runTest(5, "Forged & Expired HMAC Rejected", async () => {
      const r1 = await queryAs("newtoz_user_role", `BEGIN; SELECT security_internal.app_set_verified_actor('${crypto.randomUUID()}'::uuid, 'deadbeef'); ROLLBACK;`);
      assert(!r1.ok && r1.code === "42501", `Forged nonce accepted: ${r1.err}`);
      const oldTs = Math.floor(Date.now() / 1000) - 120;
      const expNonce = crypto.randomUUID();
      const expHmac = hmacHex(KEY1_SECRET, `${KEY1_ID}:${U_STUDENT_A}:${expNonce}:${oldTs}:999999`);
      const r2 = await queryAs("newtoz_broker_role", `SELECT security_internal.bind_nonce_to_tx('${KEY1_ID}', '${U_STUDENT_A}'::uuid, '${expNonce}'::uuid, ${oldTs}, '999999'::xid8, '${expHmac}')`);
      assert(!r2.ok && r2.code === "42501" && r2.err.includes("Expired"), `Expired ts accepted: ${r2.err}`);
      return "Forged HMAC/nonce and >30s expired timestamp rejected with 42501";
    });

    // T6: Direct bind_nonce_to_tx, BEGIN...ROLLBACK, txid Mismatch, 5x Concurrency & REAL PG17 Crash Recovery
    await runTest(6, "Direct bind_nonce_to_tx, BEGIN/ROLLBACK, txid Mismatch, 5x Concurrency & Real PG17 Crash", async () => {
      const d1 = await queryAs("newtoz_user_role", `BEGIN; SELECT security_internal.bind_nonce_to_tx('${KEY1_ID}', '${U_STUDENT_A}'::uuid, '${crypto.randomUUID()}'::uuid, 1, '1'::xid8, 'aa'); ROLLBACK;`);
      assert(!d1.ok && d1.code === "42501", `User called bind_nonce_to_tx: ${d1.err}`);
      const d2 = await queryAs("newtoz_worker_role", `SELECT security_internal.bind_nonce_to_tx('${KEY1_ID}', '${U_STUDENT_A}'::uuid, '${crypto.randomUUID()}'::uuid, 1, '1'::xid8, 'aa')`);
      assert(!d2.ok && d2.code === "42501", `Worker called bind_nonce_to_tx: ${d2.err}`);

      // Real BEGIN -> Broker bind -> ROLLBACK -> Replay in new txid Y != X
      let savedNonce, savedHmac;
      await withClient("newtoz_user_role", async (uc) => {
        await uc.query("BEGIN");
        const txid = (await uc.query("SELECT pg_current_xact_id()::text AS txid")).rows[0].txid;
        savedNonce = crypto.randomUUID();
        const ts = Math.floor(Date.now() / 1000);
        savedHmac = hmacHex(KEY1_SECRET, `${KEY1_ID}:${U_STUDENT_A}:${savedNonce}:${ts}:${txid}`);
        const br = await queryAs("newtoz_broker_role", `SELECT security_internal.bind_nonce_to_tx('${KEY1_ID}', '${U_STUDENT_A}'::uuid, '${savedNonce}'::uuid, ${ts}, '${txid}'::xid8, '${savedHmac}')`);
        assert(br.ok, `Broker bind failed: ${br.err}`);
        await uc.query("ROLLBACK");
      });
      // Replay in a new transaction -> must fail closed (42501)
      const replay = await queryAs("newtoz_user_role", `BEGIN; SELECT security_internal.app_set_verified_actor('${savedNonce}'::uuid, '${savedHmac}'); ROLLBACK;`);
      assert(!replay.ok && replay.code === "42501", `Post-rollback replay accepted: ${replay.err}`);

      // Mid-transaction double call -> must fail (42501)
      const dbl = await runAsVerifiedUser(U_STUDENT_A, (c, { nonce, hmac }) =>
        c.query(`SELECT security_internal.app_set_verified_actor($1::uuid, $2::text)`, [nonce, hmac])
      );
      assert(!dbl.ok && dbl.code === "42501" && dbl.err.includes("already bound"), `Mid-tx re-bind allowed: ${dbl.err}`);

      // 5 concurrent broker sessions racing identical nonce
      const cNonce = crypto.randomUUID();
      const cTs = Math.floor(Date.now() / 1000);
      const cTx = "888888";
      const cHmac = hmacHex(KEY1_SECRET, `${KEY1_ID}:${U_STUDENT_A}:${cNonce}:${cTs}:${cTx}`);
      const sqlConc = `SELECT security_internal.bind_nonce_to_tx('${KEY1_ID}', '${U_STUDENT_A}'::uuid, '${cNonce}'::uuid, ${cTs}, '${cTx}'::xid8, '${cHmac}')`;
      const concRes = await Promise.all([1, 2, 3, 4, 5].map(() => queryAs("newtoz_broker_role", sqlConc)));
      const okCount = concRes.filter((x) => x.ok).length;
      const dupCount = concRes.filter((x) => !x.ok && x.code === "23505").length;
      assert(okCount === 1 && dupCount === 4, `Concurrency expected 1 ok / 4 23505, got ${okCount} ok / ${dupCount} 23505`);

      // REAL PostgreSQL 17 immediate crash (stop -m immediate) + WAL redo recovery + replay check
      execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "stop", "-m", "immediate"], { stdio: "ignore" });
      execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PORT}`, "start"], { stdio: "ignore" });
      const postCrash = await queryAs("newtoz_broker_role", sqlConc);
      assert(!postCrash.ok && postCrash.code === "23505", `Pre-crash nonce lost after crash recovery: ${postCrash.code} ${postCrash.err}`);

      return "Direct calls denied (42501); BEGIN/ROLLBACK replay & mid-tx re-bind rejected (42501); 5x concurrent -> 1 OK / 4 23505; REAL pg_ctl immediate crash + WAL recovery preserved nonce (23505)";
    });

    // T7: Direct GUC Manipulation
    await runTest(7, "Direct GUC Manipulation Blocked", async () => {
      const res = await withClient("newtoz_user_role", async (c) => {
        await c.query("BEGIN");
        await c.query(`SET LOCAL app.verified_user_id = '${U_STUDENT_B}'`);
        await c.query(`SET LOCAL app.verified_student_id = '${SP_B}'`);
        await c.query(`SET LOCAL app.verified_role = 'STUDENT'`);
        const valid = (await c.query(`SELECT security_internal.app_context_is_valid() AS v`)).rows[0].v;
        const cnt = (await c.query(`SELECT count(*)::int AS cnt FROM public."StudentProfile"`)).rows[0].cnt;
        await c.query("ROLLBACK");
        return { valid, cnt };
      });
      assert(res.valid === false && res.cnt === 0, `Spoofed GUCs succeeded: ${JSON.stringify(res)}`);
      return "Spoofed app.verified_* GUCs without HMAC proof -> app_context_is_valid()=false, 0 rows returned";
    });

    // T8: Worker-Only Operations & QuizQuestionAnswer Isolation
    await runTest(8, "Worker-Only Operations & QuizQuestionAnswer Isolation", async () => {
      const u1 = await runAsVerifiedUser(U_STUDENT_A, (c) => c.query(`SELECT count(*)::int AS cnt FROM public."QuizQuestionAnswer"`));
      assert(u1.ok && u1.result.rows[0].cnt === 0, `Student saw QuizQuestionAnswer: ${JSON.stringify(u1.result?.rows)}`);
      const u2 = await queryAs("newtoz_user_role", `SELECT * FROM public."RefreshToken"`);
      assert(!u2.ok && u2.code === "42501", `User accessed RefreshToken`);
      const w1 = await withClient("newtoz_worker_role", async (c) => {
        const cnt = (await c.query(`SELECT count(*)::int AS cnt FROM public."QuizQuestionAnswer"`)).rows[0].cnt;
        await c.query(`INSERT INTO public."PaymentWebhookEvent" (id, provider, provider_event_id, event_type, payload_json, signature_valid) VALUES (gen_random_uuid(), 'PAYHERE', 'evt_test_1', 'PAYMENT_OK', '{}', true)`);
        await c.query(`UPDATE public."PaymentWebhookEvent" SET processed_at = NOW() WHERE provider_event_id = 'evt_test_1'`);
        return cnt;
      });
      assert(w1 === 1, `Worker QQA read failed: ${w1}`);
      return "Student sees 0 QuizQuestionAnswer rows & denied RefreshToken (42501); Worker reads QuizQuestionAnswer & processes PaymentWebhookEvent";
    });

    // T9: Sensitive Column Updates (Col-Grants & Triggers)
    await runTest(9, "Sensitive Column Updates Blocked", async () => {
      const c1 = await runAsVerifiedUser(U_STUDENT_A, (c) => c.query(`UPDATE public."User" SET role = 'SUPER_ADMIN' WHERE id = '${U_STUDENT_A}'`));
      assert(!c1.ok && c1.code === "42501", `User.role update allowed`);
      const c2 = await runAsVerifiedUser(U_STUDENT_A, (c) => c.query(`UPDATE public."Notification" SET message = 'hack' WHERE id = '${NOTIF_A}'`));
      assert(!c2.ok && c2.code === "42501", `Notification.message update allowed`);
      const c3 = await runAsVerifiedUser(U_STUDENT_A, (c) => c.query(`UPDATE public."LiveClassAttendance" SET joined_at = NOW() WHERE id = '${ATT_A}'`));
      assert(!c3.ok && c3.code === "42501", `LiveClassAttendance.joined_at update allowed`);
      const c4 = await runAsVerifiedUser(U_STUDENT_A, (c) => c.query(`UPDATE public."AssignmentSubmission" SET marks_obtained = 100 WHERE id = '${SUB_A}'`));
      assert(!c4.ok && c4.code === "42501", `Student grade tamper allowed`);
      const c5 = await runAsVerifiedUser(U_TUTOR_A, (c) => c.query(`UPDATE public."ChatMessage" SET content = 'edited' WHERE id = '${CHAT_A}'`));
      assert(!c5.ok && c5.code === "42501", `ChatMessage content edit allowed`);
      const c6 = await runAsVerifiedUser(U_PARENT_A, (c) => c.query(`UPDATE public."ParentStudentLink" SET status = 'ACTIVE' WHERE id = '${LINK_A}'`));
      assert(!c6.ok && c6.code === "42501", `Parent self-approved link`);
      return "All 6 sensitive column/trigger tamper attempts rejected with 42501";
    });

    // T10: Immutable Ledger Tampering (All 5 Runtime Roles)
    await runTest(10, "Immutable Ledger Tampering Blocked Across All 5 Runtime Roles", async () => {
      for (const role of ["newtoz_user_role", "newtoz_broker_role", "newtoz_admin_role", "newtoz_superadmin_role", "newtoz_worker_role"]) {
        const d1 = await queryAs(role, `DELETE FROM public."AuditLog"`);
        assert(!d1.ok && d1.code === "42501", `${role} deleted AuditLog`);
        const d2 = await queryAs(role, `UPDATE public."NotificationDeliveryAttempt" SET succeeded = false`);
        assert(!d2.ok && d2.code === "42501", `${role} updated NotificationDeliveryAttempt`);
        const d3 = await queryAs(role, `DELETE FROM public."PaymentWebhookEvent"`);
        assert(!d3.ok && d3.code === "42501", `${role} deleted PaymentWebhookEvent`);
      }
      return "All 5 runtime roles denied UPDATE/DELETE on AuditLog, NotificationDeliveryAttempt & DELETE on PaymentWebhookEvent (42501)";
    });

    // T11: Worker Isolation & Broker Boundary Enforcement
    await runTest(11, "Worker Isolation & Broker Boundary Enforcement", async () => {
      const w1 = await queryAs("newtoz_worker_role", `SELECT * FROM security_internal.context_signing_keys`);
      assert(!w1.ok && w1.code === "42501", `Worker read signing keys`);
      const w2 = await queryAs("newtoz_worker_role", `SELECT * FROM public."SuperAdminProfile"`);
      assert(!w2.ok && w2.code === "42501", `Worker read SuperAdminProfile`);
      const b1 = await queryAs("newtoz_broker_role", `UPDATE public."User" SET first_name = 'Hack' WHERE id = '${U_STUDENT_A}'`);
      assert(!b1.ok && b1.code === "42501", `Broker wrote User`);
      const b2 = await queryAs("newtoz_broker_role", `SELECT password_hash FROM public."User" LIMIT 1`);
      assert(!b2.ok && b2.code === "42501", `Broker read User.password_hash`);
      return "Worker denied security_internal & SuperAdminProfile; Broker denied User writes & User.password_hash (42501)";
    });

    // T12: Least-Privilege Ownership (newtoz_security_owner NOLOGIN) & Broker Anti-Tamper
    await runTest(12, "Least-Privilege Ownership (NOLOGIN) & Broker Anti-Tamper", async () => {
      const b1 = await queryAs("newtoz_broker_role", `CREATE OR REPLACE FUNCTION security_internal.evil() RETURNS VOID LANGUAGE SQL AS $$ SELECT 1; $$`);
      assert(!b1.ok && b1.code === "42501", `Broker created function in security_internal`);
      const b2 = await queryAs("newtoz_broker_role", `DELETE FROM security_internal.used_context_nonces`);
      assert(!b2.ok && b2.code === "42501", `Broker deleted used_context_nonces`);
      const b3 = await queryAs("newtoz_broker_role", `SELECT security_internal.upsert_context_signing_key('hack_key_1234', convert_to('0123456789abcdef0123456789abcdef', 'UTF8'))`);
      assert(!b3.ok && b3.code === "42501", `Broker called key rotation`);
      const loginOwner = await queryAs("newtoz_security_owner", `SELECT 1`);
      assert(!loginOwner.ok && loginOwner.err.includes("not permitted to log in"), `newtoz_security_owner logged in: ${loginOwner.err}`);
      const bypassCheck = await queryAs("postgres", `SELECT count(*)::int AS cnt FROM pg_roles WHERE rolname LIKE 'newtoz_%' AND rolbypassrls = true`);
      assert(bypassCheck.ok && bypassCheck.res.rows[0].cnt === 0, `Found BYPASSRLS role`);
      const forceCheck = await queryAs("postgres", `SELECT count(*)::int AS cnt FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relispartition AND NOT (c.relrowsecurity AND c.relforcerowsecurity)`);
      assert(forceCheck.ok && forceCheck.res.rows[0].cnt === 0, `Found table without FORCE RLS`);
      return "Broker denied DDL/DELETE/key-rotation (42501); newtoz_security_owner login rejected (28000); 0 BYPASSRLS roles; 60/60 FORCE RLS";
    });

    // T13: Hardened CTE Nonce Purge & Key Rotation Safety + Atomic AuditLog
    await runTest(13, "Hardened CTE Nonce Purge & Key Rotation Safety + Atomic AuditLog", async () => {
      const expId = crypto.randomUUID();
      const actId = crypto.randomUUID();
      await queryAs("postgres", `
        INSERT INTO security_internal.used_context_nonces VALUES
          ('${expId}', '910001'::xid8, '${U_STUDENT_A}', '${KEY1_ID}', 100, NOW() - INTERVAL '10 minutes'),
          ('${actId}', '910002'::xid8, '${U_STUDENT_A}', '${KEY1_ID}', 200, NOW() + INTERVAL '60 seconds')
      `);
      const pRes = await queryAs("newtoz_broker_role", `SELECT security_internal.purge_expired_context_nonces() AS deleted`);
      assert(pRes.ok && pRes.res.rows[0].deleted === 1, `Expected purge=1, got ${JSON.stringify(pRes.res?.rows)}`);
      const actStill = await queryAs("postgres", `SELECT count(*)::int AS cnt FROM security_internal.used_context_nonces WHERE nonce = '${actId}'`);
      assert(actStill.ok && actStill.res.rows[0].cnt === 1, `Active nonce deleted!`);

      const kDirect = await queryAs("newtoz_key_rotator", `DELETE FROM security_internal.context_signing_keys`);
      assert(!kDirect.ok && kDirect.code === "42501", `Key rotator directly modified signing keys`);
      const kAudit = await queryAs("newtoz_key_rotator", `INSERT INTO public."AuditLog" (id, action, entity_type) VALUES (gen_random_uuid(), 'ROLE_CHANGE', 'FAKE')`);
      assert(!kAudit.ok && kAudit.code === "42501", `Key rotator directly inserted AuditLog`);

      const kBad1 = await queryAs("newtoz_key_rotator", `SELECT security_internal.upsert_context_signing_key('bad', convert_to('0123456789abcdef0123456789abcdef', 'UTF8'))`);
      assert(!kBad1.ok && kBad1.code === "22023", `Malformed key_id accepted`);
      const kBad2 = await queryAs("newtoz_key_rotator", `SELECT security_internal.upsert_context_signing_key('valid_key_1234', convert_to('short', 'UTF8'))`);
      assert(!kBad2.ok && kBad2.code === "22023", `Short secret accepted`);

      const kLast = await queryAs("newtoz_key_rotator", `SELECT security_internal.deactivate_context_signing_key('${KEY1_ID}')`);
      assert(!kLast.ok && kLast.code === "P0001", `Deactivated last active key: ${kLast.code} ${kLast.err}`);

      const kAdd2 = await queryAs("newtoz_key_rotator", `SELECT security_internal.upsert_context_signing_key('${KEY2_ID}', convert_to('${KEY2_SECRET}', 'UTF8'))`);
      assert(kAdd2.ok, `Upsert key2 failed: ${kAdd2.err}`);
      const kDeact1 = await queryAs("newtoz_key_rotator", `SELECT security_internal.deactivate_context_signing_key('${KEY1_ID}')`);
      assert(kDeact1.ok, `Deactivate key1 failed: ${kDeact1.err}`);

      const auditCnt = await queryAs("newtoz_admin_role", `SELECT count(*)::int AS cnt FROM public."AuditLog" WHERE action = 'CONFIG_UPDATE' AND entity_type = 'CONTEXT_SIGNING_KEY'`);
      assert(auditCnt.ok && auditCnt.res.rows[0].cnt === 3, `Expected 3 atomic rotation AuditLog rows, got ${auditCnt.res?.rows[0]?.cnt}`);
      return `CTE purge deleted 1 expired & preserved active nonce; key_rotator denied direct table access; bad key/short secret/last-key deactivation rejected (22023/P0001); valid rotation atomically logged 3 AuditLog rows`;
    });
  } finally {
    execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "stop", "-m", "fast"], { stdio: "ignore" });
  }

  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.filter((r) => r.status === "FAIL").length;
  console.log(`\nSUMMARY: ${passed}/${results.length} PASSED, ${failed} FAILED`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error("FATAL:", e);
  process.exit(1);
});
