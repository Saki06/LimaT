import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Writable } from "node:stream";
import test, { after, before } from "node:test";
import { rateLimit } from "express-rate-limit";
import jwt from "jsonwebtoken";
import pino from "pino";
import pg from "pg";
import request from "supertest";
import { RunningAuthService, startAuthServiceServer } from "../src/auth-service";
import { loadAuthServiceConfig } from "../src/config/auth-service-env";
import { loadApiConfig } from "../src/config/env";
import { loadWorkerConfig } from "../src/config/worker-env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { OutboxTokenCipher } from "../src/infrastructure/crypto/outbox-crypto";
import { BullMQAuthChallengeDispatcher } from "../src/infrastructure/queues/auth-challenge.dispatcher";
import { ChallengeOutboxProcessor } from "../src/infrastructure/queues/challenge-outbox.worker";
import { QueueManager } from "../src/infrastructure/queues/queue.manager";
import { IORedisAdapter } from "../src/infrastructure/redis/redis.adapter";
import { createApp } from "../src/server";
import { HttpAuthServiceClient } from "../src/services/auth-service/ipc.client";
import { loadBrokerConfig } from "../src/services/nonce-broker/config";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { startNonceBrokerServer } from "../src/services/nonce-broker/server";
import {
  EmailDeliveryAdapter,
  EmailDeliveryResult,
  PasswordResetEmailPayload,
  VerificationEmailPayload,
} from "../src/utils/email.adapter";
import { REDACT_PATHS } from "../src/utils/logger";
import { startWorkerRuntime, WorkerRuntime } from "../src/worker";

const { Client } = pg;

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PG_PORT = 55432;
const DB = "newtoz_phase22_test";

const USER_DB_URL = `postgresql://newtoz_user_role@127.0.0.1:${PG_PORT}/${DB}`;
const AUTH_DB_URL = `postgresql://newtoz_auth_role@127.0.0.1:${PG_PORT}/${DB}`;
const BROKER_DB_URL = `postgresql://newtoz_broker_role@127.0.0.1:${PG_PORT}/${DB}`;
const WORKER_DB_URL = `postgresql://newtoz_worker_role@127.0.0.1:${PG_PORT}/${DB}`;

const JWT_SECRET = "wave-a-phase7-jwt-secret-32-chars-minimum-ok";
const HMAC_KEY_ID = "wave_a7_key_v1";
const HMAC_SECRET = "wave-a-phase7-hmac-secret-32-chars-minimum-ok";
const AUTH_IPC_TOKEN = "wave-a-phase7-auth-ipc-secret-32-chars-min";
const BROKER_IPC_TOKEN = "wave-a-phase7-broker-ipc-secret-32-chars-min";
const OUTBOX_KEY_HEX = crypto.randomBytes(32).toString("hex");
const RUN_TAG = crypto.randomBytes(4).toString("hex");
const AUTH_PORT = 4118;
const BROKER_PORT = 4119;
const PLATFORM_TENANT_ID = "10000000-0000-4000-8000-000000000001";

const EXPECTED_000001_000005_CHECKSUMS: Record<string, string> = {
  "000001_initial_greenfield_schema": "ced44766cb4797f0a0e36739721ed25d2f9cd9268ca93b8403098557ae79a4e1",
  "000002_indexes_triggers_rls_and_checks": "8cacbbe242ef13a93ccd8ffc64b3269e7b98e4faff5c1ce1fc04df6d63daa55a",
  "000003_fix_rls_recursion_and_entitlement_grants": "178f332fa8d573a8b0f4c161168c66000716809428a0cdb0d09cf9a34bd8899d",
  "000004_system_auth_isolation": "5454db515ac4f0434a06223b4bfb93669e7e1fcc877b68712d35af8c47216840",
  "000005_revoke_migrator_security_owner_membership": "f5dfbf6bccb9886274dfd9bba08b241396f5912adf786bf3dbae50bb890709b0",
};

function loadLocalRedisPassword(): string | undefined {
  if (process.env.REDIS_PASSWORD) return process.env.REDIS_PASSWORD;
  const dockerEnvPath = path.resolve(__dirname, "..", ".env.docker.local");
  if (!fs.existsSync(dockerEnvPath)) return undefined;
  const content = fs.readFileSync(dockerEnvPath, "utf8");
  const match = content.match(/^REDIS_PASSWORD=(.+)$/m);
  return match ? match[1].trim() : undefined;
}
const REDIS_PASSWORD = loadLocalRedisPassword();

function ensurePgRunning(): boolean {
  try {
    execFileSync(path.join(PG_BIN, "pg_isready.exe"), ["-h", "127.0.0.1", "-p", String(PG_PORT)], {
      stdio: "ignore",
    });
    return false;
  } catch {
    execFileSync(
      path.join(PG_BIN, "pg_ctl.exe"),
      ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PG_PORT} -c listen_addresses=127.0.0.1`, "start"],
      { stdio: "ignore" }
    );
    return true;
  }
}

class CapturingEmailAdapter implements EmailDeliveryAdapter {
  public readonly verifications: VerificationEmailPayload[] = [];
  public readonly resets: PasswordResetEmailPayload[] = [];
  public failNextVerification = false;

  async sendVerificationEmail(payload: VerificationEmailPayload): Promise<EmailDeliveryResult> {
    if (this.failNextVerification) {
      this.failNextVerification = false;
      throw new Error("Simulated transient SMTP outage");
    }
    this.verifications.push(payload);
    return { delivered: true, provider: "test-capture", messageId: `<a7-v-${crypto.randomUUID()}@newtoz.local>` };
  }

  async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<EmailDeliveryResult> {
    this.resets.push(payload);
    return { delivered: true, provider: "test-capture", messageId: `<a7-r-${crypto.randomUUID()}@newtoz.local>` };
  }
}

async function waitFor<T>(fn: () => T | undefined, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = fn();
    if (val !== undefined) return val;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for async worker condition`);
}

