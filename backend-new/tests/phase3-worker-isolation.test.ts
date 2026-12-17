import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import http from "node:http";
import jwt from "jsonwebtoken";
import pg from "pg";
import request from "supertest";
import { NotificationType, PrismaClient, Role } from "../generated/prisma-client";
import { ApiEnvConfig, loadApiConfig } from "../src/config/env";
import { loadWorkerConfig } from "../src/config/worker-env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { NotificationQueueDispatcher } from "../src/infrastructure/queues/notification.dispatcher";
import { QueueManager } from "../src/infrastructure/queues/queue.manager";
import { QueuedEmailDeliveryAdapter } from "../src/infrastructure/queues/queued-email.adapter";
import { QUEUE_NAMES } from "../src/infrastructure/queues/queue.types";
import { IORedisAdapter } from "../src/infrastructure/redis/redis.adapter";
import { createApiRateLimiter, createAuthRateLimiter } from "../src/middleware/rate-limit";
import { createApp } from "../src/server";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { createNonceBrokerApp } from "../src/services/nonce-broker/server";
import { startWorkerRuntime, WorkerRuntime } from "../src/worker";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PG_PORT = 55432;
const PG_DB = "newtoz_phase22_test";

const JWT_SECRET = "phase3_worker_isolation_jwt_secret_minimum_32_chars";
const QUIZ_SECRET = "phase3_worker_isolation_quiz_secret_minimum_32_chars";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_AUTH_TOKEN = "phase3_worker_broker_ipc_shared_token";
const ACTIVE_KEY_ID = "test_key_v2_2026";
const ACTIVE_KEY_SECRET = "fedcba9876543210fedcba9876543210_v2_test_key";

// Existing Phase 2 seeded fixture UUIDs
const T_COMMON = "10000000-0000-4000-8000-000000000001";
const T_TUTOR_A = "10000000-0000-4000-8000-000000000002";
const U_TUTOR_A = "20000000-0000-4000-8000-000000000003";
const U_STUDENT_A = "20000000-0000-4000-8000-000000000005";
const SP_A = "30000000-0000-4000-8000-000000000003";

function loadLocalDockerEnv(): Record<string, string> {
  const envPath = path.resolve(__dirname, "..", ".env.docker.local");
  const raw = fs.readFileSync(envPath, "utf8");
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    out[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
  }
  return out;
}

function signToken(claims: { sub: string; role: Role; tenantId: string | null; tokenVersion: number }) {
  return jwt.sign(claims, JWT_SECRET, {
    algorithm: "HS256",
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: 900,
  });
}

const dockerEnv = loadLocalDockerEnv();
const REDIS_PORT = Number(dockerEnv.REDIS_PORT ?? "6379");
const REDIS_PASSWORD = dockerEnv.REDIS_PASSWORD;
const MAILPIT_SMTP_PORT = Number(dockerEnv.MAILPIT_SMTP_PORT ?? "1025");
const MAILPIT_UI_PORT = Number(dockerEnv.MAILPIT_UI_PORT ?? "8025");

const RUN_PREFIX = `newtoz-p3-worker-${crypto.randomBytes(4).toString("hex")}`;
const USER_DB_URL = `postgresql://newtoz_user_role@127.0.0.1:${PG_PORT}/${PG_DB}?schema=public`;
const WORKER_DB_URL = `postgresql://newtoz_worker_role@127.0.0.1:${PG_PORT}/${PG_DB}?schema=public`;

let userPrisma: PrismaClient;
let brokerPrisma: PrismaClient;
let adminPg: pg.Client;
let brokerServer: http.Server;
let apiRedis: IORedisAdapter;
let apiQueueManager: QueueManager;
let workerRuntime: WorkerRuntime | null = null;
let apiApp: ReturnType<typeof createApp>;

const createdCourseIds: string[] = [];
const createdNotificationIds: string[] = [];

