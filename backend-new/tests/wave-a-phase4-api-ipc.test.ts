import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import http from "node:http";
import test, { after, before } from "node:test";
import jwt from "jsonwebtoken";
import pg from "pg";
import request from "supertest";
import { RunningAuthService, startAuthServiceServer } from "../src/auth-service";
import { loadAuthServiceConfig } from "../src/config/auth-service-env";
import { loadApiConfig } from "../src/config/env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { createApp } from "../src/server";
import { HttpAuthServiceClient } from "../src/services/auth-service/ipc.client";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { startNonceBrokerServer } from "../src/services/nonce-broker/server";
import { generateSecureToken, sha256Hex } from "../src/utils/crypto";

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

const AUTH_IPC_TOKEN = "x".repeat(48);
const BROKER_IPC_TOKEN = "b".repeat(48);
const JWT_SECRET = "j".repeat(48);
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const HMAC_KEY_ID = "wave_a4_key_v1";
const HMAC_SECRET = "0123456789abcdef0123456789abcdef_wave_a4";

const RUN_TAG = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const TENANT_ID = "10000000-0000-4000-8000-000000000001";

let authServiceRuntime: RunningAuthService | null = null;
let brokerRuntime: { server: http.Server; brokerPrisma: ReturnType<typeof createPrismaClient> } | null = null;
let userPrisma: ReturnType<typeof createPrismaClient> | null = null;
let adminClient: pg.Client | null = null;
const createdUserIds: string[] = [];

async function seedVerifiedUserAndRefresh(): Promise<{
  userId: string;
  email: string;
  rawRefreshToken: string;
  familyId: string;
}> {
  assert.ok(adminClient);
  const userId = crypto.randomUUID();
  const email = `a4_${crypto.randomUUID().slice(0, 8)}_${RUN_TAG}@example.com`;
  await adminClient.query(
    `INSERT INTO public."User"
       (id, tenant_id, email, password_hash, first_name, last_name, role, is_active, email_verified, must_change_password, token_version, created_at, updated_at)
     VALUES
       ($1::uuid, $2::uuid, $3, 'not_used', 'Phase', 'A4', 'STUDENT'::public."Role", TRUE, TRUE, FALSE, 0, NOW(), NOW())`,
    [userId, TENANT_ID, email]
  );
  createdUserIds.push(userId);

  const rawRefreshToken = generateSecureToken(48);
  const familyId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  await adminClient.query(
    `INSERT INTO public."RefreshToken" (id, user_id, token_hash, family_id, expires_at, created_at)
     VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5::timestamptz, NOW())`,
    [crypto.randomUUID(), userId, sha256Hex(rawRefreshToken), familyId, expiresAt]
  );
  return { userId, email, rawRefreshToken, familyId };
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

  // Seed active HMAC signing key via key_rotator for Nonce Broker verification test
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

  const authCfg = loadAuthServiceConfig({
    NODE_ENV: "test",
    AUTH_SERVICE_PORT: "4104",
    AUTH_SERVICE_HOST: "127.0.0.1",
    AUTH_DATABASE_URL: AUTH_DB_URL,
    JWT_SECRET,
    JWT_ISSUER,
    JWT_AUDIENCE,
    AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
    LOG_LEVEL: "silent",
  });
  authServiceRuntime = await startAuthServiceServer(authCfg);

  brokerRuntime = startNonceBrokerServer({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    NONCE_BROKER_PORT: 4105,
    BROKER_DATABASE_URL: BROKER_DB_URL,
    JWT_SECRET,
    JWT_ISSUER,
    JWT_AUDIENCE,
    CONTEXT_HMAC_KEY_ID: HMAC_KEY_ID,
    CONTEXT_HMAC_SECRET: HMAC_SECRET,
    NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
  }) as { server: http.Server; brokerPrisma: ReturnType<typeof createPrismaClient> };

  userPrisma = createPrismaClient(USER_DB_URL);
});