let startedPgByTest = false;
let adminClient: pg.Client | null = null;
let authServer: RunningAuthService | null = null;
let brokerRuntime: { server: http.Server; brokerPrisma: ReturnType<typeof createPrismaClient> } | null = null;
let workerRuntime: WorkerRuntime | null = null;
let apiRedis: IORedisAdapter | null = null;
let apiQueueManager: QueueManager | null = null;
let apiApp: ReturnType<typeof createApp> | null = null;
let userPrisma: ReturnType<typeof createPrismaClient> | null = null;
const emailCapture = new CapturingEmailAdapter();
const authLogLines: string[] = [];
const createdEmails: string[] = [];
const createdTenantIds: string[] = [];

before(async () => {
  startedPgByTest = ensurePgRunning();
  adminClient = new Client({ host: "127.0.0.1", port: PG_PORT, database: DB, user: "postgres" });
  await adminClient.connect();

  await adminClient.query(`
    INSERT INTO public."Tenant" (id, name, slug, type, status, plan, created_at, updated_at)
    VALUES ('${PLATFORM_TENANT_ID}', 'Newtoz Common', 'platform-common', 'PLATFORM_COMMON', 'ACTIVE', 'FREE', NOW(), NOW())
    ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE', deleted_at = NULL
  `);

  const rotator = new Client({ host: "127.0.0.1", port: PG_PORT, user: "newtoz_key_rotator", database: DB });
  await rotator.connect();
  try {
    await rotator.query(`SELECT security_internal.upsert_context_signing_key($1, convert_to($2, 'UTF8'))`, [
      HMAC_KEY_ID,
      HMAC_SECRET,
    ]);
  } finally {
    await rotator.end();
  }

  const logSink = new Writable({
    write(chunk, _enc, cb) {
      authLogLines.push(chunk.toString("utf8"));
      cb();
    },
  });
  const capturedAuthLogger = pino(
    { name: "newtoz-auth-service-a7", level: "debug", redact: { paths: REDACT_PATHS, censor: "[REDACTED]" } },
    logSink
  );

  const authCfg = loadAuthServiceConfig({
    NODE_ENV: "test",
    AUTH_SERVICE_PORT: String(AUTH_PORT),
    AUTH_SERVICE_HOST: "127.0.0.1",
    AUTH_DATABASE_URL: AUTH_DB_URL,
    JWT_SECRET,
    JWT_ISSUER: "newtoz-lms",
    JWT_AUDIENCE: "newtoz-lms-clients",
    AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
    LOG_LEVEL: "debug",
  });
  authServer = await startAuthServiceServer(authCfg, { logger: capturedAuthLogger });

  const brokerCfg = loadBrokerConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    NONCE_BROKER_PORT: String(BROKER_PORT),
    BROKER_DATABASE_URL: BROKER_DB_URL,
    CONTEXT_HMAC_KEY_ID: HMAC_KEY_ID,
    CONTEXT_HMAC_SECRET: HMAC_SECRET,
    JWT_SECRET,
    JWT_ISSUER: "newtoz-lms",
    JWT_AUDIENCE: "newtoz-lms-clients",
    NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
  });
  brokerRuntime = startNonceBrokerServer(brokerCfg) as {
    server: http.Server;
    brokerPrisma: ReturnType<typeof createPrismaClient>;
  };

  const bullPrefix = `newtoz-a7-${RUN_TAG}`;
  const redisUrl = REDIS_PASSWORD
    ? `redis://:${encodeURIComponent(REDIS_PASSWORD)}@127.0.0.1:6379/0`
    : "redis://127.0.0.1:6379/0";
  const workerCfg = loadWorkerConfig({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WORKER_DATABASE_URL: WORKER_DB_URL,
    REDIS_URL: redisUrl,
    BULLMQ_PREFIX: bullPrefix,
    OUTBOX_ENCRYPTION_KEY_HEX: OUTBOX_KEY_HEX,
    OUTBOX_ENCRYPTION_KEY_VERSION: "v1",
    SMTP_ENABLED: "false",
  });
  workerRuntime = await startWorkerRuntime({
    config: workerCfg,
    emailAdapter: emailCapture,
  });

  apiRedis = new IORedisAdapter({ url: redisUrl });
  await apiRedis.connect();
  apiQueueManager = new QueueManager({
    connection: apiRedis.getBullMQConnectionOptions(),
    prefix: bullPrefix,
  });
  apiQueueManager.initializeStandardQueues();
  const challengeDispatcher = new BullMQAuthChallengeDispatcher(apiQueueManager);

  const apiCfg = loadApiConfig({
    NODE_ENV: "test",
    PORT: "4000",
    LOG_LEVEL: "silent",
    DATABASE_URL: USER_DB_URL,
    NONCE_BROKER_URL: `http://127.0.0.1:${BROKER_PORT}`,
    NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
    AUTH_SERVICE_URL: `http://127.0.0.1:${AUTH_PORT}`,
    AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
    JWT_SECRET,
    JWT_ISSUER: "newtoz-lms",
    JWT_AUDIENCE: "newtoz-lms-clients",
  });

  userPrisma = createPrismaClient(USER_DB_URL);
  const authClient = new HttpAuthServiceClient({
    baseUrl: `http://127.0.0.1:${AUTH_PORT}`,
    timeoutMs: 3000,
    sharedAuthToken: AUTH_IPC_TOKEN,
  });
  const brokerClient = new HttpNonceBrokerClient({
    baseUrl: `http://127.0.0.1:${BROKER_PORT}`,
    timeoutMs: 3000,
    sharedAuthToken: BROKER_IPC_TOKEN,
  });

  apiApp = createApp({
    config: apiCfg,
    userPrisma,
    brokerClient,
    authServiceClient: authClient,
    authChallengeDispatcher: challengeDispatcher,
    queueManager: apiQueueManager,
    emailAdapter: emailCapture,
  });
});

