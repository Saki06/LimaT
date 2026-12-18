import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import jwt from "jsonwebtoken";
import pg from "pg";
import request from "supertest";
import {
  FileAssetCategory,
  FileAssetEntityType,
  FileAssetStatus,
  PrismaClient,
  Role,
} from "../generated/prisma-client";
import { ApiEnvConfig } from "../src/config/env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { StubPrivateStorageAdapter } from "../src/modules/files/storage.adapter";
import { createApp } from "../src/server";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { createNonceBrokerApp } from "../src/services/nonce-broker/server";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PORT = 55432;
const DB = "newtoz_phase22_test";

const JWT_SECRET = "wave3_step1_jwt_secret_minimum_32_characters_long";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_AUTH_TOKEN = "wave3_step1_broker_ipc_shared_secret";
const ACTIVE_KEY_ID = "test_key_v2_2026";
const ACTIVE_KEY_SECRET = "fedcba9876543210fedcba9876543210_v2_test_key";

// Phase 2 fixture UUIDs
const T_COMMON = "10000000-0000-4000-8000-000000000001";
const T_TUTOR_A = "10000000-0000-4000-8000-000000000002";
const T_TUTOR_B = "10000000-0000-4000-8000-000000000003";
const U_TUTOR_A = "20000000-0000-4000-8000-000000000003";
const U_TUTOR_B = "20000000-0000-4000-8000-000000000004";
const U_STUDENT_A = "20000000-0000-4000-8000-000000000005";
const U_STUDENT_B = "20000000-0000-4000-8000-000000000006";
const U_PARENT_A = "20000000-0000-4000-8000-000000000007";
const TP_A = "30000000-0000-4000-8000-000000000001";
const TP_B = "30000000-0000-4000-8000-000000000002";
const SP_A = "30000000-0000-4000-8000-000000000003";
const PP_A = "30000000-0000-4000-8000-000000000005";
const COURSE_A = "40000000-0000-4000-8000-000000000001";
const COURSE_B = "40000000-0000-4000-8000-000000000002";
const ASSIGN_A = "40000000-0000-4000-8000-000000000004";

// Synthetic Wave 3 Step 1 test fixture UUIDs (cleaned up in after())
const PKG_PUB_A = "70000000-0000-4000-8000-000000000001";
const PKG_DRAFT_B = "70000000-0000-4000-8000-000000000002";
const ASSIGN_B = "70000000-0000-4000-8000-000000000003";
const ENROLL_A = "70000000-0000-4000-8000-000000000004";
const LINK_A = "70000000-0000-4000-8000-000000000005";

let userPrisma: PrismaClient;
let authPrisma: PrismaClient;
let brokerPrisma: PrismaClient;
let adminPg: pg.Client;
let brokerServer: http.Server;
let storageAdapter: StubPrivateStorageAdapter;
let apiApp: ReturnType<typeof createApp>;

const createdFileIds: string[] = [];

function signToken(claims: { sub: string; role: Role; tenantId: string | null; tokenVersion: number }) {
  return jwt.sign(claims, JWT_SECRET, {
    algorithm: "HS256",
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: 900,
  });
}

async function getStorageKeyFromDb(fileId: string): Promise<string> {
  const res = await adminPg.query<{ storage_key: string }>(
    `SELECT storage_key FROM public."FileAsset" WHERE id = $1::uuid`,
    [fileId]
  );
  assert.equal(res.rows.length, 1);
  return res.rows[0]!.storage_key;
}

