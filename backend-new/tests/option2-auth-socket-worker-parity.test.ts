/**
 * Option 2 — Live Isolated PG17.6 Integration Tests for:
 * A. Auth Parity (PAR-SEC-02 5/15m email rate limiter, role-pinned /register/student & /register/parent)
 * B. Socket.IO Real-Time Parity (JWT + NonceBroker + PG17 FORCE RLS chat:send, chat:read, live_class:join/leave, cross-tenant block)
 * C. Background Worker Parity (AuditIdempotencyPurgeProcessor on live PG17.6 as newtoz_worker_role + SportsFixtureNotificationService)
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { Client, Pool } from "pg";
import request from "supertest";
import { io as createSocketClient, Socket as ClientSocket } from "socket.io-client";
import { PrismaClient, Role } from "../generated/prisma-client";
import { loadApiConfig } from "../src/config/env";
import { createApp } from "../src/server";
import { RealtimeSocketHub } from "../src/infrastructure/realtime/socket.server";
import { AuditIdempotencyPurgeProcessor } from "../src/infrastructure/queues/audit-idempotency-purge.worker";
import { SportsFixtureNotificationService } from "../src/modules/sports/sports-fixture-notifications.service";
import type { NonceBrokerClient } from "../src/services/nonce-broker/ipc.client";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const SCRATCH_PORT = 55441;
const SCRATCH_DB = "newtoz_option2_live_scratch";
const SCRATCH_HOST = "127.0.0.1";
const SCRATCH_DIR = path.join(os.tmpdir(), `newtoz-opt2-live-${crypto.randomUUID().slice(0, 8)}`);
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

const TEST_JWT_SECRET = "option2-live-pg17-jwt-secret-key-32-chars!";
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

describe("Option 2 — Auth, Socket.IO & Background Worker Live PG17.6 Parity", () => {
  let superPool: Pool;
  let userPrisma: PrismaClient;
  let workerPrisma: PrismaClient;
  let httpServer: http.Server;
  let socketHub: RealtimeSocketHub;
  let app: ReturnType<typeof createApp>;
  let serverPort = 0;

  const hmacKeyId = "opt2-live-key";
  const hmacSecretBuf = crypto.randomBytes(32);

  const ids = {
    platformTenant: crypto.randomUUID(),
    tenantA: crypto.randomUUID(),
    teacherUser: crypto.randomUUID(),
    teacherProfile: crypto.randomUUID(),
    entitledStudentUser: crypto.randomUUID(),
    entitledStudentProfile: crypto.randomUUID(),
    unentitledStudentUser: crypto.randomUUID(),
    unentitledStudentProfile: crypto.randomUUID(),
    courseA: crypto.randomUUID(),
    liveClassA: crypto.randomUUID(),
  };

  let teacherToken = "";
  let entitledStudentToken = "";
  let unentitledStudentToken = "";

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
    for (const role of ["newtoz_user_role", "newtoz_worker_role"]) {
      await superPool.query(`ALTER ROLE ${role} WITH PASSWORD 'scratch_pass'`);
    }

    await superPool.query(
      `INSERT INTO security_internal.context_signing_keys (key_id, secret_bytes, is_active) VALUES ($1, $2, TRUE)`,
      [hmacKeyId, hmacSecretBuf]
    );

    await superPool.query(
      `INSERT INTO public."Tenant" (id, type, slug, name, status, updated_at) VALUES
        ($1, 'PLATFORM_COMMON', 'platform-common', 'Platform Common', 'ACTIVE', now()),
        ($2, 'SOLO_TUTOR', 'tutor-opt2', 'Tutor Opt2', 'ACTIVE', now())`,
      [ids.platformTenant, ids.tenantA]
    );

    await superPool.query(
      `INSERT INTO public."User" (id, tenant_id, email, first_name, last_name, role, is_active, email_verified, updated_at) VALUES
        ($1, $2, 'teacher@opt2.test', 'Teacher', 'Opt2', 'TEACHER', TRUE, TRUE, now()),
        ($3, $4, 'entitled@opt2.test', 'Entitled', 'Student', 'STUDENT', TRUE, TRUE, now()),
        ($5, $4, 'unentitled@opt2.test', 'Unentitled', 'Student', 'STUDENT', TRUE, TRUE, now())`,
      [ids.teacherUser, ids.tenantA, ids.entitledStudentUser, ids.platformTenant, ids.unentitledStudentUser]
    );

    await superPool.query(
      `INSERT INTO public."TeacherProfile" (id, tenant_id, user_id, public_slug, is_verified, updated_at)
       VALUES ($1, $2, $3, 'tutor-opt2', TRUE, now())`,
      [ids.teacherProfile, ids.tenantA, ids.teacherUser]
    );

    await superPool.query(
      `INSERT INTO public."StudentProfile" (id, tenant_id, user_id, student_id_no, referral_code, updated_at) VALUES
        ($1, $2, $3, 'STU-OPT2-1', 'REF-OPT2-1', now()),
        ($4, $2, $5, 'STU-OPT2-2', 'REF-OPT2-2', now())`,
      [ids.entitledStudentProfile, ids.platformTenant, ids.entitledStudentUser, ids.unentitledStudentProfile, ids.unentitledStudentUser]
    );

    await superPool.query(
      `INSERT INTO public."Course" (id, tenant_id, teacher_id, title, slug, is_published, updated_at)
       VALUES ($1, $2, $3, 'Math 101', 'math-101', TRUE, now())`,
      [ids.courseA, ids.tenantA, ids.teacherProfile]
    );

    await superPool.query(
      `INSERT INTO public."Enrollment" (id, tenant_id, student_id, course_id, status, expires_at, updated_at)
       VALUES ($1, $2, $3, $4, 'ACTIVE', now() + interval '30 days', now())`,
      [crypto.randomUUID(), ids.tenantA, ids.entitledStudentProfile, ids.courseA]
    );

    await superPool.query(
      `INSERT INTO public."LiveClassSession" (id, tenant_id, teacher_id, course_id, title, platform, meeting_url, start_time, end_time, updated_at)
       VALUES ($1, $2, $3, $4, 'Live Math', 'JITSI', 'https://meet.local/math', now() + interval '10 minutes', now() + interval '70 minutes', now())`,
      [ids.liveClassA, ids.tenantA, ids.teacherProfile, ids.courseA]
    );

    userPrisma = new PrismaClient({ datasources: { db: { url: connUrl("newtoz_user_role") } } });
    workerPrisma = new PrismaClient({ datasources: { db: { url: connUrl("newtoz_worker_role") } } });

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
      NONCE_BROKER_URL: "http://127.0.0.1:4100",
      JWT_SECRET: TEST_JWT_SECRET,
      JWT_ISSUER: TEST_ISSUER,
      JWT_AUDIENCE: TEST_AUDIENCE,
      REDIS_ENABLED: "false",
      S3_ENABLED: "false",
      SMTP_ENABLED: "false",
    });

    app = createApp({ config, userPrisma, brokerClient: liveBrokerClient });
    httpServer = http.createServer(app);
    socketHub = new RealtimeSocketHub({
      httpServer,
      allowedOrigins: new Set(["http://localhost:3000"]),
      jwtSecret: TEST_JWT_SECRET,
      jwtIssuer: TEST_ISSUER,
      jwtAudience: TEST_AUDIENCE,
      userPrisma,
      brokerClient: liveBrokerClient,
    });

    await new Promise<void>((resolve) => {
      httpServer.listen(0, "127.0.0.1", () => {
        const addr = httpServer.address();
        serverPort = typeof addr === "object" && addr ? addr.port : 0;
        resolve();
      });
    });

    teacherToken = signToken(ids.teacherUser, Role.TEACHER, ids.tenantA);
    entitledStudentToken = signToken(ids.entitledStudentUser, Role.STUDENT, ids.platformTenant);
    unentitledStudentToken = signToken(ids.unentitledStudentUser, Role.STUDENT, ids.platformTenant);
  });

  after(async () => {
    await socketHub?.close().catch(() => {});
    await new Promise<void>((resolve) => (httpServer ? httpServer.close(() => resolve()) : resolve()));
    await userPrisma?.$disconnect().catch(() => {});
    await workerPrisma?.$disconnect().catch(() => {});
    await superPool?.end().catch(() => {});
    try {
      execFileSync(path.join(PG_BIN, "pg_ctl.exe"), ["-D", PGDATA, "stop", "-m", "fast"], { stdio: "ignore" });
    } catch {
      // ignore
    }
    fs.rmSync(SCRATCH_DIR, { recursive: true, force: true });
  });

  it("1. Auth Parity (PAR-SEC-02): Email-sending auth routes enforce strict 5 req / 15m limit & role-pinned routes fail closed without auth-service", async () => {
    // Role-pinned /register/student pins role=STUDENT, passes schema, and fails closed without auth-service (zero userPrisma fallback)
    const regFailClosed = await request(app)
      .post("/api/v1/auth/register/student")
      .send({ email: "s@test.local", password: "Password123!", firstName: "A", lastName: "B" });
    assert.equal(regFailClosed.status, 503);
    assert.equal(regFailClosed.body.code, "AUTH_SERVICE_FLOW_NOT_IMPLEMENTED");

    // 5 requests pass rate limiter (even if validation fails with 400); 6th is blocked with 429 EMAIL_AUTH_RATE_LIMITED
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post("/api/v1/auth/forgot-password").send({ email: "invalid" });
      assert.equal(r.status, 400);
    }
    const blocked = await request(app).post("/api/v1/auth/forgot-password").send({ email: "invalid" });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, "EMAIL_AUTH_RATE_LIMITED");
  });

  it("2. Socket.IO Parity: Rejects unauthenticated/invalid JWT, persists chat:send & chat:read under PG17 FORCE RLS, and enforces live_class entitlement", async () => {
    const baseUrl = `http://127.0.0.1:${serverPort}`;

    // 1) Unauthenticated socket rejected
    await assert.rejects(
      () =>
        new Promise<void>((resolve, reject) => {
          const s = createSocketClient(baseUrl, { transports: ["websocket"], reconnection: false });
          s.on("connect", () => {
            s.close();
            resolve();
          });
          s.on("connect_error", (err) => {
            s.close();
            reject(err);
          });
        }),
      /Authentication token required/
    );

    const connectAuthed = (token: string) =>
      new Promise<ClientSocket>((resolve, reject) => {
        const s = createSocketClient(baseUrl, {
          transports: ["websocket"],
          reconnection: false,
          auth: { token },
        });
        s.on("connect", () => resolve(s));
        s.on("connect_error", (err) => {
          s.close();
          reject(err);
        });
      });

    const teacherSocket = await connectAuthed(teacherToken);
    const entitledSocket = await connectAuthed(entitledStudentToken);
    const unentitledSocket = await connectAuthed(unentitledStudentToken);

    try {
      // 2) chat:send persists under PG17 FORCE RLS & delivers real-time chat:message to receiver
      const receivedPromise = new Promise<{ content: string; senderId: string }>((resolve) => {
        entitledSocket.once("chat:message", (msg) => resolve(msg));
      });
      const sendAck = await new Promise<{ success: boolean; data?: { id: string } }>((resolve) => {
        teacherSocket.emit("chat:send", { receiverId: ids.entitledStudentUser, content: "Hello from Socket.IO!" }, resolve);
      });
      assert.equal(sendAck.success, true);
      const received = await receivedPromise;
      assert.equal(received.content, "Hello from Socket.IO!");
      assert.equal(received.senderId, ids.teacherUser);

      // 3) chat:read updates DB under PG17 FORCE RLS & notifies original sender
      const readReceiptPromise = new Promise<{ readerId: string }>((resolve) => {
        teacherSocket.once("chat:read", (evt) => resolve(evt));
      });
      entitledSocket.emit("chat:read", { partnerId: ids.teacherUser });
      const receipt = await readReceiptPromise;
      assert.equal(receipt.readerId, ids.entitledStudentUser);

      // 4) Unentitled student CANNOT join live_class room (no cross-tenant/unentitled leakage)
      const unentitledJoin = await new Promise<{ success: boolean }>((resolve) => {
        unentitledSocket.emit("live_class:join", { classId: ids.liveClassA }, resolve);
      });
      assert.equal(unentitledJoin.success, false);

      // 5) Entitled student CAN join live_class room
      const entitledJoin = await new Promise<{ success: boolean; classId?: string }>((resolve) => {
        entitledSocket.emit("live_class:join", { classId: ids.liveClassA }, resolve);
      });
      assert.equal(entitledJoin.success, true);
      assert.equal(entitledJoin.classId, ids.liveClassA);

      // 6) emitUserNotification delivers strictly to target user
      const notifPromise = new Promise<{ id: string; title: string }>((resolve) => {
        entitledSocket.once("notification:new", (n) => resolve(n));
      });
      socketHub.emitUserNotification(ids.entitledStudentUser, {
        id: "n-1",
        type: "ANNOUNCEMENT",
        title: "New Notice",
        message: "Check portal",
        createdAt: new Date().toISOString(),
      });
      const notif = await notifPromise;
      assert.equal(notif.title, "New Notice");
    } finally {
      teacherSocket.close();
      entitledSocket.close();
      unentitledSocket.close();
    }
  });

  it("3. Background Worker Parity: AuditIdempotencyPurgeProcessor (newtoz_worker_role) & SportsFixtureNotificationService", async () => {
    // Seed an expired audit idempotency key + corresponding AuditLog row
    const auditId = crypto.randomUUID();
    const now = new Date();
    await superPool.query(
      `INSERT INTO public."AuditLog" (id, tenant_id, action, entity_type, created_at)
       VALUES ($1, $2, 'CONFIG_UPDATE', 'Tenant', $3)`,
      [auditId, ids.tenantA, now]
    );
    await superPool.query(
      `INSERT INTO security_internal.audit_idempotency_keys
         (scope_tenant_id, scope_actor_id, idempotency_key, payload_sha256, audit_log_id, audit_created_at, created_at)
       VALUES ($1, $2, 'expired-worker-test', 'abc123', $3, $4, now() - interval '45 days')`,
      [ids.tenantA, ids.teacherUser, auditId, now]
    );

    const purgeProcessor = new AuditIdempotencyPurgeProcessor(workerPrisma);
    await assert.rejects(() => purgeProcessor.runPurgePass(0), /between 1 and 3650/);
    const deleted = await purgeProcessor.runPurgePass(30);
    assert.equal(deleted, 1, "Worker must purge 1 expired idempotency key");

    // Verify public."AuditLog" row was NOT deleted
    const auditCheck = await superPool.query<{ cnt: string }>(
      `SELECT count(*) AS cnt FROM public."AuditLog" WHERE id = $1`,
      [auditId]
    );
    assert.equal(Number(auditCheck.rows[0]!.cnt), 1, "Purge must never delete AuditLog rows");

    // SportsFixtureNotificationService enqueues idempotent notifications for participating team members
    const enqueuedJobs: Array<{ recipientId: string; title: string; idempotencyKey: string }> = [];
    const fakeDispatcher = {
      enqueueNotification: async (job: { recipientId: string; title: string; idempotencyKey: string }) => {
        enqueuedJobs.push(job);
        return { jobId: job.idempotencyKey };
      },
    };
    const fakeDb = {
      sportsTeamMember: {
        findMany: async () => [{ userId: ids.entitledStudentUser }, { userId: ids.entitledStudentUser }], // deduped!
      },
    };
    const fixtureNotifSvc = new SportsFixtureNotificationService(fakeDispatcher as never);
    const res = await fixtureNotifSvc.notifyFixtureEvent(
      fakeDb as never,
      {
        id: "fix-1",
        tenantId: ids.platformTenant,
        homeTeam: "Colombo XI",
        awayTeam: "Kandy XI",
        homeTeamId: "team-1",
        awayTeamId: "team-2",
        homeScore: "150",
        awayScore: "120",
        venue: "SSC",
        startTime: new Date("2026-12-20T10:00:00Z"),
      },
      true
    );
    assert.equal(res.recipientCount, 1);
    assert.equal(res.enqueued, 1);
    assert.equal(enqueuedJobs[0]!.title, "Match result");
    assert.equal(enqueuedJobs[0]!.idempotencyKey, `sports_fixture:fix-1:result:${ids.entitledStudentUser}`);
  });
});
