import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Writable } from "node:stream";
import test, { after, before } from "node:test";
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
import { QUEUE_NAMES } from "../src/infrastructure/queues/queue.types";
import { IORedisAdapter } from "../src/infrastructure/redis/redis.adapter";
import { createApp } from "../src/server";
import { HttpAuthServiceClient } from "../src/services/auth-service/ipc.client";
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

function loadLocalDockerEnv(): Record<string, string> {
  const envPath = path.resolve(__dirname, "..", ".env.docker.local");
  if (!fs.existsSync(envPath)) return {};
  const raw = fs.readFileSync(envPath, "utf8");
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    out[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
  }
  return out;
}

const dockerEnv = loadLocalDockerEnv();
const REDIS_PORT = dockerEnv.REDIS_PORT ?? "6379";
const REDIS_PASSWORD = dockerEnv.REDIS_PASSWORD ?? "";
const REDIS_URL =
  process.env.REDIS_URL ??
  (REDIS_PASSWORD ? `redis://:${encodeURIComponent(REDIS_PASSWORD)}@127.0.0.1:${REDIS_PORT}/0` : `redis://127.0.0.1:${REDIS_PORT}/0`);
const OUTBOX_KEY_HEX = crypto.randomBytes(32).toString("hex");
const AUTH_IPC_TOKEN = "a".repeat(48);
const BROKER_IPC_TOKEN = "b".repeat(48);
const JWT_SECRET = "j".repeat(48);
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const HMAC_KEY_ID = "wave_a6_key_v1";
const HMAC_SECRET = "0123456789abcdef0123456789abcdef_wave_a6";

const RUN_TAG = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
const BULL_PREFIX = `newtoz-a6-${RUN_TAG}`;
const TENANT_ID = "10000000-0000-4000-8000-000000000001";

class CapturingEmailAdapter implements EmailDeliveryAdapter {
  public readonly sentVerifications: VerificationEmailPayload[] = [];
  public readonly sentResets: PasswordResetEmailPayload[] = [];

  async sendVerificationEmail(payload: VerificationEmailPayload): Promise<EmailDeliveryResult> {
    this.sentVerifications.push(payload);
    return { delivered: true, provider: "test-capture", messageId: `<v-${crypto.randomUUID()}@test.local>` };
  }

  async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<EmailDeliveryResult> {
    this.sentResets.push(payload);
    return { delivered: true, provider: "test-capture", messageId: `<r-${crypto.randomUUID()}@test.local>` };
  }
}

async function waitFor<T>(fn: () => T | undefined, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = fn();
    if (val !== undefined) return val;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error("Timed out waiting for async worker condition");
}

let authServiceRuntime: RunningAuthService | null = null;
let brokerRuntime: { server: http.Server; brokerPrisma: ReturnType<typeof createPrismaClient> } | null = null;
let workerRuntime: WorkerRuntime | null = null;
let apiRedis: IORedisAdapter | null = null;
let apiQueueManager: QueueManager | null = null;
let userPrisma: ReturnType<typeof createPrismaClient> | null = null;
let adminClient: pg.Client | null = null;
const emailCapture = new CapturingEmailAdapter();
const authLogLines: string[] = [];

const createdEmails: string[] = [];
const createdSlugs: string[] = [];

function buildStandaloneApi() {
  assert.ok(userPrisma && apiQueueManager);
  const config = loadApiConfig({
    NODE_ENV: "test",
    DATABASE_URL: USER_DB_URL,
    NONCE_BROKER_URL: "http://127.0.0.1:4109",
    NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
    JWT_SECRET,
    JWT_ISSUER,
    JWT_AUDIENCE,
    LOG_LEVEL: "silent",
  });
  const authServiceClient = new HttpAuthServiceClient({
    baseUrl: "http://127.0.0.1:4108",
    sharedAuthToken: AUTH_IPC_TOKEN,
  });
  const brokerClient = new HttpNonceBrokerClient({
    baseUrl: "http://127.0.0.1:4109",
    sharedAuthToken: BROKER_IPC_TOKEN,
  });
  return createApp({
    config,
    userPrisma,
    authServiceClient,
    authChallengeDispatcher: new BullMQAuthChallengeDispatcher(apiQueueManager),
    brokerClient,
    queueManager: apiQueueManager,
  });
}

