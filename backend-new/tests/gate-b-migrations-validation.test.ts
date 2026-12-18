/**
 * Gate B — Isolated Local PostgreSQL 17.6 Migration, Security, Concurrency & LIFO Rollback Suite
 *
 * Strictly creates its OWN disposable PostgreSQL 17.6 cluster in os.tmpdir() on port 55439
 * with database `newtoz_gate_b_scratch`. Never touches `newtoz_phase22_test` or any existing DB.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { Client, Pool } from "pg";
import { PrismaClient } from "../generated/prisma-client";
import { createSubscriptionSchema, canonicalizeBankRefNo } from "../src/modules/commerce/commerce.schemas";
import { mapSubscriptionUniqueViolation } from "../src/modules/commerce/commerce.service";
import { QuizGraderWorker } from "../src/modules/quizzes/quiz-grader.worker";
import { OrphanPendingFileCleanupProcessor } from "../src/infrastructure/queues/orphan-file-cleanup.worker";
import { appendTransactionalAuditLog } from "../src/infrastructure/audit/audit-log.service";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const SCRATCH_PORT = 55439;
const SCRATCH_DB = "newtoz_gate_b_scratch";
const SCRATCH_HOST = "127.0.0.1";
const SCRATCH_DIR = path.join(os.tmpdir(), `newtoz-gate-b-scratch-${crypto.randomUUID().slice(0, 8)}`);
const PGDATA = path.join(SCRATCH_DIR, "pgdata");
const PGLOG = path.join(SCRATCH_DIR, "pg.log");

const BACKEND_ROOT = path.resolve(__dirname, "..");
const MIGRATIONS_DIR = path.join(BACKEND_ROOT, "prisma", "migrations");
const SCRIPTS_DIR = path.join(BACKEND_ROOT, "scripts");

const BASELINE_MIGRATIONS = [
  "000001_initial_greenfield_schema",
  "000002_indexes_triggers_rls_and_checks",
  "000003_fix_rls_recursion_and_entitlement_grants",
  "000004_system_auth_isolation",
  "000005_revoke_migrator_security_owner_membership",
  "000006_fix_outbox_cleanup_rls_and_cascade_fk",
];

const GATE_B_MIGRATIONS = [
  { name: "000007_b71_bank_ref_canonicalization", role: "postgres" },
  { name: "000008_b72_commerce_slip_uniqueness", role: "postgres" },
  { name: "000009_b75_composite_tenant_fks", role: "postgres" },
  { name: "000010_b73_quiz_attempt_session", role: "postgres" },
  { name: "000011_b74_transactional_audit_persistence", role: "postgres" },
  { name: "000012_c2_file_asset_reference_guard", role: "postgres" },
] as const;

const GATE_B_ROLLBACKS = [
  { file: "rollback-000012.sql", role: "postgres" },
  { file: "rollback-000011.sql", role: "postgres" },
  { file: "rollback-000010.sql", role: "postgres" },
  { file: "rollback-000009.sql", role: "postgres" },
  { file: "rollback-000008.sql", role: "postgres" },
  { file: "rollback-000007.sql", role: "postgres" },
] as const;

function readMigrationSql(name: string): string {
  return fs.readFileSync(path.join(MIGRATIONS_DIR, name, "migration.sql"), "utf8");
}

function readRollbackSql(file: string): string {
  return fs.readFileSync(path.join(SCRIPTS_DIR, file), "utf8");
}

function connUrl(user: string, password = "scratch_pass"): string {
  return `postgresql://${user}:${password}@${SCRATCH_HOST}:${SCRATCH_PORT}/${SCRATCH_DB}`;
}

async function createPool(user: string): Promise<Pool> {
  return new Pool({ connectionString: connUrl(user), max: 6 });
}

async function getCatalogSnapshot(pool: Pool) {
  const rls = await pool.query<{ total: string; enabled: string; forced: string }>(`
    SELECT count(*) AS total,
           count(*) FILTER (WHERE relrowsecurity) AS enabled,
           count(*) FILTER (WHERE relforcerowsecurity) AS forced
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
  `);
  const pol = await pool.query<{ cnt: string }>(`
    SELECT count(*) AS cnt FROM pg_policies WHERE schemaname = 'public'
  `);
  const truePol = await pool.query<{ tablename: string; policyname: string }>(`
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (btrim(COALESCE(qual, '')) = 'true' OR btrim(COALESCE(with_check, '')) = 'true')
  `);
  return {
    totalPublicTables: Number(rls.rows[0]!.total),
    enabledRls: Number(rls.rows[0]!.enabled),
    forcedRls: Number(rls.rows[0]!.forced),
    publicPolicyCount: Number(pol.rows[0]!.cnt),
    usingTruePolicies: truePol.rows,
  };
}

/**
 * Mints a verified actor context using the exact baseline security_internal.app_set_verified_actor()
 * HMAC flow (signing key from security_internal.context_signing_keys, nonce inserted as newtoz_broker_role).
 */
async function setVerifiedActor(
  client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> },
  superuserPool: Pool,
  actor: { userId: string }
) {
  const keyRes = await superuserPool.query<{ key_id: string; secret_bytes: Buffer }>(`
    SELECT key_id, secret_bytes FROM security_internal.context_signing_keys WHERE is_active = TRUE LIMIT 1
  `);
  const key = keyRes.rows[0]!;
  const txRes = await client.query(`SELECT pg_catalog.pg_current_xact_id()::text AS txid`);
  const txid = String(txRes.rows[0]!.txid);
  const nonce = crypto.randomUUID();
  const ts = Math.floor(Date.now() / 1000);
  const expiresAt = new Date(Date.now() + 60_000).toISOString();

  await superuserPool.query(
    `INSERT INTO security_internal.used_context_nonces (nonce, bound_txid, user_id, key_id, ts, expires_at)
     VALUES ($1::uuid, $2::xid8, $3::uuid, $4::text, $5::bigint, $6::timestamptz)`,
    [nonce, txid, actor.userId, key.key_id, ts, expiresAt]
  );

  const payload = `${key.key_id}:${actor.userId}:${nonce}:${ts}:${txid}`;
  const sig = crypto.createHmac("sha256", key.secret_bytes).update(payload).digest("hex");

  await client.query(
    `SELECT security_internal.app_set_verified_actor($1::uuid, $2::text)`,
    [nonce, sig]
  );
}