after(async () => {
  if (workerRuntime) await workerRuntime.stop();
  if (apiQueueManager) await apiQueueManager.close();
  if (apiRedis) await apiRedis.disconnect();
  if (authServer) await authServer.stop();
  if (brokerRuntime) {
    await new Promise<void>((resolve) => brokerRuntime!.server.close(() => resolve()));
    await brokerRuntime.brokerPrisma.$disconnect();
  }
  await disconnectPrismaClients(userPrisma ? [userPrisma] : []);

  if (adminClient) {
    if (createdEmails.length > 0) {
      await adminClient.query(
        `DELETE FROM auth_internal.pending_registration_challenges WHERE email_lower = ANY($1::text[])`,
        [createdEmails]
      );
      await adminClient.query(
        `DELETE FROM public."EmailVerificationToken" WHERE user_id IN (SELECT id FROM public."User" WHERE lower(email) = ANY($1::text[]))`,
        [createdEmails]
      );
      await adminClient.query(
        `DELETE FROM public."RefreshToken" WHERE user_id IN (SELECT id FROM public."User" WHERE lower(email) = ANY($1::text[]))`,
        [createdEmails]
      );
      await adminClient.query(
        `DELETE FROM public."RevokedToken" WHERE user_id IN (SELECT id FROM public."User" WHERE lower(email) = ANY($1::text[]))`,
        [createdEmails]
      );
      await adminClient.query(
        `DELETE FROM public."StudentProfile" WHERE user_id IN (SELECT id FROM public."User" WHERE lower(email) = ANY($1::text[]))`,
        [createdEmails]
      );
      await adminClient.query(
        `DELETE FROM public."TeacherProfile" WHERE user_id IN (SELECT id FROM public."User" WHERE lower(email) = ANY($1::text[]))`,
        [createdEmails]
      );
      await adminClient.query(
        `DELETE FROM public."AuditLog" WHERE actor_user_id IN (SELECT id FROM public."User" WHERE lower(email) = ANY($1::text[]))`,
        [createdEmails]
      );
      // WCR-I04: Clean up anonymous auth audit rows (actor_user_id IS NULL) created during this test run
      await adminClient.query(
        `DELETE FROM public."AuditLog" WHERE actor_user_id IS NULL AND entity_type IN ('AuthSession', 'RefreshToken', 'User', 'EmailVerificationToken') AND created_at >= NOW() - INTERVAL '10 minutes'`
      );
      await adminClient.query(`DELETE FROM public."User" WHERE lower(email) = ANY($1::text[])`, [createdEmails]);
    }
    if (createdTenantIds.length > 0) {
      await adminClient.query(`DELETE FROM public."Tenant" WHERE id = ANY($1::uuid[])`, [createdTenantIds]);
    }
    await adminClient.end();
  }

  if (startedPgByTest) {
    execFileSync(path.join(PG_BIN, "pg_ctl.exe"), ["-D", PG_DATA, "-m", "fast", "stop"], { stdio: "ignore" });
  }
});