after(async () => {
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
    if (createdUserIds.length > 0) {
      await adminClient.query(`DELETE FROM public."RefreshToken" WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await adminClient.query(`DELETE FROM public."User" WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    await adminClient.end();
    adminClient = null;
  }
  execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-m", "fast", "stop"], { stdio: "ignore" });
});

function buildStandaloneApiApp(authServiceClient?: HttpAuthServiceClient) {
  assert.ok(userPrisma);
  const config = loadApiConfig({
    NODE_ENV: "test",
    DATABASE_URL: USER_DB_URL,
    NONCE_BROKER_URL: "http://127.0.0.1:4105",
    NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
    JWT_SECRET,
    JWT_ISSUER,
    JWT_AUDIENCE,
    LOG_LEVEL: "silent",
  });
  const brokerClient = new HttpNonceBrokerClient({
    baseUrl: "http://127.0.0.1:4105",
    sharedAuthToken: BROKER_IPC_TOKEN,
  });
  // Intentionally omits `authPrisma` — exact standalone api-user wiring!
  return createApp({
    config,
    userPrisma,
    authServiceClient,
    brokerClient,
  });
}

test("A4.1 — IPC client & api-user config reject missing IPC auth, AUTH_DATABASE_URL in prod & newtoz_auth_role in DATABASE_URL", () => {
  assert.throws(
    () => new HttpAuthServiceClient({ baseUrl: "http://127.0.0.1:4104" }),
    /requires mTLS or a sharedAuthToken/
  );
  assert.throws(
    () => new HttpAuthServiceClient({ baseUrl: "ftp://127.0.0.1:4104", sharedAuthToken: AUTH_IPC_TOKEN }),
    /Invalid AUTH_SERVICE_URL protocol/
  );
  assert.throws(
    () =>
      loadApiConfig({
        NODE_ENV: "production",
        DATABASE_URL: USER_DB_URL,
        AUTH_DATABASE_URL: AUTH_DB_URL,
        NONCE_BROKER_URL: "https://broker.internal",
        JWT_SECRET,
        QUIZ_ATTEMPT_SIGNING_SECRET: "q".repeat(48),
        AUTH_SERVICE_URL: "https://auth.internal",
        AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
      }),
    /AUTH_DATABASE_URL must NOT be present/
  );
  assert.throws(
    () =>
      loadApiConfig({
        NODE_ENV: "production",
        DATABASE_URL: AUTH_DB_URL,
        NONCE_BROKER_URL: "https://broker.internal",
        JWT_SECRET,
        QUIZ_ATTEMPT_SIGNING_SECRET: "q".repeat(48),
        AUTH_SERVICE_URL: "https://auth.internal",
        AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
      }),
    /must connect exclusively as 'newtoz_user_role' \(got 'newtoz_auth_role'\)/
  );
  assert.throws(
    () =>
      loadApiConfig({
        NODE_ENV: "production",
        DATABASE_URL: USER_DB_URL,
        NONCE_BROKER_URL: "https://broker.internal",
        JWT_SECRET,
        QUIZ_ATTEMPT_SIGNING_SECRET: "q".repeat(48),
      }),
    /AUTH_SERVICE_URL is required in production/
  );
});

test("A4.2 — Public POST /api/v1/auth/refresh rotates tokens via api-user -> auth-service IPC & rejects replay", async () => {
  const { userId, rawRefreshToken } = await seedVerifiedUserAndRefresh();
  const authClient = new HttpAuthServiceClient({
    baseUrl: "http://127.0.0.1:4104",
    sharedAuthToken: AUTH_IPC_TOKEN,
  });
  const app = buildStandaloneApiApp(authClient);

  const res = await request(app)
    .post("/api/v1/auth/refresh")
    .set("User-Agent", "WaveA4-Client/1.0")
    .send({ refreshToken: rawRefreshToken });

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.ok(res.body.data.tokens.accessToken);
  assert.ok(res.body.data.tokens.refreshToken);
  assert.notEqual(res.body.data.tokens.refreshToken, rawRefreshToken);
  assert.equal(res.headers["x-auth-service-token"], undefined, "IPC secret must never be returned to browser");
  assert.ok(!JSON.stringify(res.body).includes(AUTH_IPC_TOKEN), "IPC secret must never appear in response body");

  // Replaying the old refresh token through public api-user returns 401 REFRESH_TOKEN_REPLAY and zero tokens
  const replay = await request(app)
    .post("/api/v1/auth/refresh")
    .send({ refreshToken: rawRefreshToken });
  assert.equal(replay.status, 401);
  assert.equal(replay.body.code, "REFRESH_TOKEN_REPLAY");
  assert.equal(replay.body.data, undefined);

  // Verify access token minted by auth-service is valid for Nonce Broker verified actor flow!
  // (First mint a fresh user+token without replay bump)
  const fresh = await seedVerifiedUserAndRefresh();
  const rFresh = await request(app)
    .post("/api/v1/auth/refresh")
    .send({ refreshToken: fresh.rawRefreshToken });
  assert.equal(rFresh.status, 200);

  const meRes = await request(app)
    .get("/api/v1/users/me")
    .set("Authorization", `Bearer ${rFresh.body.data.tokens.accessToken}`);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.success, true);
  assert.equal(meRes.body.data.id, fresh.userId);
  assert.notEqual(userId, fresh.userId);
});