before(async () => {
  execFileSync(
    `${PG_BIN}\\pg_ctl.exe`,
    ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PG_PORT} -h 127.0.0.1`, "start"],
    { stdio: "ignore" }
  );

  adminClient = new Client({ host: "127.0.0.1", port: PG_PORT, user: "postgres", database: DB });
  await adminClient.connect();
  const dbCheck = await adminClient.query("SELECT current_database() AS db");
  assert.equal(dbCheck.rows[0].db, DB);

  await adminClient.query(`
    INSERT INTO public."Tenant" (id, name, slug, type, status, plan, created_at, updated_at)
    VALUES ('${TENANT_ID}', 'Newtoz Common', 'platform-common', 'PLATFORM_COMMON', 'ACTIVE', 'FREE', NOW(), NOW())
    ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE', deleted_at = NULL
  `);

  const rotator = new Client({ host: "127.0.0.1", port: PG_PORT, user: "newtoz_key_rotator", database: DB });
  await rotator.connect();
  try {
    await rotator.query(
      `SELECT security_internal.upsert_context_signing_key($1, convert_to($2, 'UTF8'))`,
      [HMAC_KEY_ID, HMAC_SECRET]
    );
  } finally {
    await rotator.end();
  }

  const logStream = new Writable({
    write(chunk, _enc, cb) {
      authLogLines.push(chunk.toString("utf8"));
      cb();
    },
  });
  const capturedLogger = pino(
    { name: "newtoz-auth-service-a6", level: "debug", redact: { paths: REDACT_PATHS, censor: "[REDACTED]" } },
    logStream
  );

  authServiceRuntime = await startAuthServiceServer(
    loadAuthServiceConfig({
      NODE_ENV: "test",
      AUTH_SERVICE_PORT: "4108",
      AUTH_SERVICE_HOST: "127.0.0.1",
      AUTH_DATABASE_URL: AUTH_DB_URL,
      JWT_SECRET,
      JWT_ISSUER,
      JWT_AUDIENCE,
      AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
      LOG_LEVEL: "debug",
    }),
    { logger: capturedLogger }
  );

  brokerRuntime = startNonceBrokerServer({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    NONCE_BROKER_PORT: 4109,
    BROKER_DATABASE_URL: BROKER_DB_URL,
    JWT_SECRET,
    JWT_ISSUER,
    JWT_AUDIENCE,
    CONTEXT_HMAC_KEY_ID: HMAC_KEY_ID,
    CONTEXT_HMAC_SECRET: HMAC_SECRET,
    NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
  }) as { server: http.Server; brokerPrisma: ReturnType<typeof createPrismaClient> };

  workerRuntime = await startWorkerRuntime({
    config: loadWorkerConfig({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      WORKER_DATABASE_URL: WORKER_DB_URL,
      REDIS_URL,
      BULLMQ_PREFIX: BULL_PREFIX,
      SMTP_ENABLED: "false",
      OUTBOX_ENCRYPTION_KEY_HEX: OUTBOX_KEY_HEX,
      OUTBOX_ENCRYPTION_KEY_VERSION: "v1",
    }),
    emailAdapter: emailCapture,
  });

  apiRedis = new IORedisAdapter({ url: REDIS_URL });
  apiQueueManager = new QueueManager({
    connection: apiRedis.getBullMQConnectionOptions(),
    prefix: BULL_PREFIX,
  });

  userPrisma = createPrismaClient(USER_DB_URL);
});

after(async () => {
  if (apiQueueManager) {
    await apiQueueManager.close();
    apiQueueManager = null;
  }
  if (apiRedis) {
    await apiRedis.disconnect();
    apiRedis = null;
  }
  if (workerRuntime) {
    await workerRuntime.stop();
    workerRuntime = null;
  }
  if (authServiceRuntime) {
    await authServiceRuntime.stop();
    authServiceRuntime = null;
  }
  if (brokerRuntime) {
    await new Promise<void>((resolve) => brokerRuntime!.server.close(() => resolve()));
    await brokerRuntime.brokerPrisma.$disconnect();
    brokerRuntime = null;
  }
  if (userPrisma) {
    await disconnectPrismaClients([userPrisma]);
    userPrisma = null;
  }
  if (adminClient) {
    if (createdEmails.length > 0) {
      await adminClient.query(
        `DELETE FROM auth_internal.challenge_delivery_outbox WHERE email_lower = ANY($1::text[])`,
        [createdEmails]
      );
      await adminClient.query(
        `DELETE FROM auth_internal.pending_registration_challenges WHERE email_lower = ANY($1::text[])`,
        [createdEmails]
      );
      const uRows = await adminClient.query(`SELECT id FROM public."User" WHERE lower(email) = ANY($1::text[])`, [
        createdEmails,
      ]);
      const uids = uRows.rows.map((r) => r.id);
      if (uids.length > 0) {
        await adminClient.query(`DELETE FROM public."RevokedToken" WHERE user_id = ANY($1::uuid[])`, [uids]);
        await adminClient.query(`DELETE FROM public."RefreshToken" WHERE user_id = ANY($1::uuid[])`, [uids]);
        await adminClient.query(`DELETE FROM public."EmailVerificationToken" WHERE user_id = ANY($1::uuid[])`, [uids]);
        await adminClient.query(`DELETE FROM public."StudentProfile" WHERE user_id = ANY($1::uuid[])`, [uids]);
        await adminClient.query(`DELETE FROM public."ParentProfile" WHERE user_id = ANY($1::uuid[])`, [uids]);
        await adminClient.query(`DELETE FROM public."TeacherProfile" WHERE user_id = ANY($1::uuid[])`, [uids]);
        await adminClient.query(`DELETE FROM public."AuditLog" WHERE actor_user_id = ANY($1::uuid[])`, [uids]);
        await adminClient.query(`DELETE FROM public."User" WHERE id = ANY($1::uuid[])`, [uids]);
      }
      // WCR-I04: Clean up anonymous auth audit rows (actor_user_id IS NULL) created during this test run
      await adminClient.query(
        `DELETE FROM public."AuditLog" WHERE actor_user_id IS NULL AND entity_type IN ('AuthSession', 'RefreshToken', 'User', 'EmailVerificationToken') AND created_at >= NOW() - INTERVAL '10 minutes'`
      );
    }
    if (createdSlugs.length > 0) {
      await adminClient.query(
        `DELETE FROM public."TenantFeatureConfig" WHERE tenant_id IN (SELECT id FROM public."Tenant" WHERE slug = ANY($1::text[]))`,
        [createdSlugs]
      );
      await adminClient.query(`DELETE FROM public."Tenant" WHERE slug = ANY($1::text[])`, [createdSlugs]);
    }
    await adminClient.end();
    adminClient = null;
  }
  execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-m", "fast", "stop"], { stdio: "ignore" });
});

test("A6.1 — Missing or invalid OUTBOX_ENCRYPTION_KEY_HEX fails closed (zero plaintext fallback)", () => {
  assert.throws(() => new OutboxTokenCipher(undefined), /OUTBOX_ENCRYPTION_KEY_HEX must be a valid 64-character hex/);
  assert.throws(() => new OutboxTokenCipher("not-hex"), /OUTBOX_ENCRYPTION_KEY_HEX must be a valid 64-character hex/);
  assert.throws(
    () =>
      loadWorkerConfig({
        NODE_ENV: "production",
        WORKER_DATABASE_URL: WORKER_DB_URL,
        REDIS_URL,
      }),
    /OUTBOX_ENCRYPTION_KEY_HEX is required in production/
  );

  // Tampered ciphertext or mismatched AAD must fail decryption
  const cipher = new OutboxTokenCipher(OUTBOX_KEY_HEX, "v1");
  const aad = { deliveryJobId: "job1", emailLower: "a@b.com", intent: "STUDENT" as const, keyVersion: "v1" };
  const enc = cipher.encrypt("super_secret_challenge_token_123456", aad);
  assert.ok(!enc.toString("utf8").includes("super_secret_challenge_token"), "Ciphertext must not contain plaintext");
  assert.equal(cipher.decrypt(enc, aad), "super_secret_challenge_token_123456");
  assert.throws(() => cipher.decrypt(enc, { ...aad, emailLower: "other@b.com" }), /Unsupported state|unable to authenticate/i);
});

test("A6.2 — Challenge-first STUDENT registration: token-free BullMQ -> encrypted outbox -> complete -> login, plus replay & preclaim rejection", async () => {
  assert.ok(adminClient && apiQueueManager);
  const app = buildStandaloneApi();
  const email = `a6_student_${RUN_TAG}@example.com`;
  createdEmails.push(email);

  // Attempting registration without challengeToken fails closed (400 CHALLENGE_TOKEN_REQUIRED)
  const noChallenge = await request(app).post("/api/v1/auth/register").send({
    email,
    password: "StudentPassA6!123",
    firstName: "Ada",
    lastName: "Lovelace",
    role: "STUDENT",
  });
  assert.equal(noChallenge.status, 400);
  assert.equal(noChallenge.body.code, "CHALLENGE_TOKEN_REQUIRED");

  // Step 1: Initiate challenge (returns generic 202, NEVER returns raw token)
  const chRes = await request(app).post("/api/v1/auth/register/challenge").send({ email, role: "STUDENT" });
  assert.equal(chRes.status, 202);
  assert.equal(chRes.body.data.accepted, true);
  assert.equal(chRes.body.data.token, undefined);

  // Wait for worker to deliver encrypted outbox email
  const delivered = await waitFor(() => emailCapture.sentVerifications.find((m) => m.to === email));
  assert.ok(delivered.token.length >= 64);

  // Verify NO user exists yet before completion (prevents preclaim hijacking!)
  const preUser = await adminClient.query(`SELECT id FROM public."User" WHERE lower(email) = $1`, [email]);
  assert.equal(preUser.rows.length, 0, "User must NOT exist before challenge completion");

  // Verify outbox row is SENT and encrypted_token_ciphertext was wiped to NULL after delivery
  const outboxRow = await adminClient.query(
    `SELECT state, encrypted_token_ciphertext, sent_at FROM auth_internal.challenge_delivery_outbox WHERE email_lower = $1`,
    [email]
  );
  assert.equal(outboxRow.rows.length, 1);
  assert.equal(outboxRow.rows[0].state, "SENT");
  assert.equal(outboxRow.rows[0].encrypted_token_ciphertext, null, "Ciphertext must be wiped on SENT");
  assert.notEqual(outboxRow.rows[0].sent_at, null);

  // Step 2: Complete registration with challengeToken -> creates verified User + StudentProfile
  const regRes = await request(app).post("/api/v1/auth/register").send({
    challengeToken: delivered.token,
    password: "StudentPassA6!123",
    firstName: "Ada",
    lastName: "Lovelace",
    role: "STUDENT",
  });
  assert.equal(regRes.status, 201);
  assert.equal(regRes.body.data.user.email, email);
  assert.equal(regRes.body.data.user.emailVerified, true);
  assert.ok(regRes.body.data.studentProfileId);

  // Replaying the same challenge token fails closed (400 INVALID_OR_EXPIRED_CHALLENGE)
  const replay = await request(app).post("/api/v1/auth/register").send({
    challengeToken: delivered.token,
    password: "StudentPassA6!123",
    firstName: "Ada",
    lastName: "Lovelace",
    role: "STUDENT",
  });
  assert.equal(replay.status, 400);
  assert.equal(replay.body.code, "INVALID_OR_EXPIRED_CHALLENGE");

  // Anti-enumeration: requesting another challenge for already-registered email still returns 202 { accepted: true } without sending email
  const beforeCount = emailCapture.sentVerifications.length;
  const enumRes = await request(app).post("/api/v1/auth/register/challenge").send({ email, role: "STUDENT" });
  assert.equal(enumRes.status, 202);
  assert.equal(enumRes.body.data.accepted, true);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(emailCapture.sentVerifications.length, beforeCount, "Must not send challenge email for existing account");

  // Newly registered verified user can immediately log in via auth-service!
  const loginRes = await request(app).post("/api/v1/auth/login").send({ email, password: "StudentPassA6!123" });
  assert.equal(loginRes.status, 200);
  assert.ok(loginRes.body.data.tokens.accessToken);
});

test("A6.3 — Challenge-first Solo Tutor onboarding via /teachers/onboard/challenge -> /teachers/onboard", async () => {
  const app = buildStandaloneApi();
  const email = `a6_tutor_${RUN_TAG}@example.com`;
  const slug = `a6-studio-${RUN_TAG}`;
  createdEmails.push(email);
  createdSlugs.push(slug);

  // Without challengeToken -> 400 CHALLENGE_TOKEN_REQUIRED
  const noCh = await request(app).post("/api/v1/teachers/onboard").send({
    email,
    password: "TutorPassA6!123",
    firstName: "Grace",
    lastName: "Hopper",
    studioName: "Grace Academy",
    slug,
  });
  assert.equal(noCh.status, 400);
  assert.equal(noCh.body.code, "CHALLENGE_TOKEN_REQUIRED");

  // Step 1: Request SOLO_TUTOR challenge
  const chRes = await request(app).post("/api/v1/teachers/onboard/challenge").send({ email });
  assert.equal(chRes.status, 202);
  assert.equal(chRes.body.data.accepted, true);

  const delivered = await waitFor(() => emailCapture.sentVerifications.find((m) => m.to === email));

  // Step 2: Complete Solo Tutor onboarding
  const onboardRes = await request(app).post("/api/v1/teachers/onboard").send({
    challengeToken: delivered.token,
    password: "TutorPassA6!123",
    firstName: "Grace",
    lastName: "Hopper",
    studioName: "Grace Academy",
    slug,
    specialization: "Computer Science",
    mediums: ["English"],
  });
  assert.equal(onboardRes.status, 201);
  assert.equal(onboardRes.body.data.tenant.slug, slug);
  assert.equal(onboardRes.body.data.user.role, "TEACHER");
  assert.equal(onboardRes.body.data.user.emailVerified, true);
  assert.equal(onboardRes.body.data.teacherProfile.isVerified, false);

  // Tutor can immediately log in via auth-service
  const loginRes = await request(app).post("/api/v1/auth/login").send({ email, password: "TutorPassA6!123" });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.data.user.role, "TEACHER");
});

test("A6.4 — Token-free forgot-password & resend-verification prevent enumeration, keep BullMQ token-free & work end-to-end", async () => {
  assert.ok(apiQueueManager);
  const app = buildStandaloneApi();
  const existingEmail = `a6_student_${RUN_TAG}@example.com`;
  const missingEmail = `nobody_${RUN_TAG}@example.com`;

  // Spy on queue.add to prove BullMQ job payloads contain ZERO raw tokens
  const capturedPayloads: unknown[] = [];
  const authQueue = apiQueueManager.getQueue(QUEUE_NAMES.AUTH_CHALLENGES);
  const origAdd = authQueue.add.bind(authQueue);
  authQueue.add = (async (name: string, data: unknown, opts?: unknown) => {
    capturedPayloads.push(data);
    return origAdd(name, data as never, opts as never);
  }) as typeof authQueue.add;

  try {
    // Forgot-password returns identical generic 200 for existing and non-existing emails
    const rExist = await request(app).post("/api/v1/auth/forgot-password").send({ email: existingEmail });
    const rMiss = await request(app).post("/api/v1/auth/forgot-password").send({ email: missingEmail });
    assert.equal(rExist.status, 200);
    assert.equal(rMiss.status, 200);
    assert.deepEqual(rExist.body.data, { accepted: true });
    assert.deepEqual(rMiss.body.data, { accepted: true });

    const resetEmail = await waitFor(() => emailCapture.sentResets.find((m) => m.to === existingEmail));
    assert.ok(resetEmail.token.length >= 64);

    // Proof: ZERO raw tokens in any BullMQ job payload!
    const allJobJson = JSON.stringify(capturedPayloads);
    assert.ok(!allJobJson.includes(resetEmail.token), "Raw password-reset token MUST NEVER appear in BullMQ payload");
    assert.ok(!allJobJson.includes('"token"'), "BullMQ payload must not contain a token field");

    // Complete password reset via auth-service using delivered token
    const doReset = await request(app).post("/api/v1/auth/reset-password").send({
      token: resetEmail.token,
      newPassword: "NewStudentPassA6!999",
    });
    assert.equal(doReset.status, 200);
    assert.equal(doReset.body.data.passwordReset, true);

    // Resend-verification also returns generic 200 without enumeration
    const rResend = await request(app).post("/api/v1/auth/resend-verification").send({ email: missingEmail });
    assert.equal(rResend.status, 200);
    assert.deepEqual(rResend.body.data, { accepted: true });
  } finally {
    authQueue.add = origAdd;
  }
});

test("A6.5 — Worker cleanup via auth_internal.purge_expired_challenge_outbox() removes expired rows & zero secrets in logs", async () => {
  assert.ok(adminClient && workerRuntime?.challengeProcessor);
  const expiredEmail = `a6_expired_${RUN_TAG}@example.com`;
  createdEmails.push(expiredEmail);

  // Seed an expired challenge + outbox row (> 2 hours old) as postgres
  const chId = crypto.randomUUID();
  const obId = crypto.randomUUID();
  await adminClient.query(
    `INSERT INTO auth_internal.pending_registration_challenges (id, email_lower, intent, token_hash, expires_at, created_at)
     VALUES ($1::uuid, $2, 'STUDENT', $3, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '3 hours')`,
    [chId, expiredEmail, crypto.randomBytes(32).toString("hex")]
  );
  await adminClient.query(
    `INSERT INTO auth_internal.challenge_delivery_outbox
       (id, delivery_job_id, challenge_id, email_lower, intent, encrypted_token_ciphertext, key_version, state, attempt_count, lease_generation, expires_at, created_at, updated_at)
     VALUES ($1::uuid, $2, $3::uuid, $4, 'STUDENT', NULL, 'v1', 'EXPIRED', 1, 1, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '3 hours', NOW() - INTERVAL '2 days')`,
    [obId, `exp_job_${RUN_TAG}`, chId, expiredEmail]
  );

  const deleted = await workerRuntime.challengeProcessor.purgeExpiredOutbox();
  assert.ok(deleted >= 1, `Expected purgeExpiredOutbox() >= 1, got ${deleted}`);

  const check = await adminClient.query(`SELECT id FROM auth_internal.challenge_delivery_outbox WHERE id = $1::uuid`, [
    obId,
  ]);
  assert.equal(check.rows.length, 0, "Expired outbox row must be purged by purge_expired_challenge_outbox()");

  // Verify zero raw tokens, passwords, or IPC secrets appeared in captured auth-service logs
  const joinedLogs = authLogLines.join("\n");
  assert.ok(!joinedLogs.includes("StudentPassA6!123"), "Student password leaked in logs");
  assert.ok(!joinedLogs.includes("TutorPassA6!123"), "Tutor password leaked in logs");
  assert.ok(!joinedLogs.includes(AUTH_IPC_TOKEN), "Auth IPC token leaked in logs");
  for (const v of emailCapture.sentVerifications) {
    assert.ok(!joinedLogs.includes(v.token), "Raw verification challenge token leaked in logs");
  }
  for (const r of emailCapture.sentResets) {
    assert.ok(!joinedLogs.includes(r.token), "Raw password-reset token leaked in logs");
  }
});