test("A7.1 — Independent Architecture & Database Security Catalog Verification (000001-000006)", async () => {
  assert.ok(adminClient);

  // 1. Target DB identity & PG 17.6
  const {
    rows: [idRow],
  } = await adminClient.query(
    "SELECT current_database() AS db, inet_server_addr()::text AS addr, inet_server_port() AS port, version() AS ver"
  );
  assert.equal(idRow.db, DB);
  assert.equal(idRow.port, PG_PORT);
  assert.match(idRow.addr, /^127\.0\.0\.1/);
  assert.match(idRow.ver, /PostgreSQL 17\.6/);

  // 2. Migrations 000001-000005 SHA-256 checksums unchanged + 000006 present
  const migrationsRoot = path.resolve(__dirname, "..", "prisma", "migrations");
  for (const [dir, expectedHash] of Object.entries(EXPECTED_000001_000005_CHECKSUMS)) {
    const actualHash = crypto
      .createHash("sha256")
      .update(fs.readFileSync(path.join(migrationsRoot, dir, "migration.sql")))
      .digest("hex");
    assert.equal(actualHash, expectedHash, `Migration checksum mismatch for ${dir}`);
  }
  assert.ok(fs.existsSync(path.join(migrationsRoot, "000006_fix_outbox_cleanup_rls_and_cascade_fk", "migration.sql")));

  // 3. 60/60 public tables ENABLE + FORCE RLS
  const {
    rows: [rlsRow],
  } = await adminClient.query(
    `SELECT COUNT(*)::int AS cnt FROM pg_catalog.pg_class c
     JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relispartition
       AND c.relrowsecurity IS TRUE AND c.relforcerowsecurity IS TRUE`
  );
  assert.equal(rlsRow.cnt, 60);

  // 4. 254 public RLS policies intact
  const {
    rows: [polRow],
  } = await adminClient.query(`SELECT COUNT(*)::int AS cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public'`);
  assert.equal(polRow.cnt, 254);

  // 5. 000005 C6-B intact (0 newtoz_security_owner -> newtoz_migrator rows)
  const {
    rows: [c6bRow],
  } = await adminClient.query(
    `SELECT COUNT(*)::int AS cnt FROM pg_catalog.pg_auth_members
     WHERE roleid = 'newtoz_security_owner'::regrole AND member = 'newtoz_migrator'::regrole`
  );
  assert.equal(c6bRow.cnt, 0);

  // 6. 000006 policy + column grant intact & ciphertext protected
  const {
    rows: [m6Pol],
  } = await adminClient.query(
    `SELECT cmd, with_check, roles::text[] AS roles FROM pg_catalog.pg_policies
     WHERE schemaname = 'auth_internal' AND tablename = 'challenge_delivery_outbox' AND policyname = 'rls_outbox_update_cleanup'`
  );
  assert.ok(m6Pol, "rls_outbox_update_cleanup must exist");
  assert.equal(m6Pol.cmd, "UPDATE");
  assert.equal(m6Pol.with_check, "false");
  assert.deepEqual(m6Pol.roles, ["newtoz_auth_reg_owner"]);

  const {
    rows: [privCheck],
  } = await adminClient.query(
    `SELECT
       pg_catalog.has_column_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'challenge_id', 'SELECT') AS can_sel_ch,
       pg_catalog.has_column_privilege('newtoz_auth_reg_owner', 'auth_internal.challenge_delivery_outbox', 'encrypted_token_ciphertext', 'SELECT') AS can_sel_cipher,
       pg_catalog.has_table_privilege('newtoz_auth_role', 'public."User"', 'SELECT') AS auth_can_user,
       pg_catalog.has_table_privilege('newtoz_auth_role', 'auth_internal.challenge_delivery_outbox', 'SELECT') AS auth_can_outbox,
       pg_catalog.has_table_privilege('newtoz_user_role', 'auth_internal.challenge_delivery_outbox', 'SELECT') AS user_can_outbox,
       pg_catalog.has_table_privilege('newtoz_worker_role', 'auth_internal.challenge_delivery_outbox', 'DELETE') AS worker_can_del_outbox`
  );
  assert.equal(privCheck.can_sel_ch, true);
  assert.equal(privCheck.can_sel_cipher, false);
  assert.equal(privCheck.auth_can_user, false);
  assert.equal(privCheck.auth_can_outbox, false);
  assert.equal(privCheck.user_can_outbox, false);
  assert.equal(privCheck.worker_can_del_outbox, false);
});

