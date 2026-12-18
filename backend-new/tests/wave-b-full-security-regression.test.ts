import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { Client } from "pg";
import request from "supertest";
import { AuditAction, FileAssetCategory, FileAssetEntityType, LiveMeetingPlatform, Role } from "../generated/prisma-client";
import { loadAuthServiceConfig } from "../src/config/auth-service-env";
import { loadApiConfig } from "../src/config/env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { DirectWorkerAuditLogWriter, sanitizeAuditValue } from "../src/infrastructure/audit/audit-log.service";
import { OutboxTokenCipher } from "../src/infrastructure/crypto/outbox-crypto";
import { ChallengeOutboxProcessor } from "../src/infrastructure/queues/challenge-outbox.worker";
import { QueuedEmailDeliveryAdapter } from "../src/infrastructure/queues/queued-email.adapter";
import { parseCorsAllowedOrigins, parseTrustProxySetting } from "../src/middleware/cors";
import { StubPrivateStorageAdapter } from "../src/modules/files/storage.adapter";
import { createApp } from "../src/server";
import { loadBrokerConfig } from "../src/services/nonce-broker/config";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { startNonceBrokerServer } from "../src/services/nonce-broker/server";
import { hashPassword, verifyPassword } from "../src/utils/crypto";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PG_PORT = 55432;
const DB = "newtoz_phase22_test";

const USER_DB_URL = `postgresql://newtoz_user_role@127.0.0.1:${PG_PORT}/${DB}`;
const WORKER_DB_URL = `postgresql://newtoz_worker_role@127.0.0.1:${PG_PORT}/${DB}`;
const BROKER_DB_URL = `postgresql://newtoz_broker_role@127.0.0.1:${PG_PORT}/${DB}`;
const AUTH_DB_URL = `postgresql://newtoz_auth_role@127.0.0.1:${PG_PORT}/${DB}`;

const JWT_SECRET = "wave-b-full-sec-jwt-secret-32-chars-min-ok";
const QUIZ_SECRET = "wave-b-full-sec-quiz-secret-32-chars-min-ok";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_SHARED_TOKEN = "wave-b-full-sec-broker-token-32-chars-min";
const AUTH_IPC_TOKEN = "wave-b-full-sec-auth-ipc-token-32-chars-min";
const HMAC_KEY_ID = "wave_bfull_key_v1";
const HMAC_SECRET = "0123456789abcdef0123456789abcdef_wave_bf";
const BROKER_PORT = 4139;

const T_COMMON = "10000000-0000-4000-8000-000000000001";
const T_TUTOR_A = "10000000-0000-4000-8000-000000000002";
const T_TUTOR_B = "10000000-0000-4000-8000-000000000003";

const U_TUTOR_A = "20000000-0000-4000-8000-000000000003";
const U_TUTOR_B = "20000000-0000-4000-8000-000000000004";
const U_STUDENT_A = "20000000-0000-4000-8000-000000000005";

const COURSE_B = "40000000-0000-4000-8000-000000000002";

const EXPECTED_MIGRATION_CHECKSUMS: Record<string, string> = {
  "000001_initial_greenfield_schema": "ced44766cb4797f0a0e36739721ed25d2f9cd9268ca93b8403098557ae79a4e1",
  "000002_indexes_triggers_rls_and_checks": "8cacbbe242ef13a93ccd8ffc64b3269e7b98e4faff5c1ce1fc04df6d63daa55a",
  "000003_fix_rls_recursion_and_entitlement_grants": "178f332fa8d573a8b0f4c161168c66000716809428a0cdb0d09cf9a34bd8899d",
  "000004_system_auth_isolation": "5454db515ac4f0434a06223b4bfb93669e7e1fcc877b68712d35af8c47216840",
  "000005_revoke_migrator_security_owner_membership": "f5dfbf6bccb9886274dfd9bba08b241396f5912adf786bf3dbae50bb890709b0",
  "000006_fix_outbox_cleanup_rls_and_cascade_fk": "393daf85aa3f33cc212e1eba4d04c5853a4dc5c9bba1947b86a47175be7e6f87",
};

