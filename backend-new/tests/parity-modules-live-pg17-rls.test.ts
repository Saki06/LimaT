/**
 * Live Isolated PostgreSQL 17.6 E2E & RLS Verification Suite for All New Parity Modules:
 * Admin, SuperAdmin, Teacher Verification, SaaS Subscriptions, Resource Library,
 * Announcements, Chat, Notifications, Referrals, and Sports.
 *
 * Creates its OWN disposable PG17.6 cluster in os.tmpdir() on port 55440 (`newtoz_parity_live_scratch`).
 * Never touches `newtoz_phase22_test` or any existing DB.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { Client, Pool } from "pg";
import request from "supertest";
import { PrismaClient, Role } from "../generated/prisma-client";
import { loadApiConfig } from "../src/config/env";
import { createApp } from "../src/server";
import type { NonceBrokerClient } from "../src/services/nonce-broker/ipc.client";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const SCRATCH_PORT = 55440;
const SCRATCH_DB = "newtoz_parity_live_scratch";
const SCRATCH_HOST = "127.0.0.1";
const SCRATCH_DIR = path.join(os.tmpdir(), `newtoz-parity-live-${crypto.randomUUID().slice(0, 8)}`);
const PGDATA = path.join(SCRATCH_DIR, "pgdata");
const PGLOG = path.join(SCRATCH_DIR, "pg.log");

const BACKEND_ROOT = path.resolve(__dirname, "..");
const MIGRATIONS_DIR = path.join(BACKEND_ROOT, "prisma", "migrations");
const SCRIPTS_DIR = path.join(BACKEND_ROOT, "scripts");

const ALL_MIGRATIONS = [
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
];

const TEST_JWT_SECRET = "live-parity-pg17-jwt-secret-key-32-chars!!";
const TEST_ISSUER = "newtoz-lms";
const TEST_AUDIENCE = "newtoz-lms-clients";

function connUrl(user: string): string {
  return `postgresql://${user}:scratch_pass@${SCRATCH_HOST}:${SCRATCH_PORT}/${SCRATCH_DB}`;
}

function signToken(userId: string, role: Role, tenantId: string | null) {
  return jwt.sign({ sub: userId, role, tenantId, tokenVersion: 0 }, TEST_JWT_SECRET, {
    algorithm: "HS256",
    issuer: TEST_ISSUER,
    audience: TEST_AUDIENCE,
    expiresIn: "15m",
  });
}

describe("Live PG17.6 E2E & FORCE RLS Verification — All New Parity Modules", () => {
  let superPool: Pool;
  let userPrisma: PrismaClient;
  let adminPrisma: PrismaClient;
  let superAdminPrisma: PrismaClient;
  let app: ReturnType<typeof createApp>;
  let hmacKeyId = "parity-live-key";
  let hmacSecretBuf = crypto.randomBytes(32);

  const ids = {
    platformTenant: crypto.randomUUID(),
    tenantA: crypto.randomUUID(),
    teacherUser: crypto.randomUUID(),
    teacherProfile: crypto.randomUUID(),
    studentUser: crypto.randomUUID(),
    studentProfile: crypto.randomUUID(),
    adminUser: crypto.randomUUID(),
    superAdminUser: crypto.randomUUID(),
  };

  let teacherToken = "";
  let studentToken = "";
  let adminToken = "";
  let superAdminToken = "";

  before(async () => {
    fs.mkdirSync(SCRATCH_DIR, { recursive: true });
    execFileSync(
      path.join(PG_BIN, "initdb.exe"),
      ["-D", PGDATA, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--locale=C"],
      { stdio: "ignore" }
    );
    fs.appendFileSync(
      path.join(PGDATA, "postgresql.conf"),
      `\nlisten_addresses = '${SCRATCH_HOST}'\nport = ${SCRATCH_PORT}\nmax_connections = 100\n`
    );
    execFileSync(path.join(PG_BIN, "pg_ctl.exe"), ["-D", PGDATA, "-l", PGLOG, "start"], { stdio: "ignore" });

    const maint = new Client({ host: SCRATCH_HOST, port: SCRATCH_PORT, user: "postgres", database: "postgres" });
    await maint.connect();
    await maint.query(`CREATE DATABASE ${SCRATCH_DB}`);
    await maint.end();

    const allowlistRaw = fs.readFileSync(path.join(SCRIPTS_DIR, "role-allowlist.json"), "utf8");
    const allowlistSha256 = crypto.createHash("sha256").update(allowlistRaw, "utf8").digest("hex");
    for (const mig of ALL_MIGRATIONS) {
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
      args.push("-f", path.join(MIGRATIONS_DIR, mig, "migration.sql"));
      execFileSync(path.join(PG_BIN, "psql.exe"), args, { stdio: "pipe" });
    }

    superPool = new Pool({ connectionString: connUrl("postgres"), max: 6 });
    for (const role of ["newtoz_user_role", "newtoz_admin_role", "newtoz_superadmin_role", "newtoz_worker_role"]) {
      await superPool.query(`ALTER ROLE ${role} WITH PASSWORD 'scratch_pass'`);
    }

    await superPool.query(
      `INSERT INTO security_internal.context_signing_keys (key_id, secret_bytes, is_active) VALUES ($1, $2, TRUE)`,
      [hmacKeyId, hmacSecretBuf]
    );

    // Seed Tenants & Users
    await superPool.query(
      `INSERT INTO public."Tenant" (id, type, slug, name, status, updated_at) VALUES
        ($1, 'PLATFORM_COMMON', 'platform-common', 'Platform Common', 'ACTIVE', now()),
        ($2, 'SOLO_TUTOR', 'tutor-a', 'Tutor A Studio', 'ACTIVE', now())`,
      [ids.platformTenant, ids.tenantA]
    );

    await superPool.query(
      `INSERT INTO public."User" (id, tenant_id, email, first_name, last_name, role, is_active, email_verified, updated_at) VALUES
        ($1, $2, 'teacher@live.test', 'Tutor', 'One', 'TEACHER', TRUE, TRUE, now()),
        ($3, $4, 'student@live.test', 'Student', 'One', 'STUDENT', TRUE, TRUE, now()),
        ($5, $4, 'admin@live.test', 'Central', 'Admin', 'ADMIN', TRUE, TRUE, now()),
        ($6, $4, 'superadmin@live.test', 'Super', 'Admin', 'SUPER_ADMIN', TRUE, TRUE, now())`,
      [ids.teacherUser, ids.tenantA, ids.studentUser, ids.platformTenant, ids.adminUser, ids.superAdminUser]
    );

    await superPool.query(
      `INSERT INTO public."TeacherProfile" (id, tenant_id, user_id, public_slug, is_verified, updated_at)
       VALUES ($1, $2, $3, 'tutor-one-live', FALSE, now())`,
      [ids.teacherProfile, ids.tenantA, ids.teacherUser]
    );

    await superPool.query(
      `INSERT INTO public."StudentProfile" (id, tenant_id, user_id, student_id_no, referral_code, updated_at)
       VALUES ($1, $2, $3, 'STU-LIVE-1', 'REF-LIVE-1', now())`,
      [ids.studentProfile, ids.platformTenant, ids.studentUser]
    );

    userPrisma = new PrismaClient({ datasources: { db: { url: connUrl("newtoz_user_role") } } });
    adminPrisma = new PrismaClient({ datasources: { db: { url: connUrl("newtoz_admin_role") } } });
    superAdminPrisma = new PrismaClient({ datasources: { db: { url: connUrl("newtoz_superadmin_role") } } });

    const liveBrokerClient: NonceBrokerClient = {
      async bindNonce({ token, targetTxid }) {
        const decoded = jwt.verify(token, TEST_JWT_SECRET, {
          algorithms: ["HS256"],
          issuer: TEST_ISSUER,
          audience: TEST_AUDIENCE,
        }) as { sub: string };
        const userId = decoded.sub;
        const nonce = crypto.randomUUID();
        const ts = Math.floor(Date.now() / 1000);
        const expiresAt = new Date(Date.now() + 60_000).toISOString();
        await superPool.query(
          `INSERT INTO security_internal.used_context_nonces (nonce, bound_txid, user_id, key_id, ts, expires_at)
           VALUES ($1::uuid, $2::xid8, $3::uuid, $4::text, $5::bigint, $6::timestamptz)`,
          [nonce, targetTxid, userId, hmacKeyId, ts, expiresAt]
        );
        const payload = `${hmacKeyId}:${userId}:${nonce}:${ts}:${targetTxid}`;
        const hmac = crypto.createHmac("sha256", hmacSecretBuf).update(payload).digest("hex");
        return { nonce, hmac, keyId: hmacKeyId, expiresInSeconds: 60 };
      },
    };

    const config = loadApiConfig({
      NODE_ENV: "test",
      PORT: "4000",
      DATABASE_URL: connUrl("newtoz_user_role"),
      ADMIN_DATABASE_URL: connUrl("newtoz_admin_role"),
      SUPERADMIN_DATABASE_URL: connUrl("newtoz_superadmin_role"),
      NONCE_BROKER_URL: "http://127.0.0.1:4100",
      JWT_SECRET: TEST_JWT_SECRET,
      JWT_ISSUER: TEST_ISSUER,
      JWT_AUDIENCE: TEST_AUDIENCE,
      REDIS_ENABLED: "false",
      S3_ENABLED: "false",
      SMTP_ENABLED: "false",
    });

    app = createApp({
      config,
      userPrisma,
      adminPrisma,
      superAdminPrisma,
      brokerClient: liveBrokerClient,
    });

    teacherToken = signToken(ids.teacherUser, Role.TEACHER, ids.tenantA);
    studentToken = signToken(ids.studentUser, Role.STUDENT, ids.platformTenant);
    adminToken = signToken(ids.adminUser, Role.ADMIN, ids.platformTenant);
    superAdminToken = signToken(ids.superAdminUser, Role.SUPER_ADMIN, ids.platformTenant);
  });

  after(async () => {
    await userPrisma?.$disconnect().catch(() => {});
    await adminPrisma?.$disconnect().catch(() => {});
    await superAdminPrisma?.$disconnect().catch(() => {});
    await superPool?.end().catch(() => {});
    try {
      execFileSync(path.join(PG_BIN, "pg_ctl.exe"), ["-D", PGDATA, "stop", "-m", "fast"], { stdio: "ignore" });
    } catch {
      // ignore
    }
    fs.rmSync(SCRATCH_DIR, { recursive: true, force: true });
  });

  it("1. Env role validation rejects wrong DB usernames for ADMIN_DATABASE_URL & SUPERADMIN_DATABASE_URL", () => {
    assert.throws(
      () =>
        loadApiConfig({
          NODE_ENV: "test",
          DATABASE_URL: connUrl("newtoz_user_role"),
          ADMIN_DATABASE_URL: connUrl("postgres"),
          NONCE_BROKER_URL: "http://127.0.0.1:4100",
          JWT_SECRET: TEST_JWT_SECRET,
        }),
      /ADMIN_DATABASE_URL must connect exclusively as 'newtoz_admin_role'/
    );
    assert.throws(
      () =>
        loadApiConfig({
          NODE_ENV: "test",
          DATABASE_URL: connUrl("newtoz_user_role"),
          SUPERADMIN_DATABASE_URL: connUrl("newtoz_admin_role"),
          NONCE_BROKER_URL: "http://127.0.0.1:4100",
          JWT_SECRET: TEST_JWT_SECRET,
        }),
      /SUPERADMIN_DATABASE_URL must connect exclusively as 'newtoz_superadmin_role'/
    );
  });

  it("2. Admin, SuperAdmin, Teacher Verification (PAR-TCH-01) & SaaS Subscriptions (PAR-SUB-01) pass under live PG17 RLS", async () => {
    const overview = await request(app).get("/api/v1/admin/overview").set("Authorization", `Bearer ${adminToken}`);
    assert.equal(overview.status, 200, JSON.stringify(overview.body));
    assert.equal(overview.body.data.totalUsers, 4);

    // Verify teacher -> unblocks marketplace
    const verify = await request(app)
      .patch(`/api/v1/admin/teachers/${ids.teacherProfile}/verify`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isVerified: true });
    assert.equal(verify.status, 200, JSON.stringify(verify.body));
    assert.equal(verify.body.data.isVerified, true);

    // SuperAdmin tenant feature flags & profile
    const feat = await request(app)
      .patch(`/api/v1/super-admin/tenants/${ids.tenantA}/features`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ enableLiveClasses: true, maxStudents: 500 });
    assert.equal(feat.status, 200, JSON.stringify(feat.body));
    assert.equal(feat.body.data.maxStudents, 500);

    const prof = await request(app)
      .patch("/api/v1/super-admin/profile")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ title: "Platform Director" });
    assert.equal(prof.status, 200, JSON.stringify(prof.body));
    assert.equal(prof.body.data.title, "Platform Director");

    // Teacher submits SaaS subscription (newtoz_user_role + FORCE RLS), SuperAdmin approves (newtoz_superadmin_role)
    const saasSub = await request(app)
      .post("/api/v1/saas-subscriptions")
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ planCode: "SOLO_PRO", billingCycle: "MONTHLY", amountLkr: 5500, bankRefNo: "SAAS-001" });
    assert.equal(saasSub.status, 201, JSON.stringify(saasSub.body));

    const review = await request(app)
      .post(`/api/v1/saas-subscriptions/${saasSub.body.data.id}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ decision: "APPROVE", reviewNotes: "Verified slip" });
    assert.equal(review.status, 200, JSON.stringify(review.body));
    assert.equal(review.body.data.status, "ACTIVE");
  });

  it("3. Resource Library (PAR-RES-01) CRUD + Bookmark + Saved pass under live PG17 FORCE RLS", async () => {
    const created = await request(app)
      .post("/api/v1/resources")
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ title: "2026 Physics Past Paper", resourceType: "PAST_PAPER", visibility: "PUBLIC" });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const resId = created.body.data.id as string;

    const listAsStudent = await request(app)
      .get("/api/v1/resources")
      .set("Authorization", `Bearer ${studentToken}`);
    assert.equal(listAsStudent.status, 200, JSON.stringify(listAsStudent.body));
    assert.ok(listAsStudent.body.data.some((r: { id: string }) => r.id === resId));

    const bm = await request(app)
      .post(`/api/v1/resources/${resId}/bookmark`)
      .set("Authorization", `Bearer ${studentToken}`);
    assert.equal(bm.status, 201, JSON.stringify(bm.body));

    const saved = await request(app)
      .get("/api/v1/resources/saved")
      .set("Authorization", `Bearer ${studentToken}`);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.data.length, 1);

    const del = await request(app)
      .delete(`/api/v1/resources/${resId}`)
      .set("Authorization", `Bearer ${teacherToken}`);
    assert.equal(del.status, 200, JSON.stringify(del.body));
  });

  it("4. Announcements, Chat & Notifications (PAR-ANN-01, PAR-CHAT-01, PAR-NOTIF-01) pass under live PG17 FORCE RLS", async () => {
    const ann = await request(app)
      .post("/api/v1/announcements")
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ title: "Exam Schedule", content: "Mid-term starts Monday", priority: "HIGH" });
    assert.equal(ann.status, 201, JSON.stringify(ann.body));

    const pin = await request(app)
      .patch(`/api/v1/announcements/${ann.body.data.id}/pin`)
      .set("Authorization", `Bearer ${teacherToken}`);
    assert.equal(pin.status, 200, JSON.stringify(pin.body));
    assert.equal(pin.body.data.isPinned, true);

    const msg = await request(app)
      .post("/api/v1/chat/messages")
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ receiverId: ids.studentUser, content: "Welcome to class!" });
    assert.equal(msg.status, 201, JSON.stringify(msg.body));

    const convs = await request(app)
      .get("/api/v1/chat/conversations")
      .set("Authorization", `Bearer ${studentToken}`);
    assert.equal(convs.status, 200, JSON.stringify(convs.body));
    assert.equal(convs.body.data.length, 1);
    assert.equal(convs.body.data[0].unreadCount, 1);

    const readMsg = await request(app)
      .post(`/api/v1/chat/messages/${msg.body.data.id}/read`)
      .set("Authorization", `Bearer ${studentToken}`);
    assert.equal(readMsg.status, 200, JSON.stringify(readMsg.body));

    const tmpl = await request(app)
      .post("/api/v1/notifications/templates")
      .set("Authorization", `Bearer ${teacherToken}`)
      .send({ name: "welcome_email", channel: "EMAIL", subject: "Welcome", bodyTemplate: "Hello {{name}}" });
    assert.equal(tmpl.status, 201, JSON.stringify(tmpl.body));

    const inbox = await request(app)
      .get("/api/v1/notifications")
      .set("Authorization", `Bearer ${studentToken}`);
    assert.equal(inbox.status, 200, JSON.stringify(inbox.body));
  });

  it("5. Referrals (PAR-REF-01) & Sports Suite (PAR-SPORT-01) pass under live PG17 FORCE RLS", async () => {
    // Referrals
    const myRef = await request(app).get("/api/v1/referrals/me").set("Authorization", `Bearer ${studentToken}`);
    assert.equal(myRef.status, 200, JSON.stringify(myRef.body));
    assert.equal(myRef.body.data.referralCode, "REF-LIVE-1");

    const offer = await request(app)
      .post("/api/v1/referrals/admin/offers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ tenantId: ids.platformTenant, title: "10% Discount Voucher" });
    assert.equal(offer.status, 201, JSON.stringify(offer.body));

    const assign = await request(app)
      .post("/api/v1/referrals/admin/assignments")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ tenantId: ids.platformTenant, studentId: ids.studentProfile, offerId: offer.body.data.id });
    assert.equal(assign.status, 201, JSON.stringify(assign.body));

    // Sports
    const disc = await request(app)
      .post("/api/v1/sports/disciplines")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ tenantId: ids.platformTenant, name: "Cricket", category: "Team", isTeamSport: true });
    assert.equal(disc.status, 201, JSON.stringify(disc.body));

    const ev = await request(app)
      .post("/api/v1/sports/events")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        tenantId: ids.platformTenant,
        disciplineId: disc.body.data.id,
        title: "All-Island U19 Cricket",
        sportType: "Cricket",
        feeLkr: 500,
        venue: "Colombo",
        startDate: new Date(Date.now() + 86_400_000).toISOString(),
      });
    assert.equal(ev.status, 201, JSON.stringify(ev.body));

    const reg = await request(app)
      .post("/api/v1/sports/registrations")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({ eventId: ev.body.data.id });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));

    const pay = await request(app)
      .post("/api/v1/sports/payments")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({ registrationId: reg.body.data.id, amount: 500, paymentMethod: "BANK_SLIP", bankRefNo: "SPR-PAY-1" });
    assert.equal(pay.status, 201, JSON.stringify(pay.body));

    const revPay = await request(app)
      .post(`/api/v1/sports/payments/${pay.body.data.id}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "APPROVE" });
    assert.equal(revPay.status, 200, JSON.stringify(revPay.body));
    assert.equal(revPay.body.data.status, "APPROVED");

    const athlete = await request(app)
      .put("/api/v1/sports/athlete-profile/me")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({ schoolName: "Royal College", district: "Colombo", sportsInterests: ["Cricket"] });
    assert.equal(athlete.status, 200, JSON.stringify(athlete.body));

    const fix = await request(app)
      .post("/api/v1/sports/fixtures")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        tenantId: ids.platformTenant,
        sportName: "Cricket",
        homeTeam: "Colombo XI",
        awayTeam: "Kandy XI",
        competitionName: "All-Island Cup",
        startTime: new Date(Date.now() + 86_400_000).toISOString(),
        venue: "SSC",
      });
    assert.equal(fix.status, 201, JSON.stringify(fix.body));

    const live = await request(app)
      .post(`/api/v1/sports/fixtures/${fix.body.data.id}/live-updates`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ homeScore: 120, awayScore: 95, period: 1, event: "SIX!" });
    assert.equal(live.status, 201, JSON.stringify(live.body));
  });
});