test("A7.2 — End-to-End Student & Solo Tutor Lifecycles (Challenge -> Outbox -> Complete -> Login -> Refresh -> Logout -> Revoked)", async () => {
  assert.ok(apiApp && adminClient);

  // --- STUDENT LIFECYCLE ---
  const studentEmail = `a7_student_${RUN_TAG}@example.com`;
  createdEmails.push(studentEmail);

  const stCh = await request(apiApp)
    .post("/api/v1/auth/register/challenge")
    .send({ email: studentEmail, role: "STUDENT" });
  assert.equal(stCh.status, 202);

  const stSent = await waitFor(() => emailCapture.verifications.find((v) => v.to === studentEmail));

  // Verify outbox ciphertext wiped to NULL after SENT
  const {
    rows: [stOutbox],
  } = await adminClient.query(
    `SELECT state, encrypted_token_ciphertext FROM auth_internal.challenge_delivery_outbox WHERE email_lower = $1 ORDER BY created_at DESC LIMIT 1`,
    [studentEmail]
  );
  assert.equal(stOutbox.state, "SENT");
  assert.equal(stOutbox.encrypted_token_ciphertext, null, "Ciphertext must be wiped after SENT");

  const stReg = await request(apiApp).post("/api/v1/auth/register").send({
    email: studentEmail,
    password: "StudentA7!Password123",
    firstName: "A7",
    lastName: "Student",
    role: "STUDENT",
    challengeToken: stSent.token,
  });
  assert.equal(stReg.status, 201);

  const stLogin = await request(apiApp)
    .post("/api/v1/auth/login")
    .send({ email: studentEmail, password: "StudentA7!Password123" });
  assert.equal(stLogin.status, 200);
  const stAccess1 = stLogin.body.data.tokens.accessToken as string;
  const stRefresh1 = stLogin.body.data.tokens.refreshToken as string;
  const stJti1 = (jwt.decode(stAccess1) as { jti?: string }).jti;
  assert.ok(stJti1);

  // Protected route succeeds
  const stMe = await request(apiApp).get("/api/v1/tenants/me").set("Authorization", `Bearer ${stAccess1}`);
  assert.equal(stMe.status, 200);

  // Refresh rotation produces unique jti
  const stRef = await request(apiApp).post("/api/v1/auth/refresh").send({ refreshToken: stRefresh1 });
  assert.equal(stRef.status, 200);
  const stAccess2 = stRef.body.data.tokens.accessToken as string;
  const stRefresh2 = stRef.body.data.tokens.refreshToken as string;
  const stJti2 = (jwt.decode(stAccess2) as { jti?: string }).jti;
  assert.ok(stJti2 && stJti2 !== stJti1, "Refresh must issue a distinct jti");

  // Logout revokes session
  const stLogout = await request(apiApp)
    .post("/api/v1/auth/logout")
    .set("Authorization", `Bearer ${stAccess2}`)
    .send({ refreshToken: stRefresh2 });
  assert.equal(stLogout.status, 200);

  // Revoked access JWT rejected on protected route, revoked refresh rejected on /refresh
  const stMeAfterLogout = await request(apiApp).get("/api/v1/tenants/me").set("Authorization", `Bearer ${stAccess2}`);
  assert.equal(stMeAfterLogout.status, 401);
  const stRefAfterLogout = await request(apiApp).post("/api/v1/auth/refresh").send({ refreshToken: stRefresh2 });
  assert.equal(stRefAfterLogout.status, 401);

  // --- SOLO TUTOR LIFECYCLE ---
  const tutorEmail = `a7_tutor_${RUN_TAG}@example.com`;
  createdEmails.push(tutorEmail);

  const tuCh = await request(apiApp).post("/api/v1/teachers/onboard/challenge").send({ email: tutorEmail });
  assert.equal(tuCh.status, 202);
  const tuSent = await waitFor(() => emailCapture.verifications.find((v) => v.to === tutorEmail));

  const tuOnboard = await request(apiApp).post("/api/v1/teachers/onboard").send({
    challengeToken: tuSent.token,
    password: "TutorA7!Password123",
    firstName: "A7",
    lastName: "Tutor",
    studioName: `A7 Academy ${RUN_TAG}`,
    slug: `a7-academy-${RUN_TAG}`,
  });
  assert.equal(tuOnboard.status, 201);
  if (tuOnboard.body.data?.tenant?.id) {
    createdTenantIds.push(tuOnboard.body.data.tenant.id);
  }

  const tuLogin = await request(apiApp)
    .post("/api/v1/auth/login")
    .send({ email: tutorEmail, password: "TutorA7!Password123" });
  assert.equal(tuLogin.status, 200);
  const tuAccess1 = tuLogin.body.data.tokens.accessToken as string;
  const tuRefresh1 = tuLogin.body.data.tokens.refreshToken as string;

  const tuMe = await request(apiApp).get("/api/v1/tenants/me").set("Authorization", `Bearer ${tuAccess1}`);
  assert.equal(tuMe.status, 200);

  const tuRef = await request(apiApp).post("/api/v1/auth/refresh").send({ refreshToken: tuRefresh1 });
  assert.equal(tuRef.status, 200);
  assert.notEqual(
    (jwt.decode(tuRef.body.data.tokens.accessToken) as { jti?: string }).jti,
    (jwt.decode(tuAccess1) as { jti?: string }).jti
  );

  const tuLogout = await request(apiApp)
    .post("/api/v1/auth/logout")
    .set("Authorization", `Bearer ${tuRef.body.data.tokens.accessToken}`)
    .send({ refreshToken: tuRef.body.data.tokens.refreshToken });
  assert.equal(tuLogout.status, 200);

  const tuMeAfterLogout = await request(apiApp)
    .get("/api/v1/tenants/me")
    .set("Authorization", `Bearer ${tuRef.body.data.tokens.accessToken}`);
  assert.equal(tuMeAfterLogout.status, 401);
});

