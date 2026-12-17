import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import http from "node:http";
import { Writable } from "node:stream";
import test, { after, before } from "node:test";
import pino from "pino";
import pg from "pg";
import request from "supertest";
import { RunningAuthService, startAuthServiceServer } from "../src/auth-service";
import { loadAuthServiceConfig } from "../src/config/auth-service-env";
import { loadApiConfig } from "../src/config/env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { createApp } from "../src/server";
import { HttpAuthServiceClient } from "../src/services/auth-service/ipc.client";
import { loadBrokerConfig } from "../src/services/nonce-broker/config";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { createNonceBrokerApp, startNonceBrokerServer } from "../src/services/nonce-broker/server";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";
import { generateSecureToken, sha256Hex } from "../src/utils/crypto";
import { REDACT_PATHS } from "../src/utils/logger";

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

const AUTH_IPC_TOKEN = "a".repeat(48);
const BROKER_IPC_TOKEN = "b".repeat(48);
const JWT_SECRET = "j".repeat(48);
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const HMAC_KEY_ID = "wave_a5_key_v1";
const HMAC_SECRET = "0123456789abcdef0123456789abcdef_wave_a5";

const RUN_TAG = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const TENANT_ID = "10000000-0000-4000-8000-000000000001";

let authServiceRuntime: RunningAuthService | null = null;
let brokerRuntime: { server: http.Server; brokerPrisma: ReturnType<typeof createPrismaClient> } | null = null;
let userPrisma: ReturnType<typeof createPrismaClient> | null = null;
let adminClient: pg.Client | null = null;
const createdUserIds: string[] = [];
const authLogLines: string[] = [];

async function seedPgCryptoUser(opts: {
  label: string;
  plainPassword: string;
  isActive?: boolean;
  emailVerified?: boolean;
}): Promise<{ userId: string; email: string }> {
  assert.ok(adminClient);
  const userId = crypto.randomUUID();
  const email = `a5_${opts.label}_${RUN_TAG}@example.com`;
  await adminClient.query(
    `INSERT INTO public."User"
       (id, tenant_id, email, password_hash, first_name, last_name, role, is_active, email_verified, must_change_password, token_version, created_at, updated_at)
     VALUES (
       $1::uuid,
       $2::uuid,
       $3,
       security_internal.crypt(
         pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to($4, 'UTF8')), 'base64'),
         security_internal.gen_salt('bf', 12)
       ),
       'Phase',
       'A5',
       'STUDENT'::public."Role",
       $5,
       $6,
       FALSE,
       0,
       NOW(),
       NOW()
     )`,
    [userId, TENANT_ID, email, opts.plainPassword, opts.isActive ?? true, opts.emailVerified ?? true]
  );
  createdUserIds.push(userId);
  return { userId, email };
}

async function seedPurposeToken(opts: {
  userId: string;
  purpose: "EMAIL_VERIFY" | "PASSWORD_RESET";
  expiresInMs: number;
}): Promise<{ rawToken: string; tokenHash: string }> {
  assert.ok(adminClient);
  const rawToken = generateSecureToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + opts.expiresInMs);
  await adminClient.query(
    `INSERT INTO public."EmailVerificationToken" (id, tenant_id, user_id, purpose, token_hash, expires_at, created_at)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::public."TokenPurpose", $5, $6::timestamptz, NOW())`,
    [crypto.randomUUID(), TENANT_ID, opts.userId, opts.purpose, tokenHash, expiresAt]
  );
  return { rawToken, tokenHash };
}

