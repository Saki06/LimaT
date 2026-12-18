import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import pg from "pg";
import request from "supertest";
import { PrismaClient, Role, TokenPurpose } from "../generated/prisma-client";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { errorHandlerMiddleware } from "../src/middleware/error-handler";
import { createAuthRateLimiter, createStrictEmailAuthRateLimiter } from "../src/middleware/rate-limit";
import { AuthController } from "../src/modules/auth/auth.controller";
import { AuthRepository } from "../src/modules/auth/auth.repository";
import { createAuthRouter } from "../src/modules/auth/auth.routes";
import { AuthService } from "../src/modules/auth/auth.service";
import { ChallengeOutboxProcessor } from "../src/infrastructure/queues/challenge-outbox.worker";
import { OutboxTokenCipher } from "../src/infrastructure/crypto/outbox-crypto";
import {
  EmailDeliveryAdapter,
  EmailDeliveryResult,
  InMemoryEmailDeliveryAdapter,
  PasswordResetEmailPayload,
  VerificationEmailPayload,
} from "../src/utils/email.adapter";
import { hashPassword, sha256Hex } from "../src/utils/crypto";

const PG_HOST = process.env.TEST_PG_HOST || "127.0.0.1";
const PG_PORT = Number(process.env.TEST_PG_PORT || 55433);
const PG_DB = process.env.TEST_PG_DB || "newtoz_step_c_e2e";

const JWT_SECRET = "crit02_password_reset_test_jwt_secret_minimum_32_chars";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";

let authPrisma: PrismaClient;
let adminPg: pg.Client;
let tenantId: string;
let emailAdapter: InMemoryEmailDeliveryAdapter;
let authApp: express.Express;

const createdUserIds: string[] = [];

function buildTestAuthApp(options: {
  emailAdapter: EmailDeliveryAdapter;
  emailMax?: number;
  authMax?: number;
}) {
  const repo = new AuthRepository(authPrisma);
  const service = new AuthService({
    repository: repo,
    jwtSecret: JWT_SECRET,
    jwtIssuer: JWT_ISSUER,
    jwtAudience: JWT_AUDIENCE,
    emailAdapter: options.emailAdapter,
  });
  const controller = new AuthController(service);
  const router = createAuthRouter(
    controller,
    (_req, _res, next) => next(),
    createAuthRateLimiter(undefined, { max: options.authMax ?? 100, windowMs: 60_000 }),
    createStrictEmailAuthRateLimiter(undefined, { max: options.emailMax ?? 100, windowMs: 60_000 })
  );

  const app = express();
  app.use(express.json());
  app.use("/api/v1/auth", router);
  app.use(errorHandlerMiddleware);
  return app;
}

async function createTestUser(email: string, plainPassword: string): Promise<{ id: string; email: string }> {
  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(plainPassword);
  await adminPg.query(
    `INSERT INTO public."User" (
      id, tenant_id, email, password_hash, first_name, last_name, role,
      is_active, email_verified, token_version, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, 'Reset', 'Tester', $5::"Role", true, true, 0, NOW(), NOW())`,
    [id, tenantId, email.toLowerCase(), passwordHash, Role.STUDENT]
  );
  createdUserIds.push(id);
  return { id, email: email.toLowerCase() };
}

