import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import pg from "pg";
import request from "supertest";
import { PrismaClient } from "../generated/prisma-client";
import { ApiEnvConfig, loadApiConfig } from "../src/config/env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { createApp } from "../src/server";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { createNonceBrokerApp } from "../src/services/nonce-broker/server";
import {
  InMemoryEmailDeliveryAdapter,
  UnconfiguredEmailDeliveryAdapter,
} from "../src/utils/email.adapter";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PORT = 55432;
const DB = "newtoz_phase22_test";

const JWT_SECRET = "phase1_auth_remediation_jwt_secret_minimum_32_chars";
const QUIZ_SECRET = "phase1_dedicated_quiz_attempt_signing_secret_32_chars";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_AUTH_TOKEN = "phase1_broker_ipc_shared_secret_token";
const ACTIVE_KEY_ID = "test_key_v2_2026";
const ACTIVE_KEY_SECRET = "fedcba9876543210fedcba9876543210_v2_test_key";

let userPrisma: PrismaClient;
let authPrisma: PrismaClient;
let brokerPrisma: PrismaClient;
let adminPg: pg.Client;
let brokerServer: http.Server;
let emailAdapter: InMemoryEmailDeliveryAdapter;
let apiApp: ReturnType<typeof createApp>;

const createdUserIds: string[] = [];

