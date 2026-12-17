import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import jwt from "jsonwebtoken";
import pg from "pg";
import request from "supertest";
import { AssignmentStatus, PrismaClient, QuizQuestionType, Role } from "../generated/prisma-client";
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

const JWT_SECRET = "wave3_step5_jwt_secret_minimum_32_characters_long";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_AUTH_TOKEN = "wave3_step5_broker_ipc_shared_secret";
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
const LINK_A = "74000000-0000-4000-8000-000000000001";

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

describe("Phase 3 Wave 3 Step 5 â€” Quizzes & Worker Grading", () => {
  const tutorAJwt = signToken({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });
  const tutorBJwt = signToken({ sub: U_TUTOR_B, role: Role.TEACHER, tenantId: T_TUTOR_B, tokenVersion: 0 });
  const studentAJwt = signToken({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const studentBJwt = signToken({ sub: U_STUDENT_B, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });
  const parentAJwt = signToken({ sub: U_PARENT_A, role: Role.PARENT, tenantId: T_COMMON, tokenVersion: 0 });

  let courseId = "";
  let mainQuizId = "";
  let draftQuizId = "";
  let expiredQuizId = "";
  let raceQuizId = "";
  let qMcqId = "";
  let qTfId = "";
  let qNumId = "";
  let qMultiId = "";
  let raceQId = "";

  before(async () => {
    execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PORT}`, "start"], {
      stdio: "ignore",
    });

    adminPg = new pg.Client({ host: "127.0.0.1", port: PORT, user: "postgres", database: DB });
    await adminPg.connect();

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
        await adminPg.query(
          `DELETE FROM public."QuizAttempt"
            WHERE quiz_id IN (SELECT id FROM public."Quiz" WHERE course_id = ANY($1::uuid[]))`,
          [createdCourseIds]
        );
        await adminPg.query(`DELETE FROM public."Quiz" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
        await adminPg.query(`DELETE FROM public."Enrollment" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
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

  it("1. Teacher quiz & question CRUD, validation, visibility, entitlement & answer-key confidentiality", async () => {
    const slug = `w3s5-bio-${crypto.randomBytes(4).toString("hex")}`;
    const cRes = await request(apiApp)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "A/L Biology Complete", slug, subject: "Biology", isPublished: true });
    assert.equal(cRes.status, 201);
    courseId = cRes.body.data.id;
    createdCourseIds.push(courseId);

    // Enroll Student A
    const enr = await request(apiApp)
      .post("/api/v1/enrollments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ studentId: SP_A, courseId });
    assert.equal(enr.status, 201);

    // Cross-tenant course quiz creation rejected -> 404
    const crossCreate = await request(apiApp)
      .post("/api/v1/quizzes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId: COURSE_B, title: "Cross Quiz", durationMinutes: 15, maxAttempts: 1 });
    assert.equal(crossCreate.status, 404);

    const futureDue = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const pastDue = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    // Create main quiz (DRAFT -> PUBLISHED via PATCH, maxAttempts: 2)
    const q1 = await request(apiApp)
      .post("/api/v1/quizzes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        courseId,
        title: "Cell Biology Quiz 1",
        durationMinutes: 20,
        maxAttempts: 2,
        maxMarks: 100,
        dueDate: futureDue,
        status: AssignmentStatus.DRAFT,
      });
    assert.equal(q1.status, 201);
    mainQuizId = q1.body.data.id;

    // Add 4 questions of different types + invalid MCQ (<2 options) check
    const badMcq = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        orderIndex: 1,
        questionType: QuizQuestionType.MCQ,
        prompt: "Invalid MCQ",
        optionsJson: ["Only one option"],
        marks: 25,
        correctAnswerJson: "Only one option",
      });
    assert.equal(badMcq.status, 400);

    const m1 = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        orderIndex: 1,
        questionType: QuizQuestionType.MCQ,
        prompt: "Powerhouse of the cell?",
        optionsJson: ["Nucleus", "Mitochondria", "Ribosome", "Golgi"],
        marks: 25,
        correctAnswerJson: "Mitochondria",
        explanation: "Mitochondria generate ATP.",
      });
    assert.equal(m1.status, 201);
    qMcqId = m1.body.data.id;

    const m2 = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        orderIndex: 2,
        questionType: QuizQuestionType.TRUE_FALSE,
        prompt: "DNA is double-stranded.",
        marks: 25,
        correctAnswerJson: true,
      });
    assert.equal(m2.status, 201);
    qTfId = m2.body.data.id;

    const m3 = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        orderIndex: 3,
        questionType: QuizQuestionType.NUMERICAL,
        prompt: "How many chromosomes in a human diploid cell?",
        marks: 25,
        correctAnswerJson: 46,
      });
    assert.equal(m3.status, 201);
    qNumId = m3.body.data.id;

    const m4 = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        orderIndex: 4,
        questionType: QuizQuestionType.MULTI_SELECT,
        prompt: "Select plant cell structures",
        optionsJson: ["Cell Wall", "Chloroplast", "Centriole"],
        marks: 25,
        correctAnswerJson: ["Cell Wall", "Chloroplast"],
      });
    assert.equal(m4.status, 201);
    qMultiId = m4.body.data.id;

    // Temp question CRUD (update + delete)
    const qTemp = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        orderIndex: 5,
        questionType: QuizQuestionType.SHORT_ANSWER,
        prompt: "Temp Q",
        marks: 5,
        correctAnswerJson: "temp",
      });
    assert.equal(qTemp.status, 201);
    const qTempUpd = await request(apiApp)
      .patch(`/api/v1/quizzes/${mainQuizId}/questions/${qTemp.body.data.id}`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ prompt: "Temp Q Updated", marks: 10 });
    assert.equal(qTempUpd.status, 200);
    const qTempDel = await request(apiApp)
      .delete(`/api/v1/quizzes/${mainQuizId}/questions/${qTemp.body.data.id}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(qTempDel.status, 200);

    // While DRAFT, entitled Student A gets 404
    const draftHidden = await request(apiApp)
      .get(`/api/v1/quizzes/${mainQuizId}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(draftHidden.status, 404);

    // Publish mainQuizId
    const pub = await request(apiApp)
      .patch(`/api/v1/quizzes/${mainQuizId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ status: AssignmentStatus.PUBLISHED });
    assert.equal(pub.status, 200);

    // Create draft, expired, and race (maxAttempts = 1) quizzes
    const qDraft = await request(apiApp)
      .post("/api/v1/quizzes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId, title: "Draft Quiz", status: AssignmentStatus.DRAFT });
    draftQuizId = qDraft.body.data.id;

    const qExp = await request(apiApp)
      .post("/api/v1/quizzes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId, title: "Expired Quiz", dueDate: pastDue, status: AssignmentStatus.PUBLISHED });
    expiredQuizId = qExp.body.data.id;
    await request(apiApp)
      .post(`/api/v1/quizzes/${expiredQuizId}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ orderIndex: 1, questionType: QuizQuestionType.TRUE_FALSE, prompt: "Q", marks: 10, correctAnswerJson: true });

    const qRace = await request(apiApp)
      .post("/api/v1/quizzes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ courseId, title: "Single Attempt Race Quiz", durationMinutes: 10, maxAttempts: 1, status: AssignmentStatus.PUBLISHED });
    raceQuizId = qRace.body.data.id;
    const rq = await request(apiApp)
      .post(`/api/v1/quizzes/${raceQuizId}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ orderIndex: 1, questionType: QuizQuestionType.TRUE_FALSE, prompt: "Race Q", marks: 10, correctAnswerJson: true });
    raceQId = rq.body.data.id;

    // Entitled Student A sees published quiz metadata ONLY (questions hidden before attempt start!)
    const stGet = await request(apiApp)
      .get(`/api/v1/quizzes/${mainQuizId}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(stGet.status, 200);
    assert.equal(stGet.body.data.questions, undefined);
    assert.equal(stGet.body.data.questionCount, 4);

    // Unentitled Student B gets 404; cross-tenant Tutor B gets 404
    const stBGet = await request(apiApp)
      .get(`/api/v1/quizzes/${mainQuizId}`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(stBGet.status, 404);

    const tutBGet = await request(apiApp)
      .get(`/api/v1/quizzes/${mainQuizId}`)
      .set("Authorization", `Bearer ${tutorBJwt}`);
    assert.equal(tutBGet.status, 404);

    // Teacher A soft-deletes draftQuizId (0 attempts) -> 200
    const delDraft = await request(apiApp)
      .delete(`/api/v1/quizzes/${draftQuizId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(delDraft.status, 200);
  });

  it("2. Availability/duration enforcement, worker-only grading, marks/pass-fail, duplicate grading & direct-insert RLS block", async () => {
    // Direct INSERT into QuizAttempt as newtoz_user_role MUST be blocked by PG17 RLS (42501)
    await assert.rejects(
      () =>
        userPrisma.$executeRaw`
          INSERT INTO public."QuizAttempt"
            (id, tenant_id, quiz_id, student_id, attempt_number, answers_json, score, max_score, percentage, grade, time_spent_seconds, submitted_at, created_at, updated_at)
          VALUES
            (${crypto.randomUUID()}::uuid, ${T_TUTOR_A}::uuid, ${mainQuizId}::uuid, ${SP_A}::uuid, 99, '{}'::jsonb, 100, 100, 100, 'A', 10, NOW(), NOW(), NOW())
        `,
      (err: { code?: string; message?: string }) =>
        err.code === "P2010" || (err.message ?? "").includes("row-level security")
    );

    // Expired quiz start -> 400 QUIZ_DEADLINE_PASSED
    const expStart = await request(apiApp)
      .post(`/api/v1/quizzes/${expiredQuizId}/attempts/start`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(expStart.status, 400);
    assert.equal(expStart.body.code, "QUIZ_DEADLINE_PASSED");

    // Missing attemptToken submit rejected -> 400 VALIDATION_ERROR (B1-H01)
    const noTokenSub = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ timeSpentSeconds: 9999, answers: {} });
    assert.equal(noTokenSub.status, 400);
    assert.equal(noTokenSub.body.code, "VALIDATION_ERROR");

    // Start valid attempt on mainQuizId (zero answer keys in response)
    const start1 = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/attempts/start`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(start1.status, 201);
    const { attemptToken } = start1.body.data;
    assert.ok(attemptToken);
    for (const q of start1.body.data.questions) {
      assert.equal("answer" in q, false);
    }

    // Submit Attempt 1: 3 of 4 right (75/100 = 75%, grade A, passed = true)
    const sub1 = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        attemptToken,
        timeSpentSeconds: 180,
        answers: {
          [qMcqId]: "Mitochondria",
          [qTfId]: true,
          [qNumId]: 46,
          [qMultiId]: ["Centriole"], // wrong
        },
      });
    assert.equal(sub1.status, 201);
    assert.equal(sub1.body.data.alreadyGraded, false);
    assert.equal(Number(sub1.body.data.attempt.score), 75);
    assert.equal(Number(sub1.body.data.attempt.maxScore), 100);
    assert.equal(Number(sub1.body.data.attempt.percentage), 75);
    assert.equal(sub1.body.data.attempt.grade, "A");
    assert.equal(sub1.body.data.passed, true);

    // Duplicate grading protection: re-submitting exact same attemptToken returns existing attempt (200, alreadyGraded: true)
    const dupSub1 = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        attemptToken,
        timeSpentSeconds: 180,
        answers: { [qMcqId]: "Mitochondria" },
      });
    assert.equal(dupSub1.status, 200);
    assert.equal(dupSub1.body.data.alreadyGraded, true);
    assert.equal(dupSub1.body.data.attempt.id, sub1.body.data.attempt.id);

    // After completing Attempt 1, Student A GET returns student-safe questions (still ZERO answer keys)
    const stGetAfter = await request(apiApp)
      .get(`/api/v1/quizzes/${mainQuizId}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(stGetAfter.status, 200);
    assert.equal(stGetAfter.body.data.questions.length, 4);
    for (const q of stGetAfter.body.data.questions) {
      assert.equal("answer" in q, false);
      assert.equal("correctAnswerJson" in q, false);
      assert.equal("explanation" in q, false);
    }

    // Attempt 2 (0/100 = 0%, grade F, passed = false) — requires valid attemptToken
    const start2 = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/attempts/start`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(start2.status, 201);
    const sub2 = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        attemptToken: start2.body.data.attemptToken,
        timeSpentSeconds: 60,
        answers: { [qMcqId]: "Nucleus", [qTfId]: false, [qNumId]: 23, [qMultiId]: [] },
      });
    assert.equal(sub2.status, 201);
    assert.equal(Number(sub2.body.data.attempt.score), 0);
    assert.equal(sub2.body.data.attempt.grade, "F");
    assert.equal(sub2.body.data.passed, false);

    // Attempt 3 start exceeds maxAttempts (2) -> 409 MAX_ATTEMPTS_REACHED
    const start3 = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/attempts/start`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(start3.status, 409);
    assert.equal(start3.body.code, "MAX_ATTEMPTS_REACHED");
  });

  it("3. Concurrent attempt enforcement via pg_advisory_xact_lock, parent read-only access & historical delete lock", async () => {
    // Obtain 3 signed attempt tokens before submitting concurrently on single-attempt raceQuizId (maxAttempts = 1)
    const [rs1, rs2, rs3] = await Promise.all([
      request(apiApp).post(`/api/v1/quizzes/${raceQuizId}/attempts/start`).set("Authorization", `Bearer ${studentAJwt}`),
      request(apiApp).post(`/api/v1/quizzes/${raceQuizId}/attempts/start`).set("Authorization", `Bearer ${studentAJwt}`),
      request(apiApp).post(`/api/v1/quizzes/${raceQuizId}/attempts/start`).set("Authorization", `Bearer ${studentAJwt}`),
    ]);
    assert.equal(rs1.status, 201);
    assert.equal(rs2.status, 201);
    assert.equal(rs3.status, 201);

    // Fire 3 concurrent submissions on single-attempt raceQuizId (maxAttempts = 1)
    const results = await Promise.all([
      request(apiApp)
        .post(`/api/v1/quizzes/${raceQuizId}/attempts/submit`)
        .set("Authorization", `Bearer ${studentAJwt}`)
        .send({ attemptToken: rs1.body.data.attemptToken, timeSpentSeconds: 15, answers: { [raceQId]: true } }),
      request(apiApp)
        .post(`/api/v1/quizzes/${raceQuizId}/attempts/submit`)
        .set("Authorization", `Bearer ${studentAJwt}`)
        .send({ attemptToken: rs2.body.data.attemptToken, timeSpentSeconds: 15, answers: { [raceQId]: true } }),
      request(apiApp)
        .post(`/api/v1/quizzes/${raceQuizId}/attempts/submit`)
        .set("Authorization", `Bearer ${studentAJwt}`)
        .send({ attemptToken: rs3.body.data.attemptToken, timeSpentSeconds: 15, answers: { [raceQId]: true } }),
    ]);

    const statusCounts = results.map((r) => r.status).sort();
    assert.deepEqual(statusCounts, [201, 409, 409]);

    const dbCount = await adminPg.query<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM public."QuizAttempt" WHERE quiz_id = $1::uuid AND student_id = $2::uuid`,
      [raceQuizId, SP_A]
    );
    assert.equal(dbCount.rows[0]!.cnt, 1);

    // Parent A is strictly read-only: cannot start or submit quiz -> 403
    const parStart = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/attempts/start`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(parStart.status, 403);

    const parSub = await request(apiApp)
      .post(`/api/v1/quizzes/${mainQuizId}/attempts/submit`)
      .set("Authorization", `Bearer ${parentAJwt}`)
      .send({ timeSpentSeconds: 10, answers: {} });
    assert.equal(parSub.status, 403);

    // Parent A can view linked Student A's results -> 200 (2 attempts)
    const parAttempts = await request(apiApp)
      .get(`/api/v1/quizzes/${mainQuizId}/attempts?studentId=${SP_A}`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(parAttempts.status, 200);
    assert.equal(parAttempts.body.data.length, 2);

    // Parent A requesting unlinked Student B's attempts -> 403
    const parUnlinked = await request(apiApp)
      .get(`/api/v1/quizzes/${mainQuizId}/attempts?studentId=${SP_B}`)
      .set("Authorization", `Bearer ${parentAJwt}`);
    assert.equal(parUnlinked.status, 403);

    // Cross-tenant Tutor B requesting Tutor A's quiz attempts -> 404
    const crossAttempts = await request(apiApp)
      .get(`/api/v1/quizzes/${mainQuizId}/attempts`)
      .set("Authorization", `Bearer ${tutorBJwt}`);
    assert.equal(crossAttempts.status, 404);

    // Soft-deleting quiz with attempts blocked -> 409 QUIZ_HAS_ATTEMPTS
    const delWithAttempts = await request(apiApp)
      .delete(`/api/v1/quizzes/${mainQuizId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(delWithAttempts.status, 409);
    assert.equal(delWithAttempts.body.code, "QUIZ_HAS_ATTEMPTS");
  });
});