function signAccessToken(userId: string, role: Role, tenantId: string, tokenVersion = 1): string {
  return jwt.sign({ sub: userId, role, tenantId, tokenVersion }, JWT_SECRET, {
    algorithm: "HS256",
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: "15m",
    jwtid: crypto.randomUUID(),
  });
}

describe("Wave B Full Security & Reliability Regression (B.2.2 - B.4)", () => {
  let brokerServer: http.Server;
  let apiApp: ReturnType<typeof createApp>;
  let userPrisma: ReturnType<typeof createPrismaClient>;
  let workerPrisma: ReturnType<typeof createPrismaClient>;
  let brokerPrisma: ReturnType<typeof createPrismaClient>;
  let storageAdapter: StubPrivateStorageAdapter;
  let adminPg: Client;

  let tutorAJwt = "";
  let tutorBJwt = "";
  let studentAJwt = "";

  const createdPkgIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdFileIds: string[] = [];
  const createdAuditIds: string[] = [];
  const createdOutboxEmails: string[] = [];

  before(async () => {
    execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PG_PORT} -h 127.0.0.1`, "start"], {
      stdio: "ignore",
    });

    adminPg = new Client({ host: "127.0.0.1", port: PG_PORT, user: "postgres", database: DB });
    await adminPg.connect();
    const { rows: [dbCheck] } = await adminPg.query("SELECT current_database() AS db");
    assert.equal(dbCheck.db, DB);

    const rotatorPg = new Client({ host: "127.0.0.1", port: PG_PORT, user: "newtoz_key_rotator", database: DB });
    await rotatorPg.connect();
    await rotatorPg.query(`SELECT security_internal.upsert_context_signing_key($1, convert_to($2, 'UTF8'))`, [
      HMAC_KEY_ID,
      HMAC_SECRET,
    ]);
    await rotatorPg.end();

    const started = startNonceBrokerServer({
      NODE_ENV: "test",
      NONCE_BROKER_PORT: BROKER_PORT,
      LOG_LEVEL: "silent",
      BROKER_DATABASE_URL: BROKER_DB_URL,
      CONTEXT_HMAC_KEY_ID: HMAC_KEY_ID,
      CONTEXT_HMAC_SECRET: HMAC_SECRET,
      JWT_SECRET,
      JWT_ISSUER,
      JWT_AUDIENCE,
      NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_SHARED_TOKEN,
    }) as { server: http.Server; brokerPrisma: ReturnType<typeof createPrismaClient> };
    brokerServer = started.server;
    brokerPrisma = started.brokerPrisma;

    const apiConfig = loadApiConfig({
      NODE_ENV: "test",
      PORT: "4000",
      LOG_LEVEL: "silent",
      DATABASE_URL: USER_DB_URL,
      NONCE_BROKER_URL: `http://127.0.0.1:${BROKER_PORT}`,
      NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_SHARED_TOKEN,
      CORS_ALLOWED_ORIGINS: "https://app.newtoz.lk",
      TRUST_PROXY: "1",
      JWT_SECRET,
      JWT_ISSUER,
      JWT_AUDIENCE,
      QUIZ_ATTEMPT_SIGNING_SECRET: QUIZ_SECRET,
    });

    userPrisma = createPrismaClient(USER_DB_URL);
    workerPrisma = createPrismaClient(WORKER_DB_URL);
    storageAdapter = new StubPrivateStorageAdapter("newtoz-test-bucket", "ap-south-1");
    const brokerClient = new HttpNonceBrokerClient({
      baseUrl: `http://127.0.0.1:${BROKER_PORT}`,
      timeoutMs: 3000,
      sharedAuthToken: BROKER_SHARED_TOKEN,
    });

    apiApp = createApp({ config: apiConfig, userPrisma, brokerClient, storageAdapter });

    const { rows: tvRows } = await adminPg.query<{ id: string; token_version: number }>(
      `SELECT id, token_version FROM public."User" WHERE id = ANY($1::uuid[])`,
      [[U_TUTOR_A, U_TUTOR_B, U_STUDENT_A]]
    );
    const tv = new Map(tvRows.map((r) => [r.id, r.token_version]));
    tutorAJwt = signAccessToken(U_TUTOR_A, Role.TEACHER, T_TUTOR_A, tv.get(U_TUTOR_A) ?? 1);
    tutorBJwt = signAccessToken(U_TUTOR_B, Role.TEACHER, T_TUTOR_B, tv.get(U_TUTOR_B) ?? 1);
    studentAJwt = signAccessToken(U_STUDENT_A, Role.STUDENT, T_COMMON, tv.get(U_STUDENT_A) ?? 1);
  });

  after(async () => {
    try {
      if (createdOutboxEmails.length > 0) {
        await adminPg.query(
          `DELETE FROM auth_internal.pending_registration_challenges WHERE email_lower = ANY($1::text[])`,
          [createdOutboxEmails]
        );
      }
      if (createdPkgIds.length > 0) {
        await adminPg.query(
          `DELETE FROM public."PaymentTransaction" WHERE package_subscription_id IN (SELECT id FROM public."PackageSubscription" WHERE package_id = ANY($1::uuid[]))`,
          [createdPkgIds]
        );
        await adminPg.query(`DELETE FROM public."PackageSubscription" WHERE package_id = ANY($1::uuid[])`, [createdPkgIds]);
        await adminPg.query(`DELETE FROM public."Package" WHERE id = ANY($1::uuid[])`, [createdPkgIds]);
      }
      if (createdCourseIds.length > 0) {
        await adminPg.query(`DELETE FROM public."Lesson" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
        await adminPg.query(`DELETE FROM public."CourseModule" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
        await adminPg.query(`DELETE FROM public."Course" WHERE id = ANY($1::uuid[])`, [createdCourseIds]);
      }
      if (createdFileIds.length > 0) {
        await adminPg.query(`DELETE FROM public."FileAsset" WHERE id = ANY($1::uuid[])`, [createdFileIds]);
      }
      if (createdAuditIds.length > 0) {
        await adminPg.query(`DELETE FROM public."AuditLog" WHERE entity_id = ANY($1::uuid[])`, [createdAuditIds]);
      }
    } catch {
      // best-effort cleanup
    }
    await adminPg.end().catch(() => {});
    if (brokerServer) {
      await new Promise<void>((resolve) => brokerServer.close(() => resolve()));
    }
    await disconnectPrismaClients([userPrisma, workerPrisma, brokerPrisma]);
    try {
      execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "stop", "-m", "fast"], { stdio: "ignore" });
    } catch {
      // ignore
    }
  });

  it("WB.1 (B1-H02 & B1-M06) — Commerce rejects concurrent duplicate PENDING subscriptions & bankRefNo / slipFileAssetId reuse", async () => {
    const p1Res = await request(apiApp)
      .post("/api/v1/packages")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: `WB Pkg 1 ${crypto.randomBytes(3).toString("hex")}`,
        priceLkr: 5000,
        billingCycle: "MONTHLY",
        durationDays: 30,
        isPublished: true,
      });
    assert.equal(p1Res.status, 201);
    const pkg1Id = p1Res.body.data.id as string;
    createdPkgIds.push(pkg1Id);

    const p2Res = await request(apiApp)
      .post("/api/v1/packages")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: `WB Pkg 2 ${crypto.randomBytes(3).toString("hex")}`,
        priceLkr: 6000,
        billingCycle: "MONTHLY",
        durationDays: 30,
        isPublished: true,
      });
    assert.equal(p2Res.status, 201);
    const pkg2Id = p2Res.body.data.id as string;
    createdPkgIds.push(pkg2Id);

    // Upload & confirm a valid payment slip for pkg1
    const up = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        category: FileAssetCategory.PACKAGE_PAYMENT_EVIDENCE,
        entityType: FileAssetEntityType.PACKAGE_SUBSCRIPTION,
        entityId: pkg1Id,
        originalFileName: "bank-slip.png",
        mimeType: "image/png",
        sizeBytes: 2048,
      });
    assert.equal(up.status, 201);
    const slipId = up.body.data.fileAsset.id as string;
    createdFileIds.push(slipId);
    const storageKey = (await adminPg.query(`SELECT storage_key FROM public."FileAsset" WHERE id = $1::uuid`, [slipId]))
      .rows[0].storage_key as string;
    storageAdapter.putObjectForTest(storageKey, { sizeBytes: 2048, mimeType: "image/png" });
    const conf = await request(apiApp)
      .post(`/api/v1/files/${slipId}/confirm`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(conf.status, 200);

    const sharedRef = `BOC-WB-${crypto.randomBytes(4).toString("hex")}`;

    // B1-M06: Concurrent duplicate PENDING subscriptions for same (student, pkg1) -> strictly 1x201, 1x409
    const [r1, r2] = await Promise.all([
      request(apiApp)
        .post("/api/v1/subscriptions")
        .set("Authorization", `Bearer ${studentAJwt}`)
        .send({ packageId: pkg1Id, paidAmountLkr: 5000, bankRefNo: sharedRef, slipFileAssetId: slipId }),
      request(apiApp)
        .post("/api/v1/subscriptions")
        .set("Authorization", `Bearer ${studentAJwt}`)
        .send({ packageId: pkg1Id, paidAmountLkr: 5000, bankRefNo: sharedRef, slipFileAssetId: slipId }),
    ]);
    assert.deepEqual([r1.status, r2.status].sort(), [201, 409]);
    const createdSubId = (r1.status === 201 ? r1 : r2).body.data.subscription.id as string;

    // B1-H02: Reusing same bankRefNo (even different case) on pkg2 -> 409 DUPLICATE_BANK_REF_NO
    const reuseRef = await request(apiApp)
      .post("/api/v1/subscriptions")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ packageId: pkg2Id, paidAmountLkr: 6000, bankRefNo: sharedRef.toLowerCase() });
    assert.equal(reuseRef.status, 409);
    assert.equal(reuseRef.body.code, "DUPLICATE_BANK_REF_NO");

    // B1-H02: Reusing same slipFileAssetId with a different bankRefNo on pkg2 -> 409 DUPLICATE_SLIP_FILE_ASSET
    const reuseSlip = await request(apiApp)
      .post("/api/v1/subscriptions")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        packageId: pkg2Id,
        paidAmountLkr: 6000,
        bankRefNo: `BOC-OTHER-${crypto.randomBytes(4).toString("hex")}`,
        slipFileAssetId: slipId,
      });
    assert.equal(reuseSlip.status, 409);
    assert.equal(reuseSlip.body.code, "DUPLICATE_SLIP_FILE_ASSET");

    // Legitimate correction workflow: after Teacher REJECTS first sub, student can resubmit with corrected bankRefNo
    const reject = await request(apiApp)
      .post(`/api/v1/subscriptions/${createdSubId}/review`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ decision: "REJECT", paymentNotes: "Blurry slip" });
    assert.equal(reject.status, 200);

    const resub = await request(apiApp)
      .post("/api/v1/subscriptions")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        packageId: pkg1Id,
        paidAmountLkr: 5000,
        bankRefNo: `BOC-CORRECTED-${crypto.randomBytes(4).toString("hex")}`,
      });
    assert.equal(resub.status, 201);
  });

  it("WB.2 (B1-H03) — QueuedEmailDeliveryAdapter blocks plaintext auth tokens from Redis/BullMQ", async () => {
    const adapter = new QueuedEmailDeliveryAdapter({} as never);
    await assert.rejects(
      () => adapter.sendVerificationEmail({ to: "a@b.com", firstName: "A", token: "raw-secret-token", expiresInMinutes: 30 }),
      /SECURITY VIOLATION \(B1-H03\)/
    );
    await assert.rejects(
      () => adapter.sendPasswordResetEmail({ to: "a@b.com", firstName: "A", token: "raw-reset-token", expiresInMinutes: 30 }),
      /SECURITY VIOLATION \(B1-H03\)/
    );
  });

  it("WB.3 (B1-M01, B1-M02, B1-M03, B1-M04) — Cross-tenant class ref, PENDING download, MIME/ext mismatch, & lesson file validation", async () => {
    // B1-M01: Teacher A cannot create class referencing Tenant B's courseId
    const crossClass = await request(apiApp)
      .post("/api/v1/classes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        courseId: COURSE_B,
        title: "Cross Tenant Class",
        platform: LiveMeetingPlatform.ZOOM,
        meetingUrl: "https://zoom.us/j/123456789",
        startTime: new Date(Date.now() + 3600_000).toISOString(),
        endTime: new Date(Date.now() + 7200_000).toISOString(),
      });
    assert.equal(crossClass.status, 404);
    assert.equal(crossClass.body.code, "COURSE_NOT_FOUND");

    // Create course + module for Tutor A
    const cRes = await request(apiApp)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: "WB File Security Course",
        slug: `wb-file-${crypto.randomBytes(4).toString("hex")}`,
        subject: "ICT",
        isPublished: true,
      });
    assert.equal(cRes.status, 201);
    const courseId = cRes.body.data.id as string;
    createdCourseIds.push(courseId);

    const mRes = await request(apiApp)
      .post(`/api/v1/courses/${courseId}/modules`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "Mod 1", orderIndex: 1, isPublished: true });
    assert.equal(mRes.status, 201);
    const modId = mRes.body.data.id as string;

    const lRes = await request(apiApp)
      .post(`/api/v1/courses/${courseId}/modules/${modId}/lessons`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "Lesson 1", contentType: "TEXT", orderIndex: 1, isPublished: true });
    assert.equal(lRes.status, 201);
    const lessonId = lRes.body.data.id as string;

    // B1-M03: MIME/extension mismatch rejected (html disguised as image/png)
    const badExt = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        category: FileAssetCategory.LESSON_MATERIAL,
        entityType: FileAssetEntityType.LESSON,
        entityId: lessonId,
        originalFileName: "xss.html",
        mimeType: "image/png",
        sizeBytes: 1024,
      });
    assert.equal(badExt.status, 400);
    assert.equal(badExt.body.code, "INVALID_FILE_EXTENSION");

    // Upload valid PENDING pdf
    const goodUp = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        category: FileAssetCategory.LESSON_MATERIAL,
        entityType: FileAssetEntityType.LESSON,
        entityId: lessonId,
        originalFileName: "notes.pdf",
        mimeType: "application/pdf",
        sizeBytes: 4096,
      });
    assert.equal(goodUp.status, 201);
    const pdfFileId = goodUp.body.data.fileAsset.id as string;
    createdFileIds.push(pdfFileId);

    // B1-M02: Downloading PENDING file BEFORE confirmUpload MUST fail -> 404 FILE_UNAVAILABLE
    const dlPending = await request(apiApp)
      .get(`/api/v1/files/${pdfFileId}/presign-download`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(dlPending.status, 404);
    assert.equal(dlPending.body.code, "FILE_UNAVAILABLE");

    // B1-M04: Attaching PENDING file to a lesson MUST fail -> 400 INVALID_LESSON_FILE_ASSET
    const badLessonAttach = await request(apiApp)
      .patch(`/api/v1/courses/${courseId}/modules/${modId}/lessons/${lessonId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ fileAssetId: pdfFileId });
    assert.equal(badLessonAttach.status, 400);
    assert.equal(badLessonAttach.body.code, "INVALID_LESSON_FILE_ASSET");

    // Confirm upload -> AVAILABLE -> download includes attachment disposition + lesson attach succeeds
    const storageKey = (await adminPg.query(`SELECT storage_key FROM public."FileAsset" WHERE id = $1::uuid`, [pdfFileId]))
      .rows[0].storage_key as string;
    storageAdapter.putObjectForTest(storageKey, { sizeBytes: 4096, mimeType: "application/pdf" });
    const conf = await request(apiApp)
      .post(`/api/v1/files/${pdfFileId}/confirm`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(conf.status, 200);

    const dlAvail = await request(apiApp)
      .get(`/api/v1/files/${pdfFileId}/presign-download`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(dlAvail.status, 200);
    assert.match(dlAvail.body.data.downloadUrl, /response-content-disposition=attachment/);

    const goodAttach = await request(apiApp)
      .patch(`/api/v1/courses/${courseId}/modules/${modId}/lessons/${lessonId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ fileAssetId: pdfFileId });
    assert.equal(goodAttach.status, 200);
  });

  it("WB.4 (B1-M07, B1-M08, B1-M13, B1-I01) — CORS allowlist, trust proxy, JWT_AUDIENCE alignment, & prod HTTPS IPC", async () => {
    // B1-M07: Wildcard CORS & TRUST_PROXY=true rejected at startup
    assert.throws(() => parseCorsAllowedOrigins("*"), /Wildcard/);
    assert.throws(() => parseTrustProxySetting("true"), /TRUST_PROXY='true'/);
    assert.equal(parseTrustProxySetting("1"), 1);
    assert.equal(parseTrustProxySetting("loopback"), "loopback");

    // Runtime CORS behavior: allowlisted origin succeeds, disallowed origin gets 403 on OPTIONS & no ACAO
    const allowedOpt = await request(apiApp).options("/health").set("Origin", "https://app.newtoz.lk");
    assert.equal(allowedOpt.status, 204);
    assert.equal(allowedOpt.headers["access-control-allow-origin"], "https://app.newtoz.lk");
    assert.equal(allowedOpt.headers["access-control-allow-credentials"], "true");

    const blockedOpt = await request(apiApp).options("/health").set("Origin", "https://evil.example");
    assert.equal(blockedOpt.status, 403);
    assert.equal(blockedOpt.headers["access-control-allow-origin"], undefined);

    // B1-M08: Default JWT_AUDIENCE matches across api-user, auth-service, and nonce-broker
    const apiDefault = loadApiConfig({
      NODE_ENV: "development",
      DATABASE_URL: USER_DB_URL,
      NONCE_BROKER_URL: `http://127.0.0.1:${BROKER_PORT}`,
      JWT_SECRET,
    });
    const authDefault = loadAuthServiceConfig({
      NODE_ENV: "development",
      AUTH_DATABASE_URL: AUTH_DB_URL,
      JWT_SECRET,
    });
    const brokerDefault = loadBrokerConfig({
      NODE_ENV: "development",
      BROKER_DATABASE_URL: BROKER_DB_URL,
      CONTEXT_HMAC_KEY_ID: HMAC_KEY_ID,
      CONTEXT_HMAC_SECRET: HMAC_SECRET,
      JWT_SECRET,
    });
    assert.equal(apiDefault.JWT_AUDIENCE, "newtoz-lms-clients");
    assert.equal(authDefault.JWT_AUDIENCE, "newtoz-lms-clients");
    assert.equal(brokerDefault.JWT_AUDIENCE, "newtoz-lms-clients");

    // B1-M13: Production HTTP IPC rejected unless ALLOW_INSECURE_INTERNAL_IPC=true
    assert.throws(
      () =>
        loadApiConfig({
          NODE_ENV: "production",
          DATABASE_URL: USER_DB_URL,
          NONCE_BROKER_URL: "http://broker.internal:8443",
          NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_SHARED_TOKEN,
          AUTH_SERVICE_URL: "https://auth.internal:4100",
          AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
          JWT_SECRET,
          QUIZ_ATTEMPT_SIGNING_SECRET: QUIZ_SECRET,
        }),
      /must use https:\/\//
    );

    // B1-I01: Production broker shared token < 32 chars rejected
    assert.throws(
      () =>
        loadApiConfig({
          NODE_ENV: "production",
          DATABASE_URL: USER_DB_URL,
          NONCE_BROKER_URL: "https://broker.internal:8443",
          NONCE_BROKER_SHARED_AUTH_TOKEN: "short-16-char-ok",
          AUTH_SERVICE_URL: "https://auth.internal:4100",
          AUTH_SERVICE_SHARED_AUTH_TOKEN: AUTH_IPC_TOKEN,
          JWT_SECRET,
          QUIZ_ATTEMPT_SIGNING_SECRET: QUIZ_SECRET,
        }),
      /at least 32 characters/
    );
  });

  it("WB.5 (B1-H04, B1-M09, B1-M11, B1-M13) — AuditLog persistence+redaction, retryable SMTP, readiness 503, & broker 64KB cap", async () => {
    // B1-H04: Redaction & DirectWorkerAuditLogWriter (as newtoz_worker_role)
    const redacted = sanitizeAuditValue({
      password: "secret",
      nested: { refreshToken: "tok", safeField: "ok" },
    }) as { password: string; nested: { refreshToken: string; safeField: string } };
    assert.equal(redacted.password, "[REDACTED]");
    assert.equal(redacted.nested.refreshToken, "[REDACTED]");
    assert.equal(redacted.nested.safeField, "ok");

    const auditEntityId = crypto.randomUUID();
    createdAuditIds.push(auditEntityId);
    const writer = new DirectWorkerAuditLogWriter(workerPrisma);
    await writer.record({
      idempotencyKey: `wb-audit-${crypto.randomUUID()}`,
      tenantId: T_TUTOR_A,
      actorUserId: U_TUTOR_A,
      actorRole: Role.TEACHER,
      action: AuditAction.PAYMENT_APPROVE,
      entityType: "PackageSubscription",
      entityId: auditEntityId,
      metadataJson: { token: "must-be-redacted", amountLkr: "5000" },
    });
    const auditRows = await adminPg.query(
      `SELECT metadata_json FROM public."AuditLog" WHERE entity_id = $1::uuid`,
      [auditEntityId]
    );
    assert.equal(auditRows.rows.length, 1);
    assert.equal(auditRows.rows[0].metadata_json.token, "[REDACTED]");

    // B1-M09: ChallengeOutboxProcessor throws retryable error when SMTP returns { delivered: false }
    const smtpFailEmail = `wb_smtp_fail_${crypto.randomBytes(4).toString("hex")}@example.com`;
    createdOutboxEmails.push(smtpFailEmail);
    const processor = new ChallengeOutboxProcessor(
      workerPrisma,
      new OutboxTokenCipher(crypto.randomBytes(32).toString("hex"), "v1"),
      {
        async sendVerificationEmail() {
          return { delivered: false, provider: "smtp", reason: "Transient 421" };
        },
        async sendPasswordResetEmail() {
          return { delivered: false, provider: "smtp", reason: "Transient 421" };
        },
      }
    );
    await assert.rejects(
      () =>
        processor.processJob({
          kind: "REGISTER_CHALLENGE",
          deliveryJobId: `wb_fail_${crypto.randomBytes(4).toString("hex")}`,
          email: smtpFailEmail,
          intent: "STUDENT",
        }),
      /SMTP_RETRYABLE_FAILURE/
    );

    // B1-M11: /health/ready returns 200 when healthy and 503 when broker unhealthy
    const readyOk = await request(apiApp).get("/health/ready");
    assert.equal(readyOk.status, 200);
    assert.equal(readyOk.body.data.nonceBroker, "connected");

    const badReadyApp = createApp({
      config: loadApiConfig({
        NODE_ENV: "test",
        DATABASE_URL: USER_DB_URL,
        NONCE_BROKER_URL: `http://127.0.0.1:${BROKER_PORT}`,
        JWT_SECRET,
      }),
      userPrisma,
      brokerClient: {
        async bindNonce() {
          throw new Error("down");
        },
        async isHealthy() {
          return false;
        },
      },
    });
    const readyFail = await request(badReadyApp).get("/health/ready");
    assert.equal(readyFail.status, 503);

    // B1-M13: HttpNonceBrokerClient rejects > 64KB response
    const bigServer = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("x".repeat(70 * 1024));
    });
    await new Promise<void>((resolve) => bigServer.listen(0, "127.0.0.1", () => resolve()));
    const bigPort = (bigServer.address() as { port: number }).port;
    try {
      const bigClient = new HttpNonceBrokerClient({
        baseUrl: `http://127.0.0.1:${bigPort}`,
        timeoutMs: 2000,
        sharedAuthToken: BROKER_SHARED_TOKEN,
      });
      await assert.rejects(
        () => bigClient.bindNonce({ token: "a".repeat(32), targetTxid: "12345" }),
        /exceeded maximum size/
      );
    } finally {
      await new Promise<void>((resolve) => bigServer.close(() => resolve()));
    }
  });

  it("WB.6 (B1-L01, B1-L02, B1-L03, B1-L06 & DB Invariants) — URL schemes, 400 malformed JSON, page cap, scrypt params & 60/60 FORCE RLS", async () => {
    // B1-L01: javascript: URI scheme rejected on avatarUrl
    const badAvatar = await request(apiApp)
      .patch("/api/v1/users/me")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ avatarUrl: "javascript:alert(1)" });
    assert.equal(badAvatar.status, 400);

    // B1-L02: Malformed JSON returns 400 INVALID_JSON (not 500!)
    const badJson = await request(apiApp)
      .post("/api/v1/auth/login")
      .set("Content-Type", "application/json")
      .send("{not-valid-json");
    assert.equal(badJson.status, 400);
    assert.equal(badJson.body.code, "INVALID_JSON");

    // B1-L03: Unbounded page rejected (> 10000)
    const hugePage = await request(apiApp).get("/api/v1/packages?page=999999");
    assert.equal(hugePage.status, 400);

    // B1-L06: scrypt hashes & verifies with stored N/r/p and rejects bogus cost params
    const hashed = await hashPassword("WaveB4!Password123");
    assert.equal(await verifyPassword("WaveB4!Password123", hashed), true);
    assert.equal(await verifyPassword("WrongPassword", hashed), false);
    assert.equal(await verifyPassword("WaveB4!Password123", "scrypt$999999999$8$1$aa$bb"), false);

    // Non-destructive PostgreSQL 17.6 catalog & migration 000001-000006 checksum verification
    const rlsRes = await adminPg.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relispartition
         AND c.relrowsecurity IS TRUE AND c.relforcerowsecurity IS TRUE`
    );
    assert.equal(rlsRes.rows[0]!.cnt, 60);

    const polRes = await adminPg.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM pg_catalog.pg_policies WHERE schemaname = 'public'`
    );
    assert.equal(polRes.rows[0]!.cnt, 254);

    const migrationsRoot = path.resolve(__dirname, "..", "prisma", "migrations");
    for (const [dir, expectedHash] of Object.entries(EXPECTED_MIGRATION_CHECKSUMS)) {
      const actualHash = crypto
        .createHash("sha256")
        .update(fs.readFileSync(path.join(migrationsRoot, dir, "migration.sql")))
        .digest("hex");
      assert.equal(actualHash, expectedHash, `Migration checksum mismatch for ${dir}`);
    }
  });
});