describe("Phase 1 â€” Critical Authentication & Profile Remediation", () => {
  before(async () => {
    execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PORT}`, "start"], {
      stdio: "ignore",
    });

    adminPg = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", database: DB });
    await adminPg.connect();

    userPrisma = createPrismaClient(`postgresql://newtoz_user_role@127.0.0.1:${PORT}/${DB}?schema=public`);
    authPrisma = createPrismaClient(`postgresql://newtoz_worker_role@127.0.0.1:${PORT}/${DB}?schema=public`);
    brokerPrisma = createPrismaClient(`postgresql://newtoz_broker_role@127.0.0.1:${PORT}/${DB}?schema=public`);

    const brokerService = new NonceBrokerService({
      brokerPrisma,
      jwtSecret: JWT_SECRET,
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
      hmacKeyId: ACTIVE_KEY_ID,
      hmacSecret: ACTIVE_KEY_SECRET,
    });
    const brokerApp = createNonceBrokerApp({
      brokerService,
      sharedAuthToken: BROKER_AUTH_TOKEN,
      requireMtls: false,
    });

    await new Promise<void>((resolve) => {
      brokerServer = brokerApp.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = brokerServer.address();
    const brokerPort = typeof addr === "object" && addr ? addr.port : 0;

    const brokerClient = new HttpNonceBrokerClient({
      baseUrl: `http://127.0.0.1:${brokerPort}`,
      timeoutMs: 3000,
      sharedAuthToken: BROKER_AUTH_TOKEN,
    });

    emailAdapter = new InMemoryEmailDeliveryAdapter();

    const config: ApiEnvConfig = {
      NODE_ENV: "test",
      PORT: 0,
      LOG_LEVEL: "silent",
      DATABASE_URL: `postgresql://newtoz_user_role@127.0.0.1:${PORT}/${DB}?schema=public`,
      JWT_SECRET,
      QUIZ_ATTEMPT_SIGNING_SECRET: QUIZ_SECRET,
      JWT_ISSUER,
      JWT_AUDIENCE,
      NONCE_BROKER_URL: `http://127.0.0.1:${brokerPort}`,
      NONCE_BROKER_TIMEOUT_MS: 3000,
      NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_AUTH_TOKEN,
      REDIS_URL: "redis://127.0.0.1:6379",
      S3_BUCKET: "newtoz-test-bucket",
      S3_REGION: "ap-south-1",
    };

    apiApp = createApp({ config, userPrisma, authPrisma, brokerClient, emailAdapter });
  });

  after(async () => {
    try {
      if (createdUserIds.length > 0) {
        await adminPg.query(`DELETE FROM public."EmailVerificationToken" WHERE user_id = ANY($1::uuid[])`, [
          createdUserIds,
        ]);
        await adminPg.query(`DELETE FROM public."RefreshToken" WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
        await adminPg.query(`DELETE FROM public."RevokedToken" WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
        await adminPg.query(`DELETE FROM public."StudentProfile" WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
        await adminPg.query(`DELETE FROM public."ParentProfile" WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
        await adminPg.query(`DELETE FROM public."User" WHERE id = ANY($1::uuid[])`, [createdUserIds]);
      }
    } catch {
      // Best-effort cleanup
    }

    await adminPg.end().catch(() => {});
    if (brokerServer) {
      await new Promise<void>((resolve) => brokerServer.close(() => resolve()));
    }
    await disconnectPrismaClients([userPrisma, authPrisma, brokerPrisma]);
    try {
      execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "stop", "-m", "fast"], { stdio: "ignore" });
    } catch {
      // ignore
    }
  });

  it("1. Registration auto-provisions StudentProfile & ParentProfile atomically, blocks TEACHER/protected fields & never leaks tokens", async () => {
    // Reject TEACHER registration via /auth/register (must use /teachers/onboard)
    const teacherReg = await request(apiApp)
      .post("/api/v1/auth/register")
      .send({
        email: `blocked_teacher_${crypto.randomUUID().slice(0, 8)}@test.local`,
        password: "Password123",
        firstName: "Blocked",
        lastName: "Teacher",
        role: "TEACHER",
      });
    assert.equal(teacherReg.status, 400);

    // Reject client-supplied protected fields (tenantId / emailVerified)
    const spoofReg = await request(apiApp)
      .post("/api/v1/auth/register")
      .send({
        email: `spoof_${crypto.randomUUID().slice(0, 8)}@test.local`,
        password: "Password123",
        firstName: "Spoof",
        lastName: "Attempt",
        role: "STUDENT",
        emailVerified: true,
      });
    assert.equal(spoofReg.status, 400);

    // Valid STUDENT registration -> creates User + StudentProfile + EmailVerificationToken atomically
    const studentEmail = `p1_student_${crypto.randomUUID().slice(0, 8)}@test.local`;
    emailAdapter.clear();
    const sReg = await request(apiApp)
      .post("/api/v1/auth/register")
      .send({
        email: studentEmail,
        password: "Password123",
        firstName: "Aarav",
        lastName: "Silva",
        role: "STUDENT",
      });
    assert.equal(sReg.status, 201);
    assert.ok(sReg.body.data.studentProfileId);
    assert.equal(sReg.body.data.parentProfileId, null);
    assert.equal("rawVerificationToken" in sReg.body.data, false);
    createdUserIds.push(sReg.body.data.user.id);

    // End-to-end Flow A: newly registered student logs in & accesses GET /api/v1/students/me immediately!
    const sLogin = await request(apiApp)
      .post("/api/v1/auth/login")
      .send({ email: studentEmail, password: "Password123" });
    assert.equal(sLogin.status, 200);
    const sToken = sLogin.body.data.tokens.accessToken;

    const sMe = await request(apiApp).get("/api/v1/students/me").set("Authorization", `Bearer ${sToken}`);
    assert.equal(sMe.status, 200);
    assert.equal(sMe.body.data.id, sReg.body.data.studentProfileId);
    assert.ok(sMe.body.data.studentIdNo.startsWith("NTZ-S-"));
    assert.ok(sMe.body.data.referralCode.startsWith("NTZ-"));

    // Valid PARENT registration -> creates User + ParentProfile atomically & accesses GET /api/v1/parents/me
    const parentEmail = `p1_parent_${crypto.randomUUID().slice(0, 8)}@test.local`;
    const pReg = await request(apiApp)
      .post("/api/v1/auth/register")
      .send({
        email: parentEmail,
        password: "Password123",
        firstName: "Nimal",
        lastName: "Perera",
        role: "PARENT",
      });
    assert.equal(pReg.status, 201);
    assert.ok(pReg.body.data.parentProfileId);
    assert.equal(pReg.body.data.studentProfileId, null);
    createdUserIds.push(pReg.body.data.user.id);

    const pLogin = await request(apiApp)
      .post("/api/v1/auth/login")
      .send({ email: parentEmail, password: "Password123" });
    assert.equal(pLogin.status, 200);

    const pMe = await request(apiApp)
      .get("/api/v1/parents/me")
      .set("Authorization", `Bearer ${pLogin.body.data.tokens.accessToken}`);
    assert.equal(pMe.status, 200);
    assert.equal(pMe.body.data.id, pReg.body.data.parentProfileId);

    // Case-insensitive duplicate email rejected with 409
    const dupEmail = await request(apiApp)
      .post("/api/v1/auth/register")
      .send({
        email: studentEmail.toUpperCase(),
        password: "Password123",
        firstName: "Dup",
        lastName: "User",
        role: "STUDENT",
      });
    assert.equal(dupEmail.status, 409);
  });

  it("2. Resend verification invalidates old token, avoids enumeration & prevents cross-purpose token abuse", async () => {
    const email = `p1_verify_${crypto.randomUUID().slice(0, 8)}@test.local`;
    emailAdapter.clear();

    const reg = await request(apiApp)
      .post("/api/v1/auth/register")
      .send({ email, password: "Password123", firstName: "Maya", lastName: "Fernando", role: "STUDENT" });
    assert.equal(reg.status, 201);
    createdUserIds.push(reg.body.data.user.id);
    const firstVerifyToken = emailAdapter.sent[0]!.token;

    // Resend verification for unknown email -> identical 200 (no enumeration)
    const unknownResend = await request(apiApp)
      .post("/api/v1/auth/resend-verification")
      .send({ email: "nonexistent_user@test.local" });
    assert.equal(unknownResend.status, 200);

    // Resend verification for real user -> invalidates firstVerifyToken, issues secondVerifyToken
    const resend = await request(apiApp).post("/api/v1/auth/resend-verification").send({ email });
    assert.equal(resend.status, 200);
    assert.equal(emailAdapter.sent.length, 2);
    const secondVerifyToken = emailAdapter.sent[1]!.token;
    assert.notEqual(secondVerifyToken, firstVerifyToken);

    // First token is now invalidated -> 400
    const oldTokenTry = await request(apiApp)
      .post("/api/v1/auth/verify-email")
      .send({ token: firstVerifyToken });
    assert.equal(oldTokenTry.status, 400);

    // Second token cannot be misused on /reset-password (purpose mismatch) -> 400
    const wrongPurpose = await request(apiApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: secondVerifyToken, newPassword: "NewPassword456" });
    assert.equal(wrongPurpose.status, 400);

    // Second token succeeds on /verify-email -> 200, replay -> 400
    const verifyOk = await request(apiApp)
      .post("/api/v1/auth/verify-email")
      .send({ token: secondVerifyToken });
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.body.data.user.emailVerified, true);

    const replayVerify = await request(apiApp)
      .post("/api/v1/auth/verify-email")
      .send({ token: secondVerifyToken });
    assert.equal(replayVerify.status, 400);
  });

  it("3. Forgot-password & reset-password invalidate old JWTs (tokenVersion++), revoke refresh tokens & block replay", async () => {
    const email = `p1_reset_${crypto.randomUUID().slice(0, 8)}@test.local`;
    emailAdapter.clear();

    const reg = await request(apiApp)
      .post("/api/v1/auth/register")
      .send({ email, password: "OldPassword123", firstName: "Kavindu", lastName: "Dias", role: "STUDENT" });
    assert.equal(reg.status, 201);
    createdUserIds.push(reg.body.data.user.id);

    // Log in before reset to obtain active access + refresh tokens
    const loginBefore = await request(apiApp)
      .post("/api/v1/auth/login")
      .send({ email, password: "OldPassword123" });
    assert.equal(loginBefore.status, 200);
    const oldAccessToken = loginBefore.body.data.tokens.accessToken;
    const oldRefreshToken = loginBefore.body.data.tokens.refreshToken;

    // Forgot-password for unknown email -> consistent 200 (no enumeration)
    const unknownForgot = await request(apiApp)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "no_such_user@test.local" });
    assert.equal(unknownForgot.status, 200);

    // Forgot-password for real user -> captures PASSWORD_RESET token
    const forgot = await request(apiApp).post("/api/v1/auth/forgot-password").send({ email });
    assert.equal(forgot.status, 200);
    assert.equal("token" in forgot.body.data, false);
    const resetMsg = emailAdapter.sent.find((m) => m.kind === "PASSWORD_RESET" && m.to === email);
    assert.ok(resetMsg);

    // Reset token cannot be misused on /verify-email (purpose mismatch) -> 400
    const crossPurpose = await request(apiApp)
      .post("/api/v1/auth/verify-email")
      .send({ token: resetMsg.token });
    assert.equal(crossPurpose.status, 400);

    // Execute reset-password -> 200 OK
    const resetOk = await request(apiApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: resetMsg.token, newPassword: "NewStrongPassword789" });
    assert.equal(resetOk.status, 200);
    assert.equal(resetOk.body.data.passwordReset, true);

    // Replay reset token -> 400 INVALID_RESET_TOKEN
    const replayReset = await request(apiApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: resetMsg.token, newPassword: "AnotherPassword999" });
    assert.equal(replayReset.status, 400);

    // Old access token is immediately rejected by Nonce Broker due to tokenVersion increment -> 401
    const oldJwtCheck = await request(apiApp)
      .get("/api/v1/students/me")
      .set("Authorization", `Bearer ${oldAccessToken}`);
    assert.equal(oldJwtCheck.status, 401);

    // Old refresh token is revoked -> 401
    const oldRefCheck = await request(apiApp)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: oldRefreshToken });
    assert.equal(oldRefCheck.status, 401);

    // Old password rejected, new password succeeds
    const oldPwdLogin = await request(apiApp)
      .post("/api/v1/auth/login")
      .send({ email, password: "OldPassword123" });
    assert.equal(oldPwdLogin.status, 401);

    const newPwdLogin = await request(apiApp)
      .post("/api/v1/auth/login")
      .send({ email, password: "NewStrongPassword789" });
    assert.equal(newPwdLogin.status, 200);
  });

  it("4. UnconfiguredEmailDeliveryAdapter never claims delivery & env guard enforces dedicated QUIZ_ATTEMPT_SIGNING_SECRET", async () => {
    const unconfigured = new UnconfiguredEmailDeliveryAdapter();
    const vRes = await unconfigured.sendVerificationEmail({
      to: "a@b.com",
      firstName: "A",
      token: "secret",
      expiresInMinutes: 60,
    });
    assert.equal(vRes.delivered, false);
    assert.equal(vRes.provider, "unconfigured");

    // Production env without QUIZ_ATTEMPT_SIGNING_SECRET must throw
    assert.throws(() =>
      loadApiConfig({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://u@localhost/db",
        NONCE_BROKER_URL: "http://127.0.0.1:4100",
        JWT_SECRET,
      })
    );

    // Reusing JWT_SECRET as QUIZ_ATTEMPT_SIGNING_SECRET must throw
    assert.throws(() =>
      loadApiConfig({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://u@localhost/db",
        NONCE_BROKER_URL: "http://127.0.0.1:4100",
        JWT_SECRET,
        QUIZ_ATTEMPT_SIGNING_SECRET: JWT_SECRET,
      })
    );
  });
});