function buildStandaloneApi(authServiceClient?: HttpAuthServiceClient) {
  assert.ok(userPrisma);
  const config = loadApiConfig({
    NODE_ENV: "test",
    DATABASE_URL: USER_DB_URL,
    NONCE_BROKER_URL: "http://127.0.0.1:4107",
    NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
    JWT_SECRET,
    JWT_ISSUER,
    JWT_AUDIENCE,
    LOG_LEVEL: "silent",
  });
  const brokerClient = new HttpNonceBrokerClient({
    baseUrl: "http://127.0.0.1:4107",
    sharedAuthToken: BROKER_IPC_TOKEN,
  });
  return createApp({
    config,
    userPrisma,
    authServiceClient,
    brokerClient,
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
    {
      name: "newtoz-auth-service-a5",
      level: "debug",
      redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
    },
    logStream
  );

  const authCfg = loadAuthServiceConfig({
    NODE_ENV: "test",
    AUTH_SERVICE_PORT: "4106",
    AUTH_SERVICE_HOST: "127.0.0.1",
    AUTH_DATABASE_URL: AUTH_DB_URL,
    JWT_SECRET,
    JWT_ISSUER,
    JWT_AUDIENCE,
    AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
    LOG_LEVEL: "debug",
  });
  authServiceRuntime = await startAuthServiceServer(authCfg, { logger: capturedLogger });

  brokerRuntime = startNonceBrokerServer({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    NONCE_BROKER_PORT: 4107,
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
      await adminClient.query(`DELETE FROM public."RevokedToken" WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await adminClient.query(`DELETE FROM public."RefreshToken" WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await adminClient.query(`DELETE FROM public."EmailVerificationToken" WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await adminClient.query(`DELETE FROM public."User" WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    await adminClient.end();
    adminClient = null;
  }
  execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-m", "fast", "stop"], { stdio: "ignore" });
});

test("A5.1 — Login via api-user -> auth-service succeeds for verified user and rejects wrong password, inactive, and unverified", async () => {
  const pw = "StrongPassA5!123";
  const verified = await seedPgCryptoUser({ label: "login_ok", plainPassword: pw, isActive: true, emailVerified: true });
  const inactive = await seedPgCryptoUser({ label: "login_inact", plainPassword: pw, isActive: false, emailVerified: true });
  const unverified = await seedPgCryptoUser({ label: "login_unver", plainPassword: pw, isActive: true, emailVerified: false });

  const authClient = new HttpAuthServiceClient({ baseUrl: "http://127.0.0.1:4106", sharedAuthToken: AUTH_IPC_TOKEN });
  const app = buildStandaloneApi(authClient);

  const ok = await request(app).post("/api/v1/auth/login").send({ email: verified.email, password: pw });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.success, true);
  assert.equal(ok.body.data.user.id, verified.userId);
  assert.equal(ok.body.data.user.emailVerified, true);
  assert.ok(ok.body.data.tokens.accessToken);
  assert.ok(ok.body.data.tokens.refreshToken);

  // Verify access token works with Nonce Broker verified actor flow
  const me = await request(app)
    .get("/api/v1/users/me")
    .set("Authorization", `Bearer ${ok.body.data.tokens.accessToken}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.data.id, verified.userId);

  for (const [email, password] of [
    [verified.email, "WrongPassword!999"],
    [inactive.email, pw],
    [unverified.email, pw],
    ["nonexistent_a5@example.com", pw],
  ]) {
    const fail = await request(app).post("/api/v1/auth/login").send({ email, password });
    assert.equal(fail.status, 401);
    assert.equal(fail.body.code, "INVALID_CREDENTIALS");
    assert.equal(fail.body.data, undefined);
  }
});

test("A5.2 — Logout via api-user -> auth-service revokes access JWT & refresh token and handles repeat logout safely", async () => {
  const pw = "LogoutPassA5!123";
  const user = await seedPgCryptoUser({ label: "logout", plainPassword: pw });
  const authClient = new HttpAuthServiceClient({ baseUrl: "http://127.0.0.1:4106", sharedAuthToken: AUTH_IPC_TOKEN });
  const app = buildStandaloneApi(authClient);

  const login = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: pw });
  assert.equal(login.status, 200);
  const { accessToken, refreshToken } = login.body.data.tokens;

  const logoutRes = await request(app)
    .post("/api/v1/auth/logout")
    .set("Authorization", `Bearer ${accessToken}`)
    .send({ refreshToken });
  assert.equal(logoutRes.status, 200);
  assert.equal(logoutRes.body.data.loggedOut, true);

  // Revoked access JWT is immediately rejected by Nonce Broker
  const meAfter = await request(app)
    .get("/api/v1/users/me")
    .set("Authorization", `Bearer ${accessToken}`);
  assert.equal(meAfter.status, 401);

  // Revoked refresh token cannot be reused
  const refAfter = await request(app).post("/api/v1/auth/refresh").send({ refreshToken });
  assert.equal(refAfter.status, 401);
  assert.equal(refAfter.body.code, "REFRESH_TOKEN_REPLAY");

  // Repeat logout with already-revoked tokens is idempotent/safe
  const repeatLogout = await request(app)
    .post("/api/v1/auth/logout")
    .set("Authorization", `Bearer ${accessToken}`)
    .send({ refreshToken });
  assert.equal(repeatLogout.status, 200);
});

test("A5.3 — Email verification via api-user -> auth-service enforces single-use and expiry", async () => {
  const pw = "VerifyPassA5!123";
  const user = await seedPgCryptoUser({ label: "verify", plainPassword: pw, emailVerified: false });
  const validTok = await seedPurposeToken({ userId: user.userId, purpose: "EMAIL_VERIFY", expiresInMs: 600_000 });
  const expiredTok = await seedPurposeToken({ userId: user.userId, purpose: "EMAIL_VERIFY", expiresInMs: -60_000 });

  const authClient = new HttpAuthServiceClient({ baseUrl: "http://127.0.0.1:4106", sharedAuthToken: AUTH_IPC_TOKEN });
  const app = buildStandaloneApi(authClient);

  // Expired token rejected
  const expRes = await request(app).post("/api/v1/auth/verify-email").send({ token: expiredTok.rawToken });
  assert.equal(expRes.status, 400);
  assert.equal(expRes.body.code, "INVALID_VERIFICATION_TOKEN");

  // Valid token succeeds
  const okRes = await request(app).post("/api/v1/auth/verify-email").send({ token: validTok.rawToken });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.data.user.id, user.userId);
  assert.equal(okRes.body.data.user.emailVerified, true);

  // Replay of same token rejected
  const replayRes = await request(app).post("/api/v1/auth/verify-email").send({ token: validTok.rawToken });
  assert.equal(replayRes.status, 400);
  assert.equal(replayRes.body.code, "INVALID_VERIFICATION_TOKEN");

  // Now user can log in!
  const loginRes = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: pw });
  assert.equal(loginRes.status, 200);
});

test("A5.4 — Password reset via api-user -> auth-service enforces single-use, expiry, session revocation & new password", async () => {
  const oldPw = "OldResetPassA5!1";
  const newPw = "NewResetPassA5!2";
  const user = await seedPgCryptoUser({ label: "reset", plainPassword: oldPw });
  const validTok = await seedPurposeToken({ userId: user.userId, purpose: "PASSWORD_RESET", expiresInMs: 600_000 });
  const expiredTok = await seedPurposeToken({ userId: user.userId, purpose: "PASSWORD_RESET", expiresInMs: -60_000 });

  const authClient = new HttpAuthServiceClient({ baseUrl: "http://127.0.0.1:4106", sharedAuthToken: AUTH_IPC_TOKEN });
  const app = buildStandaloneApi(authClient);

  const loginBefore = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: oldPw });
  assert.equal(loginBefore.status, 200);
  const oldTokens = loginBefore.body.data.tokens;

  // Expired reset token rejected
  const expRes = await request(app)
    .post("/api/v1/auth/reset-password")
    .send({ token: expiredTok.rawToken, newPassword: newPw });
  assert.equal(expRes.status, 400);
  assert.equal(expRes.body.code, "INVALID_RESET_TOKEN");

  // Valid reset token succeeds
  const okRes = await request(app)
    .post("/api/v1/auth/reset-password")
    .send({ token: validTok.rawToken, newPassword: newPw });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.data.passwordReset, true);

  // Replay rejected
  const replayRes = await request(app)
    .post("/api/v1/auth/reset-password")
    .send({ token: validTok.rawToken, newPassword: "AnotherPassA5!3" });
  assert.equal(replayRes.status, 400);
  assert.equal(replayRes.body.code, "INVALID_RESET_TOKEN");

  // Old JWT rejected by Nonce Broker due to token_version++
  const meOld = await request(app)
    .get("/api/v1/users/me")
    .set("Authorization", `Bearer ${oldTokens.accessToken}`);
  assert.equal(meOld.status, 401);

  // Old refresh token rejected
  const refOld = await request(app).post("/api/v1/auth/refresh").send({ refreshToken: oldTokens.refreshToken });
  assert.equal(refOld.status, 401);

  // Old password rejected, new password succeeds
  const loginOld = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: oldPw });
  assert.equal(loginOld.status, 401);

  const loginNew = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: newPw });
  assert.equal(loginNew.status, 200);
});

test("A5.5 — Nonce Broker hardening rejects wrong DB roles, unauthenticated prod IPC, and fail-closed unauthenticated app", async () => {
  const baseEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    BROKER_DATABASE_URL: BROKER_DB_URL,
    CONTEXT_HMAC_KEY_ID: HMAC_KEY_ID,
    CONTEXT_HMAC_SECRET: HMAC_SECRET,
    JWT_SECRET,
    NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_IPC_TOKEN,
  };

  for (const wrongRole of [
    "postgres",
    "newtoz_worker_role",
    "newtoz_user_role",
    "newtoz_admin_role",
    "newtoz_superadmin_role",
    "newtoz_security_owner",
    "newtoz_auth_role",
  ]) {
    assert.throws(
      () =>
        loadBrokerConfig({
          ...baseEnv,
          BROKER_DATABASE_URL: `postgresql://${wrongRole}@127.0.0.1:${PG_PORT}/${DB}`,
        }),
      /must connect exclusively as 'newtoz_broker_role'/
    );
  }

  // Production without mTLS or shared token must fail closed
  assert.throws(
    () =>
      loadBrokerConfig({
        NODE_ENV: "production",
        BROKER_DATABASE_URL: BROKER_DB_URL,
        CONTEXT_HMAC_KEY_ID: HMAC_KEY_ID,
        CONTEXT_HMAC_SECRET: HMAC_SECRET,
        JWT_SECRET,
      }),
    /requires mTLS or NONCE_BROKER_SHARED_AUTH_TOKEN in production/
  );

  // Unauthenticated broker app with allowUnauthenticatedIpc=false returns 503 BROKER_IPC_MISCONFIGURED
  const unauthApp = createNonceBrokerApp({
    brokerService: {} as NonceBrokerService,
    allowUnauthenticatedIpc: false,
  });
  const res = await request(unauthApp)
    .post("/internal/bind-nonce")
    .send({ token: "a".repeat(32), targetTxid: "12345" });
  assert.equal(res.status, 503);
  assert.equal(res.body.code, "BROKER_IPC_MISCONFIGURED");
});

