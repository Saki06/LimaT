import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import { Writable } from "node:stream";
import jwt from "jsonwebtoken";
import pino from "pino";
import request from "supertest";
import { FileAssetCategory, FileAssetEntityType, PrismaClient, Role } from "../generated/prisma-client";
import { AppError } from "../src/common/errors/app-error";
import { ApiEnvConfig } from "../src/config/env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { withVerifiedActorTx } from "../src/database/verified-tx";
import { AuthRepository } from "../src/modules/auth/auth.repository";
import { AuthService } from "../src/modules/auth/auth.service";
import { createApp } from "../src/server";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { createNonceBrokerApp } from "../src/services/nonce-broker/server";
import { hashPassword, sha256Hex, verifyPassword } from "../src/utils/crypto";
import { REDACT_PATHS } from "../src/utils/logger";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA = "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG = "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PORT = 55432;
const DB = "newtoz_phase22_test";

const JWT_SECRET = "wave1_test_jwt_secret_minimum_32_characters_long";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_AUTH_TOKEN = "wave1_broker_ipc_shared_secret_token";

// Matches KEY2_ID/KEY2_SECRET already active in existing newtoz_phase22_test from Phase 2.2
const ACTIVE_KEY_ID = "test_key_v2_2026";
const ACTIVE_KEY_SECRET = "fedcba9876543210fedcba9876543210_v2_test_key";

// Existing seeded fixture IDs from Phase 2.2 (never dropped/recreated!)
const T_TUTOR_A = "10000000-0000-4000-8000-000000000002";
const T_TUTOR_B = "10000000-0000-4000-8000-000000000003";
const U_TUTOR_A = "20000000-0000-4000-8000-000000000003";
const U_TUTOR_B = "20000000-0000-4000-8000-000000000004";
const U_STUDENT_A = "20000000-0000-4000-8000-000000000005";
const FILE_B = "40000000-0000-4000-8000-000000000003";
const ASSIGN_A = "40000000-0000-4000-8000-000000000004";

let userPrisma: PrismaClient;
let authPrisma: PrismaClient;
let brokerPrisma: PrismaClient;
let brokerService: NonceBrokerService;
let brokerServer: http.Server;
let brokerPort: number;
let brokerClient: HttpNonceBrokerClient;
let apiApp: ReturnType<typeof createApp>;

function signTestJwt(
  claims: { sub: string; role: Role; tenantId: string | null; tokenVersion: number },
  overrides?: { secret?: string; issuer?: string; audience?: string; expiresIn?: number }
) {
  return jwt.sign(claims, overrides?.secret ?? JWT_SECRET, {
    algorithm: "HS256",
    issuer: overrides?.issuer ?? JWT_ISSUER,
    audience: overrides?.audience ?? JWT_AUDIENCE,
    expiresIn: overrides?.expiresIn ?? 900,
  });
}