test("A7.3 — Token & Session Security (Forged/Expired/Wrong-Claims JWT, Concurrent Refresh Race, Replay Family Revocation)", async () => {
  assert.ok(apiApp);
  const studentEmail = `a7_student_${RUN_TAG}@example.com`;

  // Re-login to get fresh token pair
  const login = await request(apiApp)
    .post("/api/v1/auth/login")
    .send({ email: studentEmail, password: "StudentA7!Password123" });
  assert.equal(login.status, 200);
  const validPayload = jwt.verify(login.body.data.tokens.accessToken, JWT_SECRET) as jwt.JwtPayload;

  // Forged signature, wrong issuer, wrong audience, expired JWT
  const forged = jwt.sign(
    {
      sub: validPayload.sub,
      tenantId: validPayload.tenantId,
      role: validPayload.role,
      tokenVersion: validPayload.tokenVersion,
      jti: crypto.randomUUID(),
    },
    "wrong-secret-32-chars-minimum-0000",
    { issuer: "newtoz-lms", audience: "newtoz-lms-clients", expiresIn: "15m" }
  );
  const wrongIss = jwt.sign(
    { sub: validPayload.sub, tenantId: validPayload.tenantId, role: validPayload.role, tokenVersion: validPayload.tokenVersion, jti: crypto.randomUUID() },
    JWT_SECRET,
    { issuer: "evil-issuer", audience: "newtoz-lms-clients", expiresIn: "15m" }
  );
  const wrongAud = jwt.sign(
    { sub: validPayload.sub, tenantId: validPayload.tenantId, role: validPayload.role, tokenVersion: validPayload.tokenVersion, jti: crypto.randomUUID() },
    JWT_SECRET,
    { issuer: "newtoz-lms", audience: "evil-aud", expiresIn: "15m" }
  );
  const expired = jwt.sign(
    { sub: validPayload.sub, tenantId: validPayload.tenantId, role: validPayload.role, tokenVersion: validPayload.tokenVersion, jti: crypto.randomUUID() },
    JWT_SECRET,
    { issuer: "newtoz-lms", audience: "newtoz-lms-clients", expiresIn: -10 }
  );

  for (const badToken of [forged, wrongIss, wrongAud, expired]) {
    const badRes: request.Response = await request(apiApp)
      .get("/api/v1/tenants/me")
      .set("Authorization", `Bearer ${badToken}`);
    assert.equal(badRes.status, 401);
  }

  // Concurrent refresh race on same refresh token: strictly 1 succeeds (200), 1 fails (401) & revokes family
  const [r1, r2] = await Promise.all([
    request(apiApp).post("/api/v1/auth/refresh").send({ refreshToken: login.body.data.tokens.refreshToken }),
    request(apiApp).post("/api/v1/auth/refresh").send({ refreshToken: login.body.data.tokens.refreshToken }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 401], `Expected [200, 401] on concurrent refresh, got ${JSON.stringify(statuses)}`);
  const winner = r1.status === 200 ? r1 : r2;
  const loser = r1.status === 401 ? r1 : r2;
  assert.equal(loser.body.code, "REFRESH_TOKEN_REPLAY");

  // Winner's rotated refresh token must now ALSO be revoked because the family was revoked by the replay!
  const afterReplay = await request(apiApp)
    .post("/api/v1/auth/refresh")
    .send({ refreshToken: winner.body.data.tokens.refreshToken });
  assert.equal(afterReplay.status, 401);
});

test("A7.4 — IPC & Database Isolation Guardrails (Config Rejections + Unavailable Auth Service Fail-Closed)", async () => {
  // api-user rejects newtoz_auth_role, newtoz_worker_role, WORKER_DATABASE_URL, missing prod IPC
  assert.throws(
    () =>
      loadApiConfig({
        NODE_ENV: "development",
        DATABASE_URL: AUTH_DB_URL,
        NONCE_BROKER_URL: `http://127.0.0.1:${BROKER_PORT}`,
        JWT_SECRET,
      }),
    /newtoz_auth_role/
  );
  assert.throws(
    () =>
      loadApiConfig({
        NODE_ENV: "production",
        DATABASE_URL: USER_DB_URL,
        NONCE_BROKER_URL: `http://127.0.0.1:${BROKER_PORT}`,
        JWT_SECRET,
        QUIZ_ATTEMPT_SIGNING_SECRET: "distinct-quiz-secret-32-chars-minimum-ok",
        AUTH_SERVICE_URL: `http://127.0.0.1:${AUTH_PORT}`,
      }),
    /AUTH_SERVICE_SHARED_AUTH_TOKEN|mTLS/
  );

  // auth-service accepts ONLY newtoz_auth_role & requires prod IPC
  assert.throws(
    () =>
      loadAuthServiceConfig({
        NODE_ENV: "development",
        AUTH_DATABASE_URL: USER_DB_URL,
        JWT_SECRET,
      }),
    /newtoz_auth_role/
  );

  // nonce-broker accepts ONLY newtoz_broker_role & requires prod IPC
  assert.throws(
    () =>
      loadBrokerConfig({
        NODE_ENV: "development",
        BROKER_DATABASE_URL: USER_DB_URL,
        CONTEXT_HMAC_KEY_ID: HMAC_KEY_ID,
        CONTEXT_HMAC_SECRET: HMAC_SECRET,
        JWT_SECRET,
      }),
    /newtoz_broker_role/
  );

  // Direct IPC calls with missing/invalid credentials fail closed (401)
  const badAuthIpc = await fetch(`http://127.0.0.1:${AUTH_PORT}/internal/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-auth-service-token": "wrong-token" },
    body: JSON.stringify({ email: "a@b.com", password: "x" }),
  });
  assert.equal(badAuthIpc.status, 401);

  const badBrokerIpc = await fetch(`http://127.0.0.1:${BROKER_PORT}/internal/bind-nonce`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-broker-auth": "wrong-token" },
    body: JSON.stringify({}),
  });
  assert.equal(badBrokerIpc.status, 401);

  // Unavailable auth-service returns 503 with ZERO direct DB fallback
  const deadAuthClient = new HttpAuthServiceClient({
    baseUrl: "http://127.0.0.1:1",
    timeoutMs: 500,
    sharedAuthToken: AUTH_IPC_TOKEN,
  });
  const deadApiCfg = loadApiConfig({
    NODE_ENV: "test",
    PORT: "4000",
    LOG_LEVEL: "silent",
    DATABASE_URL: USER_DB_URL,
    NONCE_BROKER_URL: `http://127.0.0.1:${BROKER_PORT}`,
    NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
    AUTH_SERVICE_URL: "http://127.0.0.1:1",
    AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
    JWT_SECRET,
    JWT_ISSUER: "newtoz-lms",
    JWT_AUDIENCE: "newtoz-lms-clients",
  });
  assert.ok(userPrisma);
  const deadApp = createApp({
    config: deadApiCfg,
    userPrisma,
    brokerClient: new HttpNonceBrokerClient({
      baseUrl: `http://127.0.0.1:${BROKER_PORT}`,
      timeoutMs: 3000,
      sharedAuthToken: BROKER_IPC_TOKEN,
    }),
    authServiceClient: deadAuthClient,
  });
  const unavailRes = await request(deadApp)
    .post("/api/v1/auth/login")
    .send({ email: `a7_student_${RUN_TAG}@example.com`, password: "StudentA7!Password123" });
  assert.ok([503, 504].includes(unavailRes.status), `Expected 503/504, got ${unavailRes.status}`);
});