test("A5.6 — Auth Service bad IPC creds, unavailable, timeout & zero raw secret/token leakage in logs", async () => {
  const badClient = new HttpAuthServiceClient({ baseUrl: "http://127.0.0.1:4106", sharedAuthToken: "z".repeat(48) });
  const badApp = buildStandaloneApi(badClient);
  const badRes = await request(badApp)
    .post("/api/v1/auth/login")
    .send({ email: "x@example.com", password: "SecretPasswordSentinel!99" });
  assert.equal(badRes.status, 503);
  assert.equal(badRes.body.code, "AUTH_SERVICE_IPC_FAILED");

  const deadClient = new HttpAuthServiceClient({
    baseUrl: "http://127.0.0.1:4198",
    timeoutMs: 300,
    sharedAuthToken: AUTH_IPC_TOKEN,
  });
  const deadApp = buildStandaloneApi(deadClient);
  const deadRes = await request(deadApp)
    .post("/api/v1/auth/verify-email")
    .send({ token: `verify_sentinel_${generateSecureToken(24)}` });
  assert.equal(deadRes.status, 503);
  assert.equal(deadRes.body.code, "AUTH_SERVICE_UNREACHABLE");

  // Confirm no raw password, reset token, or IPC token leaked into auth-service logs
  const logsJoined = authLogLines.join("\n");
  assert.ok(!logsJoined.includes("StrongPassA5!123"), "Password leaked in logs");
  assert.ok(!logsJoined.includes("NewResetPassA5!2"), "Reset password leaked in logs");
  assert.ok(!logsJoined.includes(AUTH_IPC_TOKEN), "IPC shared token leaked in logs");
});