describe("Phase 3 Wave 1 — Core Backend Infrastructure, Nonce Broker & Foundations", () => {
  before(async () => {
    execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PORT}`, "start"], {
      stdio: "ignore",
    });

    userPrisma = createPrismaClient(`postgresql://newtoz_user_role@127.0.0.1:${PORT}/${DB}?schema=public`);
    authPrisma = createPrismaClient(`postgresql://newtoz_worker_role@127.0.0.1:${PORT}/${DB}?schema=public`);
    brokerPrisma = createPrismaClient(`postgresql://newtoz_broker_role@127.0.0.1:${PORT}/${DB}?schema=public`);

    brokerService = new NonceBrokerService({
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

    brokerServer = http.createServer(brokerApp);
    await new Promise<void>((resolve) => brokerServer.listen(0, "127.0.0.1", resolve));
    const addr = brokerServer.address();
    assert(addr && typeof addr === "object");
    brokerPort = addr.port;

    brokerClient = new HttpNonceBrokerClient({
      baseUrl: `http://127.0.0.1:${brokerPort}`,
      sharedAuthToken: BROKER_AUTH_TOKEN,
      timeoutMs: 3000,
    });

    const config: ApiEnvConfig = {
      NODE_ENV: "test",
      PORT: 0,
      LOG_LEVEL: "silent",
      DATABASE_URL: `postgresql://newtoz_user_role@127.0.0.1:${PORT}/${DB}?schema=public`,
      NONCE_BROKER_URL: `http://127.0.0.1:${brokerPort}`,
      NONCE_BROKER_TIMEOUT_MS: 3000,
      NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_AUTH_TOKEN,
      JWT_ISSUER,
      JWT_AUDIENCE,
      JWT_SECRET,
      REDIS_URL: "redis://localhost:6379",
      S3_BUCKET: "newtoz-test-private",
      S3_REGION: "ap-south-1",
    };

    apiApp = createApp({ config, userPrisma, authPrisma, brokerClient });
  });

  after(async () => {
    await new Promise<void>((resolve) => brokerServer.close(() => resolve()));
    await disconnectPrismaClients([userPrisma, authPrisma, brokerPrisma]);
    execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "stop", "-m", "fast"], { stdio: "ignore" });
  });

  // =========================================================================
  // 1. COMMON INFRASTRUCTURE & HEALTH
  // =========================================================================
  describe("1. Common Infrastructure & Health Endpoints", () => {
    it("GET /health & /health/ready return safe envelopes with x-request-id and zero secrets", async () => {
      const h = await request(apiApp).get("/health").set("x-request-id", "req_test_12345");
      assert.equal(h.status, 200);
      assert.equal(h.body.success, true);
      assert.equal(h.body.meta.requestId, "req_test_12345");
      assert.equal(h.headers["x-request-id"], "req_test_12345");

      const r = await request(apiApp).get("/health/ready");
      assert.equal(r.status, 200);
      assert.equal(r.body.success, true);
      assert.equal(r.body.data.database, "connected");
      assert.equal(JSON.stringify(r.body).includes("postgresql://"), false);
    });

    it("404 unknown route returns standard error envelope", async () => {
      const res = await request(apiApp).get("/api/v1/does-not-exist");
      assert.equal(res.status, 404);
      assert.equal(res.body.success, false);
      assert.equal(res.body.code, "ROUTE_NOT_FOUND");
      assert.ok(res.body.meta.requestId);
    });

    it("Pino redacts passwords, tokens, hmac, and authorization headers", () => {
      let output = "";
      const sink = new Writable({
        write(chunk, _enc, cb) {
          output += chunk.toString();
          cb();
        },
      });
      const log = pino({ redact: { paths: REDACT_PATHS, censor: "[REDACTED]" } }, sink);
      log.info({ password: "SuperSecret123", token: "jwt_raw_val", hmac: "abcd1234", authorization: "Bearer xyz" }, "test");
      assert.equal(output.includes("SuperSecret123"), false);
      assert.equal(output.includes("jwt_raw_val"), false);
      assert.equal(output.includes("abcd1234"), false);
      assert.equal(output.includes("Bearer xyz"), false);
      assert.equal(output.includes("[REDACTED]"), true);
    });
  });

  // =========================================================================
  // 2. DATABASE & VERIFIED ACTOR TRANSACTION
  // =========================================================================
  describe("2. Database & withVerifiedActorTx()", () => {
    it("executes verified transaction on same pinned connection and rolls back cleanly on error", async () => {
      const tutorJwt = signTestJwt({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });
      const res = await withVerifiedActorTx(
        { prisma: userPrisma, brokerClient, rawJwt: tutorJwt },
        async (tx, { txid }) => {
          const check = await tx.$queryRaw<Array<{ cur: string; valid: boolean }>>`
            SELECT pg_current_xact_id()::text AS cur, security_internal.app_context_is_valid() AS valid
          `;
          assert.equal(check[0].cur, txid, "txid must remain on the exact same pinned connection");
          assert.equal(check[0].valid, true);
          return check[0];
        }
      );
      assert.equal(res.valid, true);

      // Verify rollback on thrown error inside verified tx
      await assert.rejects(
        () =>
          withVerifiedActorTx({ prisma: userPrisma, brokerClient, rawJwt: tutorJwt }, async () => {
            throw AppError.badRequest("Intentional rollback", "TEST_ROLLBACK");
          }),
        (err: unknown) => err instanceof AppError && err.code === "TEST_ROLLBACK"
      );
    });

    it("fails closed with 503 when Nonce Broker is unreachable", async () => {
      const deadBroker = new HttpNonceBrokerClient({ baseUrl: "http://127.0.0.1:1", timeoutMs: 500 });
      const tutorJwt = signTestJwt({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });
      await assert.rejects(
        () =>
          withVerifiedActorTx({ prisma: userPrisma, brokerClient: deadBroker, rawJwt: tutorJwt }, async () => "never"),
        (err: unknown) => err instanceof AppError && err.statusCode === 503
      );
    });
  });

  // =========================================================================
  // 3. DEDICATED NONCE BROKER SERVICE (ALL 10 SCENARIOS)
  // =========================================================================
  describe("3. Dedicated Nonce Broker Service", () => {
    it("binds nonce for valid JWT and rejects invalid sig, issuer, audience, expired, tokenVersion, txid, duplicate txid & bad IPC auth", async () => {
      const txid1 = String(950000 + Math.floor(Math.random() * 10000));
      const validJwt = signTestJwt({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: null, tokenVersion: 0 });

      // Valid JWT via IPC
      const ok = await brokerClient.bindNonce({ token: validJwt, targetTxid: txid1 });
      assert.ok(ok.nonce && ok.hmac && ok.keyId === ACTIVE_KEY_ID);

      // Duplicate targetTxid rejected
      await assert.rejects(() => brokerClient.bindNonce({ token: validJwt, targetTxid: txid1 }));

      // Invalid signature
      const badSig = signTestJwt({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: null, tokenVersion: 0 }, { secret: "wrong_secret_at_least_32_characters_long" });
      await assert.rejects(() => brokerClient.bindNonce({ token: badSig, targetTxid: String(Number(txid1) + 1) }), (e: unknown) => e instanceof AppError && e.statusCode === 401);

      // Invalid issuer
      const badIss = signTestJwt({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: null, tokenVersion: 0 }, { issuer: "evil-issuer" });
      await assert.rejects(() => brokerClient.bindNonce({ token: badIss, targetTxid: String(Number(txid1) + 2) }), (e: unknown) => e instanceof AppError && e.statusCode === 401);

      // Invalid audience
      const badAud = signTestJwt({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: null, tokenVersion: 0 }, { audience: "wrong-aud" });
      await assert.rejects(() => brokerClient.bindNonce({ token: badAud, targetTxid: String(Number(txid1) + 3) }), (e: unknown) => e instanceof AppError && e.statusCode === 401);

      // Expired JWT
      const expJwt = signTestJwt({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: null, tokenVersion: 0 }, { expiresIn: -10 });
      await assert.rejects(() => brokerClient.bindNonce({ token: expJwt, targetTxid: String(Number(txid1) + 4) }), (e: unknown) => e instanceof AppError && e.statusCode === 401);

      // tokenVersion mismatch
      const wrongVer = signTestJwt({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: null, tokenVersion: 99 });
      await assert.rejects(() => brokerClient.bindNonce({ token: wrongVer, targetTxid: String(Number(txid1) + 5) }), (e: unknown) => e instanceof AppError && e.statusCode === 401);

      // RevokedToken check
      const revJwt = signTestJwt({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: null, tokenVersion: 0 });
      await authPrisma.revokedToken.create({
        data: { tokenHash: sha256Hex(revJwt), userId: U_STUDENT_A, expiresAt: new Date(Date.now() + 600_000) },
      });
      await assert.rejects(() => brokerClient.bindNonce({ token: revJwt, targetTxid: String(Number(txid1) + 6) }), (e: unknown) => e instanceof AppError && e.statusCode === 401);

      // Invalid targetTxid
      await assert.rejects(() => brokerClient.bindNonce({ token: validJwt, targetTxid: "not-a-number" }));

      // Broker IPC auth failure
      const badClient = new HttpNonceBrokerClient({
        baseUrl: `http://127.0.0.1:${brokerPort}`,
        sharedAuthToken: "wrong_ipc_secret_token",
      });
      await assert.rejects(() => badClient.bindNonce({ token: validJwt, targetTxid: String(Number(txid1) + 7) }), (e: unknown) => e instanceof AppError && e.statusCode === 401);
    });
  });

  // =========================================================================
  // 4. AUTH FOUNDATION MODULE
  // =========================================================================
  describe("4. Auth Module Foundation", () => {
    it("hashes passwords with scrypt, supports register, verify-email, login, refresh replay detection, and logout", async () => {
      const hashed = await hashPassword("StrongPass123");
      assert.equal(hashed.startsWith("scrypt$"), true);
      assert.equal(await verifyPassword("StrongPass123", hashed), true);
      assert.equal(await verifyPassword("WrongPass123", hashed), false);

      const authRepo = new AuthRepository(authPrisma);
      const authService = new AuthService({
        repository: authRepo,
        jwtSecret: JWT_SECRET,
        jwtIssuer: JWT_ISSUER,
        jwtAudience: JWT_AUDIENCE,
      });

      const email = `wave1_${crypto.randomUUID().slice(0, 8)}@test.local`;
      const reg = await authService.register({
        email,
        password: "Password123",
        firstName: "Wave",
        lastName: "One",
        role: "STUDENT",
      });
      assert.equal(reg.user.email, email);
      assert.equal("passwordHash" in reg.user, false);

      // Verify email token
      const ver = await authService.verifyEmail({ token: reg.rawVerificationToken });
      assert.equal(ver.user.emailVerified, true);
      await assert.rejects(() => authService.verifyEmail({ token: reg.rawVerificationToken }));

      // Invalid login -> generic 401
      const badLogin = await request(apiApp)
        .post("/api/v1/auth/login")
        .send({ email, password: "WrongPassword1" });
      assert.equal(badLogin.status, 401);
      assert.equal(badLogin.body.message, "Invalid email or password");

      // Valid login
      const goodLogin = await request(apiApp)
        .post("/api/v1/auth/login")
        .send({ email, password: "Password123" });
      assert.equal(goodLogin.status, 200);
      const { accessToken, refreshToken } = goodLogin.body.data.tokens;

      // Refresh rotation
      const ref1 = await request(apiApp).post("/api/v1/auth/refresh").send({ refreshToken });
      assert.equal(ref1.status, 200);
      const rotatedRefresh = ref1.body.data.tokens.refreshToken;
      assert.notEqual(rotatedRefresh, refreshToken);

      // Replay old refresh token -> detects replay & revokes family!
      const replay = await request(apiApp).post("/api/v1/auth/refresh").send({ refreshToken });
      assert.equal(replay.status, 401);
      assert.equal(replay.body.code, "REFRESH_TOKEN_REPLAY");

      // Previously rotated token in the compromised family is also revoked!
      const afterReplay = await request(apiApp).post("/api/v1/auth/refresh").send({ refreshToken: rotatedRefresh });
      assert.equal(afterReplay.status, 401);

      // Logout revokes access token
      const out = await request(apiApp)
        .post("/api/v1/auth/logout")
        .set("Authorization", `Bearer ${accessToken}`)
        .send({});
      assert.equal(out.status, 200);
      assert.equal(await authRepo.isAccessTokenRevoked(sha256Hex(accessToken)), true);
    });
  });

  // =========================================================================
  // 5. TENANT MODULE FOUNDATION
  // =========================================================================
  describe("5. Tenant Module Foundation", () => {
    it("reads/updates verified tenant and blocks tenantId spoofing & billing field tampering", async () => {
      const tutorAJwt = signTestJwt({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });

      const me = await request(apiApp).get("/api/v1/tenants/me").set("Authorization", `Bearer ${tutorAJwt}`);
      assert.equal(me.status, 200);
      assert.equal(me.body.data.id, T_TUTOR_A);

      // Caller-supplied tenantId spoofing in query -> 403
      const spoof = await request(apiApp)
        .get(`/api/v1/tenants/me?tenantId=${T_TUTOR_B}`)
        .set("Authorization", `Bearer ${tutorAJwt}`);
      assert.equal(spoof.status, 403);
      assert.equal(spoof.body.code, "TENANT_SPOOF_REJECTED");

      // Billing plan tamper rejected by strict Zod schema -> 400
      const planTamper = await request(apiApp)
        .patch("/api/v1/tenants/me")
        .set("Authorization", `Bearer ${tutorAJwt}`)
        .send({ plan: "ENTERPRISE" });
      assert.equal(planTamper.status, 400);

      // Valid non-billing profile update succeeds
      const upd = await request(apiApp)
        .patch("/api/v1/tenants/me")
        .set("Authorization", `Bearer ${tutorAJwt}`)
        .send({ contactPhone: "+94771234567" });
      assert.equal(upd.status, 200);
      assert.equal(upd.body.data.contactPhone, "+94771234567");
    });
  });

  // =========================================================================
  // 6. FILES MODULE FOUNDATION
  // =========================================================================
  describe("6. Files Module Foundation", () => {
    it("validates MIME/size/category, generates presigned URLs, and blocks cross-tenant FileAsset access", async () => {
      const tutorAJwt = signTestJwt({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });

      // Invalid MIME type -> 400
      const badMime = await request(apiApp)
        .post("/api/v1/files/presign-upload")
        .set("Authorization", `Bearer ${tutorAJwt}`)
        .send({
          category: FileAssetCategory.ASSIGNMENT_ATTACHMENT,
          entityType: FileAssetEntityType.ASSIGNMENT,
          entityId: ASSIGN_A,
          originalFileName: "shell.exe",
          mimeType: "application/x-msdownload",
          sizeBytes: 1024,
        });
      assert.equal(badMime.status, 400);

      // Oversized file (>25MB) -> 400
      const tooBig = await request(apiApp)
        .post("/api/v1/files/presign-upload")
        .set("Authorization", `Bearer ${tutorAJwt}`)
        .send({
          category: FileAssetCategory.ASSIGNMENT_ATTACHMENT,
          entityType: FileAssetEntityType.ASSIGNMENT,
          entityId: ASSIGN_A,
          originalFileName: "huge.pdf",
          mimeType: "application/pdf",
          sizeBytes: 50 * 1024 * 1024,
        });
      assert.equal(tooBig.status, 400);

      // Category <-> EntityType mismatch -> 400
      const badPair = await request(apiApp)
        .post("/api/v1/files/presign-upload")
        .set("Authorization", `Bearer ${tutorAJwt}`)
        .send({
          category: FileAssetCategory.ASSIGNMENT_ATTACHMENT,
          entityType: FileAssetEntityType.USER,
          entityId: ASSIGN_A,
          originalFileName: "doc.pdf",
          mimeType: "application/pdf",
          sizeBytes: 1024,
        });
      assert.equal(badPair.status, 400);

      // Valid presigned upload creates PENDING FileAsset under verified tenant
      const okUp = await request(apiApp)
        .post("/api/v1/files/presign-upload")
        .set("Authorization", `Bearer ${tutorAJwt}`)
        .send({
          category: FileAssetCategory.ASSIGNMENT_ATTACHMENT,
          entityType: FileAssetEntityType.ASSIGNMENT,
          entityId: ASSIGN_A,
          originalFileName: "worksheet.pdf",
          mimeType: "application/pdf",
          sizeBytes: 2048,
        });
      assert.equal(okUp.status, 201);
      assert.ok(okUp.body.data.uploadUrl.includes("X-Amz-Signature="));
      const createdFileId = okUp.body.data.fileAsset.id;

      // B1-M02: PENDING file cannot be downloaded until confirmed AVAILABLE -> 404 FILE_UNAVAILABLE
      const pendingDown = await request(apiApp)
        .get(`/api/v1/files/${createdFileId}/presign-download`)
        .set("Authorization", `Bearer ${tutorAJwt}`);
      assert.equal(pendingDown.status, 404);
      assert.equal(pendingDown.body.code, "FILE_UNAVAILABLE");

      // Mark asset AVAILABLE and verify presigned download succeeds with attachment disposition
      await authPrisma.$executeRaw`UPDATE public."FileAsset" SET status = 'AVAILABLE' WHERE id = ${createdFileId}::uuid`;
      const okDown = await request(apiApp)
        .get(`/api/v1/files/${createdFileId}/presign-download`)
        .set("Authorization", `Bearer ${tutorAJwt}`);
      assert.equal(okDown.status, 200);
      assert.ok(okDown.body.data.downloadUrl.includes("X-Amz-Expires="));
      assert.equal("storageKey" in okDown.body.data, false);

      // Cross-tenant download of Tutor B's FILE_B -> 404 (blocked by PostgreSQL RLS + tenant filter)
      const crossTenant = await request(apiApp)
        .get(`/api/v1/files/${FILE_B}/presign-download`)
        .set("Authorization", `Bearer ${tutorAJwt}`);
      assert.equal(crossTenant.status, 404);

      // Non-UUID fileId -> 400
      const badId = await request(apiApp)
        .get("/api/v1/files/not-a-uuid/presign-download")
        .set("Authorization", `Bearer ${tutorAJwt}`);
      assert.equal(badId.status, 400);
    });
  });
});