test("A7.5 — Encrypted Outbox Security (AES-256-GCM AAD/Tamper Rejection, Failure & Idempotent Retry -> Ciphertext Wipe)", async () => {
  assert.ok(adminClient && workerRuntime);

  // 1. Direct AES-256-GCM AAD binding & tamper rejection
  const cipher = new OutboxTokenCipher(OUTBOX_KEY_HEX, "v1");
  const aad = {
    deliveryJobId: `job_${RUN_TAG}`,
    emailLower: `a7_aad_${RUN_TAG}@example.com`,
    intent: "STUDENT" as const,
    keyVersion: "v1",
  };
  const plaintext = crypto.randomBytes(32).toString("hex");
  const sealed = cipher.encrypt(plaintext, aad);
  assert.equal(cipher.decrypt(sealed, aad), plaintext);

  // Tampered ciphertext byte
  const tamperedCipher = Buffer.from(sealed);
  tamperedCipher[tamperedCipher.length - 1] ^= 0xff;
  assert.throws(() => cipher.decrypt(tamperedCipher, aad));

  // Tampered auth tag byte
  const tamperedTag = Buffer.from(sealed);
  tamperedTag[15] ^= 0xff;
  assert.throws(() => cipher.decrypt(tamperedTag, aad));

  // Mismatched AAD fields
  assert.throws(() => cipher.decrypt(sealed, { ...aad, emailLower: "other@example.com" }));
  assert.throws(() => cipher.decrypt(sealed, { ...aad, intent: "SOLO_TUTOR" }));
  assert.throws(() => cipher.decrypt(sealed, { ...aad, deliveryJobId: "other_job" }));

  // 2. Simulated SMTP failure -> state=FAILED, ciphertext preserved -> idempotent retry -> state=SENT, ciphertext wiped
  const retryEmail = `a7_retry_${RUN_TAG}@example.com`;
  createdEmails.push(retryEmail);
  const workerPrisma = createPrismaClient(WORKER_DB_URL);
  const processor = new ChallengeOutboxProcessor(workerPrisma, cipher, emailCapture, `a7-worker-${RUN_TAG}`);
  const deliveryJobId = `a7_retry_job_${RUN_TAG}`;

  try {
    emailCapture.failNextVerification = true;
    await assert.rejects(
      () =>
        processor.processJob({
          kind: "REGISTER_CHALLENGE",
          deliveryJobId,
          email: retryEmail,
          intent: "STUDENT",
        }),
      /Simulated transient SMTP outage/
    );

    const {
      rows: [failedRow],
    } = await adminClient.query(
      `SELECT state, attempt_count, last_error, encrypted_token_ciphertext IS NOT NULL AS has_cipher
       FROM auth_internal.challenge_delivery_outbox WHERE delivery_job_id = $1`,
      [deliveryJobId]
    );
    assert.equal(failedRow.state, "FAILED");
    assert.equal(failedRow.attempt_count, 1);
    assert.ok(failedRow.last_error);
    assert.equal(failedRow.has_cipher, true, "Ciphertext must remain encrypted for retry on FAILED");

    // Retry same deliveryJobId -> succeeds and wipes ciphertext
    const retryRes = await processor.processJob({
      kind: "REGISTER_CHALLENGE",
      deliveryJobId,
      email: retryEmail,
      intent: "STUDENT",
    });
    assert.equal(retryRes.delivered, true);

    const {
      rows: [sentRow],
    } = await adminClient.query(
      `SELECT state, attempt_count, last_error, encrypted_token_ciphertext
       FROM auth_internal.challenge_delivery_outbox WHERE delivery_job_id = $1`,
      [deliveryJobId]
    );
    assert.equal(sentRow.state, "SENT");
    assert.equal(sentRow.attempt_count, 2);
    assert.equal(sentRow.last_error, null);
    assert.equal(sentRow.encrypted_token_ciphertext, null, "Ciphertext must be wiped to NULL after retry SENT");
  } finally {
    await disconnectPrismaClients([workerPrisma]);
  }
});

