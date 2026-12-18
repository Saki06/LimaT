import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import jwt from "jsonwebtoken";
import pg from "pg";
import request from "supertest";
import {
  BillingCycle,
  FileAssetCategory,
  FileAssetEntityType,
  PaymentMethod,
  PaymentTransactionStatus,
  PrismaClient,
  Role,
  SubscriptionStatus,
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

const JWT_SECRET = "wave3_step3_jwt_secret_minimum_32_characters_long";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_AUTH_TOKEN = "wave3_step3_broker_ipc_shared_secret";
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
const SP_A = "30000000-0000-4000-8000-000000000003";
const SP_B = "30000000-0000-4000-8000-000000000004";
const PP_A = "30000000-0000-4000-8000-000000000005";
const COURSE_B = "40000000-0000-4000-8000-000000000002";
const LINK_A = "72000000-0000-4000-8000-000000000001";

let userPrisma: PrismaClient;
let authPrisma: PrismaClient;
let brokerPrisma: PrismaClient;
let adminPg: pg.Client;
let brokerServer: http.Server;
let storageAdapter: StubPrivateStorageAdapter;
let apiApp: ReturnType<typeof createApp>;

const createdCourseIds: string[] = [];
const createdPackageIds: string[] = [];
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

describe("Phase 3 Wave 3 Step 3 â€” Commerce Module", () => {
  const tutorAJwt = signToken({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });
  const tutorBJwt = signToken({ sub: U_TUTOR_B, role: Role.TEACHER, tenantId: T_TUTOR_B, tokenVersion: 0 });
  const studentAJwt = signToken({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const studentBJwt = signToken({ sub: U_STUDENT_B, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const parentAJwt = signToken({ sub: U_PARENT_A, role: Role.PARENT, tenantId: T_COMMON, tokenVersion: 0 });

  let courseId = "";
  let pubPackageId = "";
  let draftPackageId = "";
  let deletedPackageId = "";
  let studentBSubId = "";
  let parentASubId = "";
  const bankRefStudentB = `BNK-W3S3-${crypto.randomBytes(4).toString("hex")}`;
  const bankRefParentA = `BNK-W3S3-${crypto.randomBytes(4).toString("hex")}`;

  before(async () => {
    execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PORT}`, "start"], {
      stdio: "ignore",
    });

    adminPg = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", database: DB });
    await adminPg.connect();

    // Ensure Parent A -> Student A link is ACTIVE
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
      if (createdPackageIds.length > 0) {
        await adminPg.query(
          `DELETE FROM public."PaymentTransaction"
            WHERE package_subscription_id IN (SELECT id FROM public."PackageSubscription" WHERE package_id = ANY($1::uuid[]))`,
          [createdPackageIds]
        );
        await adminPg.query(`DELETE FROM public."PackageSubscription" WHERE package_id = ANY($1::uuid[])`, [
          createdPackageIds,
        ]);
        await adminPg.query(`DELETE FROM public."PackageCourse" WHERE package_id = ANY($1::uuid[])`, [
          createdPackageIds,
        ]);
        await adminPg.query(`DELETE FROM public."Package" WHERE id = ANY($1::uuid[])`, [createdPackageIds]);
      }
      if (createdFileIds.length > 0) {
        await adminPg.query(`DELETE FROM public."FileAsset" WHERE id = ANY($1::uuid[])`, [createdFileIds]);
      }
      if (createdCourseIds.length > 0) {
        await adminPg.query(`DELETE FROM public."Course" WHERE id = ANY($1::uuid[])`, [createdCourseIds]);
      }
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
      // ignore
    }
  });

  it("1. Package CRUD, PackageCourse linking, cross-tenant isolation & public catalog visibility", async () => {
    const slug = `w3s3-chem-${crypto.randomBytes(4).toString("hex")}`;
    const cRes = await request(apiApp)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "A/L Chemistry Pro", slug, subject: "Chemistry", isPublished: true });
    assert.equal(cRes.status, 201);
    courseId = cRes.body.data.id;
    createdCourseIds.push(courseId);

    // Create published, draft, and to-be-deleted packages under Tutor A
    const pPub = await request(apiApp)
      .post("/api/v1/packages")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: "Chemistry Monthly Pass",
        subject: "Chemistry",
        priceLkr: 4500,
        billingCycle: BillingCycle.MONTHLY,
        durationDays: 30,
        isPublished: true,
      });
    assert.equal(pPub.status, 201);
    pubPackageId = pPub.body.data.id;
    createdPackageIds.push(pubPackageId);

    const pDraft = await request(apiApp)
      .post("/api/v1/packages")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: "Hidden Draft Pass",
        priceLkr: 9000,
        billingCycle: BillingCycle.QUARTERLY,
        durationDays: 90,
        isPublished: false,
      });
    assert.equal(pDraft.status, 201);
    draftPackageId = pDraft.body.data.id;
    createdPackageIds.push(draftPackageId);

    const pDel = await request(apiApp)
      .post("/api/v1/packages")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: "Deleted Pass",
        priceLkr: 2500,
        billingCycle: BillingCycle.MONTHLY,
        durationDays: 30,
        isPublished: true,
      });
    assert.equal(pDel.status, 201);
    deletedPackageId = pDel.body.data.id;
    createdPackageIds.push(deletedPackageId);

    // Update published package
    const upd = await request(apiApp)
      .patch(`/api/v1/packages/${pubPackageId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "Chemistry Monthly Pass (Updated)" });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.data.title, "Chemistry Monthly Pass (Updated)");

    // Cross-tenant update by Tutor B -> 404
    const crossUpd = await request(apiApp)
      .patch(`/api/v1/packages/${pubPackageId}`)
      .set("Authorization", `Bearer ${tutorBJwt}`)
      .send({ title: "Hijacked" });
    assert.equal(crossUpd.status, 404);

    // Soft-delete pDel
    const delRes = await request(apiApp)
      .delete(`/api/v1/packages/${deletedPackageId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(delRes.status, 200);
    assert.ok(delRes.body.data.deletedAt);

    // Link Tutor A's course to Tutor A's package -> 201; linking Tutor B's course -> 404
    const linkOk = await request(apiApp)
      .post(`/api/v1/packages/${pubPackageId}/courses`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId });
    assert.equal(linkOk.status, 201);

    const linkCross = await request(apiApp)
      .post(`/api/v1/packages/${pubPackageId}/courses`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId: COURSE_B });
    assert.equal(linkCross.status, 404);

    // Public catalog (no JWT): published visible, draft & deleted hidden
    const pubDetail = await request(apiApp).get(`/api/v1/packages/${pubPackageId}`);
    assert.equal(pubDetail.status, 200);
    assert.equal(pubDetail.body.data.packageCourses.length, 1);

    const draftDetail = await request(apiApp).get(`/api/v1/packages/${draftPackageId}`);
    assert.equal(draftDetail.status, 404);

    const delDetail = await request(apiApp).get(`/api/v1/packages/${deletedPackageId}`);
    assert.equal(delDetail.status, 404);
  });

  it("2. Student & Parent subscription requests, bank slip attachment, duplicate bankRefNo & invalid parent-child rejection", async () => {
    // Upload + confirm bank slip for Student B targeting pubPackageId (derives T_TUTOR_A)
    const presign = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${studentBJwt}`)
      .send({
        category: FileAssetCategory.PACKAGE_PAYMENT_EVIDENCE,
        entityType: FileAssetEntityType.PACKAGE_SUBSCRIPTION,
        entityId: pubPackageId,
        originalFileName: "slip-student-b.png",
        mimeType: "image/png",
        sizeBytes: 4096,
      });
    assert.equal(presign.status, 201);
    const slipId = presign.body.data.fileAsset.id;
    createdFileIds.push(slipId);

    // Attempting to submit with UNCONFIRMED PENDING slip -> 400 INVALID_SLIP_FILE_ASSET
    const unconfirmedSlip = await request(apiApp)
      .post("/api/v1/subscriptions")
      .set("Authorization", `Bearer ${studentBJwt}`)
      .send({
        packageId: pubPackageId,
        paidAmountLkr: 4500,
        bankRefNo: bankRefStudentB,
        slipFileAssetId: slipId,
      });
    assert.equal(unconfirmedSlip.status, 400);
    assert.equal(unconfirmedSlip.body.code, "INVALID_SLIP_FILE_ASSET");

    // Confirm slip PENDING -> AVAILABLE
    const storageKey = await getStorageKeyFromDb(slipId);
    storageAdapter.putObjectForTest(storageKey, { sizeBytes: 4096, mimeType: "image/png" });
    const conf = await request(apiApp)
      .post(`/api/v1/files/${slipId}/confirm`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(conf.status, 200);

    // Reject fake PAYMENT_GATEWAY method -> 400
    const fakeGateway = await request(apiApp)
      .post("/api/v1/subscriptions")
      .set("Authorization", `Bearer ${studentBJwt}`)
      .send({
        packageId: pubPackageId,
        paidAmountLkr: 4500,
        paymentMethod: PaymentMethod.PAYMENT_GATEWAY,
        bankRefNo: bankRefStudentB,
      });
    assert.equal(fakeGateway.status, 400);

    // Valid Student B bank-slip subscription -> 201 PENDING + PaymentTransaction PENDING_REVIEW
    const subB = await request(apiApp)
      .post("/api/v1/subscriptions")
      .set("Authorization", `Bearer ${studentBJwt}`)
      .send({
        packageId: pubPackageId,
        paidAmountLkr: 4500,
        bankRefNo: bankRefStudentB,
        bankName: "BOC",
        slipFileAssetId: slipId,
      });
    assert.equal(subB.status, 201);
    assert.equal(subB.body.data.subscription.status, SubscriptionStatus.PENDING);
    assert.equal(subB.body.data.subscription.tenantId, T_TUTOR_A);
    assert.equal(subB.body.data.paymentTransaction.status, PaymentTransactionStatus.PENDING_REVIEW);
    studentBSubId = subB.body.data.subscription.id;

    // PENDING subscription must NOT grant course entitlement
    const entPending = await request(apiApp)
      .get(`/api/v1/enrollments/entitlement/${courseId}`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(entPending.status, 200);
    assert.equal(entPending.body.data.entitled, false);

    // Duplicate PENDING subscription for same (Student B, pubPackageId) -> 409
    const dupPending = await request(apiApp)
      .post("/api/v1/subscriptions")
      .set("Authorization", `Bearer ${studentBJwt}`)
      .send({
        packageId: pubPackageId,
        paidAmountLkr: 4500,
        bankRefNo: `BNK-OTHER-${crypto.randomBytes(3).toString("hex")}`,
      });
    assert.equal(dupPending.status, 409);

    // Parent A submitting for unlinked Student B -> 403 FORBIDDEN_STUDENT_SCOPE
    const invalidChild = await request(apiApp)
      .post("/api/v1/subscriptions")
      .set("Authorization", `Bearer ${parentAJwt}`)
      .send({
        packageId: pubPackageId,
        studentId: SP_B,
        paidAmountLkr: 4500,
        bankRefNo: bankRefParentA,
      });
    assert.equal(invalidChild.status, 403);
    assert.equal(invalidChild.body.code, "FORBIDDEN_STUDENT_SCOPE");

    // Duplicate bankRefNo (reusing Student B's bankRefNo for Parent A's linked child Student A) -> 409
    const dupBankRef = await request(apiApp)
      .post("/api/v1/subscriptions")
      .set("Authorization", `Bearer ${parentAJwt}`)
      .send({
        packageId: pubPackageId,
        studentId: SP_A,
        paidAmountLkr: 4500,
        bankRefNo: bankRefStudentB,
      });
    assert.equal(dupBankRef.status, 409);

    // Valid Parent A subscription for linked Student A -> 201 PENDING
    const subA = await request(apiApp)
      .post("/api/v1/subscriptions")
      .set("Authorization", `Bearer ${parentAJwt}`)
      .send({
        packageId: pubPackageId,
        studentId: SP_A,
        paidAmountLkr: 4500,
        bankRefNo: bankRefParentA,
      });
    assert.equal(subA.status, 201);
    assert.equal(subA.body.data.subscription.status, SubscriptionStatus.PENDING);
    parentASubId = subA.body.data.subscription.id;
  });

  it("3. Unauthorized approval, cross-tenant isolation, concurrent approval idempotency, entitlement activation & rejection", async () => {
    // Student cannot approve own subscription -> 403
    const studentApprove = await request(apiApp)
      .post(`/api/v1/subscriptions/${studentBSubId}/review`)
      .set("Authorization", `Bearer ${studentBJwt}`)
      .send({ decision: "APPROVE" });
    assert.equal(studentApprove.status, 403);

    // Cross-tenant Tutor B cannot approve Tutor A's subscription -> 404
    const crossApprove = await request(apiApp)
      .post(`/api/v1/subscriptions/${studentBSubId}/review`)
      .set("Authorization", `Bearer ${tutorBJwt}`)
      .send({ decision: "APPROVE" });
    assert.equal(crossApprove.status, 404);

    // Concurrent approval on Student B's subscription (serialized by FOR UPDATE)
    const [r1, r2] = await Promise.all([
      request(apiApp)
        .post(`/api/v1/subscriptions/${studentBSubId}/review`)
        .set("Authorization", `Bearer ${tutorAJwt}`)
        .send({ decision: "APPROVE", receiptNo: "RCP-W3S3-001" }),
      request(apiApp)
        .post(`/api/v1/subscriptions/${studentBSubId}/review`)
        .set("Authorization", `Bearer ${tutorAJwt}`)
        .send({ decision: "APPROVE", receiptNo: "RCP-W3S3-001" }),
    ]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const processedFlags = [r1.body.data.alreadyProcessed, r2.body.data.alreadyProcessed].sort();
    assert.deepEqual(processedFlags, [false, true]);
    assert.equal(r1.body.data.subscription.status, SubscriptionStatus.ACTIVE);
    assert.equal(r2.body.data.subscription.status, SubscriptionStatus.ACTIVE);

    // Exactly ONE SUCCEEDED PaymentTransaction recorded
    const txCheck = await adminPg.query<{ status: string }>(
      `SELECT status FROM public."PaymentTransaction" WHERE package_subscription_id = $1::uuid`,
      [studentBSubId]
    );
    assert.equal(txCheck.rows.length, 1);
    assert.equal(txCheck.rows[0]!.status, PaymentTransactionStatus.SUCCEEDED);

    // Conflicting REJECT after APPROVE -> 409 SUBSCRIPTION_STATE_CONFLICT
    const conflictReject = await request(apiApp)
      .post(`/api/v1/subscriptions/${studentBSubId}/review`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ decision: "REJECT" });
    assert.equal(conflictReject.status, 409);
    assert.equal(conflictReject.body.code, "SUBSCRIPTION_STATE_CONFLICT");

    // Approved ACTIVE subscription NOW grants course entitlement to Student B via app_has_course_entitlement()!
    const entActive = await request(apiApp)
      .get(`/api/v1/enrollments/entitlement/${courseId}`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(entActive.status, 200);
    assert.equal(entActive.body.data.entitled, true);

    // Tutor A rejects Parent A's subscription -> REJECTED + FAILED PaymentTransaction + NO entitlement
    const rejectRes = await request(apiApp)
      .post(`/api/v1/subscriptions/${parentASubId}/review`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ decision: "REJECT", paymentNotes: "Slip unreadable" });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.data.subscription.status, SubscriptionStatus.REJECTED);
    assert.equal(rejectRes.body.data.paymentTransaction.status, PaymentTransactionStatus.FAILED);

    const entRejected = await request(apiApp)
      .get(`/api/v1/enrollments/entitlement/${courseId}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(entRejected.status, 200);
    assert.equal(entRejected.body.data.entitled, false);

    // Conflicting APPROVE after REJECT -> 409
    const conflictApprove = await request(apiApp)
      .post(`/api/v1/subscriptions/${parentASubId}/review`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ decision: "APPROVE" });
    assert.equal(conflictApprove.status, 409);
  });
});
