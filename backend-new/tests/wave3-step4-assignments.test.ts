import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import jwt from "jsonwebtoken";
import pg from "pg";
import request from "supertest";
import {
  AssignmentStatus,
  FileAssetCategory,
  FileAssetEntityType,
  PrismaClient,
  Role,
  SubmissionStatus,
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

const JWT_SECRET = "wave3_step4_jwt_secret_minimum_32_characters_long";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_AUTH_TOKEN = "wave3_step4_broker_ipc_shared_secret";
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
const LINK_A = "73000000-0000-4000-8000-000000000001";

let userPrisma: PrismaClient;
let authPrisma: PrismaClient;
let brokerPrisma: PrismaClient;
let adminPg: pg.Client;
let brokerServer: http.Server;
let storageAdapter: StubPrivateStorageAdapter;
let apiApp: ReturnType<typeof createApp>;

const createdCourseIds: string[] = [];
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

describe("Phase 3 Wave 3 Step 4 â€” Assignments Module", () => {
  const tutorAJwt = signToken({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });
  const tutorBJwt = signToken({ sub: U_TUTOR_B, role: Role.TEACHER, tenantId: T_TUTOR_B, tokenVersion: 0 });
  const studentAJwt = signToken({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const studentBJwt = signToken({ sub: U_STUDENT_B, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const parentAJwt = signToken({ sub: U_PARENT_A, role: Role.PARENT, tenantId: T_COMMON, tokenVersion: 0 });

  let courseId = "";
  let pubAssignmentId = "";
  let draftAssignmentId = "";
  let expiredAssignmentId = "";
  let tempAssignmentId = "";
  let submissionId = "";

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
      if (createdCourseIds.length > 0) {
        await adminPg.query(
          `DELETE FROM public."AssignmentSubmission"
            WHERE assignment_id IN (SELECT id FROM public."Assignment" WHERE course_id = ANY($1::uuid[]))`,
          [createdCourseIds]
        );
        await adminPg.query(`DELETE FROM public."Assignment" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
        await adminPg.query(`DELETE FROM public."Enrollment" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
        await adminPg.query(`DELETE FROM public."Course" WHERE id = ANY($1::uuid[])`, [createdCourseIds]);
      }
      if (createdFileIds.length > 0) {
        await adminPg.query(`DELETE FROM public."FileAsset" WHERE id = ANY($1::uuid[])`, [createdFileIds]);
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

  it("1. Teacher assignment CRUD, published vs unpublished visibility, student entitlement & cross-tenant isolation", async () => {
    const slug = `w3s4-maths-${crypto.randomBytes(4).toString("hex")}`;
    const cRes = await request(apiApp)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "A/L Combined Maths", slug, subject: "Mathematics", isPublished: true });
    assert.equal(cRes.status, 201);
    courseId = cRes.body.data.id;
    createdCourseIds.push(courseId);

    // Enroll Student A in this course
    const enr = await request(apiApp)
      .post("/api/v1/enrollments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ studentId: SP_A, courseId });
    assert.equal(enr.status, 201);

    const futureDue = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const pastDue = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    // Cross-tenant course assignment creation rejected -> 404
    const crossCreate = await request(apiApp)
      .post("/api/v1/assignments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId: COURSE_B, title: "Cross Tenant", maxMarks: 100, dueDate: futureDue });
    assert.equal(crossCreate.status, 404);

    // Create draft assignment, then publish via PATCH
    const a1 = await request(apiApp)
      .post("/api/v1/assignments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        courseId,
        title: "Calculus Problem Set 1",
        description: "Solve integration problems 1-10",
        maxMarks: 100,
        dueDate: futureDue,
        status: AssignmentStatus.DRAFT,
      });
    assert.equal(a1.status, 201);
    pubAssignmentId = a1.body.data.id;

    // While DRAFT, entitled Student A gets 404
    const draftHidden = await request(apiApp)
      .get(`/api/v1/assignments/${pubAssignmentId}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(draftHidden.status, 404);

    // Publish assignment via PATCH
    const pubPatch = await request(apiApp)
      .patch(`/api/v1/assignments/${pubAssignmentId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ status: AssignmentStatus.PUBLISHED });
    assert.equal(pubPatch.status, 200);
    assert.equal(pubPatch.body.data.status, AssignmentStatus.PUBLISHED);

    // Cross-tenant Tutor B PATCH -> 404
    const crossPatch = await request(apiApp)
      .patch(`/api/v1/assignments/${pubAssignmentId}`)
      .set("Authorization", `Bearer ${tutorBJwt}`)
      .send({ title: "Hijacked" });
    assert.equal(crossPatch.status, 404);

    // Create permanent DRAFT, EXPIRED, and TEMP assignments
    const aDraft = await request(apiApp)
      .post("/api/v1/assignments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId, title: "Hidden Draft", maxMarks: 50, dueDate: futureDue, status: AssignmentStatus.DRAFT });
    assert.equal(aDraft.status, 201);
    draftAssignmentId = aDraft.body.data.id;

    const aExp = await request(apiApp)
      .post("/api/v1/assignments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId, title: "Expired Set", maxMarks: 50, dueDate: pastDue, status: AssignmentStatus.PUBLISHED });
    assert.equal(aExp.status, 201);
    expiredAssignmentId = aExp.body.data.id;

    const aTemp = await request(apiApp)
      .post("/api/v1/assignments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId, title: "Temp Delete", maxMarks: 20, dueDate: futureDue, status: AssignmentStatus.DRAFT });
    assert.equal(aTemp.status, 201);
    tempAssignmentId = aTemp.body.data.id;

    // Soft-delete temp assignment (0 submissions) succeeds
    const delTemp = await request(apiApp)
      .delete(`/api/v1/assignments/${tempAssignmentId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(delTemp.status, 200);
    assert.ok(delTemp.body.data.deletedAt);

    // Entitled Student A & linked Parent A see published assignment; unentitled Student B gets 404
    const stAGet = await request(apiApp)
      .get(`/api/v1/assignments/${pubAssignmentId}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(stAGet.status, 200);

    const parAGet = await request(apiApp)
      .get(`/api/v1/assignments/${pubAssignmentId}`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(parAGet.status, 200);

    const stBGet = await request(apiApp)
      .get(`/api/v1/assignments/${pubAssignmentId}`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(stBGet.status, 404);

    // Draft invisible to Student A & Parent A
    const stADraft = await request(apiApp)
      .get(`/api/v1/assignments/${draftAssignmentId}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(stADraft.status, 404);
  });

  it("2. Submission rules: file validation, deadline check, concurrent submission, resubmission & parent read-only", async () => {
    // Upload submission file via Step 1 File Management (derives T_TUTOR_A)
    const presign = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        category: FileAssetCategory.ASSIGNMENT_SUBMISSION,
        entityType: FileAssetEntityType.ASSIGNMENT_SUBMISSION,
        entityId: pubAssignmentId,
        originalFileName: "calculus-answers.pdf",
        mimeType: "application/pdf",
        sizeBytes: 3072,
      });
    assert.equal(presign.status, 201);
    const fileId = presign.body.data.fileAsset.id;
    createdFileIds.push(fileId);

    // Unconfirmed PENDING file rejected -> 400 INVALID_SUBMISSION_FILE
    const unconfirmed = await request(apiApp)
      .post(`/api/v1/assignments/${pubAssignmentId}/submissions`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ submissionFileAssetId: fileId });
    assert.equal(unconfirmed.status, 400);
    assert.equal(unconfirmed.body.code, "INVALID_SUBMISSION_FILE");

    // Confirm file PENDING -> AVAILABLE
    const storageKey = await getStorageKeyFromDb(fileId);
    storageAdapter.putObjectForTest(storageKey, { sizeBytes: 3072, mimeType: "application/pdf" });
    const conf = await request(apiApp)
      .post(`/api/v1/files/${fileId}/confirm`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(conf.status, 200);

    // Past-deadline submission rejected -> 400 ASSIGNMENT_DEADLINE_PASSED
    const pastSub = await request(apiApp)
      .post(`/api/v1/assignments/${expiredAssignmentId}/submissions`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ textContent: "Late submission" });
    assert.equal(pastSub.status, 400);
    assert.equal(pastSub.body.code, "ASSIGNMENT_DEADLINE_PASSED");

    // Parent cannot submit assignment -> 403 FORBIDDEN_ROLE
    const parentSub = await request(apiApp)
      .post(`/api/v1/assignments/${pubAssignmentId}/submissions`)
      .set("Authorization", `Bearer ${parentAJwt}`)
      .send({ textContent: "Parent trying to submit" });
    assert.equal(parentSub.status, 403);

    // Unentitled Student B cannot submit -> 404
    const unentitledSub = await request(apiApp)
      .post(`/api/v1/assignments/${pubAssignmentId}/submissions`)
      .set("Authorization", `Bearer ${studentBJwt}`)
      .send({ textContent: "Not enrolled" });
    assert.equal(unentitledSub.status, 404);

    // Concurrent submissions by Student A serialized by pg_advisory_xact_lock -> 1 created (201) + 1 resubmitted (200)
    const [s1, s2] = await Promise.all([
      request(apiApp)
        .post(`/api/v1/assignments/${pubAssignmentId}/submissions`)
        .set("Authorization", `Bearer ${studentAJwt}`)
        .send({ textContent: "Attempt v1", submissionFileAssetId: fileId }),
      request(apiApp)
        .post(`/api/v1/assignments/${pubAssignmentId}/submissions`)
        .set("Authorization", `Bearer ${studentAJwt}`)
        .send({ textContent: "Attempt v2", submissionFileAssetId: fileId }),
    ]);
    const statuses = [s1.status, s2.status].sort();
    assert.deepEqual(statuses, [200, 201]);
    submissionId = s1.body.data.submission.id;
    assert.equal(s2.body.data.submission.id, submissionId);

    // Explicit resubmission before grading succeeds -> 200
    const resub = await request(apiApp)
      .post(`/api/v1/assignments/${pubAssignmentId}/submissions`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ textContent: "Final submission v3", submissionFileAssetId: fileId });
    assert.equal(resub.status, 200);
    assert.equal(resub.body.data.resubmitted, true);
    assert.equal(resub.body.data.submission.textContent, "Final submission v3");
  });

  it("3. Teacher grading, feedback, unauthorized grading block, post-grading resubmission lock & parent read-only progress", async () => {
    // Student cannot grade own submission -> 403
    const stGrade = await request(apiApp)
      .patch(`/api/v1/assignments/${pubAssignmentId}/submissions/${submissionId}/grade`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ marksObtained: 100 });
    assert.equal(stGrade.status, 403);

    // Parent cannot grade submission -> 403
    const parGrade = await request(apiApp)
      .patch(`/api/v1/assignments/${pubAssignmentId}/submissions/${submissionId}/grade`)
      .set("Authorization", `Bearer ${parentAJwt}`)
      .send({ marksObtained: 100 });
    assert.equal(parGrade.status, 403);

    // Cross-tenant Tutor B cannot grade Tutor A's submission -> 404
    const crossGrade = await request(apiApp)
      .patch(`/api/v1/assignments/${pubAssignmentId}/submissions/${submissionId}/grade`)
      .set("Authorization", `Bearer ${tutorBJwt}`)
      .send({ marksObtained: 80 });
    assert.equal(crossGrade.status, 404);

    // Marks exceeding maxMarks (100) rejected -> 400 MARKS_EXCEED_MAX
    const overMax = await request(apiApp)
      .patch(`/api/v1/assignments/${pubAssignmentId}/submissions/${submissionId}/grade`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ marksObtained: 150 });
    assert.equal(overMax.status, 400);
    assert.equal(overMax.body.code, "MARKS_EXCEED_MAX");

    // Valid grading by owner Tutor A -> 200 OK
    const graded = await request(apiApp)
      .patch(`/api/v1/assignments/${pubAssignmentId}/submissions/${submissionId}/grade`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        marksObtained: 92.5,
        teacherFeedback: "Excellent integration steps!",
        status: SubmissionStatus.RESULT_RELEASED,
      });
    assert.equal(graded.status, 200);
    assert.equal(graded.body.data.status, SubmissionStatus.RESULT_RELEASED);
    assert.equal(Number(graded.body.data.marksObtained), 92.5);
    assert.equal(graded.body.data.teacherFeedback, "Excellent integration steps!");
    assert.ok(graded.body.data.markedAt);

    // Student A & linked Parent A can view graded submission & feedback
    const stSubs = await request(apiApp)
      .get(`/api/v1/assignments/${pubAssignmentId}/submissions`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(stSubs.status, 200);
    assert.equal(stSubs.body.data.length, 1);
    assert.equal(Number(stSubs.body.data[0].marksObtained), 92.5);

    const parSubs = await request(apiApp)
      .get(`/api/v1/assignments/${pubAssignmentId}/submissions?studentId=${SP_A}`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(parSubs.status, 200);
    assert.equal(parSubs.body.data.length, 1);

    // Parent A requesting unlinked Student B's submissions -> 403
    const parUnlinked = await request(apiApp)
      .get(`/api/v1/assignments/${pubAssignmentId}/submissions?studentId=${SP_B}`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(parUnlinked.status, 403);

    // Resubmission after grading is blocked -> 409 SUBMISSION_ALREADY_GRADED
    const resubAfterGrade = await request(apiApp)
      .post(`/api/v1/assignments/${pubAssignmentId}/submissions`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ textContent: "Trying to overwrite graded work" });
    assert.equal(resubAfterGrade.status, 409);
    assert.equal(resubAfterGrade.body.code, "SUBMISSION_ALREADY_GRADED");

    // Soft-deleting assignment with submissions is blocked -> 409 ASSIGNMENT_HAS_SUBMISSIONS
    const delWithSubs = await request(apiApp)
      .delete(`/api/v1/assignments/${pubAssignmentId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(delWithSubs.status, 409);
    assert.equal(delWithSubs.body.code, "ASSIGNMENT_HAS_SUBMISSIONS");
  });
});