describe("CRIT-02 — Secure Password Reset (Cryptographic Token + Email Reset Link)", () => {
  before(async () => {
    adminPg = new pg.Client({ host: PG_HOST, port: PG_PORT, user: "postgres", database: PG_DB });
    await adminPg.connect();

    const tenantRes = await adminPg.query(
      `SELECT id FROM public."Tenant" WHERE deleted_at IS NULL AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1`
    );
    assert.ok(tenantRes.rows[0]?.id, "Expected at least one active tenant in local PG17 test DB");
    tenantId = tenantRes.rows[0].id;

    authPrisma = createPrismaClient(`postgresql://newtoz_worker_role@${PG_HOST}:${PG_PORT}/${PG_DB}?schema=public`);
    emailAdapter = new InMemoryEmailDeliveryAdapter();
    authApp = buildTestAuthApp({ emailAdapter });
  });

  after(async () => {
    try {
      if (createdUserIds.length > 0) {
        await adminPg.query(`DELETE FROM public."EmailVerificationToken" WHERE user_id = ANY($1::uuid[])`, [
          createdUserIds,
        ]);
        await adminPg.query(`DELETE FROM public."RefreshToken" WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
        await adminPg.query(`DELETE FROM public."RevokedToken" WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
        await adminPg.query(`DELETE FROM public."User" WHERE id = ANY($1::uuid[])`, [createdUserIds]);
      }
    } finally {
      await disconnectPrismaClients([authPrisma]);
      await adminPg.end();
    }
  });

  it("1. Valid password reset request issues 256-bit token, stores SHA-256 hash only, and delivers reset email", async () => {
    const email = `crit02-valid-${Date.now()}@example.com`;
    const user = await createTestUser(email, "OldPass123!");

    const beforeCount = emailAdapter.sent.length;
    const res = await request(authApp).post("/api/v1/auth/forgot-password").send({ email });
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.accepted, true);

    assert.equal(emailAdapter.sent.length, beforeCount + 1);
    const mail = emailAdapter.sent[emailAdapter.sent.length - 1];
    assert.equal(mail.kind, "PASSWORD_RESET");
    assert.equal(mail.to, email);
    assert.match(mail.token, /^[a-f0-9]{64}$/, "Token must be 256-bit (64 hex chars)");

    // Verify DB stores SHA-256 hash only (never plaintext token)
    const dbTokens = await adminPg.query(
      `SELECT token_hash, purpose, consumed_at, expires_at FROM public."EmailVerificationToken" WHERE user_id = $1`,
      [user.id]
    );
    assert.equal(dbTokens.rows.length, 1);
    assert.equal(dbTokens.rows[0].token_hash, sha256Hex(mail.token));
    assert.notEqual(dbTokens.rows[0].token_hash, mail.token);
    assert.equal(dbTokens.rows[0].purpose, TokenPurpose.PASSWORD_RESET);
    assert.equal(dbTokens.rows[0].consumed_at, null);
    const remainingMs = new Date(dbTokens.rows[0].expires_at).getTime() - Date.now();
    assert.ok(remainingMs > 35_000 && remainingMs <= 55_000, `Expected ~50s TTL, got ${remainingMs}ms`);
    assert.equal(mail.expiresInSeconds, 50);
  });

  it("2. Unknown email address returns identical enumeration-safe response and sends no email", async () => {
    const unknownEmail = `crit02-unknown-${Date.now()}@example.com`;
    const beforeCount = emailAdapter.sent.length;

    const res = await request(authApp).post("/api/v1/auth/forgot-password").send({ email: unknownEmail });
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.accepted, true);
    assert.equal(
      res.body.message,
      "If an account exists for this email, a password reset link has been sent"
    );
    assert.equal(emailAdapter.sent.length, beforeCount);
  });

  it("3. Invalid token (6-digit OTP and unknown 64-char hex) is rejected with 400", async () => {
    const otpRes = await request(authApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: "123456", newPassword: "NewStrongPass123!" });
    assert.equal(otpRes.status, 400);
    assert.equal(otpRes.body.success, false);

    const bogusHex = crypto.randomBytes(32).toString("hex");
    const bogusRes = await request(authApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: bogusHex, newPassword: "NewStrongPass123!" });
    assert.equal(bogusRes.status, 400);
    assert.equal(bogusRes.body.code, "INVALID_RESET_TOKEN");
  });

  it("4. Expired token is rejected with 400 INVALID_RESET_TOKEN", async () => {
    const email = `crit02-expired-${Date.now()}@example.com`;
    const user = await createTestUser(email, "OldPass123!");

    await request(authApp).post("/api/v1/auth/forgot-password").send({ email }).expect(200);
    const rawToken = emailAdapter.sent[emailAdapter.sent.length - 1].token;

    // Expire token in DB
    await adminPg.query(
      `UPDATE public."EmailVerificationToken" SET expires_at = NOW() - INTERVAL '5 minutes' WHERE user_id = $1`,
      [user.id]
    );

    const res = await request(authApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: "NewStrongPass123!" });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, "INVALID_RESET_TOKEN");
  });

  it("5, 7, 8, 9, 10. Weak password rejected without consuming token; valid reset updates password, revokes sessions, rejects old password, accepts new password, and blocks token reuse", async () => {
    const email = `crit02-lifecycle-${Date.now()}@example.com`;
    const oldPassword = "OldPassword123!";
    const newPassword = "NewPassword456!";
    const user = await createTestUser(email, oldPassword);

    // Login first to verify baseline and create an active refresh token
    const initialLogin = await request(authApp)
      .post("/api/v1/auth/login")
      .send({ email, password: oldPassword })
      .expect(200);
    assert.ok(initialLogin.body.data.tokens?.accessToken || initialLogin.body.data.accessToken);
    assert.ok(initialLogin.body.data.tokens?.refreshToken || initialLogin.body.data.refreshToken);

    // Request password reset
    await request(authApp).post("/api/v1/auth/forgot-password").send({ email }).expect(200);
    const rawToken = emailAdapter.sent[emailAdapter.sent.length - 1].token;

    // 7. Weak password rejected by password policy (token remains unconsumed)
    const weakRes = await request(authApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: "weak" });
    assert.equal(weakRes.status, 400);
    assert.equal(weakRes.body.success, false);

    // 8. Successful password update
    const resetRes = await request(authApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.body.success, true);
    assert.equal(resetRes.body.data.passwordReset, true);

    // Verify token_version incremented and refresh tokens revoked
    const userRow = await adminPg.query(`SELECT token_version FROM public."User" WHERE id = $1`, [user.id]);
    assert.equal(Number(userRow.rows[0].token_version), 1);
    const activeRefresh = await adminPg.query(
      `SELECT COUNT(*)::int AS cnt FROM public."RefreshToken" WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id]
    );
    assert.equal(activeRefresh.rows[0].cnt, 0);

    // 5. Already-used token rejected
    const reuseRes = await request(authApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: rawToken, newPassword: "AnotherPassword789!" });
    assert.equal(reuseRes.status, 400);
    assert.equal(reuseRes.body.code, "INVALID_RESET_TOKEN");

    // 10. Previous password rejected
    const oldLoginRes = await request(authApp)
      .post("/api/v1/auth/login")
      .send({ email, password: oldPassword });
    assert.equal(oldLoginRes.status, 401);

    // 9. Login using the new password succeeds
    const newLoginRes = await request(authApp)
      .post("/api/v1/auth/login")
      .send({ email, password: newPassword });
    assert.equal(newLoginRes.status, 200);
    assert.equal(newLoginRes.body.success, true);
    assert.ok(newLoginRes.body.data.tokens?.accessToken || newLoginRes.body.data.accessToken);
  });

  it("6. Concurrent token reuse attempts allow strictly one success and reject all concurrent duplicates", async () => {
    const email = `crit02-concurrent-${Date.now()}@example.com`;
    await createTestUser(email, "InitialPass123!");

    await request(authApp).post("/api/v1/auth/forgot-password").send({ email }).expect(200);
    const rawToken = emailAdapter.sent[emailAdapter.sent.length - 1].token;

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        request(authApp)
          .post("/api/v1/auth/reset-password")
          .send({ token: rawToken, newPassword: `ConcurrentPass${i}23!` })
      )
    );

    const successes = results.filter((r) => r.status === 200);
    const failures = results.filter((r) => r.status === 400 && r.body.code === "INVALID_RESET_TOKEN");
    assert.equal(successes.length, 1, "Exactly one concurrent reset request must succeed");
    assert.equal(failures.length, 4, "All remaining concurrent requests must be rejected as INVALID_RESET_TOKEN");
  });

  it("11. Rate limiting enforces 429 on /forgot-password and /reset-password", async () => {
    const limitedApp = buildTestAuthApp({
      emailAdapter: new InMemoryEmailDeliveryAdapter(),
      emailMax: 2,
      authMax: 2,
    });

    await request(limitedApp).post("/api/v1/auth/forgot-password").send({ email: "rl1@example.com" }).expect(200);
    await request(limitedApp).post("/api/v1/auth/forgot-password").send({ email: "rl2@example.com" }).expect(200);
    const limitedForgot = await request(limitedApp)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "rl3@example.com" });
    assert.equal(limitedForgot.status, 429);
    assert.equal(limitedForgot.body.code, "EMAIL_AUTH_RATE_LIMITED");

    const bogus = crypto.randomBytes(32).toString("hex");
    await request(limitedApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: bogus, newPassword: "StrongPass123!" })
      .expect(400);
    await request(limitedApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: bogus, newPassword: "StrongPass123!" })
      .expect(400);
    const limitedReset = await request(limitedApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: bogus, newPassword: "StrongPass123!" });
    assert.equal(limitedReset.status, 429);
    assert.equal(limitedReset.body.code, "AUTH_RATE_LIMITED");
  });

  it("12. Email delivery failure in ChallengeOutboxWorker throws retryable error without leaking raw token", async () => {
    const email = `crit02-emailfail-${Date.now()}@example.com`;
    await createTestUser(email, "OldPass123!");

    let capturedRawToken = "";
    const failingAdapter: EmailDeliveryAdapter = {
      async sendVerificationEmail(_payload: VerificationEmailPayload): Promise<EmailDeliveryResult> {
        return { delivered: false, provider: "mock", reason: "SMTP_DOWN" };
      },
      async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<EmailDeliveryResult> {
        capturedRawToken = payload.token;
        return { delivered: false, provider: "mock", reason: "SMTP_CONNECTION_REFUSED" };
      },
    };

    const cipher = new OutboxTokenCipher(
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "v1"
    );
    const worker = new ChallengeOutboxProcessor(authPrisma, cipher, failingAdapter);

    await assert.rejects(
      () => worker.processJob({ kind: "PASSWORD_RESET", deliveryJobId: crypto.randomUUID(), email }),
      (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        assert.match(msg, /SMTP_RETRYABLE_FAILURE/);
        if (capturedRawToken) {
          assert.ok(!msg.includes(capturedRawToken), "Error message must never leak raw reset token");
        }
        return true;
      }
    );
  });
});
