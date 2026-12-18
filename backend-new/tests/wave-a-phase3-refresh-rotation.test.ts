import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { Writable } from "node:stream";
import test, { after, before } from "node:test";
import jwt from "jsonwebtoken";
import pino from "pino";
import pg from "pg";
import request from "supertest";
import { AUTH_SERVICE_IPC_HEADER, RunningAuthService, startAuthServiceServer } from "../src/auth-service";
import { loadAuthServiceConfig } from "../src/config/auth-service-env";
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

const AUTH_DB_URL = `postgresql://newtoz_auth_role@127.0.0.1:${PG_PORT}/${DB}`;
const SHARED_IPC_TOKEN = "r".repeat(48);
const JWT_SECRET = "s".repeat(48);
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-api";

const RUN_TAG = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const TENANT_ID = "10000000-0000-4000-8000-000000000001";

let running: RunningAuthService | null = null;
let adminClient: pg.Client | null = null;
const createdUserIds: string[] = [];
const logLines: string[] = [];

async function seedTestUser(opts: {
  label: string;
  isActive?: boolean;
  emailVerified?: boolean;
}): Promise<{ userId: string; email: string }> {
  assert.ok(adminClient);
  const userId = crypto.randomUUID();
  const email = `a3_${opts.label}_${RUN_TAG}@example.com`;
  await adminClient.query(
    `INSERT INTO public."User"
       (id, tenant_id, email, password_hash, first_name, last_name, role, is_active, email_verified, must_change_password, token_version, created_at, updated_at)
     VALUES
       ($1::uuid, $2::uuid, $3, 'dummy_not_used_in_refresh', 'Phase', 'A3', 'STUDENT'::public."Role", $4, $5, FALSE, 0, NOW(), NOW())`,
    [userId, TENANT_ID, email, opts.isActive ?? true, opts.emailVerified ?? true]
  );
  createdUserIds.push(userId);
  return { userId, email };
}

async function seedRefreshToken(opts: {
  userId: string;
  familyId?: string;
  expiresInMs?: number;
  revokedAt?: Date | null;
}): Promise<{ rawToken: string; tokenHash: string; familyId: string }> {
  assert.ok(adminClient);
  const rawToken = generateSecureToken(48);
  const tokenHash = sha256Hex(rawToken);
  const familyId = opts.familyId ?? crypto.randomUUID();
  const expiresAt = new Date(Date.now() + (opts.expiresInMs ?? 14 * 24 * 60 * 60 * 1000));
  await adminClient.query(
    `INSERT INTO public."RefreshToken" (id, user_id, token_hash, family_id, expires_at, revoked_at, created_at)
     VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5::timestamptz, $6::timestamptz, NOW())`,
    [crypto.randomUUID(), opts.userId, tokenHash, familyId, expiresAt, opts.revokedAt ?? null]
  );
  return { rawToken, tokenHash, familyId };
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
  assert.equal(dbCheck.rows[0].db, DB, "SAFETY_ABORT: unexpected database target");

  // Ensure PLATFORM_COMMON tenant exists
  await adminClient.query(`
    INSERT INTO public."Tenant" (id, name, slug, type, status, plan, created_at, updated_at)
    VALUES ('${TENANT_ID}', 'Newtoz Common', 'platform-common', 'PLATFORM_COMMON', 'ACTIVE', 'FREE', NOW(), NOW())
    ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE', deleted_at = NULL
  `);

  const logStream = new Writable({
    write(chunk, _enc, cb) {
      logLines.push(chunk.toString("utf8"));
      cb();
    },
  });
  const capturedLogger = pino(
    {
      name: "newtoz-auth-service-test",
      level: "debug",
      redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
    },
    logStream
  );

  const cfg = loadAuthServiceConfig({
    NODE_ENV: "test",
    AUTH_SERVICE_PORT: "4103",
    AUTH_SERVICE_HOST: "127.0.0.1",
    AUTH_DATABASE_URL: AUTH_DB_URL,
    JWT_SECRET,
    JWT_ISSUER,
    JWT_AUDIENCE,
    AUTH_SERVICE_SHARED_AUTH_TOKEN: SHARED_IPC_TOKEN,
    LOG_LEVEL: "debug",
  });
  running = await startAuthServiceServer(cfg, { logger: capturedLogger });
});

