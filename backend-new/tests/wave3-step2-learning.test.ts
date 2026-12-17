import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import jwt from "jsonwebtoken";
import pg from "pg";
import request from "supertest";
import { LessonContentType, PrismaClient, Role } from "../generated/prisma-client";
import { ApiEnvConfig } from "../src/config/env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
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

const JWT_SECRET = "wave3_step2_jwt_secret_minimum_32_characters_long";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_AUTH_TOKEN = "wave3_step2_broker_ipc_shared_secret";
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
const LINK_A = "71000000-0000-4000-8000-000000000001";

let userPrisma: PrismaClient;
let authPrisma: PrismaClient;
let brokerPrisma: PrismaClient;
let adminPg: pg.Client;
let brokerServer: http.Server;
let apiApp: ReturnType<typeof createApp>;

const createdCourseIds: string[] = [];

function signToken(claims: { sub: string; role: Role; tenantId: string | null; tokenVersion: number }) {
  return jwt.sign(claims, JWT_SECRET, {
    algorithm: "HS256",
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: 900,
  });
}

describe("Phase 3 Wave 3 Step 2 â€” Courses & Learning Extensions", () => {
  const tutorAJwt = signToken({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });
  const tutorBJwt = signToken({ sub: U_TUTOR_B, role: Role.TEACHER, tenantId: T_TUTOR_B, tokenVersion: 0 });
  const studentAJwt = signToken({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const studentBJwt = signToken({ sub: U_STUDENT_B, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const parentAJwt = signToken({ sub: U_PARENT_A, role: Role.PARENT, tenantId: T_COMMON, tokenVersion: 0 });

  let courseId = "";
  let mainModuleId = "";
  let tempModuleId = "";
  let freeLessonId = "";
  let paidLessonId = "";
  let draftLessonId = "";
  let tempLessonId = "";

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

    apiApp = createApp({ config, userPrisma, authPrisma, brokerClient });
  });

  after(async () => {
    try {
      if (createdCourseIds.length > 0) {
        await adminPg.query(`DELETE FROM public."StudentLessonCompletion" WHERE course_id = ANY($1::uuid[])`, [
          createdCourseIds,
        ]);
        await adminPg.query(`DELETE FROM public."Enrollment" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
        await adminPg.query(`DELETE FROM public."Lesson" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
        await adminPg.query(`DELETE FROM public."CourseModule" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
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

  it("1. Teacher module & lesson CRUD (PATCH/DELETE) and cross-tenant modification rejection", async () => {
    const slug = `w3s2-physics-${crypto.randomBytes(4).toString("hex")}`;
    const cRes = await request(apiApp)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "A/L Physics Mastery", slug, subject: "Physics", isPublished: true });
    assert.equal(cRes.status, 201);
    courseId = cRes.body.data.id;
    createdCourseIds.push(courseId);

    // Create 2 modules
    const m1 = await request(apiApp)
      .post(`/api/v1/courses/${courseId}/modules`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "Module 1: Mechanics", orderIndex: 1, isPublished: true });
    assert.equal(m1.status, 201);
    mainModuleId = m1.body.data.id;

    const m2 = await request(apiApp)
      .post(`/api/v1/courses/${courseId}/modules`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "Temp Module", orderIndex: 2, isPublished: false });
    assert.equal(m2.status, 201);
    tempModuleId = m2.body.data.id;

    // PATCH module by owner Tutor A succeeds
    const mPatch = await request(apiApp)
      .patch(`/api/v1/courses/${courseId}/modules/${mainModuleId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "Module 1: Classical Mechanics", description: "Kinematics & Dynamics" });
    assert.equal(mPatch.status, 200);
    assert.equal(mPatch.body.data.title, "Module 1: Classical Mechanics");

    // Cross-tenant PATCH/DELETE by Tutor B -> 404
    const crossModPatch = await request(apiApp)
      .patch(`/api/v1/courses/${courseId}/modules/${mainModuleId}`)
      .set("Authorization", `Bearer ${tutorBJwt}`)
      .send({ title: "Hijacked" });
    assert.equal(crossModPatch.status, 404);

    const crossModDel = await request(apiApp)
      .delete(`/api/v1/courses/${courseId}/modules/${tempModuleId}`)
      .set("Authorization", `Bearer ${tutorBJwt}`);
    assert.equal(crossModDel.status, 404);

    // Student attempting PATCH module -> 403
    const studentModPatch = await request(apiApp)
      .patch(`/api/v1/courses/${courseId}/modules/${mainModuleId}`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ title: "Student Hack" });
    assert.equal(studentModPatch.status, 403);

    // Create free-preview, paid, draft, and temp lessons
    const lFree = await request(apiApp)
      .post(`/api/v1/courses/${courseId}/modules/${mainModuleId}/lessons`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: "Lesson 1: Intro (Free)",
        contentType: LessonContentType.TEXT,
        contentBody: "Welcome to Physics!",
        orderIndex: 1,
        isFreePreview: true,
        isPublished: true,
      });
    assert.equal(lFree.status, 201);
    freeLessonId = lFree.body.data.id;

    const lPaid = await request(apiApp)
      .post(`/api/v1/courses/${courseId}/modules/${mainModuleId}/lessons`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: "Lesson 2: Newton Laws (Paid)",
        contentType: LessonContentType.TEXT,
        contentBody: "Paid deep-dive content",
        orderIndex: 2,
        isFreePreview: false,
        isPublished: true,
      });
    assert.equal(lPaid.status, 201);
    paidLessonId = lPaid.body.data.id;

    const lDraft = await request(apiApp)
      .post(`/api/v1/courses/${courseId}/modules/${mainModuleId}/lessons`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: "Lesson 3: Draft Preview",
        contentType: LessonContentType.TEXT,
        contentBody: "Unpublished draft",
        orderIndex: 3,
        isFreePreview: true,
        isPublished: false,
      });
    assert.equal(lDraft.status, 201);
    draftLessonId = lDraft.body.data.id;

    const lTemp = await request(apiApp)
      .post(`/api/v1/courses/${courseId}/modules/${tempModuleId}/lessons`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: "Temp Lesson",
        contentType: LessonContentType.TEXT,
        orderIndex: 1,
        isFreePreview: false,
        isPublished: false,
      });
    assert.equal(lTemp.status, 201);
    tempLessonId = lTemp.body.data.id;

    // PATCH lesson by owner Tutor A succeeds
    const lPatch = await request(apiApp)
      .patch(`/api/v1/courses/${courseId}/modules/${mainModuleId}/lessons/${paidLessonId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "Lesson 2: Newton's Three Laws (Paid)", durationMinutes: 45 });
    assert.equal(lPatch.status, 200);
    assert.equal(lPatch.body.data.durationMinutes, 45);

    // Cross-tenant PATCH/DELETE lesson by Tutor B -> 404
    const crossLessonPatch = await request(apiApp)
      .patch(`/api/v1/courses/${courseId}/modules/${mainModuleId}/lessons/${paidLessonId}`)
      .set("Authorization", `Bearer ${tutorBJwt}`)
      .send({ title: "Hijacked Lesson" });
    assert.equal(crossLessonPatch.status, 404);

    // Soft-delete temp lesson & temp module (no historical completions) succeeds
    const delTempLesson = await request(apiApp)
      .delete(`/api/v1/courses/${courseId}/modules/${tempModuleId}/lessons/${tempLessonId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(delTempLesson.status, 200);
    assert.ok(delTempLesson.body.data.deletedAt);

    const delTempMod = await request(apiApp)
      .delete(`/api/v1/courses/${courseId}/modules/${tempModuleId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(delTempMod.status, 200);
    assert.ok(delTempMod.body.data.deletedAt);
  });

  it("2. GET /api/v1/lessons/:lessonId enforces public free-preview, paid entitlement, and draft isolation", async () => {
    // Enroll Student A in this course via Tutor A
    const enrollRes = await request(apiApp)
      .post("/api/v1/enrollments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ studentId: SP_A, courseId });
    assert.equal(enrollRes.status, 201);

    // Public (no JWT): free-preview -> 200; paid -> 404; draft -> 404
    const pubFree = await request(apiApp).get(`/api/v1/lessons/${freeLessonId}`);
    assert.equal(pubFree.status, 200);
    assert.equal(pubFree.body.data.id, freeLessonId);

    const pubPaid = await request(apiApp).get(`/api/v1/lessons/${paidLessonId}`);
    assert.equal(pubPaid.status, 404);

    const pubDraft = await request(apiApp).get(`/api/v1/lessons/${draftLessonId}`);
    assert.equal(pubDraft.status, 404);

    // Entitled Student A: free -> 200, paid -> 200, draft -> 404
    const stAFree = await request(apiApp)
      .get(`/api/v1/lessons/${freeLessonId}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(stAFree.status, 200);

    const stAPaid = await request(apiApp)
      .get(`/api/v1/lessons/${paidLessonId}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(stAPaid.status, 200);
    assert.equal(stAPaid.body.data.contentBody, "Paid deep-dive content");

    const stADraft = await request(apiApp)
      .get(`/api/v1/lessons/${draftLessonId}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(stADraft.status, 404);

    // Entitled Parent A (linked to Student A): paid -> 200, draft -> 404
    const parPaid = await request(apiApp)
      .get(`/api/v1/lessons/${paidLessonId}`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(parPaid.status, 200);

    const parDraft = await request(apiApp)
      .get(`/api/v1/lessons/${draftLessonId}`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(parDraft.status, 404);

    // Unentitled Student B: free -> 200, paid -> 404
    const stBFree = await request(apiApp)
      .get(`/api/v1/lessons/${freeLessonId}`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(stBFree.status, 200);

    const stBPaid = await request(apiApp)
      .get(`/api/v1/lessons/${paidLessonId}`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(stBPaid.status, 404);

    // Owner Teacher A sees draft -> 200; cross-tenant Teacher B gets 404 on draft & paid
    const tutADraft = await request(apiApp)
      .get(`/api/v1/lessons/${draftLessonId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(tutADraft.status, 200);

    const tutBDraft = await request(apiApp)
      .get(`/api/v1/lessons/${draftLessonId}`)
      .set("Authorization", `Bearer ${tutorBJwt}`);
    assert.equal(tutBDraft.status, 404);

    const tutBPaid = await request(apiApp)
      .get(`/api/v1/lessons/${paidLessonId}`)
      .set("Authorization", `Bearer ${tutorBJwt}`);
    assert.equal(tutBPaid.status, 404);
  });

  it("3. StudentLessonCompletion, duplicate handling, historical delete protection, course progress & parent/student isolation", async () => {
    // Unentitled Student B cannot mark even free-preview lesson complete -> 403
    const unentitledComplete = await request(apiApp)
      .post(`/api/v1/lessons/${freeLessonId}/complete`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(unentitledComplete.status, 403);
    assert.equal(unentitledComplete.body.code, "COURSE_ENTITLEMENT_REQUIRED");

    // Entitled Student A completes lesson 1 -> 201
    const c1 = await request(apiApp)
      .post(`/api/v1/lessons/${freeLessonId}/complete`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(c1.status, 201);
    assert.equal(c1.body.data.alreadyCompleted, false);

    // Duplicate completion on lesson 1 -> idempotent 200 (no duplicate record)
    const c1Dup = await request(apiApp)
      .post(`/api/v1/lessons/${freeLessonId}/complete`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(c1Dup.status, 200);
    assert.equal(c1Dup.body.data.alreadyCompleted, true);
    assert.equal(c1Dup.body.data.completion.id, c1.body.data.completion.id);

    // Progress = 1/2 published lessons = 50% (draftLessonId excluded from denominator)
    const prog50 = await request(apiApp)
      .get(`/api/v1/courses/${courseId}/progress`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(prog50.status, 200);
    assert.equal(prog50.body.data.totalLessons, 2);
    assert.equal(prog50.body.data.completedLessons, 1);
    assert.equal(prog50.body.data.progressPercentage, 50);

    // Historical record protection: deleting completed lesson or its parent module -> 409
    const delCompletedLesson = await request(apiApp)
      .delete(`/api/v1/courses/${courseId}/modules/${mainModuleId}/lessons/${freeLessonId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(delCompletedLesson.status, 409);
    assert.equal(delCompletedLesson.body.code, "LESSON_HAS_HISTORICAL_RECORDS");

    const delCompletedModule = await request(apiApp)
      .delete(`/api/v1/courses/${courseId}/modules/${mainModuleId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(delCompletedModule.status, 409);
    assert.equal(delCompletedModule.body.code, "MODULE_HAS_HISTORICAL_RECORDS");

    // Student A completes lesson 2 -> progress = 100%
    const c2 = await request(apiApp)
      .post(`/api/v1/lessons/${paidLessonId}/complete`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(c2.status, 201);

    const prog100 = await request(apiApp)
      .get(`/api/v1/courses/${courseId}/progress`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(prog100.status, 200);
    assert.equal(prog100.body.data.completedLessons, 2);
    assert.equal(prog100.body.data.progressPercentage, 100);

    // Parent A can view linked child Student A's progress -> 200 (100%)
    const parentProg = await request(apiApp)
      .get(`/api/v1/courses/${courseId}/progress?studentId=${SP_A}`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(parentProg.status, 200);
    assert.equal(parentProg.body.data.progressPercentage, 100);

    // Parent A requesting unlinked Student B's progress -> 403
    const parentOther = await request(apiApp)
      .get(`/api/v1/courses/${courseId}/progress?studentId=${SP_B}`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(parentOther.status, 403);
    assert.equal(parentOther.body.code, "FORBIDDEN_STUDENT_SCOPE");

    // Student A requesting Student B's progress -> 403
    const studentOther = await request(apiApp)
      .get(`/api/v1/courses/${courseId}/progress?studentId=${SP_B}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(studentOther.status, 403);

    // Unentitled Student B requesting own progress -> 403
    const stBProg = await request(apiApp)
      .get(`/api/v1/courses/${courseId}/progress`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(stBProg.status, 403);

    // Owner Teacher A views Student A's progress -> 200; cross-tenant Teacher B -> 404
    const tutAProg = await request(apiApp)
      .get(`/api/v1/courses/${courseId}/progress?studentId=${SP_A}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(tutAProg.status, 200);
    assert.equal(tutAProg.body.data.progressPercentage, 100);

    const tutBProg = await request(apiApp)
      .get(`/api/v1/courses/${courseId}/progress?studentId=${SP_A}`)
      .set("Authorization", `Bearer ${tutorBJwt}`);
    assert.equal(tutBProg.status, 404);
  });
});
