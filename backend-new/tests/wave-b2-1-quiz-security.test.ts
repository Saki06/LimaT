import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { Client } from "pg";
import request from "supertest";
import { AssignmentStatus, QuizQuestionType, Role } from "../generated/prisma-client";
import { loadApiConfig } from "../src/config/env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import {
  QUIZ_ATTEMPT_GRACE_PERIOD_SECONDS,
  QUIZ_ATTEMPT_TOKEN_AUDIENCE,
  QUIZ_ATTEMPT_TOKEN_ISSUER,
  SignedAttemptSessionPayload,
} from "../src/modules/quizzes/quizzes.service";
import { createApp } from "../src/server";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { startNonceBrokerServer } from "../src/services/nonce-broker/server";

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

const JWT_SECRET = "wave-b2-1-quiz-sec-jwt-secret-32-chars-min";
const QUIZ_ATTEMPT_SECRET = "wave-b2-1-quiz-attempt-signing-secret-32ch";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_SHARED_TOKEN = "wave-b2-1-broker-shared-token-32-chars";
const HMAC_KEY_ID = "wave_b21_key_v1";
const HMAC_SECRET = "0123456789abcdef0123456789abcdef_wave_b21";
const BROKER_PORT = 4129;

const T_COMMON = "10000000-0000-4000-8000-000000000001";
const T_TUTOR_A = "10000000-0000-4000-8000-000000000002";
const T_TUTOR_B = "10000000-0000-4000-8000-000000000003";

const U_TUTOR_A = "20000000-0000-4000-8000-000000000003";
const U_TUTOR_B = "20000000-0000-4000-8000-000000000004";
const U_STUDENT_A = "20000000-0000-4000-8000-000000000005";
const U_STUDENT_B = "20000000-0000-4000-8000-000000000006";

const SP_A = "30000000-0000-4000-8000-000000000003";
const SP_B = "30000000-0000-4000-8000-000000000004";

function signAccessToken(userId: string, role: Role, tenantId: string, tokenVersion = 1): string {
  return jwt.sign({ sub: userId, role, tenantId, tokenVersion }, JWT_SECRET, {
    algorithm: "HS256",
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: "15m",
    jwtid: crypto.randomUUID(),
  });
}

function signCustomAttemptToken(
  payload: Partial<SignedAttemptSessionPayload>,
  options: { secret?: string; issuer?: string; audience?: string; expiresIn?: number | string } = {}
): string {
  return jwt.sign(payload, options.secret ?? QUIZ_ATTEMPT_SECRET, {
    algorithm: "HS256",
    issuer: options.issuer ?? QUIZ_ATTEMPT_TOKEN_ISSUER,
    audience: options.audience ?? QUIZ_ATTEMPT_TOKEN_AUDIENCE,
    expiresIn: (options.expiresIn ?? 600) as jwt.SignOptions["expiresIn"],
  });
}