after(async () => {
  if (running) {
    await running.stop();
    running = null;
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

test("A3.1 — Successful atomic refresh rotation issues new token pair, revokes old hash & preserves family", async () => {
  assert.ok(running && adminClient);
  const { userId } = await seedTestUser({ label: "ok" });
  const initial = await seedRefreshToken({ userId });

  const res = await request(running.app)
    .post("/internal/auth/refresh")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
    .send({ refreshToken: initial.rawToken, userAgent: "A3-Test/1.0", ipAddress: "127.0.0.1" });

  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.ok(res.body.data.tokens.accessToken);
  assert.ok(res.body.data.tokens.refreshToken);
  assert.notEqual(res.body.data.tokens.refreshToken, initial.rawToken);
  assert.equal(res.body.data.tokens.expiresInSeconds, 900);

  const decoded = jwt.verify(res.body.data.tokens.accessToken, JWT_SECRET, {
    algorithms: ["HS256"],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  }) as jwt.JwtPayload;
  assert.equal(decoded.sub, userId);
  assert.equal(decoded.role, "STUDENT");
  assert.equal(decoded.tenantId, TENANT_ID);
  assert.equal(decoded.tokenVersion, 0);
  assert.ok(typeof decoded.jti === "string" && decoded.jti.length > 0);

  // Old row revoked; new row active in same family
  const rows = await adminClient.query(
    `SELECT token_hash, family_id, revoked_at FROM public."RefreshToken" WHERE user_id = $1::uuid ORDER BY created_at ASC`,
    [userId]
  );
  assert.equal(rows.rows.length, 2);
  assert.equal(rows.rows[0].token_hash, initial.tokenHash);
  assert.notEqual(rows.rows[0].revoked_at, null);
  assert.equal(rows.rows[1].token_hash, sha256Hex(res.body.data.tokens.refreshToken));
  assert.equal(rows.rows[1].revoked_at, null);
  assert.equal(rows.rows[1].family_id, initial.familyId);

  // Second sequential rotation with the newly issued token also succeeds
  const res2 = await request(running.app)
    .post("/internal/auth/refresh")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
    .send({ refreshToken: res.body.data.tokens.refreshToken });
  assert.equal(res2.status, 200);
  assert.notEqual(res2.body.data.tokens.refreshToken, res.body.data.tokens.refreshToken);
});

test("A3.2 — Two simultaneous refresh requests on same token: strictly 1 ROTATED, 1 REUSE_DETECTED + family revoked", async () => {
  assert.ok(running && adminClient);
  const { userId } = await seedTestUser({ label: "concurrent" });
  const initial = await seedRefreshToken({ userId });

  const [r1, r2] = await Promise.all([
    request(running.app)
      .post("/internal/auth/refresh")
      .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
      .send({ refreshToken: initial.rawToken, userAgent: "race-1", ipAddress: "127.0.0.1" }),
    request(running.app)
      .post("/internal/auth/refresh")
      .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
      .send({ refreshToken: initial.rawToken, userAgent: "race-2", ipAddress: "127.0.0.1" }),
  ]);

  const statuses = [r1.status, r2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 401], `Expected exactly one 200 and one 401, got ${JSON.stringify(statuses)}`);

  const winner = r1.status === 200 ? r1 : r2;
  const loser = r1.status === 401 ? r1 : r2;
  assert.equal(loser.body.code, "REFRESH_TOKEN_REPLAY");
  assert.equal(loser.body.data, undefined);

  // Because loser triggered REUSE_DETECTED, the entire family is now revoked and token_version bumped
  const activeCount = await adminClient.query(
    `SELECT COUNT(*)::int AS cnt FROM public."RefreshToken" WHERE family_id = $1::uuid AND revoked_at IS NULL`,
    [initial.familyId]
  );
  assert.equal(activeCount.rows[0].cnt, 0, "All tokens in family must be revoked after concurrent replay");

  const userVer = await adminClient.query(`SELECT token_version FROM public."User" WHERE id = $1::uuid`, [userId]);
  assert.equal(userVer.rows[0].token_version, 1, "User.token_version must increment on reuse detection");

  // Winner's minted refresh token is also now revoked and rejected as replay
  const followUp = await request(running.app)
    .post("/internal/auth/refresh")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
    .send({ refreshToken: winner.body.data.tokens.refreshToken });
  assert.equal(followUp.status, 401);
  assert.equal(followUp.body.code, "REFRESH_TOKEN_REPLAY");
  assert.equal(followUp.body.data, undefined);
});

test("A3.3 — Explicit replay of revoked refresh token revokes entire family, bumps token_version & issues no tokens", async () => {
  assert.ok(running && adminClient);
  const { userId } = await seedTestUser({ label: "replay" });
  const familyId = crypto.randomUUID();
  const revokedTok = await seedRefreshToken({ userId, familyId, revokedAt: new Date(Date.now() - 10_000) });
  const activeSibling = await seedRefreshToken({ userId, familyId });

  const res = await request(running.app)
    .post("/internal/auth/refresh")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
    .send({ refreshToken: revokedTok.rawToken });

  assert.equal(res.status, 401);
  assert.equal(res.body.code, "REFRESH_TOKEN_REPLAY");
  assert.equal(res.body.data, undefined);

  const sib = await adminClient.query(
    `SELECT revoked_at FROM public."RefreshToken" WHERE token_hash = $1`,
    [activeSibling.tokenHash]
  );
  assert.notEqual(sib.rows[0].revoked_at, null, "Active sibling in same family must be revoked");

  const userVer = await adminClient.query(`SELECT token_version FROM public."User" WHERE id = $1::uuid`, [userId]);
  assert.equal(userVer.rows[0].token_version, 1);
});

test("A3.4 — Expired refresh token rejected with REFRESH_TOKEN_EXPIRED and zero tokens issued", async () => {
  assert.ok(running);
  const { userId } = await seedTestUser({ label: "expired" });
  const expired = await seedRefreshToken({ userId, expiresInMs: -60_000 });

  const res = await request(running.app)
    .post("/internal/auth/refresh")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
    .send({ refreshToken: expired.rawToken });

  assert.equal(res.status, 401);
  assert.equal(res.body.code, "REFRESH_TOKEN_EXPIRED");
  assert.equal(res.body.data, undefined);
});

test("A3.5 — Invalid/unknown refresh token and malformed body rejected with zero tokens issued", async () => {
  assert.ok(running);
  const unknown = generateSecureToken(48);
  const res = await request(running.app)
    .post("/internal/auth/refresh")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
    .send({ refreshToken: unknown });

  assert.equal(res.status, 401);
  assert.equal(res.body.code, "INVALID_REFRESH_TOKEN");
  assert.equal(res.body.data, undefined);

  const badBody = await request(running.app)
    .post("/internal/auth/refresh")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
    .send({ refreshToken: "short", extraField: "rejected-by-strict" });
  assert.equal(badBody.status, 400);
  assert.equal(badBody.body.code, "VALIDATION_ERROR");
  assert.equal(badBody.body.data, undefined);
});

test("A3.6 — Inactive user rejected with ACCOUNT_INACTIVE_OR_UNVERIFIED and zero tokens issued", async () => {
  assert.ok(running);
  const { userId } = await seedTestUser({ label: "inactive", isActive: false, emailVerified: true });
  const tok = await seedRefreshToken({ userId });

  const res = await request(running.app)
    .post("/internal/auth/refresh")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
    .send({ refreshToken: tok.rawToken });

  assert.equal(res.status, 401);
  assert.equal(res.body.code, "ACCOUNT_INACTIVE_OR_UNVERIFIED");
  assert.equal(res.body.data, undefined);
});

test("A3.7 — Unverified user rejected with ACCOUNT_INACTIVE_OR_UNVERIFIED and zero tokens issued", async () => {
  assert.ok(running);
  const { userId } = await seedTestUser({ label: "unverified", isActive: true, emailVerified: false });
  const tok = await seedRefreshToken({ userId });

  const res = await request(running.app)
    .post("/internal/auth/refresh")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
    .send({ refreshToken: tok.rawToken });

  assert.equal(res.status, 401);
  assert.equal(res.body.code, "ACCOUNT_INACTIVE_OR_UNVERIFIED");
  assert.equal(res.body.data, undefined);
});

test("A3.8 — Database role isolation & IPC auth enforcement on /internal/auth/refresh", async () => {
  assert.ok(running);
  await assert.rejects(
    () => running!.authPrisma.$queryRaw`SELECT id FROM public."RefreshToken" LIMIT 1`,
    (err: unknown) => String(err).includes("42501") || String(err).includes("permission denied")
  );

  const noAuth = await request(running.app)
    .post("/internal/auth/refresh")
    .send({ refreshToken: generateSecureToken(48) });
  assert.equal(noAuth.status, 401);
  assert.equal(noAuth.body.code, "AUTH_IPC_UNAUTHORIZED");
});

test("A3.9 — Zero raw refresh tokens or token hashes leak into logs or error responses", async () => {
  assert.ok(running);
  const sentinelToken = `sentinel_${generateSecureToken(32)}`;
  const sentinelHash = sha256Hex(sentinelToken);

  const res = await request(running.app)
    .post("/internal/auth/refresh")
    .set(AUTH_SERVICE_IPC_HEADER, SHARED_IPC_TOKEN)
    .send({ refreshToken: sentinelToken });
  assert.equal(res.status, 401);

  const bodyStr = JSON.stringify(res.body);
  assert.ok(!bodyStr.includes(sentinelToken), "Raw refresh token leaked in error response");
  assert.ok(!bodyStr.includes(sentinelHash), "Refresh token hash leaked in error response");

  const combinedLogs = logLines.join("\n");
  assert.ok(!combinedLogs.includes(sentinelToken), "Raw refresh token leaked in logs");
  assert.ok(!combinedLogs.includes(sentinelHash), "Refresh token hash leaked in logs");
  assert.ok(!combinedLogs.includes(SHARED_IPC_TOKEN), "IPC shared token leaked in logs");
});