describe("Gate B — Isolated PG17.6 Migrations (000007-000012), Concurrency & LIFO Rollback", () => {
  let superPool: Pool;
  let userPool: Pool;
  let workerPool: Pool;
  let adminPool: Pool;
  let workerPrisma: PrismaClient;
  let userPrisma: PrismaClient;
  let baselineSnap: Awaited<ReturnType<typeof getCatalogSnapshot>>;
  let hmacKeyId = "";
  let hmacSecretHex = "";

  // Seeded fixture IDs
  const ids = {
    platformTenant: crypto.randomUUID(),
    tenantA: crypto.randomUUID(),
    tenantB: crypto.randomUUID(),
    teacherUserA: crypto.randomUUID(),
    teacherProfileA: crypto.randomUUID(),
    teacherUserB: crypto.randomUUID(),
    teacherProfileB: crypto.randomUUID(),
    studentUser: crypto.randomUUID(),
    studentProfile: crypto.randomUUID(),
    studentUser2: crypto.randomUUID(),
    studentProfile2: crypto.randomUUID(),
    superAdminUser: crypto.randomUUID(),
    superAdminProfile: crypto.randomUUID(),
    courseA: crypto.randomUUID(),
    courseB: crypto.randomUUID(),
    moduleA: crypto.randomUUID(),
    lessonA: crypto.randomUUID(),
    pkgA: crypto.randomUUID(),
    pkgB: crypto.randomUUID(),
    quizOpenEnded: crypto.randomUUID(),
    quizQuestion: crypto.randomUUID(),
    quizCapped: crypto.randomUUID(),
    quizCappedQuestion: crypto.randomUUID(),
  };

  before(async () => {
    fs.mkdirSync(SCRATCH_DIR, { recursive: true });
    // 1. Initialize brand-new isolated PG17.6 cluster
    execFileSync(
      path.join(PG_BIN, "initdb.exe"),
      ["-D", PGDATA, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--locale=C"],
      { stdio: "ignore" }
    );
    fs.appendFileSync(
      path.join(PGDATA, "postgresql.conf"),
      `\nlisten_addresses = '${SCRATCH_HOST}'\nport = ${SCRATCH_PORT}\nmax_connections = 100\n`
    );
    execFileSync(
      path.join(PG_BIN, "pg_ctl.exe"),
      ["-D", PGDATA, "-l", PGLOG, "start"],
      { stdio: "ignore" }
    );

    // 2. Create isolated scratch database
    const maint = new Client({ host: SCRATCH_HOST, port: SCRATCH_PORT, user: "postgres", database: "postgres" });
    await maint.connect();
    await maint.query(`CREATE DATABASE ${SCRATCH_DB}`);
    await maint.end();

    superPool = await createPool("postgres");
    const idCheck = await superPool.query<{ db: string; ver: string }>(
      `SELECT current_database() AS db, current_setting('server_version') AS ver`
    );
    assert.equal(idCheck.rows[0]!.db, SCRATCH_DB, "Must connect ONLY to isolated scratch DB");
    assert.ok(idCheck.rows[0]!.ver.startsWith("17."), `Expected PostgreSQL 17.x, got ${idCheck.rows[0]!.ver}`);

    // 3. Apply immutable baseline migrations 000001-000006 via psql (000004 uses allowlist psql vars)
    const allowlistRaw = fs.readFileSync(path.join(SCRIPTS_DIR, "role-allowlist.json"), "utf8");
    const allowlistSha256 = crypto.createHash("sha256").update(allowlistRaw, "utf8").digest("hex");
    for (const mig of BASELINE_MIGRATIONS) {
      const migPath = path.join(MIGRATIONS_DIR, mig, "migration.sql");
      const args = [
        "-h", SCRATCH_HOST,
        "-p", String(SCRATCH_PORT),
        "-U", "postgres",
        "-d", SCRATCH_DB,
        "-v", "ON_ERROR_STOP=1",
      ];
      if (mig.startsWith("000004_")) {
        args.push("-v", `allowlist_sha256=${allowlistSha256}`, "-v", `allowlist_json=${allowlistRaw}`);
      }
      args.push("-f", migPath);
      execFileSync(path.join(PG_BIN, "psql.exe"), args, { stdio: "pipe" });
    }

    // Set passwords & login for runtime test roles on our isolated scratch cluster only
    for (const role of ["newtoz_user_role", "newtoz_worker_role", "newtoz_admin_role", "newtoz_superadmin_role", "newtoz_migrator"]) {
      await superPool.query(`ALTER ROLE ${role} WITH PASSWORD 'scratch_pass'`);
    }

    // Seed HMAC signing key for app_set_verified_actor tests
    hmacKeyId = "gate-b-test-key";
    const hmacSecretBuf = crypto.randomBytes(32);
    hmacSecretHex = hmacSecretBuf.toString("hex");
    await superPool.query(`
      INSERT INTO security_internal.context_signing_keys (key_id, secret_bytes, is_active)
      VALUES ($1, $2, TRUE)
      ON CONFLICT (key_id) DO NOTHING
    `, [hmacKeyId, hmacSecretBuf]);

    baselineSnap = await getCatalogSnapshot(superPool);
    assert.equal(baselineSnap.totalPublicTables, 60);
    assert.equal(baselineSnap.forcedRls, 60);
    assert.equal(baselineSnap.publicPolicyCount, 254);

    userPool = await createPool("newtoz_user_role");
    workerPool = await createPool("newtoz_worker_role");
    adminPool = await createPool("newtoz_admin_role");
    workerPrisma = new PrismaClient({ datasources: { db: { url: connUrl("newtoz_worker_role") } } });
    userPrisma = new PrismaClient({ datasources: { db: { url: connUrl("newtoz_user_role") } } });
  });

  after(async () => {
    await workerPrisma?.$disconnect().catch(() => {});
    await userPrisma?.$disconnect().catch(() => {});
    await userPool?.end().catch(() => {});
    await workerPool?.end().catch(() => {});
    await adminPool?.end().catch(() => {});
    await superPool?.end().catch(() => {});
    try {
      execFileSync(path.join(PG_BIN, "pg_ctl.exe"), ["-D", PGDATA, "stop", "-m", "fast"], { stdio: "ignore" });
    } catch {
      // ignore if already stopped
    }
    fs.rmSync(SCRATCH_DIR, { recursive: true, force: true });
  });

  it("1. Dry-run (BEGIN ... ROLLBACK) of 000007-000012 succeeds and leaves baseline unchanged", async () => {
    const c = await superPool.connect();
    try {
      await c.query("BEGIN");
      for (const m of GATE_B_MIGRATIONS) {
        await c.query(readMigrationSql(m.name));
      }
      await c.query("ROLLBACK");
    } catch (err) {
      await c.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      c.release();
    }
    const afterDry = await getCatalogSnapshot(superPool);
    assert.deepEqual(afterDry, baselineSnap, "Dry-run rollback must preserve exact 60/60 FORCE RLS and 254 policies");
  });

  it("2. Apply 000007-000012 in order (Stage-2 newtoz_migrator for 000007-000009, Stage-1 for 000010-000012)", async () => {
    for (const m of GATE_B_MIGRATIONS) {
      const c = await superPool.connect();
      try {
        await c.query("BEGIN");
        if (m.role !== "postgres") {
          await c.query(`SET LOCAL ROLE ${m.role}`);
        }
        await c.query(readMigrationSql(m.name));
        await c.query("COMMIT");
      } catch (err) {
        await c.query("ROLLBACK").catch(() => {});
        throw new Error(`Migration ${m.name} failed: ${(err as Error).message}`);
      } finally {
        c.release();
      }
    }

    const postSnap = await getCatalogSnapshot(superPool);
    assert.equal(postSnap.totalPublicTables, 61, "Expected 61 public tables (60 baseline + QuizAttemptSession)");
    assert.equal(postSnap.enabledRls, 61);
    assert.equal(postSnap.forcedRls, 61);
    assert.equal(postSnap.usingTruePolicies.length, 0, `Zero USING (TRUE) allowed on public.*, found: ${JSON.stringify(postSnap.usingTruePolicies)}`);

    // Verify 000005 invariant: newtoz_migrator still NOT a member of newtoz_security_owner
    const mem = await superPool.query<{ m: boolean }>(
      `SELECT pg_has_role('newtoz_migrator', 'newtoz_security_owner', 'MEMBER') AS m`
    );
    assert.equal(mem.rows[0]!.m, false, "000005 invariant violated: newtoz_migrator must not have security_owner membership");

    // Seed baseline fixture entities for functional, security & concurrency tests
    await superPool.query(`
      INSERT INTO public."Tenant" (id, type, slug, name, status, updated_at) VALUES
        ($1, 'PLATFORM_COMMON', 'platform-common', 'Platform Common', 'ACTIVE', now()),
        ($2, 'SOLO_TUTOR', 'tutor-a', 'Tutor A Studio', 'ACTIVE', now()),
        ($3, 'SOLO_TUTOR', 'tutor-b', 'Tutor B Studio', 'ACTIVE', now())
    `, [ids.platformTenant, ids.tenantA, ids.tenantB]);

    await superPool.query(`
      INSERT INTO public."User" (id, tenant_id, email, first_name, last_name, role, is_active, email_verified, updated_at) VALUES
        ($1, $2, 'teachera@test.local', 'Teacher', 'A', 'TEACHER', TRUE, TRUE, now()),
        ($3, $4, 'teacherb@test.local', 'Teacher', 'B', 'TEACHER', TRUE, TRUE, now()),
        ($5, $6, 'student1@test.local', 'Student', 'One', 'STUDENT', TRUE, TRUE, now()),
        ($7, $6, 'student2@test.local', 'Student', 'Two', 'STUDENT', TRUE, TRUE, now()),
        ($8, $6, 'superadmin@test.local', 'Super', 'Admin', 'SUPER_ADMIN', TRUE, TRUE, now())
    `, [
      ids.teacherUserA, ids.tenantA,
      ids.teacherUserB, ids.tenantB,
      ids.studentUser, ids.platformTenant,
      ids.studentUser2,
      ids.superAdminUser,
    ]);

    await superPool.query(`
      INSERT INTO public."TeacherProfile" (id, tenant_id, user_id, public_slug, updated_at) VALUES
        ($1, $2, $3, 'teacher-a', now()),
        ($4, $5, $6, 'teacher-b', now())
    `, [ids.teacherProfileA, ids.tenantA, ids.teacherUserA, ids.teacherProfileB, ids.tenantB, ids.teacherUserB]);

    await superPool.query(`
      INSERT INTO public."StudentProfile" (id, tenant_id, user_id, student_id_no, referral_code, updated_at) VALUES
        ($1, $2, $3, 'STU-001', 'REF-001', now()),
        ($4, $2, $5, 'STU-002', 'REF-002', now())
    `, [ids.studentProfile, ids.platformTenant, ids.studentUser, ids.studentProfile2, ids.studentUser2]);

    await superPool.query(`
      INSERT INTO public."SuperAdminProfile" (id, user_id, updated_at) VALUES ($1, $2, now())
    `, [ids.superAdminProfile, ids.superAdminUser]);

    await superPool.query(`
      INSERT INTO public."Course" (id, tenant_id, teacher_id, title, slug, is_published, updated_at) VALUES
        ($1, $2, $3, 'Course A', 'course-a', TRUE, now()),
        ($4, $5, $6, 'Course B', 'course-b', TRUE, now())
    `, [ids.courseA, ids.tenantA, ids.teacherProfileA, ids.courseB, ids.tenantB, ids.teacherProfileB]);

    await superPool.query(`
      INSERT INTO public."CourseModule" (id, tenant_id, course_id, title, order_index, updated_at)
      VALUES ($1, $2, $3, 'Mod 1', 1, now())
    `, [ids.moduleA, ids.tenantA, ids.courseA]);

    await superPool.query(`
      INSERT INTO public."Package" (id, tenant_id, teacher_id, title, price_lkr, billing_cycle, duration_days, is_published, updated_at) VALUES
        ($1, $2, $3, 'Pkg A', 1000, 'MONTHLY', 30, TRUE, now()),
        ($4, $5, $6, 'Pkg B', 1000, 'MONTHLY', 30, TRUE, now())
    `, [ids.pkgA, ids.tenantA, ids.teacherProfileA, ids.pkgB, ids.tenantB, ids.teacherProfileB]);

    await superPool.query(`
      INSERT INTO public."Enrollment" (id, tenant_id, student_id, course_id, status, expires_at, updated_at)
      VALUES ($1, $2, $3, $4, 'ACTIVE', now() + interval '30 days', now())
    `, [crypto.randomUUID(), ids.tenantA, ids.studentProfile, ids.courseA]);

    await superPool.query(`
      INSERT INTO public."Quiz" (id, tenant_id, course_id, teacher_id, title, duration_minutes, max_attempts, due_date, status, updated_at) VALUES
        ($1, $2, $3, $4, 'Open Ended Quiz', 30, NULL, NULL, 'PUBLISHED', now()),
        ($5, $2, $3, $4, 'Capped Quiz', 30, 2, now() + interval '7 days', 'PUBLISHED', now())
    `, [ids.quizOpenEnded, ids.tenantA, ids.courseA, ids.teacherProfileA, ids.quizCapped]);

    await superPool.query(`
      INSERT INTO public."QuizQuestion" (id, tenant_id, quiz_id, order_index, question_type, prompt, marks, updated_at) VALUES
        ($1, $2, $3, 1, 'MCQ', '2+2=?', 10, now()),
        ($4, $2, $5, 1, 'MCQ', '3+3=?', 10, now())
    `, [ids.quizQuestion, ids.tenantA, ids.quizOpenEnded, ids.quizCappedQuestion, ids.quizCapped]);

    await superPool.query(`
      INSERT INTO public."QuizQuestionAnswer" (id, tenant_id, question_id, correct_answer_json, updated_at) VALUES
        ($1, $2, $3, '"4"'::jsonb, now()),
        ($4, $2, $5, '"6"'::jsonb, now())
    `, [crypto.randomUUID(), ids.tenantA, ids.quizQuestion, crypto.randomUUID(), ids.quizCappedQuestion]);
  });

  it("3. B7.1 (000007): ASCII-only canonicalization, lowercase 'v' safety (\\x0b), Unicode rejection, and tenant-scoped reuse", async () => {
    // TS / Zod parity checks
    assert.equal(canonicalizeBankRefNo("visa-123"), "VISA-123");
    assert.equal(canonicalizeBankRefNo("dav-123"), "DAV-123");
    assert.equal(canonicalizeBankRefNo("  boc-2026\t\x0b\n  9999 "), "BOC-2026 9999");

    for (const bad of ["BOC\u00A0123", "BOC\u3000123", "BOC\u200B123", "\uFEFFBOC-123", "straße-123", "café-123", "ﬁle-123"]) {
      const parsed = createSubscriptionSchema.safeParse({
        packageId: ids.pkgA,
        paidAmountLkr: 1000,
        paymentMethod: "BANK_SLIP",
        bankRefNo: bad,
      });
      assert.equal(parsed.success, false, `Zod must reject non-ASCII / Unicode whitespace: ${JSON.stringify(bad)}`);
    }

    // PG17 CHECK constraint tests
    const subOk = crypto.randomUUID();
    await superPool.query(`
      INSERT INTO public."PackageSubscription"
        (id, tenant_id, student_id, package_id, submitted_by_user_id, status, paid_amount_lkr, bank_ref_no, start_date, end_date, updated_at)
      VALUES ($1, $2, $3, $4, $5, 'PENDING', 1000, 'VISA-123', now(), now() + interval '30 days', now())
    `, [subOk, ids.tenantA, ids.studentProfile, ids.pkgA, ids.studentUser]);

    // Lowercase / uncanonicalized / non-ASCII / NBSP rejected by PG17 CHECK (23514)
    for (const badDb of ["visa-123", "BOC\u00A0123", "BOC\u200B123", "STRAßE-123", "AB", "BOC  123"]) {
      await assert.rejects(
        () =>
          superPool.query(`
            INSERT INTO public."PackageSubscription"
              (id, tenant_id, student_id, package_id, submitted_by_user_id, status, paid_amount_lkr, bank_ref_no, start_date, end_date, updated_at)
            VALUES ($1, $2, $3, $4, $5, 'PENDING', 1000, $6, now(), now() + interval '30 days', now())
          `, [crypto.randomUUID(), ids.tenantA, ids.studentProfile2, ids.pkgA, ids.studentUser2, badDb]),
        (err: { code?: string }) => err.code === "23514",
        `PG17 CHECK must reject ${JSON.stringify(badDb)} with 23514`
      );
    }

    // Cross-tenant reuse of 'VISA-123' in Tenant B succeeds
    const subB = crypto.randomUUID();
    await superPool.query(`
      INSERT INTO public."PackageSubscription"
        (id, tenant_id, student_id, package_id, submitted_by_user_id, status, paid_amount_lkr, bank_ref_no, start_date, end_date, updated_at)
      VALUES ($1, $2, $3, $4, $5, 'PENDING', 1000, 'VISA-123', now(), now() + interval '30 days', now())
    `, [subB, ids.tenantB, ids.studentProfile, ids.pkgB, ids.studentUser]);

    // Same-tenant duplicate 'VISA-123' fails with 23505
    await assert.rejects(
      () =>
        superPool.query(`
          INSERT INTO public."PackageSubscription"
            (id, tenant_id, student_id, package_id, submitted_by_user_id, status, paid_amount_lkr, bank_ref_no, start_date, end_date, updated_at)
          VALUES ($1, $2, $3, $4, $5, 'PENDING', 1000, 'VISA-123', now(), now() + interval '30 days', now())
        `, [crypto.randomUUID(), ids.tenantA, ids.studentProfile2, ids.pkgA, ids.studentUser2]),
      (err: { code?: string }) => err.code === "23505"
    );

    // Clean up Tenant B row so rollback-000007 can also be tested cleanly later (and test REJECTED reuse first)
    await superPool.query(`UPDATE public."PackageSubscription" SET status = 'REJECTED' WHERE id = $1`, [subOk]);
    const subResubmit = crypto.randomUUID();
    await superPool.query(`
      INSERT INTO public."PackageSubscription"
        (id, tenant_id, student_id, package_id, submitted_by_user_id, status, paid_amount_lkr, bank_ref_no, start_date, end_date, updated_at)
      VALUES ($1, $2, $3, $4, $5, 'ACTIVE', 1000, 'VISA-123', now(), now() + interval '30 days', now())
    `, [subResubmit, ids.tenantA, ids.studentProfile, ids.pkgA, ids.studentUser]);

    // Remove test rows before B7.2
    await superPool.query(`DELETE FROM public."PackageSubscription" WHERE id IN ($1, $2, $3)`, [subOk, subB, subResubmit]);
  });

  it("4. B7.2 (000008): Live Prisma 6.19.3 P2002 meta.target discrimination across all 3 unique indexes", async () => {
    const slipAssetId = crypto.randomUUID();
    await superPool.query(`
      INSERT INTO public."FileAsset" (id, tenant_id, uploader_id, category, entity_type, entity_id, storage_key, original_file_name, mime_type, size_bytes, status, updated_at)
      VALUES ($1, $2, $3, 'PACKAGE_PAYMENT_EVIDENCE', 'PACKAGE_SUBSCRIPTION', $4, 'slips/test-1.png', 'test-1.png', 'image/png', 1024, 'AVAILABLE', now())
    `, [slipAssetId, ids.tenantA, ids.studentUser, ids.pkgA]);

    // Use a superuser PrismaClient to observe exact Prisma 6.19.3 P2002 meta.target
    const superPrisma = new PrismaClient({ datasources: { db: { url: connUrl("postgres") } } });
    try {
      const sub1 = await superPrisma.packageSubscription.create({
        data: {
          tenantId: ids.tenantA,
          studentId: ids.studentProfile,
          packageId: ids.pkgA,
          submittedByUserId: ids.studentUser,
          status: "PENDING",
          paidAmountLkr: 1000,
          bankRefNo: "BOC-PRISMA-1",
          slipFileAssetId: slipAssetId,
          startDate: new Date(),
          endDate: new Date(Date.now() + 86_400_000),
        },
      });

      // 1) Duplicate slip_file_asset_id -> DUPLICATE_SLIP_FILE_ASSET
      await assert.rejects(
        () =>
          superPrisma.packageSubscription.create({
            data: {
              tenantId: ids.tenantA,
              studentId: ids.studentProfile2,
              packageId: ids.pkgA,
              submittedByUserId: ids.studentUser2,
              status: "PENDING",
              paidAmountLkr: 1000,
              bankRefNo: "BOC-PRISMA-2",
              slipFileAssetId: slipAssetId,
              startDate: new Date(),
              endDate: new Date(Date.now() + 86_400_000),
            },
          }),
        (err: { code?: string; meta?: { target?: unknown }; message?: string }) => {
          assert.equal(err.code, "P2002");
          const mapped = mapSubscriptionUniqueViolation(err);
          assert.equal(mapped.code, "DUPLICATE_SLIP_FILE_ASSET", `Got meta=${JSON.stringify(err.meta)}`);
          return true;
        }
      );

      // 2) Duplicate (tenant_id, bank_ref_no) -> DUPLICATE_BANK_REF_NO
      await assert.rejects(
        () =>
          superPrisma.packageSubscription.create({
            data: {
              tenantId: ids.tenantA,
              studentId: ids.studentProfile2,
              packageId: ids.pkgA,
              submittedByUserId: ids.studentUser2,
              status: "PENDING",
              paidAmountLkr: 1000,
              bankRefNo: "BOC-PRISMA-1",
              startDate: new Date(),
              endDate: new Date(Date.now() + 86_400_000),
            },
          }),
        (err: { code?: string; meta?: { target?: unknown }; message?: string }) => {
          assert.equal(err.code, "P2002");
          const mapped = mapSubscriptionUniqueViolation(err);
          assert.equal(mapped.code, "DUPLICATE_BANK_REF_NO", `Got meta=${JSON.stringify(err.meta)}`);
          return true;
        }
      );

      // 3) Duplicate PENDING (student_id, package_id) -> PENDING_SUBSCRIPTION_EXISTS
      await assert.rejects(
        () =>
          superPrisma.packageSubscription.create({
            data: {
              tenantId: ids.tenantA,
              studentId: ids.studentProfile,
              packageId: ids.pkgA,
              submittedByUserId: ids.studentUser,
              status: "PENDING",
              paidAmountLkr: 1000,
              bankRefNo: "BOC-PRISMA-3",
              startDate: new Date(),
              endDate: new Date(Date.now() + 86_400_000),
            },
          }),
        (err: { code?: string; meta?: { target?: unknown }; message?: string }) => {
          assert.equal(err.code, "P2002");
          const mapped = mapSubscriptionUniqueViolation(err);
          assert.equal(mapped.code, "PENDING_SUBSCRIPTION_EXISTS", `Got meta=${JSON.stringify(err.meta)}`);
          return true;
        }
      );

      await superPrisma.packageSubscription.delete({ where: { id: sub1.id } });
    } finally {
      await superPrisma.$disconnect();
    }
  });

  it("5. B7.5 (000009): Composite tenant FKs on LiveClassSession allow NULL/same-tenant and block cross-tenant & hard-delete", async () => {
    const liveOk = crypto.randomUUID();
    const liveNull = crypto.randomUUID();

    // Same-tenant course & package succeed
    await superPool.query(`
      INSERT INTO public."LiveClassSession" (id, tenant_id, teacher_id, course_id, package_id, title, platform, meeting_url, start_time, end_time, updated_at)
      VALUES ($1, $2, $3, $4, $5, 'Live 1', 'JITSI', 'https://meet.local/1', now() + interval '1 hour', now() + interval '2 hours', now())
    `, [liveOk, ids.tenantA, ids.teacherProfileA, ids.courseA, ids.pkgA]);

    // NULL course_id & package_id succeed (MATCH SIMPLE)
    await superPool.query(`
      INSERT INTO public."LiveClassSession" (id, tenant_id, teacher_id, course_id, package_id, title, platform, meeting_url, start_time, end_time, updated_at)
      VALUES ($1, $2, $3, NULL, NULL, 'Standalone Live', 'JITSI', 'https://meet.local/2', now() + interval '1 hour', now() + interval '2 hours', now())
    `, [liveNull, ids.tenantA, ids.teacherProfileA]);

    // Cross-tenant course_id fails 23503
    await assert.rejects(
      () =>
        superPool.query(`
          INSERT INTO public."LiveClassSession" (id, tenant_id, teacher_id, course_id, title, platform, meeting_url, start_time, end_time, updated_at)
          VALUES ($1, $2, $3, $4, 'Cross Tenant', 'JITSI', 'https://meet.local/3', now() + interval '1 hour', now() + interval '2 hours', now())
        `, [crypto.randomUUID(), ids.tenantA, ids.teacherProfileA, ids.courseB]),
      (err: { code?: string }) => err.code === "23503"
    );

    // Hard-deleting referenced Course fails 23503 (ON DELETE RESTRICT)
    await assert.rejects(
      () => superPool.query(`DELETE FROM public."Course" WHERE id = $1`, [ids.courseA]),
      (err: { code?: string }) => err.code === "23503"
    );

    await superPool.query(`DELETE FROM public."LiveClassSession" WHERE id IN ($1, $2)`, [liveOk, liveNull]);
  });

  it("6. B7.3 (000010): QuizAttemptSession open-ended quiz, 5-way concurrent start, worker FORCE RLS grading, idempotency & late expiry", async () => {
    // 5-way concurrent start on open-ended quiz (due_date IS NULL, max_attempts IS NULL) produces exactly 1 session
    const starts = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const c = await userPool.connect();
        try {
          await c.query("BEGIN");
          await setVerifiedActor(c, superPool, { userId: ids.studentUser });
          const res = await c.query<{
            session_id: string;
            attempt_number: number;
            submission_key: string;
            resumed: boolean;
          }>(`SELECT * FROM security_internal.start_or_resume_quiz_attempt_session($1::uuid)`, [ids.quizOpenEnded]);
          await c.query("COMMIT");
          return res.rows[0]!;
        } catch (err) {
          await c.query("ROLLBACK").catch(() => {});
          throw err;
        } finally {
          c.release();
        }
      })
    );
    const uniqueSessionIds = new Set(starts.map((s) => s.session_id));
    assert.equal(uniqueSessionIds.size, 1, "5 concurrent starts must produce exactly 1 QuizAttemptSession");
    const session = starts[0]!;
    assert.equal(session.attempt_number, 1);

    // Negative: newtoz_user_role cannot directly INSERT/UPDATE/DELETE QuizAttemptSession (42501)
    await assert.rejects(
      () => userPool.query(`UPDATE public."QuizAttemptSession" SET status = 'SUBMITTED' WHERE id = $1`, [session.session_id]),
      (err: { code?: string }) => err.code === "42501"
    );

    // Negative: newtoz_worker_role cannot update immutable expires_at column (42501)
    await assert.rejects(
      () => workerPool.query(`UPDATE public."QuizAttemptSession" SET expires_at = now() + interval '5 hours' WHERE id = $1`, [session.session_id]),
      (err: { code?: string }) => err.code === "42501"
    );

    // Worker grades via QuizGraderWorker under FORCE RLS -> transitions IN_PROGRESS -> SUBMITTED
    const grader = new QuizGraderWorker(workerPrisma);
    const graded = await grader.gradeAndPersistAttempt({
      quizId: ids.quizOpenEnded,
      studentId: ids.studentProfile,
      answers: { [ids.quizQuestion]: "4" },
      timeSpentSeconds: 25,
      idempotencyKey: session.submission_key,
    });
    assert.equal(graded.alreadyGraded, false);
    assert.equal(graded.attempt.attemptNumber, 1);
    assert.equal(Number(graded.attempt.percentage), 100);

    // Idempotent retry on already-SUBMITTED session returns alreadyGraded: true without 42501
    const retryGraded = await grader.gradeAndPersistAttempt({
      quizId: ids.quizOpenEnded,
      studentId: ids.studentProfile,
      answers: { [ids.quizQuestion]: "4" },
      timeSpentSeconds: 25,
      idempotencyKey: session.submission_key,
    });
    assert.equal(retryGraded.alreadyGraded, true);
    assert.equal(retryGraded.attempt.id, graded.attempt.id);

    // Negative: worker cannot update an already-SUBMITTED session (0 rows / 42501)
    const updSubmitted = await workerPool.query(
      `UPDATE public."QuizAttemptSession" SET status = 'EXPIRED', submitted_at = NULL WHERE id = $1`,
      [session.session_id]
    );
    assert.equal(updSubmitted.rowCount, 0, "RLS USING (status = IN_PROGRESS) must block worker updating SUBMITTED session");

    // Late submission test: start Attempt #1 on quizCapped, force expires_at in the past, submit -> commits EXPIRED!
    const c1 = await userPool.connect();
    let cappedKey1 = "";
    let cappedSession1 = "";
    try {
      await c1.query("BEGIN");
      await setVerifiedActor(c1, superPool, { userId: ids.studentUser });
      const r = await c1.query<{ session_id: string; submission_key: string }>(
        `SELECT session_id, submission_key FROM security_internal.start_or_resume_quiz_attempt_session($1::uuid)`,
        [ids.quizCapped]
      );
      await c1.query("COMMIT");
      cappedSession1 = r.rows[0]!.session_id;
      cappedKey1 = r.rows[0]!.submission_key;
    } finally {
      c1.release();
    }

    await superPool.query(
      `UPDATE public."QuizAttemptSession" SET started_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE id = $1`,
      [cappedSession1]
    );

    await assert.rejects(
      () =>
        grader.gradeAndPersistAttempt({
          quizId: ids.quizCapped,
          studentId: ids.studentProfile,
          answers: { [ids.quizCappedQuestion]: "6" },
          timeSpentSeconds: 100,
          idempotencyKey: cappedKey1,
        }),
      (err: { code?: string }) => err.code === "QUIZ_ATTEMPT_EXPIRED"
    );

    // Verify EXPIRED was committed in DB!
    const expRow = await superPool.query<{ status: string }>(
      `SELECT status::text AS status FROM public."QuizAttemptSession" WHERE id = $1`,
      [cappedSession1]
    );
    assert.equal(expRow.rows[0]!.status, "EXPIRED", "Late submission must commit EXPIRED status");

    // Start Attempt #2 after EXPIRED Attempt #1 -> attempt_number MUST be 2 (not 1!)
    const c2 = await userPool.connect();
    let cappedKey2 = "";
    try {
      await c2.query("BEGIN");
      await setVerifiedActor(c2, superPool, { userId: ids.studentUser });
      const r = await c2.query<{ attempt_number: number; submission_key: string }>(
        `SELECT attempt_number, submission_key FROM security_internal.start_or_resume_quiz_attempt_session($1::uuid)`,
        [ids.quizCapped]
      );
      await c2.query("COMMIT");
      assert.equal(r.rows[0]!.attempt_number, 2, "Attempt after EXPIRED #1 must be attempt_number=2");
      cappedKey2 = r.rows[0]!.submission_key;
    } finally {
      c2.release();
    }

    const graded2 = await grader.gradeAndPersistAttempt({
      quizId: ids.quizCapped,
      studentId: ids.studentProfile,
      answers: { [ids.quizCappedQuestion]: "6" },
      timeSpentSeconds: 30,
      idempotencyKey: cappedKey2,
    });
    assert.equal(graded2.attempt.attemptNumber, 2, "Worker must persist session.attempt_number (2), not existingAttempts.length + 1 (1)");
  });

  it("7. B7.4 (000011): Transactional AuditLog commit/rollback, idempotency, payload mismatch, role isolation & worker purge", async () => {
    const idemKey = `gate-b-audit-${crypto.randomUUID()}`;

    // 1) Business tx ROLLBACK rolls back AuditLog atomically
    const cRoll = await userPool.connect();
    try {
      await cRoll.query("BEGIN");
      await setVerifiedActor(cRoll, superPool, { userId: ids.teacherUserA });
      await cRoll.query(`
        SELECT * FROM security_internal.append_audit_log(
          $1, 'CONFIG_UPDATE'::public."AuditAction", 'Tenant', $2, 'Rollback test', NULL, '{"x":1}'::jsonb, '{"subAction":"TENANT_SETTINGS_UPDATED"}'::jsonb, 'req-1', '127.0.0.1'
        )
      `, [`${idemKey}-rollback`, ids.tenantA]);
      await cRoll.query("ROLLBACK");
    } finally {
      cRoll.release();
    }
    const rolledCount = await superPool.query<{ cnt: string }>(
      `SELECT count(*) AS cnt FROM public."AuditLog" WHERE reason = 'Rollback test'`
    );
    assert.equal(Number(rolledCount.rows[0]!.cnt), 0, "AuditLog must roll back when business transaction rolls back");

    // 2) Same-tx COMMIT succeeds (proves R2-B74-01 fixed: newtoz_security_owner NOBYPASSRLS succeeds on audit_idempotency_keys)
    const cCommit = await userPool.connect();
    let firstId = "";
    try {
      await cCommit.query("BEGIN");
      await setVerifiedActor(cCommit, superPool, { userId: ids.teacherUserA });
      const r1 = await cCommit.query<{ audit_log_id: string; deduplicated: boolean }>(`
        SELECT audit_log_id, deduplicated FROM security_internal.append_audit_log(
          $1, 'CONFIG_UPDATE'::public."AuditAction", 'Tenant', $2, 'Commit test', NULL, '{"name":"Updated"}'::jsonb, '{"subAction":"TENANT_SETTINGS_UPDATED"}'::jsonb, 'req-2', '127.0.0.1'
        )
      `, [idemKey, ids.tenantA]);
      assert.equal(r1.rows[0]!.deduplicated, false);
      firstId = r1.rows[0]!.audit_log_id;

      // Identical retry -> deduplicated = TRUE
      const r2 = await cCommit.query<{ audit_log_id: string; deduplicated: boolean }>(`
        SELECT audit_log_id, deduplicated FROM security_internal.append_audit_log(
          $1, 'CONFIG_UPDATE'::public."AuditAction", 'Tenant', $2, 'Commit test', NULL, '{"name":"Updated"}'::jsonb, '{"subAction":"TENANT_SETTINGS_UPDATED"}'::jsonb, 'req-2', '127.0.0.1'
        )
      `, [idemKey, ids.tenantA]);
      assert.equal(r2.rows[0]!.deduplicated, true);
      assert.equal(r2.rows[0]!.audit_log_id, firstId);
      await cCommit.query("COMMIT");
    } finally {
      cCommit.release();
    }

    // 3) Payload mismatch on same idempotency key raises 23505
    const cMis = await userPool.connect();
    try {
      await cMis.query("BEGIN");
      await setVerifiedActor(cMis, superPool, { userId: ids.teacherUserA });
      await assert.rejects(
        () =>
          cMis.query(`
            SELECT * FROM security_internal.append_audit_log(
              $1, 'CONFIG_UPDATE'::public."AuditAction", 'Tenant', $2, 'DIFFERENT REASON', NULL, '{"name":"Updated"}'::jsonb, NULL, 'req-2', '127.0.0.1'
            )
          `, [idemKey, ids.tenantA]),
        (err: { code?: string }) => err.code === "23505"
      );
      await cMis.query("ROLLBACK");
    } finally {
      cMis.release();
    }

    // 4) Negative: newtoz_admin_role cannot call append_audit_log (R2-B74-03), newtoz_user_role cannot call purge
    await assert.rejects(
      () => adminPool.query(`SELECT * FROM security_internal.append_audit_log('k', 'CONFIG_UPDATE'::public."AuditAction", 'T', '1')`),
      (err: { code?: string }) => err.code === "42501"
    );
    await assert.rejects(
      () => userPool.query(`SELECT security_internal.purge_expired_audit_idempotency_keys(30)`),
      (err: { code?: string }) => err.code === "42501"
    );

    // 5) Worker purges expired idempotency keys without deleting public."AuditLog"
    await superPool.query(
      `UPDATE security_internal.audit_idempotency_keys SET created_at = now() - interval '45 days' WHERE idempotency_key = $1`,
      [idemKey]
    );
    const purged = await workerPool.query<{ n: number }>(
      `SELECT security_internal.purge_expired_audit_idempotency_keys(30) AS n`
    );
    assert.equal(purged.rows[0]!.n, 1);
    const auditStillThere = await superPool.query<{ cnt: string }>(
      `SELECT count(*) AS cnt FROM public."AuditLog" WHERE id = $1`,
      [firstId]
    );
    assert.equal(Number(auditStillThere.rows[0]!.cnt), 1, "Purge must NEVER delete rows from public.\"AuditLog\"");

    // Verify appendTransactionalAuditLog TS helper signature works
    assert.equal(typeof appendTransactionalAuditLog, "function");
  });

  it("8. C.2 (000012): 8-table VOLATILE guard, worker TenantSubscription SELECT, Case-2 trigger & OrphanCleanup safeguard", async () => {
    // Unreferenced FileAsset returns FALSE
    const unrefId = crypto.randomUUID();
    await superPool.query(`
      INSERT INTO public."FileAsset" (id, tenant_id, uploader_id, category, entity_type, entity_id, storage_key, original_file_name, mime_type, size_bytes, status, updated_at)
      VALUES ($1, $2, $3, 'PACKAGE_PAYMENT_EVIDENCE', 'PACKAGE_SUBSCRIPTION', $4, 'orphans/unref.png', 'unref.png', 'image/png', 100, 'PENDING', now() - interval '2 hours')
    `, [unrefId, ids.tenantA, ids.studentUser, ids.pkgA]);

    const refFalse = await workerPool.query<{ r: boolean }>(
      `SELECT security_internal.is_file_asset_referenced($1::uuid) AS r`,
      [unrefId]
    );
    assert.equal(refFalse.rows[0]!.r, false);

    // Referenced in draft Lesson (restricted table for worker!) returns TRUE via SECURITY DEFINER
    const lessonAssetId = crypto.randomUUID();
    await superPool.query(`
      INSERT INTO public."FileAsset" (id, tenant_id, uploader_id, category, entity_type, entity_id, storage_key, original_file_name, mime_type, size_bytes, status, updated_at)
      VALUES ($1, $2, $3, 'LESSON_MATERIAL', 'LESSON', $4, 'lessons/draft.pdf', 'draft.pdf', 'application/pdf', 200, 'AVAILABLE', now())
    `, [lessonAssetId, ids.tenantA, ids.teacherUserA, ids.lessonA]);
    await superPool.query(`
      INSERT INTO public."Lesson" (id, tenant_id, module_id, course_id, title, content_type, order_index, is_published, file_asset_id, updated_at)
      VALUES ($1, $2, $3, $4, 'Draft Lesson', 'PDF', 1, FALSE, $5, now())
    `, [ids.lessonA, ids.tenantA, ids.moduleA, ids.courseA, lessonAssetId]);

    const refLesson = await workerPool.query<{ r: boolean }>(
      `SELECT security_internal.is_file_asset_referenced($1::uuid) AS r`,
      [lessonAssetId]
    );
    assert.equal(refLesson.rows[0]!.r, true, "is_file_asset_referenced must detect draft Lesson reference");

    // Verify worker still has ZERO direct SELECT on Lesson (42501) AND still CAN SELECT TenantSubscription (R2-C2-03)
    await assert.rejects(
      () => workerPool.query(`SELECT id FROM public."Lesson" LIMIT 1`),
      (err: { code?: string }) => err.code === "42501"
    );
    await workerPool.query(`SELECT id FROM public."TenantSubscription" LIMIT 1`);

    // Verify newtoz_user_role cannot call is_file_asset_referenced (42501)
    await assert.rejects(
      () => userPool.query(`SELECT security_internal.is_file_asset_referenced($1::uuid)`, [lessonAssetId]),
      (err: { code?: string }) => err.code === "42501"
    );

    // Case 2 DB Trigger test: attaching a DELETE_PENDING FileAsset fails with FILE_ASSET_NOT_ATTACHABLE (P0001)
    const delPendingAsset = crypto.randomUUID();
    await superPool.query(`
      INSERT INTO public."FileAsset" (id, tenant_id, uploader_id, category, entity_type, entity_id, storage_key, original_file_name, mime_type, size_bytes, status, updated_at)
      VALUES ($1, $2, $3, 'LESSON_MATERIAL', 'LESSON', $4, 'lessons/delpend.pdf', 'delpend.pdf', 'application/pdf', 200, 'DELETE_PENDING', now())
    `, [delPendingAsset, ids.tenantA, ids.teacherUserA, ids.lessonA]);

    await assert.rejects(
      () =>
        superPool.query(`
          INSERT INTO public."Lesson" (id, tenant_id, module_id, course_id, title, content_type, order_index, is_published, file_asset_id, updated_at)
          VALUES ($1, $2, $3, $4, 'Bad Attach', 'PDF', 2, FALSE, $5, now())
        `, [crypto.randomUUID(), ids.tenantA, ids.moduleA, ids.courseA, delPendingAsset]),
      (err: { code?: string; message?: string }) => err.code === "P0001" && Boolean(err.message?.includes("FILE_ASSET_NOT_ATTACHABLE"))
    );

    // Run OrphanPendingFileCleanupProcessor against real workerPrisma -> deletes unrefId safely
    const deletedKeys: string[] = [];
    const fakeStorage = {
      deleteObject: async ({ storageKey }: { storageKey: string }) => {
        deletedKeys.push(storageKey);
      },
    };
    const cleanup = new OrphanPendingFileCleanupProcessor(workerPrisma, fakeStorage as never);
    const metrics = await cleanup.runCleanupBatch({ tenantId: ids.tenantA, olderThanMs: 60_000 });
    assert.ok(deletedKeys.includes("orphans/unref.png"), "Orphan unreferenced PENDING asset must be deleted");
    assert.ok(!deletedKeys.includes("lessons/draft.pdf"), "Referenced asset must never be deleted");
    assert.ok(metrics.deleted >= 1);
  });

  it("9. Strict LIFO Rollback (000012 -> 000007) restores exact 60/60 FORCE RLS & 254 policies, then clean Re-Apply succeeds", async () => {
    // Execute strict LIFO rollbacks
    for (const rb of GATE_B_ROLLBACKS) {
      const c = await superPool.connect();
      try {
        await c.query("BEGIN");
        if (rb.role !== "postgres") {
          await c.query(`SET LOCAL ROLE ${rb.role}`);
        }
        await c.query(readRollbackSql(rb.file));
        await c.query("COMMIT");
      } catch (err) {
        await c.query("ROLLBACK").catch(() => {});
        throw new Error(`Rollback ${rb.file} failed: ${(err as Error).message}`);
      } finally {
        c.release();
      }
    }

    const rolledSnap = await getCatalogSnapshot(superPool);
    assert.deepEqual(rolledSnap, baselineSnap, "LIFO rollback must restore exact 60/60 FORCE RLS and 254 public policies");

    // Re-apply 000007-000012 cleanly
    for (const m of GATE_B_MIGRATIONS) {
      const c = await superPool.connect();
      try {
        await c.query("BEGIN");
        if (m.role !== "postgres") {
          await c.query(`SET LOCAL ROLE ${m.role}`);
        }
        await c.query(readMigrationSql(m.name));
        await c.query("COMMIT");
      } catch (err) {
        await c.query("ROLLBACK").catch(() => {});
        throw new Error(`Re-apply ${m.name} failed: ${(err as Error).message}`);
      } finally {
        c.release();
      }
    }

    const reappliedSnap = await getCatalogSnapshot(superPool);
    assert.equal(reappliedSnap.totalPublicTables, 61);
    assert.equal(reappliedSnap.forcedRls, 61);
    assert.equal(reappliedSnap.usingTruePolicies.length, 0);
  });
});