test("A4.3 — Invalid IPC credentials fail closed with 503 AUTH_SERVICE_IPC_FAILED and issue zero tokens", async () => {
  const { rawRefreshToken } = await seedVerifiedUserAndRefresh();
  const badAuthClient = new HttpAuthServiceClient({
    baseUrl: "http://127.0.0.1:4104",
    sharedAuthToken: "z".repeat(48),
  });
  const app = buildStandaloneApiApp(badAuthClient);

  const res = await request(app)
    .post("/api/v1/auth/refresh")
    .send({ refreshToken: rawRefreshToken });
  assert.equal(res.status, 503);
  assert.equal(res.body.code, "AUTH_SERVICE_IPC_FAILED");
  assert.equal(res.body.data, undefined);
});

test("A4.4 — Unreachable Auth Service fails closed with 503 AUTH_SERVICE_UNREACHABLE (no userPrisma fallback)", async () => {
  const { rawRefreshToken } = await seedVerifiedUserAndRefresh();
  const deadClient = new HttpAuthServiceClient({
    baseUrl: "http://127.0.0.1:4199",
    timeoutMs: 800,
    sharedAuthToken: AUTH_IPC_TOKEN,
  });
  const app = buildStandaloneApiApp(deadClient);

  const res = await request(app)
    .post("/api/v1/auth/refresh")
    .send({ refreshToken: rawRefreshToken });
  assert.equal(res.status, 503);
  assert.equal(res.body.code, "AUTH_SERVICE_UNREACHABLE");
  assert.equal(res.body.data, undefined);
});

test("A4.5 — Timeout, oversized response, and malformed JSON from Auth Service all fail closed with 503", async () => {
  let mode: "timeout" | "oversized" | "malformed" = "timeout";
  const mockServer = http.createServer((_req, res) => {
    if (mode === "timeout") {
      // Never reply before timeout
      return;
    }
    if (mode === "oversized") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("a".repeat(128 * 1024));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end("{not-valid-json");
  });

  await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", () => resolve()));
  const addr = mockServer.address() as { port: number };
  try {
    const client = new HttpAuthServiceClient({
      baseUrl: `http://127.0.0.1:${addr.port}`,
      timeoutMs: 250,
      maxResponseBytes: 4096,
      sharedAuthToken: AUTH_IPC_TOKEN,
    });
    const app = buildStandaloneApiApp(client);
    const dummyToken = generateSecureToken(48);

    mode = "timeout";
    const rTimeout = await request(app).post("/api/v1/auth/refresh").send({ refreshToken: dummyToken });
    assert.equal(rTimeout.status, 503);
    assert.equal(rTimeout.body.code, "AUTH_SERVICE_TIMEOUT");

    mode = "oversized";
    const rBig = await request(app).post("/api/v1/auth/refresh").send({ refreshToken: dummyToken });
    assert.equal(rBig.status, 503);
    assert.equal(rBig.body.code, "AUTH_SERVICE_RESPONSE_TOO_LARGE");

    mode = "malformed";
    const rBad = await request(app).post("/api/v1/auth/refresh").send({ refreshToken: dummyToken });
    assert.equal(rBad.status, 503);
    assert.equal(rBad.body.code, "AUTH_SERVICE_MALFORMED_RESPONSE");
  } finally {
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  }
});

test("A4.6 — Standalone api-user fails closed on unmigrated auth routes & teacher onboard (ZERO userPrisma fallback)", async () => {
  const app = buildStandaloneApiApp(undefined);

  const rRefresh = await request(app)
    .post("/api/v1/auth/refresh")
    .send({ refreshToken: generateSecureToken(48) });
  assert.equal(rRefresh.status, 503);
  assert.equal(rRefresh.body.code, "AUTH_SERVICE_UNAVAILABLE");

  const rLogin = await request(app)
    .post("/api/v1/auth/login")
    .send({ email: "nobody@example.com", password: "StrongPassword123!" });
  assert.equal(rLogin.status, 503);
  assert.equal(rLogin.body.code, "AUTH_SERVICE_UNAVAILABLE");

  const rRegister = await request(app)
    .post("/api/v1/auth/register")
    .send({
      email: "student@example.com",
      password: "StrongPassword123!",
      firstName: "Ada",
      lastName: "Lovelace",
      role: "STUDENT",
    });
  assert.equal(rRegister.status, 503);
  assert.equal(rRegister.body.code, "AUTH_SERVICE_FLOW_NOT_IMPLEMENTED");

  const rOnboard = await request(app)
    .post("/api/v1/teachers/onboard")
    .send({
      email: "tutor@example.com",
      password: "StrongPassword123!",
      firstName: "Jane",
      lastName: "Doe",
      studioName: "Jane Studio",
      slug: "jane-studio-a4",
    });
  assert.equal(rOnboard.status, 503);
  assert.equal(rOnboard.body.code, "AUTH_SERVICE_FLOW_NOT_IMPLEMENTED");
});