test("A7.6 — Abuse & Negative Testing (Inactive Account, Rate Limiting, Cross-Tenant/RBAC, Zero Log/Response Leakage)", async () => {
  assert.ok(apiApp && adminClient && userPrisma);
  const studentEmail = `a7_student_${RUN_TAG}@example.com`;
  const tutorEmail = `a7_tutor_${RUN_TAG}@example.com`;

  // 1. Invalid password returns 401 with zero sensitive leakage
  const badPw = await request(apiApp)
    .post("/api/v1/auth/login")
    .send({ email: studentEmail, password: "WrongPassword!999" });
  assert.equal(badPw.status, 401);
  assert.ok(!JSON.stringify(badPw.body).includes("password_hash"));
  assert.ok(!JSON.stringify(badPw.body).includes("stack"));

  // 2. Cross-tenant spoofing & unauthorized role access (STUDENT -> PATCH /tenants/me)
  const stLogin = await request(apiApp)
    .post("/api/v1/auth/login")
    .send({ email: studentEmail, password: "StudentA7!Password123" });
  assert.equal(stLogin.status, 200);
  const stToken = stLogin.body.data.tokens.accessToken as string;
  const stRefresh = stLogin.body.data.tokens.refreshToken as string;

  const spoofRes = await request(apiApp)
    .get(`/api/v1/tenants/me?tenantId=${crypto.randomUUID()}`)
    .set("Authorization", `Bearer ${stToken}`);
  assert.equal(spoofRes.status, 403);
  assert.equal(spoofRes.body.code, "TENANT_SPOOF_REJECTED");

  const rbacRes = await request(apiApp)
    .patch("/api/v1/tenants/me")
    .set("Authorization", `Bearer ${stToken}`)
    .send({ name: "Hijacked Tenant" });
  assert.equal(rbacRes.status, 403);

  // 3. Inactive account rejected on BOTH login and refresh (update via authorized superadmin role)
  await adminClient.query("BEGIN");
  await adminClient.query("SET LOCAL ROLE newtoz_superadmin_role");
  await adminClient.query(`UPDATE public."User" SET is_active = FALSE WHERE lower(email) = $1`, [studentEmail]);
  await adminClient.query("COMMIT");

  const inactiveLogin = await request(apiApp)
    .post("/api/v1/auth/login")
    .send({ email: studentEmail, password: "StudentA7!Password123" });
  assert.ok([401, 403].includes(inactiveLogin.status));

  const inactiveRefresh = await request(apiApp).post("/api/v1/auth/refresh").send({ refreshToken: stRefresh });
  assert.ok([401, 403].includes(inactiveRefresh.status));

  // Restore active for clean state
  await adminClient.query("BEGIN");
  await adminClient.query("SET LOCAL ROLE newtoz_superadmin_role");
  await adminClient.query(`UPDATE public."User" SET is_active = TRUE WHERE lower(email) = $1`, [studentEmail]);
  await adminClient.query("COMMIT");

  // 4. Rate limiting returns 429 when limit exceeded
  const tightRateLimiter = rateLimit({
    windowMs: 60_000,
    limit: 2,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const rlApp = createApp({
    config: loadApiConfig({
      NODE_ENV: "test",
      PORT: "4000",
      LOG_LEVEL: "silent",
      DATABASE_URL: USER_DB_URL,
      NONCE_BROKER_URL: `http://127.0.0.1:${BROKER_PORT}`,
      NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
      AUTH_SERVICE_URL: `http://127.0.0.1:${AUTH_PORT}`,
      AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
      JWT_SECRET,
      JWT_ISSUER: "newtoz-lms",
      JWT_AUDIENCE: "newtoz-lms-clients",
    }),
    userPrisma,
    brokerClient: new HttpNonceBrokerClient({
      baseUrl: `http://127.0.0.1:${BROKER_PORT}`,
      timeoutMs: 3000,
      sharedAuthToken: BROKER_IPC_TOKEN,
    }),
    authServiceClient: new HttpAuthServiceClient({
      baseUrl: `http://127.0.0.1:${AUTH_PORT}`,
      timeoutMs: 3000,
      sharedAuthToken: AUTH_IPC_TOKEN,
    }),
    authRateLimiter: tightRateLimiter,
  });

  await request(rlApp).post("/api/v1/auth/login").send({ email: tutorEmail, password: "bad" });
  await request(rlApp).post("/api/v1/auth/login").send({ email: tutorEmail, password: "bad" });
  const limited = await request(rlApp).post("/api/v1/auth/login").send({ email: tutorEmail, password: "bad" });
  assert.equal(limited.status, 429);

  // 5. Zero secrets/tokens/passwords leaked in captured auth-service logs
  const joinedLogs = authLogLines.join("\n");
  assert.ok(!joinedLogs.includes("StudentA7!Password123"), "Student password leaked in auth logs");
  assert.ok(!joinedLogs.includes("TutorA7!Password123"), "Tutor password leaked in auth logs");
  assert.ok(!joinedLogs.includes(AUTH_IPC_TOKEN), "Auth IPC secret leaked in auth logs");
  assert.ok(!joinedLogs.includes(stRefresh), "Raw refresh token leaked in auth logs");
  for (const v of emailCapture.verifications) {
    assert.ok(!joinedLogs.includes(v.token), "Raw verification token leaked in auth logs");
  }
});