describe("Wave B.2.1 — Quiz Security Remediation (B1-H01 & B1-M05)", () => {
  let brokerServer: http.Server;
  let apiApp: ReturnType<typeof createApp>;
  let userPrisma: ReturnType<typeof createPrismaClient>;
  let authPrisma: ReturnType<typeof createPrismaClient>;
  let brokerPrisma: ReturnType<typeof createPrismaClient>;
  let adminPg: Client;

  const createdCourseIds: string[] = [];
  let courseId = "";
  let quiz1Id = "";
  let quiz2Id = "";
  let q1Id = "";
  let q2Id = "";
  let tutorAJwt = "";
  let tutorBJwt = "";
  let studentAJwt = "";
  let studentBJwt = "";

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
      JWT_SECRET,
      JWT_ISSUER,
      JWT_AUDIENCE,
      QUIZ_ATTEMPT_SIGNING_SECRET: QUIZ_ATTEMPT_SECRET,
    });

    userPrisma = createPrismaClient(USER_DB_URL);
    authPrisma = createPrismaClient(WORKER_DB_URL);
    const brokerClient = new HttpNonceBrokerClient({
      baseUrl: `http://127.0.0.1:${BROKER_PORT}`,
      timeoutMs: 3000,
      sharedAuthToken: BROKER_SHARED_TOKEN,
    });

    apiApp = createApp({ config: apiConfig, userPrisma, authPrisma, brokerClient });

    const { rows: tvRows } = await adminPg.query<{ id: string; token_version: number }>(
      `SELECT id, token_version FROM public."User" WHERE id = ANY($1::uuid[])`,
      [[U_TUTOR_A, U_TUTOR_B, U_STUDENT_A, U_STUDENT_B]]
    );
    const tv = new Map(tvRows.map((r) => [r.id, r.token_version]));
    tutorAJwt = signAccessToken(U_TUTOR_A, Role.TEACHER, T_TUTOR_A, tv.get(U_TUTOR_A) ?? 1);
    tutorBJwt = signAccessToken(U_TUTOR_B, Role.TEACHER, T_TUTOR_B, tv.get(U_TUTOR_B) ?? 1);
    studentAJwt = signAccessToken(U_STUDENT_A, Role.STUDENT, T_COMMON, tv.get(U_STUDENT_A) ?? 1);
    studentBJwt = signAccessToken(U_STUDENT_B, Role.STUDENT, T_COMMON, tv.get(U_STUDENT_B) ?? 1);

    // Seed course, enrollment for Student A, and two published quizzes (duration = 10 min, maxAttempts = 5)
    const slug = `wb21-sec-${crypto.randomBytes(4).toString("hex")}`;
    const cRes = await request(apiApp)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ title: "B2.1 Quiz Security Course", slug, subject: "Physics", isPublished: true });
    assert.equal(cRes.status, 201);
    courseId = cRes.body.data.id;
    createdCourseIds.push(courseId);

    const enr = await request(apiApp)
      .post("/api/v1/enrollments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ studentId: SP_A, courseId });
    assert.equal(enr.status, 201);

    const createQ1 = await request(apiApp)
      .post("/api/v1/quizzes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        courseId,
        title: "Timed Security Quiz 1",
        durationMinutes: 10,
        maxAttempts: 5,
        maxMarks: 10,
        status: AssignmentStatus.PUBLISHED,
      });
    assert.equal(createQ1.status, 201);
    quiz1Id = createQ1.body.data.id;

    const addQ1 = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        orderIndex: 1,
        questionType: QuizQuestionType.MCQ,
        prompt: "SI unit of force?",
        optionsJson: ["Joule", "Newton", "Watt"],
        marks: 10,
        correctAnswerJson: "Newton",
        explanation: "F = ma -> kg*m/s^2 = Newton.",
      });
    assert.equal(addQ1.status, 201);
    q1Id = addQ1.body.data.id;

    const createQ2 = await request(apiApp)
      .post("/api/v1/quizzes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        courseId,
        title: "Timed Security Quiz 2",
        durationMinutes: 10,
        maxAttempts: 1,
        maxMarks: 10,
        status: AssignmentStatus.PUBLISHED,
      });
    assert.equal(createQ2.status, 201);
    quiz2Id = createQ2.body.data.id;

    const addQ2 = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz2Id}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        orderIndex: 1,
        questionType: QuizQuestionType.TRUE_FALSE,
        prompt: "Light travels faster in vacuum than in glass.",
        marks: 10,
        correctAnswerJson: true,
      });
    assert.equal(addQ2.status, 201);
    q2Id = addQ2.body.data.id;
  });

  after(async () => {
    try {
      if (createdCourseIds.length > 0) {
        await adminPg.query(
          `DELETE FROM public."QuizAttempt" WHERE quiz_id IN (SELECT id FROM public."Quiz" WHERE course_id = ANY($1::uuid[]))`,
          [createdCourseIds]
        );
        await adminPg.query(`DELETE FROM public."Quiz" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
        await adminPg.query(`DELETE FROM public."Enrollment" WHERE course_id = ANY($1::uuid[])`, [createdCourseIds]);
        await adminPg.query(`DELETE FROM public."Course" WHERE id = ANY($1::uuid[])`, [createdCourseIds]);
      }
    } catch {
      // best-effort cleanup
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

  it("B2.1 — Question Disclosure: hidden before attempt, student-safe after attempt, teacher retains answer keys", async () => {
    // Student GET before any attempt: questions hidden, safe metadata returned
    const preGet = await request(apiApp)
      .get(`/api/v1/quizzes/${quiz1Id}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(preGet.status, 200);
    assert.equal(preGet.body.data.title, "Timed Security Quiz 1");
    assert.equal(preGet.body.data.durationMinutes, 10);
    assert.equal(preGet.body.data.questionCount, 1);
    assert.equal(preGet.body.data.questions, undefined, "Questions MUST NOT be exposed before attempt start");

    // Teacher GET returns questions + answer keys; cross-tenant teacher gets 404
    const teacherGet = await request(apiApp)
      .get(`/api/v1/quizzes/${quiz1Id}`)
      .set("Authorization", `Bearer ${tutorAJwt}`);
    assert.equal(teacherGet.status, 200);
    assert.equal(teacherGet.body.data.questions.length, 1);
    assert.equal(teacherGet.body.data.questions[0].answer.correctAnswerJson, "Newton");

    const crossTeacherGet = await request(apiApp)
      .get(`/api/v1/quizzes/${quiz1Id}`)
      .set("Authorization", `Bearer ${tutorBJwt}`);
    assert.equal(crossTeacherGet.status, 404);

    // Start & submit valid attempt, then Student GET returns student-safe questions with ZERO answer keys
    const started = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/start`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(started.status, 201);
    assert.equal(started.body.data.questions.length, 1);
    assert.equal("answer" in started.body.data.questions[0], false);

    const submitted = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: started.body.data.attemptToken, answers: { [q1Id]: "Newton" } });
    assert.equal(submitted.status, 201);
    assert.equal(Number(submitted.body.data.attempt.score), 10);

    const postGet = await request(apiApp)
      .get(`/api/v1/quizzes/${quiz1Id}`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(postGet.status, 200);
    assert.equal(postGet.body.data.questions.length, 1);
    assert.equal("answer" in postGet.body.data.questions[0], false);
    assert.equal("correctAnswerJson" in postGet.body.data.questions[0], false);
    assert.equal("explanation" in postGet.body.data.questions[0], false);
  });

  it("B2.2 — Attempt Token Validation: rejects missing, malformed, bad signature, bad claims, expired, wrong student/quiz/tenant", async () => {
    const now = Date.now();
    const baseClaims: SignedAttemptSessionPayload = {
      quizId: quiz1Id,
      studentId: SP_A,
      tenantId: T_TUTOR_A,
      actorTenantId: T_COMMON,
      submissionKey: crypto.randomUUID(),
      startedAtMs: now - 5_000,
      expiresAtMs: now + 10 * 60 * 1000,
    };

    // 1. Missing token -> 400
    const missing = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ answers: { [q1Id]: "Newton" } });
    assert.equal(missing.status, 400);

    // 2. Malformed token -> 400 INVALID_ATTEMPT_TOKEN
    const malformed = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: "not-a-valid-jwt-token-string", answers: {} });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.code, "INVALID_ATTEMPT_TOKEN");

    // 3. Invalid signature -> 400 INVALID_ATTEMPT_TOKEN
    const badSig = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: signCustomAttemptToken(baseClaims, { secret: "wrong-signing-secret-32-chars-min" }), answers: {} });
    assert.equal(badSig.status, 400);
    assert.equal(badSig.body.code, "INVALID_ATTEMPT_TOKEN");

    // 4. Wrong issuer & wrong audience -> 400 INVALID_ATTEMPT_TOKEN
    const badIss = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: signCustomAttemptToken(baseClaims, { issuer: "evil-issuer" }), answers: {} });
    assert.equal(badIss.status, 400);
    assert.equal(badIss.body.code, "INVALID_ATTEMPT_TOKEN");

    const badAud = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: signCustomAttemptToken(baseClaims, { audience: "evil-aud" }), answers: {} });
    assert.equal(badAud.status, 400);
    assert.equal(badAud.body.code, "INVALID_ATTEMPT_TOKEN");

    // 5. Expired JWT -> 400 INVALID_ATTEMPT_TOKEN
    const expiredJwt = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: signCustomAttemptToken(baseClaims, { expiresIn: -10 }), answers: {} });
    assert.equal(expiredJwt.status, 400);
    assert.equal(expiredJwt.body.code, "INVALID_ATTEMPT_TOKEN");

    // 6. Wrong student -> 403 ATTEMPT_TOKEN_MISMATCH
    const wrongStudent = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: signCustomAttemptToken({ ...baseClaims, studentId: SP_B }), answers: {} });
    assert.equal(wrongStudent.status, 403);
    assert.equal(wrongStudent.body.code, "ATTEMPT_TOKEN_MISMATCH");

    // 7. Wrong quiz -> 403 ATTEMPT_TOKEN_MISMATCH
    const wrongQuiz = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: signCustomAttemptToken({ ...baseClaims, quizId: quiz2Id }), answers: {} });
    assert.equal(wrongQuiz.status, 403);
    assert.equal(wrongQuiz.body.code, "ATTEMPT_TOKEN_MISMATCH");

    // 8. Wrong quiz tenantId & wrong actorTenantId -> 403 ATTEMPT_TOKEN_MISMATCH
    const wrongTenant = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: signCustomAttemptToken({ ...baseClaims, tenantId: T_TUTOR_B }), answers: {} });
    assert.equal(wrongTenant.status, 403);
    assert.equal(wrongTenant.body.code, "ATTEMPT_TOKEN_MISMATCH");

    const wrongActorTenant = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: signCustomAttemptToken({ ...baseClaims, actorTenantId: T_TUTOR_B }), answers: {} });
    assert.equal(wrongActorTenant.status, 403);
    assert.equal(wrongActorTenant.body.code, "ATTEMPT_TOKEN_MISMATCH");
  });

  it("B2.3 — Timer Integrity: ignores client timeSpentSeconds=0, enforces duration + 15s grace period", async () => {
    const now = Date.now();
    const durationMs = 10 * 60 * 1000;
    const graceMs = QUIZ_ATTEMPT_GRACE_PERIOD_SECONDS * 1000;

    // 1. Expired beyond duration + grace (10m + 20s ago): rejected EVEN WITH timeSpentSeconds: 0!
    const expiredToken = signCustomAttemptToken({
      quizId: quiz1Id,
      studentId: SP_A,
      tenantId: T_TUTOR_A,
      actorTenantId: T_COMMON,
      submissionKey: crypto.randomUUID(),
      startedAtMs: now - durationMs - graceMs - 5_000,
      expiresAtMs: now - 5_000,
    });
    const expiredRes = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: expiredToken, timeSpentSeconds: 0, answers: { [q1Id]: "Newton" } });
    assert.equal(expiredRes.status, 400);
    assert.equal(expiredRes.body.code, "QUIZ_DURATION_EXCEEDED");

    // 2. Within 15s grace period (10m + 10s ago): accepted, and server records ~610s (NOT client-forged 0s!)
    const graceStartedAt = now - durationMs - 10_000;
    const graceToken = signCustomAttemptToken({
      quizId: quiz1Id,
      studentId: SP_A,
      tenantId: T_TUTOR_A,
      actorTenantId: T_COMMON,
      submissionKey: crypto.randomUUID(),
      startedAtMs: graceStartedAt,
      expiresAtMs: graceStartedAt + durationMs + graceMs,
    });
    const graceRes = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: graceToken, timeSpentSeconds: 0, answers: { [q1Id]: "Newton" } });
    assert.equal(graceRes.status, 201);
    assert.ok(
      Number(graceRes.body.data.attempt.timeSpentSeconds) >= 609,
      `Server must compute timeSpentSeconds from signed startedAtMs, got ${graceRes.body.data.attempt.timeSpentSeconds}`
    );
  });

  it("B2.4 — Idempotency Binding (B1-M05): rejects mismatched client idempotencyKey & deduplicates token replay", async () => {
    const startRes = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/start`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(startRes.status, 201);
    const { attemptToken, submissionKey } = startRes.body.data;

    // 1. Supplying a different client idempotencyKey MUST be rejected -> 400 IDEMPOTENCY_KEY_MISMATCH
    const mismatchRes = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        attemptToken,
        idempotencyKey: `forged-${crypto.randomUUID()}`,
        answers: { [q1Id]: "Newton" },
      });
    assert.equal(mismatchRes.status, 400);
    assert.equal(mismatchRes.body.code, "IDEMPOTENCY_KEY_MISMATCH");

    // 2. Valid submission with matching submissionKey succeeds -> 201
    const firstSub = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        attemptToken,
        idempotencyKey: submissionKey,
        answers: { [q1Id]: "Newton" },
      });
    assert.equal(firstSub.status, 201);
    assert.equal(firstSub.body.data.alreadyGraded, false);

    // 3. Replaying same attemptToken cannot create a duplicate attempt -> 200 alreadyGraded: true
    const replaySub = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz1Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        attemptToken,
        answers: { [q1Id]: "Watt" },
      });
    assert.equal(replaySub.status, 200);
    assert.equal(replaySub.body.data.alreadyGraded, true);
    assert.equal(replaySub.body.data.attempt.id, firstSub.body.data.attempt.id);

    // 4. Attempting to reuse quiz1's token on quiz2 -> 403 ATTEMPT_TOKEN_MISMATCH
    const crossQuiz = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz2Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken, answers: { [q2Id]: true } });
    assert.equal(crossQuiz.status, 403);
    assert.equal(crossQuiz.body.code, "ATTEMPT_TOKEN_MISMATCH");
  });

  it("B2.5 — Existing Behavior Regression: entitlement, maxAttempts, grading & result persistence", async () => {
    // Unentitled Student B cannot start or view quiz2
    const unentitledStart = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz2Id}/attempts/start`)
      .set("Authorization", `Bearer ${studentBJwt}`);
    assert.equal(unentitledStart.status, 404);

    // Student A takes single-attempt quiz2 -> 201 graded 10/10
    const s1 = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz2Id}/attempts/start`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(s1.status, 201);

    const sub = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz2Id}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({ attemptToken: s1.body.data.attemptToken, answers: { [q2Id]: true } });
    assert.equal(sub.status, 201);
    assert.equal(Number(sub.body.data.attempt.score), 10);
    assert.equal(sub.body.data.passed, true);

    // Second start on maxAttempts=1 quiz2 -> 409 MAX_ATTEMPTS_REACHED
    const s2 = await request(apiApp)
      .post(`/api/v1/quizzes/${quiz2Id}/attempts/start`)
      .set("Authorization", `Bearer ${studentAJwt}`);
    assert.equal(s2.status, 409);
    assert.equal(s2.body.code, "MAX_ATTEMPTS_REACHED");
  });
});