describe("Phase 3 Wave 3 Step 1 â€” File Management Remediation", () => {
  const tutorAJwt = signToken({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });
  const tutorBJwt = signToken({ sub: U_TUTOR_B, role: Role.TEACHER, tenantId: T_TUTOR_B, tokenVersion: 0 });
  const studentAJwt = signToken({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const studentBJwt = signToken({ sub: U_STUDENT_B, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const parentAJwt = signToken({ sub: U_PARENT_A, role: Role.PARENT, tenantId: T_COMMON, tokenVersion: 0 });

  before(async () => {
    execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PORT}`, "start"], {
      stdio: "ignore",
    });

    adminPg = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", database: DB });
    await adminPg.connect();

    // Clean any leftover test rows from prior runs for idempotency
    await adminPg.query(`DELETE FROM public."PackageSubscription" WHERE package_id = $1::uuid`, [PKG_PUB_A]);
    await adminPg.query(
      `DELETE FROM public."AssignmentSubmission" WHERE assignment_id = $1::uuid AND student_id = $2::uuid`,
      [ASSIGN_A, SP_A]
    );

    // Ensure published Assignment A, Tutor B Assignment B, Packages, active Enrollment for SP_A, and active Parent link
    await adminPg.query(
      `UPDATE public."Assignment" SET status = 'PUBLISHED', deleted_at = NULL WHERE id = $1::uuid`,
      [ASSIGN_A]
    );
    await adminPg.query(
      `INSERT INTO public."Assignment" (id, tenant_id, course_id, teacher_id, title, status, max_marks, due_date, created_at, updated_at)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'Tutor B Assignment', 'PUBLISHED', 100, NOW() + INTERVAL '7 days', NOW(), NOW())
       ON CONFLICT (id) DO UPDATE SET status = 'PUBLISHED', deleted_at = NULL`,
      [ASSIGN_B, T_TUTOR_B, COURSE_B, TP_B]
    );
    await adminPg.query(
      `INSERT INTO public."Package" (id, tenant_id, teacher_id, title, price_lkr, billing_cycle, duration_days, is_published, created_at, updated_at)
       VALUES
         ($1::uuid, $2::uuid, $3::uuid, 'Tutor A Monthly Bundle', 5000.00, 'MONTHLY', 30, TRUE, NOW(), NOW()),
         ($4::uuid, $5::uuid, $6::uuid, 'Tutor B Draft Bundle', 7000.00, 'MONTHLY', 30, FALSE, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`,
      [PKG_PUB_A, T_TUTOR_A, TP_A, PKG_DRAFT_B, T_TUTOR_B, TP_B]
    );
    await adminPg.query(
      `INSERT INTO public."Enrollment" (id, tenant_id, student_id, course_id, status, enrolled_at, created_at, updated_at)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'ACTIVE', NOW(), NOW(), NOW())
       ON CONFLICT (student_id, course_id) DO UPDATE SET status = 'ACTIVE', expires_at = NULL`,
      [ENROLL_A, T_TUTOR_A, SP_A, COURSE_A]
    );
    const existingLink = await adminPg.query(
      `SELECT id FROM public."ParentStudentLink"
        WHERE parent_id = $1::uuid AND student_id = $2::uuid AND status = 'ACTIVE'`,
      [PP_A, SP_A]
    );
    if (existingLink.rows.length === 0) {
      await adminPg.query(
        `DELETE FROM public."ParentStudentLink"
          WHERE parent_id = $1::uuid AND student_id = $2::uuid AND status = 'PENDING'`,
        [PP_A, SP_A]
      );
      await adminPg.query(
        `INSERT INTO public."ParentStudentLink" (id, tenant_id, parent_id, student_id, status, created_at, updated_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'ACTIVE', NOW(), NOW())`,
        [LINK_A, T_COMMON, PP_A, SP_A]
      );
    }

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

    storageAdapter = new StubPrivateStorageAdapter("newtoz-test-bucket", "ap-south-1");

    const config: ApiEnvConfig = {
      NODE_ENV: "test",
      PORT: 0,
      LOG_LEVEL: "silent",
      DATABASE_URL: `postgresql://newtoz_user_role@127.0.0.1:${PORT}/${DB}?schema=public`,
      JWT_SECRET,
      JWT_ISSUER,
      JWT_AUDIENCE,
      NONCE_BROKER_URL: `http://127.0.0.1:${brokerPort}`,
      NONCE_BROKER_TIMEOUT_MS: 3000,
      NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_AUTH_TOKEN,
      REDIS_URL: "redis://127.0.0.1:6379",
      S3_BUCKET: "newtoz-test-bucket",
      S3_REGION: "ap-south-1",
    };

    apiApp = createApp({ config, userPrisma, authPrisma, brokerClient, storageAdapter });
  });

  after(async () => {
    try {
      if (createdFileIds.length > 0) {
        await adminPg.query(
          `DELETE FROM public."AssignmentSubmission" WHERE submission_file_asset_id = ANY($1::uuid[])`,
          [createdFileIds]
        );
        await adminPg.query(`DELETE FROM public."PackageSubscription" WHERE slip_file_asset_id = ANY($1::uuid[])`, [
          createdFileIds,
        ]);
        await adminPg.query(`DELETE FROM public."FileAsset" WHERE id = ANY($1::uuid[])`, [createdFileIds]);
      }
      await adminPg.query(`DELETE FROM public."Package" WHERE id = ANY($1::uuid[])`, [[PKG_PUB_A, PKG_DRAFT_B]]);
      await adminPg.query(`DELETE FROM public."Assignment" WHERE id = $1::uuid`, [ASSIGN_B]);
      await adminPg.query(`DELETE FROM public."ParentStudentLink" WHERE id = $1::uuid`, [LINK_A]);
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
      // ignore if already stopped
    }
  });

  it("1. Valid student upload derives Tutor A tenantId (not PLATFORM_COMMON), confirms PENDING -> ACTIVE, and satisfies AssignmentSubmission composite FK", async () => {
    const presign = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        category: FileAssetCategory.ASSIGNMENT_SUBMISSION,
        entityType: FileAssetEntityType.ASSIGNMENT_SUBMISSION,
        entityId: ASSIGN_A,
        originalFileName: "homework1.pdf",
        mimeType: "application/pdf",
        sizeBytes: 4096,
      });

    assert.equal(presign.status, 201);
    const fileAsset = presign.body.data.fileAsset;
    createdFileIds.push(fileAsset.id);

    // Must be scoped to Tutor A's tenant, NEVER PLATFORM_COMMON!
    assert.equal(fileAsset.tenantId, T_TUTOR_A);
    assert.equal(fileAsset.status, FileAssetStatus.PENDING);

    // Simulate S3 PUT upload
    const storageKey = await getStorageKeyFromDb(fileAsset.id);
    assert.ok(storageKey.startsWith(`tenants/${T_TUTOR_A}/assignment_submission/`));
    storageAdapter.putObjectForTest(storageKey, { sizeBytes: 4096, mimeType: "application/pdf" });

    // Confirm upload -> transitions PENDING -> ACTIVE
    const confirm = await request(apiApp)
      .post(`/api/v1/files/${fileAsset.id}/confirm`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(confirm.status, 200);
    assert.equal(confirm.body.data.fileAsset.status, FileAssetStatus.AVAILABLE);
    assert.equal(confirm.body.data.alreadyConfirmed, false);

    // Duplicate confirmation -> idempotent 200 OK
    const dupConfirm = await request(apiApp)
      .post(`/api/v1/files/${fileAsset.id}/confirm`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(dupConfirm.status, 200);
    assert.equal(dupConfirm.body.data.fileAsset.status, FileAssetStatus.AVAILABLE);
    assert.equal(dupConfirm.body.data.alreadyConfirmed, true);

    // Composite FK correctness: attaching to AssignmentSubmission under T_TUTOR_A succeeds
    const subId = crypto.randomUUID();
    await adminPg.query(
      `INSERT INTO public."AssignmentSubmission" (id, tenant_id, assignment_id, student_id, submission_file_asset_id, status, created_at, updated_at)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'SUBMITTED', NOW(), NOW())`,
      [subId, T_TUTOR_A, ASSIGN_A, SP_A, fileAsset.id]
    );

    // Cross-tenant composite FK violation: attaching T_TUTOR_A file under T_TUTOR_B MUST fail with 23503
    await assert.rejects(
      () =>
        adminPg.query(
          `INSERT INTO public."AssignmentSubmission" (id, tenant_id, assignment_id, student_id, submission_file_asset_id, status, created_at, updated_at)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'SUBMITTED', NOW(), NOW())`,
          [crypto.randomUUID(), T_TUTOR_B, ASSIGN_B, SP_A, fileAsset.id]
        ),
      (err: { code?: string }) => err.code === "23503"
    );

    // File access isolation: Student A (uploader) & Tutor A (target workspace) can download; Student B & Tutor B get 404
    const dlStudentA = await request(apiApp)
      .get(`/api/v1/files/${fileAsset.id}/presign-download`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(dlStudentA.status, 200);

    const dlTutorA = await request(apiApp)
      .get(`/api/v1/files/${fileAsset.id}/presign-download`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(dlTutorA.status, 200);

    const dlStudentB = await request(apiApp)
      .get(`/api/v1/files/${fileAsset.id}/presign-download`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(dlStudentB.status, 404);

    const dlTutorB = await request(apiApp)
      .get(`/api/v1/files/${fileAsset.id}/presign-download`)
      .set("Authorization", `Bearer ${tutorBJwt}`);
    assert.equal(dlTutorB.status, 404);
  });

  it("2. Valid parent upload derives Tutor A tenantId for published Package, confirms, and satisfies PackageSubscription composite FK", async () => {
    const presign = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${parentAJwt}`)
      .send({
        category: FileAssetCategory.PACKAGE_PAYMENT_EVIDENCE,
        entityType: FileAssetEntityType.PACKAGE_SUBSCRIPTION,
        entityId: PKG_PUB_A,
        originalFileName: "bank-slip.png",
        mimeType: "image/png",
        sizeBytes: 8192,
      });

    assert.equal(presign.status, 201);
    const fileAsset = presign.body.data.fileAsset;
    createdFileIds.push(fileAsset.id);
    assert.equal(fileAsset.tenantId, T_TUTOR_A);

    const storageKey = await getStorageKeyFromDb(fileAsset.id);
    storageAdapter.putObjectForTest(storageKey, { sizeBytes: 8192, mimeType: "image/png" });

    const confirm = await request(apiApp)
      .post(`/api/v1/files/${fileAsset.id}/confirm`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(confirm.status, 200);
    assert.equal(confirm.body.data.fileAsset.status, FileAssetStatus.AVAILABLE);

    // Composite FK correctness on PackageSubscription(slip_file_asset_id, tenant_id)
    await adminPg.query(
      `INSERT INTO public."PackageSubscription"
         (id, tenant_id, student_id, package_id, submitted_by_user_id, status, paid_amount_lkr, slip_file_asset_id, start_date, end_date, created_at, updated_at)
       VALUES
         ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'PENDING', 5000.00, $6::uuid, NOW(), NOW() + INTERVAL '30 days', NOW(), NOW())`,
      [crypto.randomUUID(), T_TUTOR_A, SP_A, PKG_PUB_A, U_PARENT_A, fileAsset.id]
    );
  });

  it("3. Valid teacher upload for own Assignment confirms PENDING -> ACTIVE", async () => {
    const presign = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        category: FileAssetCategory.ASSIGNMENT_ATTACHMENT,
        entityType: FileAssetEntityType.ASSIGNMENT,
        entityId: ASSIGN_A,
        originalFileName: "rubric.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
      });

    assert.equal(presign.status, 201);
    const fileAsset = presign.body.data.fileAsset;
    createdFileIds.push(fileAsset.id);
    assert.equal(fileAsset.tenantId, T_TUTOR_A);

    const storageKey = await getStorageKeyFromDb(fileAsset.id);
    storageAdapter.putObjectForTest(storageKey, { sizeBytes: 1024, mimeType: "application/pdf" });

    const confirm = await request(apiApp)
      .post(`/api/v1/files/${fileAsset.id}/confirm`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(confirm.status, 200);
    assert.equal(confirm.body.data.fileAsset.status, FileAssetStatus.AVAILABLE);
  });

  it("4. Rejects cross-tenant uploads, client-supplied tenantId spoofing, and unauthorized targets", async () => {
    // Tutor A cannot upload attachment for Tutor B's Assignment
    const crossTutor = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        category: FileAssetCategory.ASSIGNMENT_ATTACHMENT,
        entityType: FileAssetEntityType.ASSIGNMENT,
        entityId: ASSIGN_B,
        originalFileName: "steal.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
      });
    assert.equal(crossTutor.status, 403);
    assert.equal(crossTutor.body.code, "FILE_TARGET_UNAUTHORIZED");

    // Client-supplied tenantId in body rejected
    const spoofTenant = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        tenantId: T_TUTOR_B,
        category: FileAssetCategory.ASSIGNMENT_SUBMISSION,
        entityType: FileAssetEntityType.ASSIGNMENT_SUBMISSION,
        entityId: ASSIGN_A,
        originalFileName: "spoof.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
      });
    assert.equal(spoofTenant.status, 403);
    assert.equal(spoofTenant.body.code, "TENANT_SPOOF_REJECTED");

    // Unentitled Student B cannot upload submission for Tutor A's Assignment
    const unentitled = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${studentBJwt}`)
      .send({
        category: FileAssetCategory.ASSIGNMENT_SUBMISSION,
        entityType: FileAssetEntityType.ASSIGNMENT_SUBMISSION,
        entityId: ASSIGN_A,
        originalFileName: "unauthorized.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
      });
    assert.equal(unentitled.status, 403);
    assert.equal(unentitled.body.code, "FILE_TARGET_UNAUTHORIZED");

    // Parent cannot upload slip for an UNPUBLISHED draft package
    const draftPkg = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${parentAJwt}`)
      .send({
        category: FileAssetCategory.PACKAGE_PAYMENT_EVIDENCE,
        entityType: FileAssetEntityType.PACKAGE_SUBSCRIPTION,
        entityId: PKG_DRAFT_B,
        originalFileName: "draft-slip.png",
        mimeType: "image/png",
        sizeBytes: 1024,
      });
    assert.equal(draftPkg.status, 403);
    assert.equal(draftPkg.body.code, "FILE_TARGET_UNAUTHORIZED");

    // Student cannot upload PROFILE_AVATAR for another user
    const otherAvatar = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        category: FileAssetCategory.PROFILE_AVATAR,
        entityType: FileAssetEntityType.USER,
        entityId: U_STUDENT_B,
        originalFileName: "avatar.png",
        mimeType: "image/png",
        sizeBytes: 1024,
      });
    assert.equal(otherAvatar.status, 403);
    assert.equal(otherAvatar.body.code, "FILE_TARGET_UNAUTHORIZED");
  });

  it("5. Rejects invalid confirmations: missing storage object, metadata mismatch, and non-uploader confirmation", async () => {
    const presign = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        category: FileAssetCategory.ASSIGNMENT_SUBMISSION,
        entityType: FileAssetEntityType.ASSIGNMENT_SUBMISSION,
        entityId: ASSIGN_A,
        originalFileName: "missing-object.pdf",
        mimeType: "application/pdf",
        sizeBytes: 2048,
      });
    assert.equal(presign.status, 201);
    const fileId = presign.body.data.fileAsset.id;
    createdFileIds.push(fileId);

    // Confirm before object exists in storage -> 400 FILE_OBJECT_NOT_FOUND
    const missingObj = await request(apiApp)
      .post(`/api/v1/files/${fileId}/confirm`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(missingObj.status, 400);
    assert.equal(missingObj.body.code, "FILE_OBJECT_NOT_FOUND");

    // Upload object with wrong sizeBytes -> 400 FILE_METADATA_MISMATCH
    const storageKey = await getStorageKeyFromDb(fileId);
    storageAdapter.putObjectForTest(storageKey, { sizeBytes: 9999, mimeType: "application/pdf" });

    const wrongSize = await request(apiApp)
      .post(`/api/v1/files/${fileId}/confirm`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(wrongSize.status, 400);
    assert.equal(wrongSize.body.code, "FILE_METADATA_MISMATCH");

    // Fix size but wrong MIME -> 400 FILE_METADATA_MISMATCH
    storageAdapter.putObjectForTest(storageKey, { sizeBytes: 2048, mimeType: "image/png" });
    const wrongMime = await request(apiApp)
      .post(`/api/v1/files/${fileId}/confirm`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(wrongMime.status, 400);
    assert.equal(wrongMime.body.code, "FILE_METADATA_MISMATCH");

    // Non-uploader (even Tutor A who owns the tenant!) cannot confirm Student A's PENDING upload -> 404
    storageAdapter.putObjectForTest(storageKey, { sizeBytes: 2048, mimeType: "application/pdf" });
    const nonUploader = await request(apiApp)
      .post(`/api/v1/files/${fileId}/confirm`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(nonUploader.status, 404);
    assert.equal(nonUploader.body.code, "FILE_NOT_FOUND");
  });
});