describe("Phase 3 — Worker Process Isolation & BullMQ Distributed Execution", () => {
  const tutorAJwt = signToken({ sub: U_TUTOR_A, role: Role.TEACHER, tenantId: T_TUTOR_A, tokenVersion: 0 });
  const studentAJwt = signToken({ sub: U_STUDENT_A, role: Role.STUDENT, tenantId: T_COMMON, tokenVersion: 0 });

  let courseId = "";
  let quizId = "";
  let q1Id = "";
  let q2Id = "";

  before(async () => {
    try {
      execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "-l", PG_LOG, "-o", `-p ${PG_PORT}`, "start"], {
        stdio: "ignore",
      });
    } catch {
      // PG may already be running
    }

    adminPg = new pg.Client({ host: "127.0.0.1", port: PG_PORT, user: "postgres", database: PG_DB });
    await adminPg.connect();

    // api-user strictly holds newtoz_user_role ONLY — NO worker credentials!
    userPrisma = createPrismaClient(USER_DB_URL);
    brokerPrisma = createPrismaClient(`postgresql://newtoz_broker_role@127.0.0.1:${PG_PORT}/${PG_DB}?schema=public`);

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

    apiRedis = new IORedisAdapter({
      host: "127.0.0.1",
      port: REDIS_PORT,
      password: REDIS_PASSWORD,
      db: 0,
    });

    apiQueueManager = new QueueManager({
      connection: apiRedis.getBullMQConnectionOptions(),
      prefix: RUN_PREFIX,
    });
    apiQueueManager.initializeStandardQueues();

    // Validate api-user config contains ZERO worker credentials
    const apiConfig: ApiEnvConfig = loadApiConfig({
      NODE_ENV: "test",
      PORT: "4000",
      LOG_LEVEL: "silent",
      DATABASE_URL: USER_DB_URL,
      NONCE_BROKER_URL: `http://127.0.0.1:${brokerPort}`,
      NONCE_BROKER_TIMEOUT_MS: "3000",
      NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_AUTH_TOKEN,
      JWT_SECRET,
      QUIZ_ATTEMPT_SIGNING_SECRET: QUIZ_SECRET,
      JWT_ISSUER,
      JWT_AUDIENCE,
      REDIS_ENABLED: "true",
      REDIS_HOST: "127.0.0.1",
      REDIS_PORT: String(REDIS_PORT),
      REDIS_PASSWORD,
      BULLMQ_PREFIX: RUN_PREFIX,
    });

    // Construct api-user WITHOUT authPrisma — strictly isolated from newtoz_worker_role!
    apiApp = createApp({
      config: apiConfig,
      userPrisma,
      brokerClient,
      redisAdapter: apiRedis,
      queueManager: apiQueueManager,
      apiRateLimiter: createApiRateLimiter(apiRedis, { prefix: `rl:${RUN_PREFIX}:api:` }),
      authRateLimiter: createAuthRateLimiter(apiRedis, { prefix: `rl:${RUN_PREFIX}:auth:` }),
    });

    // Start the separate isolated Worker runtime using WORKER_DATABASE_URL (newtoz_worker_role)
    const workerConfig = loadWorkerConfig({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      WORKER_DATABASE_URL: WORKER_DB_URL,
      REDIS_HOST: "127.0.0.1",
      REDIS_PORT: String(REDIS_PORT),
      REDIS_PASSWORD,
      BULLMQ_PREFIX: RUN_PREFIX,
      SMTP_ENABLED: "true",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(MAILPIT_SMTP_PORT),
      SMTP_FROM: "no-reply@newtoz.local",
      APP_BASE_URL: "http://localhost:3000",
    });

    workerRuntime = await startWorkerRuntime({ config: workerConfig });
  });

  after(async () => {
    try {
      if (createdNotificationIds.length > 0) {
        await adminPg.query(`DELETE FROM public."Notification" WHERE id = ANY($1::uuid[])`, [createdNotificationIds]);
      }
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
    } finally {
      if (workerRuntime) {
        await workerRuntime.stop();
        workerRuntime = null;
      }
      await apiQueueManager.close();
      await apiRedis.disconnect();
      await disconnectPrismaClients([userPrisma, brokerPrisma]);
      await new Promise<void>((resolve) => brokerServer.close(() => resolve()));
      await adminPg.end();
      execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "stop", "-m", "fast"], { stdio: "ignore" });
    }
  });

  it("1. Credential isolation guardrails reject worker credentials in api-user and privileged roles in worker", () => {
    // api-user MUST reject WORKER_DATABASE_URL
    assert.throws(
      () =>
        loadApiConfig({
          NODE_ENV: "development",
          DATABASE_URL: USER_DB_URL,
          WORKER_DATABASE_URL: WORKER_DB_URL,
          NONCE_BROKER_URL: "http://127.0.0.1:8443",
          JWT_SECRET,
        }),
      /SECURITY VIOLATION: WORKER_DATABASE_URL must NOT be present in api-user/
    );

    // api-user MUST reject newtoz_worker_role in DATABASE_URL
    assert.throws(
      () =>
        loadApiConfig({
          NODE_ENV: "development",
          DATABASE_URL: WORKER_DB_URL,
          NONCE_BROKER_URL: "http://127.0.0.1:8443",
          JWT_SECRET,
        }),
      /SECURITY VIOLATION: api-user DATABASE_URL must connect exclusively as 'newtoz_user_role' \(got 'newtoz_worker_role'\)/
    );

    // Worker MUST reject CONTEXT_HMAC_SECRET and privileged roles
    assert.throws(
      () =>
        loadWorkerConfig({
          WORKER_DATABASE_URL: WORKER_DB_URL,
          CONTEXT_HMAC_SECRET: "forbidden_in_worker_secret_value_32_chars",
        }),
      /SECURITY VIOLATION: CONTEXT_HMAC_SECRET must NOT be present in worker/
    );

    assert.throws(
      () =>
        loadWorkerConfig({
          WORKER_DATABASE_URL: `postgresql://newtoz_superadmin_role@127.0.0.1:${PG_PORT}/${PG_DB}`,
        }),
      /SECURITY VIOLATION: WORKER_DATABASE_URL must connect exclusively as 'newtoz_worker_role' \(got 'newtoz_superadmin_role'\)/
    );
  });

  it("2. PostgreSQL RLS blocks api-user (newtoz_user_role) from directly inserting QuizAttempt or reading QuizQuestionAnswer", async () => {
    // Create a course + published quiz + enroll Student A
    const slug = `worker-isolation-${crypto.randomBytes(4).toString("hex")}`;
    const courseRes = await request(apiApp)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        title: `Worker Isolation Course`,
        slug,
        subject: "Computer Science",
        isPublished: true,
      })
      .expect(201);
    courseId = courseRes.body.data.id as string;
    createdCourseIds.push(courseId);

    // Enroll Student A (active entitlement)
    await request(apiApp)
      .post("/api/v1/enrollments")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ studentId: SP_A, courseId })
      .expect(201);

    const quizRes = await request(apiApp)
      .post("/api/v1/quizzes")
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        courseId,
        title: "Isolated Worker Graded Quiz",
        durationMinutes: 15,
        maxAttempts: 2,
        maxMarks: 20,
      })
      .expect(201);
    quizId = quizRes.body.data.id as string;

    const q1Res = await request(apiApp)
      .post(`/api/v1/quizzes/${quizId}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        prompt: "2 + 2 = ?",
        questionType: "MCQ",
        optionsJson: ["3", "4", "5"],
        correctAnswerJson: "4",
        marks: 10,
        orderIndex: 1,
      })
      .expect(201);
    q1Id = q1Res.body.data.id as string;

    const q2Res = await request(apiApp)
      .post(`/api/v1/quizzes/${quizId}/questions`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({
        prompt: "PostgreSQL RLS is enforced at the database layer.",
        questionType: "TRUE_FALSE",
        correctAnswerJson: true,
        marks: 10,
        orderIndex: 2,
      })
      .expect(201);
    q2Id = q2Res.body.data.id as string;

    await request(apiApp)
      .patch(`/api/v1/quizzes/${quizId}`)
      .set("Authorization", `Bearer ${tutorAJwt}`)
      .send({ status: "PUBLISHED" })
      .expect(200);

    // Prove api-user's newtoz_user_role CANNOT directly insert into QuizAttempt
    await assert.rejects(
      () =>
        userPrisma.quizAttempt.create({
          data: {
            tenantId: T_TUTOR_A,
            quizId,
            studentId: SP_A,
            attemptNumber: 1,
            answersJson: {},
            score: 20,
            maxScore: 20,
            percentage: 100,
            grade: "A",
            timeSpentSeconds: 10,
          },
        }),
      /row-level security policy|permission denied/i
    );

    // Prove api-user's newtoz_user_role CANNOT read QuizQuestionAnswer rows directly
    const leakedAnswers = await userPrisma.quizQuestionAnswer.findMany({
      where: { questionId: { in: [q1Id, q2Id] } },
    });
    assert.equal(leakedAnswers.length, 0, "newtoz_user_role must see 0 QuizQuestionAnswer rows without teacher context");
  });

  it("3. Quiz submission flows through BullMQ to the isolated Worker and duplicate jobs do not create duplicate attempts", async () => {
    // Student starts attempt via api-user
    const startRes = await request(apiApp)
      .post(`/api/v1/quizzes/${quizId}/attempts/start`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .expect(201);

    const attemptToken = startRes.body.data.attemptToken as string;
    const submissionKey = startRes.body.data.submissionKey as string;
    assert.ok(attemptToken);
    assert.ok(submissionKey);

    // Submit via api-user -> enqueued to BullMQ -> graded by isolated Worker on newtoz_worker_role
    const submitRes = await request(apiApp)
      .post(`/api/v1/quizzes/${quizId}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        attemptToken,
        answers: {
          [q1Id]: "4",
          [q2Id]: true,
        },
        timeSpentSeconds: 45,
      })
      .expect(201);

    assert.equal(submitRes.body.data.passed, true);
    assert.equal(submitRes.body.data.alreadyGraded, false);
    assert.equal(Number(submitRes.body.data.attempt.score), 20);
    assert.equal(Number(submitRes.body.data.attempt.maxScore), 20);
    assert.equal(Number(submitRes.body.data.attempt.percentage), 100);
    assert.equal(submitRes.body.data.attempt.grade, "A");
    const firstAttemptId = submitRes.body.data.attempt.id as string;

    // Duplicate submission with the same attemptToken / idempotencyKey -> idempotent, zero duplicate rows
    const dupRes = await request(apiApp)
      .post(`/api/v1/quizzes/${quizId}/attempts/submit`)
      .set("Authorization", `Bearer ${studentAJwt}`)
      .send({
        attemptToken,
        answers: {
          [q1Id]: "4",
          [q2Id]: true,
        },
        timeSpentSeconds: 45,
      })
      .expect(200);

    assert.equal(dupRes.body.data.attempt.id, firstAttemptId);

    const dbCount = await adminPg.query(
      `SELECT COUNT(*)::int AS cnt FROM public."QuizAttempt" WHERE quiz_id = $1::uuid AND student_id = $2::uuid`,
      [quizId, SP_A]
    );
    assert.equal(dbCount.rows[0].cnt, 1, "Duplicate quiz grading jobs must never create duplicate QuizAttempt rows");
  });

  it("4. Email and Notification BullMQ queues deliver via isolated Worker with idempotency (and block plaintext auth tokens)", async () => {
    // A) B1-H03: Plaintext auth tokens MUST be rejected by EMAIL_DELIVERY; non-auth transactional email delivers cleanly
    const queuedEmail = new QueuedEmailDeliveryAdapter(apiQueueManager);
    const targetEmail = `worker.mail.${crypto.randomBytes(4).toString("hex")}@newtoz.local`;
    const rawToken = crypto.randomBytes(24).toString("hex");

    await assert.rejects(
      () =>
        queuedEmail.sendVerificationEmail({
          to: targetEmail,
          firstName: "WorkerTest",
          token: rawToken,
          expiresInMinutes: 60,
        }),
      /SECURITY VIOLATION/
    );

    const enqueueRes = await queuedEmail.sendTransactionalEmail({
      to: targetEmail,
      subject: "Newtoz LMS Enrollment Confirmation",
      text: "Welcome to your enrolled course!",
      correlationId: `tx-${crypto.randomBytes(4).toString("hex")}`,
    });
    assert.equal(enqueueRes.delivered, true);
    assert.equal(enqueueRes.provider, "bullmq");

    // Poll Mailpit briefly for async worker delivery
    let foundMsg: { ID: string; Subject: string } | undefined;
    for (let i = 0; i < 20; i++) {
      const resp = await fetch(
        `http://127.0.0.1:${MAILPIT_UI_PORT}/api/v1/search?query=${encodeURIComponent(targetEmail)}`
      );
      const body = (await resp.json()) as { messages: Array<{ ID: string; Subject: string }> };
      foundMsg = body.messages.find((m) => m.Subject.includes("Enrollment Confirmation"));
      if (foundMsg) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(foundMsg, "Worker must process BullMQ transactional email job and deliver to Mailpit");

    // B) Notification queue -> Worker -> PostgreSQL Notification table (idempotent on duplicate)
    const notifDispatcher = new NotificationQueueDispatcher(apiQueueManager);
    const notifIdemKey = `notif-idem-${crypto.randomBytes(4).toString("hex")}`;

    await notifDispatcher.enqueueNotification({
      tenantId: T_TUTOR_A,
      recipientId: U_STUDENT_A,
      type: NotificationType.SYSTEM_ALERT,
      title: "Worker Notification",
      message: "Delivered via isolated BullMQ worker",
      idempotencyKey: notifIdemKey,
    });

    // Duplicate enqueue with identical idempotencyKey
    await notifDispatcher.enqueueNotification({
      tenantId: T_TUTOR_A,
      recipientId: U_STUDENT_A,
      type: NotificationType.SYSTEM_ALERT,
      title: "Worker Notification",
      message: "Delivered via isolated BullMQ worker",
      idempotencyKey: notifIdemKey,
    });

    let notifRows: Array<{ id: string }> = [];
    for (let i = 0; i < 20; i++) {
      const q = await adminPg.query(
        `SELECT id FROM public."Notification"
          WHERE tenant_id = $1::uuid AND recipient_id = $2::uuid AND title = 'Worker Notification'`,
        [T_TUTOR_A, U_STUDENT_A]
      );
      if (q.rows.length > 0) {
        notifRows = q.rows;
        break;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(notifRows.length, 1, "Idempotent notification worker must persist exactly 1 row");
    createdNotificationIds.push(notifRows[0].id);
  });

  it("5. Worker stop & restart recovers pending BullMQ jobs automatically", async () => {
    // Stop worker completely to simulate crash / restart downtime
    assert.ok(workerRuntime);
    await workerRuntime.stop();
    workerRuntime = null;

    // Enqueue pending notification + email while NO worker is running
    const notifDispatcher = new NotificationQueueDispatcher(apiQueueManager);
    const recoveryTitle = `Recovery Notif ${crypto.randomBytes(4).toString("hex")}`;
    const recoveryKey = `recovery-${crypto.randomBytes(4).toString("hex")}`;
    await notifDispatcher.enqueueNotification({
      tenantId: T_TUTOR_A,
      recipientId: U_STUDENT_A,
      type: NotificationType.SYSTEM_ALERT,
      title: recoveryTitle,
      message: "Queued while worker was stopped",
      idempotencyKey: recoveryKey,
    });

    const waitingBeforeRestart = await apiQueueManager.getQueue(QUEUE_NAMES.NOTIFICATIONS).getWaitingCount();
    assert.ok(waitingBeforeRestart >= 1, "Pending job must wait durably in Redis while worker is offline");

    // Restart a fresh isolated worker instance
    const workerConfig = loadWorkerConfig({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      WORKER_DATABASE_URL: WORKER_DB_URL,
      REDIS_HOST: "127.0.0.1",
      REDIS_PORT: String(REDIS_PORT),
      REDIS_PASSWORD,
      BULLMQ_PREFIX: RUN_PREFIX,
      SMTP_ENABLED: "true",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(MAILPIT_SMTP_PORT),
      SMTP_FROM: "no-reply@newtoz.local",
      APP_BASE_URL: "http://localhost:3000",
    });
    workerRuntime = await startWorkerRuntime({ config: workerConfig });

    // Verify restarted worker picks up and completes the pending job
    let recoveredId: string | undefined;
    for (let i = 0; i < 25; i++) {
      const q = await adminPg.query(
        `SELECT id FROM public."Notification"
          WHERE tenant_id = $1::uuid AND recipient_id = $2::uuid AND title = $3`,
        [T_TUTOR_A, U_STUDENT_A, recoveryTitle]
      );
      if (q.rows.length === 1) {
        recoveredId = q.rows[0].id as string;
        break;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(recoveredId, "Restarted worker must recover and complete pending BullMQ jobs");
    createdNotificationIds.push(recoveredId);
  });
});
