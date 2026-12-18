import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import http from "node:http";
import express from "express";
import pg from "pg";
import request from "supertest";
import { PrismaClient } from "../generated/prisma-client";
import { ApiEnvConfig, loadApiConfig } from "../src/config/env";
import { createPrismaClient, disconnectPrismaClients } from "../src/database/prisma";
import { QueueManager } from "../src/infrastructure/queues/queue.manager";
import { buildIdempotentJobId, QUEUE_NAMES } from "../src/infrastructure/queues/queue.types";
import { IORedisAdapter, sanitizeRedisEndpoint } from "../src/infrastructure/redis/redis.adapter";
import { createApiRateLimiter, createAuthRateLimiter } from "../src/middleware/rate-limit";
import { S3PrivateStorageAdapter } from "../src/modules/files/s3-storage.adapter";
import {
  createApp,
  createInfrastructureRuntime,
  shutdownInfrastructureRuntime,
} from "../src/server";
import { NonceBrokerService } from "../src/services/nonce-broker/broker.service";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { createNonceBrokerApp } from "../src/services/nonce-broker/server";
import { SmtpEmailDeliveryAdapter } from "../src/utils/smtp-email.adapter";

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DATA =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22";
const PG_LOG =
  "C:\\Users\\Startklar\\.gemini\\antigravity\\brain\\d8294d15-8849-43fe-ac39-85d1806a615f\\scratch\\pg17_phase22.log";
const PG_PORT = 55432;
const PG_DB = "newtoz_phase22_test";

const JWT_SECRET = "phase2_step2_infra_jwt_secret_minimum_32_characters";
const QUIZ_SECRET = "phase2_step2_quiz_attempt_signing_secret_32_chars";
const JWT_ISSUER = "newtoz-lms";
const JWT_AUDIENCE = "newtoz-lms-clients";
const BROKER_AUTH_TOKEN = "phase2_step2_broker_ipc_shared_token";
const ACTIVE_KEY_ID = "test_key_v2_2026";
const ACTIVE_KEY_SECRET = "fedcba9876543210fedcba9876543210_v2_test_key";

function loadLocalDockerEnv(): Record<string, string> {
  const envPath = path.resolve(__dirname, "..", ".env.docker.local");
  const raw = fs.readFileSync(envPath, "utf8");
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    out[key] = val;
  }
  return out;
}

const dockerEnv = loadLocalDockerEnv();
const REDIS_PORT = Number(dockerEnv.REDIS_PORT ?? "6379");
const REDIS_PASSWORD = dockerEnv.REDIS_PASSWORD;
const MINIO_API_PORT = Number(dockerEnv.MINIO_API_PORT ?? "9000");
const MINIO_USER = dockerEnv.MINIO_ROOT_USER;
const MINIO_PASS = dockerEnv.MINIO_ROOT_PASSWORD;
const MAILPIT_SMTP_PORT = Number(dockerEnv.MAILPIT_SMTP_PORT ?? "1025");
const MAILPIT_UI_PORT = Number(dockerEnv.MAILPIT_UI_PORT ?? "8025");
const S3_BUCKET = "newtoz-lms-private-local";

let userPrisma: PrismaClient;
let authPrisma: PrismaClient;
let brokerPrisma: PrismaClient;
let adminPg: pg.Client;
let brokerServer: http.Server;
let redisAdapter: IORedisAdapter;
let queueManager: QueueManager;
let s3Adapter: S3PrivateStorageAdapter;
let smtpAdapter: SmtpEmailDeliveryAdapter;
let apiApp: ReturnType<typeof createApp>;

const createdUserIds: string[] = [];
const createdFileIds: string[] = [];
const uploadedS3Keys: string[] = [];

describe("Phase 2 Step 2 â€” Backend Infrastructure Integration (Redis, BullMQ, MinIO, Mailpit, Rate Limit)", () => {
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

    userPrisma = createPrismaClient(`postgresql://newtoz_user_role@127.0.0.1:${PG_PORT}/${PG_DB}?schema=public`);
    authPrisma = createPrismaClient(`postgresql://newtoz_worker_role@127.0.0.1:${PG_PORT}/${PG_DB}?schema=public`);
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

    redisAdapter = new IORedisAdapter({
      host: "127.0.0.1",
      port: REDIS_PORT,
      password: REDIS_PASSWORD,
      db: 0,
    });

    queueManager = new QueueManager({
      connection: redisAdapter.getBullMQConnectionOptions(),
      prefix: `newtoz-test-${crypto.randomBytes(4).toString("hex")}`,
    });
    queueManager.initializeStandardQueues();

    s3Adapter = new S3PrivateStorageAdapter({
      bucket: S3_BUCKET,
      region: "ap-south-1",
      endpoint: `http://127.0.0.1:${MINIO_API_PORT}`,
      accessKeyId: MINIO_USER,
      secretAccessKey: MINIO_PASS,
      forcePathStyle: true,
    });

    smtpAdapter = new SmtpEmailDeliveryAdapter({
      host: "127.0.0.1",
      port: MAILPIT_SMTP_PORT,
      secure: false,
      from: "no-reply@newtoz.local",
      appBaseUrl: "http://localhost:3000",
    });

    const config: ApiEnvConfig = {
      NODE_ENV: "test",
      PORT: 0,
      LOG_LEVEL: "silent",
      DATABASE_URL: `postgresql://newtoz_user_role@127.0.0.1:${PG_PORT}/${PG_DB}?schema=public`,
      JWT_SECRET,
      QUIZ_ATTEMPT_SIGNING_SECRET: QUIZ_SECRET,
      JWT_ISSUER,
      JWT_AUDIENCE,
      NONCE_BROKER_URL: `http://127.0.0.1:${brokerPort}`,
      NONCE_BROKER_TIMEOUT_MS: 3000,
      NONCE_BROKER_SHARED_AUTH_TOKEN: BROKER_AUTH_TOKEN,
      REDIS_ENABLED: true,
      REDIS_URL: `redis://:${encodeURIComponent(REDIS_PASSWORD)}@127.0.0.1:${REDIS_PORT}/0`,
      S3_ENABLED: true,
      S3_ENDPOINT: `http://127.0.0.1:${MINIO_API_PORT}`,
      S3_BUCKET,
      S3_REGION: "ap-south-1",
      S3_ACCESS_KEY_ID: MINIO_USER,
      S3_SECRET_ACCESS_KEY: MINIO_PASS,
      S3_FORCE_PATH_STYLE: true,
      SMTP_ENABLED: true,
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: MAILPIT_SMTP_PORT,
      SMTP_SECURE: false,
      SMTP_FROM: "no-reply@newtoz.local",
      APP_BASE_URL: "http://localhost:3000",
    };

    const runTag = crypto.randomBytes(4).toString("hex");
    apiApp = createApp({
      config,
      userPrisma,
      authPrisma,
      brokerClient,
      redisAdapter,
      queueManager,
      storageAdapter: s3Adapter,
      emailAdapter: smtpAdapter,
      apiRateLimiter: createApiRateLimiter(redisAdapter, { prefix: `rl:test-api:${runTag}:` }),
      authRateLimiter: createAuthRateLimiter(redisAdapter, { prefix: `rl:test-auth:${runTag}:` }),
    });
  });

  after(async () => {
    try {
      for (const key of uploadedS3Keys) {
        await s3Adapter.deleteObject({ storageKey: key }).catch(() => {});
      }
      if (createdFileIds.length > 0) {
        await adminPg.query(`DELETE FROM public."FileAsset" WHERE id = ANY($1::uuid[])`, [createdFileIds]);
      }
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
    } finally {
      await queueManager.close();
      smtpAdapter.close();
      s3Adapter.destroy();
      await redisAdapter.disconnect();
      await disconnectPrismaClients([userPrisma, authPrisma, brokerPrisma]);
      await new Promise<void>((resolve) => brokerServer.close(() => resolve()));
      await adminPg.end();
      execFileSync(`${PG_BIN}\\pg_ctl.exe`, ["-D", PG_DATA, "stop", "-m", "fast"], { stdio: "ignore" });
    }
  });

  it("1. Startup validation enforces required config & redacts Redis credentials", () => {
    const sanitized = sanitizeRedisEndpoint({
      url: "redis://default:super-secret-password@127.0.0.1:6379/2",
    });
    assert.equal(sanitized, "redis://127.0.0.1:6379/2");
    assert.ok(!sanitized.includes("super-secret-password"));

    assert.throws(
      () =>
        loadApiConfig({
          NODE_ENV: "development",
          DATABASE_URL: "postgresql://u@127.0.0.1:5432/db",
          NONCE_BROKER_URL: "http://127.0.0.1:8443",
          JWT_SECRET,
          S3_ENABLED: "true",
          S3_BUCKET: "test-bucket",
        }),
      /S3_ACCESS_KEY_ID/
    );

    assert.throws(
      () =>
        loadApiConfig({
          NODE_ENV: "development",
          DATABASE_URL: "postgresql://u@127.0.0.1:5432/db",
          NONCE_BROKER_URL: "http://127.0.0.1:8443",
          JWT_SECRET,
          SMTP_ENABLED: "true",
        }),
      /SMTP_HOST/
    );
  });

  it("2. Redis connection, basic KV ops, health check, and automatic reconnection", async () => {
    assert.equal(await redisAdapter.ping(), "PONG");
    assert.equal(await redisAdapter.isHealthy(), true);

    const testKey = `newtoz:test:kv:${crypto.randomBytes(6).toString("hex")}`;
    await redisAdapter.set(testKey, "hello-redis", 30);
    assert.equal(await redisAdapter.get(testKey), "hello-redis");
    assert.equal(await redisAdapter.del(testKey), 1);

    // Simulate network socket drop and verify ioredis reconnects automatically
    const reconnectClient = new IORedisAdapter({
      host: "127.0.0.1",
      port: REDIS_PORT,
      password: REDIS_PASSWORD,
      db: 0,
    });
    try {
      assert.equal(await reconnectClient.ping(), "PONG");
      (reconnectClient.getClient() as unknown as { stream?: { destroy: () => void } }).stream?.destroy();
      // Subsequent ping waits for automatic reconnect
      const pongAfterDrop = await reconnectClient.ping();
      assert.equal(pongAfterDrop, "PONG");
    } finally {
      await reconnectClient.disconnect();
    }

    const readyRes = await request(apiApp).get("/health/ready").expect(200);
    assert.equal(readyRes.body.data.database, "connected");
    assert.equal(readyRes.body.data.redis, "connected");
  });

  it("3. BullMQ enqueue, processing, retries, and idempotent duplicate job handling", async () => {
    const processed: string[] = [];
    let retryAttempts = 0;

    const retryDone = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("BullMQ retry test timed out")), 15_000);
      queueManager.registerWorker(QUEUE_NAMES.NOTIFICATIONS, async (job) => {
        if (job.name === "retry-test") {
          retryAttempts += 1;
          if (retryAttempts === 1) {
            throw new Error("Simulated transient failure on attempt 1");
          }
          processed.push(`retry-ok:${job.data.idempotencyKey}`);
          clearTimeout(timeout);
          resolve();
          return { ok: true };
        }
        processed.push(`notif:${job.data.idempotencyKey}`);
        return { ok: true };
      });
    });

    // Enqueue a job that fails once and succeeds on retry
    await queueManager.enqueue(
      QUEUE_NAMES.NOTIFICATIONS,
      "retry-test",
      {
        tenantId: "00000000-0000-0000-0000-000000000001",
        recipientId: "00000000-0000-0000-0000-000000000002",
        type: "SYSTEM_ALERT",
        title: "Retry Test",
        message: "Testing retry",
        idempotencyKey: "retry-1",
      },
      {
        attempts: 3,
        backoff: { type: "fixed", delay: 150 },
      }
    );

    await retryDone;
    assert.equal(retryAttempts, 2);
    assert.ok(processed.includes("retry-ok:retry-1"));

    // Duplicate / idempotent job handling on QUIZ_GRADING queue (paused while enqueueing duplicates)
    const quizQueue = queueManager.getQueue(QUEUE_NAMES.QUIZ_GRADING);
    await quizQueue.pause();
    const dedupJobId = buildIdempotentJobId("quiz", "attempt-123", "v1");
    assert.ok(!dedupJobId.includes(":"));

    const payload = {
      quizId: "00000000-0000-0000-0000-000000000010",
      studentId: "00000000-0000-0000-0000-000000000030",
      answers: { q1: "A" },
      timeSpentSeconds: 30,
      idempotencyKey: dedupJobId,
    };

    const j1 = await queueManager.enqueue(QUEUE_NAMES.QUIZ_GRADING, "grade-attempt", payload, { jobId: dedupJobId });
    const j2 = await queueManager.enqueue(QUEUE_NAMES.QUIZ_GRADING, "grade-attempt", payload, { jobId: dedupJobId });
    assert.equal(j1.id, dedupJobId);
    assert.equal(j2.id, dedupJobId);

    const waitingCount = await quizQueue.getWaitingCount();
    assert.equal(waitingCount, 1, "Duplicate jobId must be deduplicated in BullMQ");

    let gradedCount = 0;
    const gradeDone = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Quiz grading worker timed out")), 10_000);
      queueManager.registerWorker(QUEUE_NAMES.QUIZ_GRADING, async () => {
        gradedCount += 1;
        clearTimeout(timeout);
        resolve();
        return { graded: true };
      });
    });

    await quizQueue.resume();
    await gradeDone;
    assert.equal(gradedCount, 1);
  });

  it("4. MinIO / S3 PutObject, HeadObject, GetObject, presigned URLs, key validation & private bucket access", async () => {
    // Reject path traversal & leading slash
    await assert.rejects(
      () => s3Adapter.headObject({ storageKey: "../secret.txt" }),
      /INVALID_STORAGE_KEY|disallowed/i
    );
    await assert.rejects(
      () => s3Adapter.headObject({ storageKey: "/leading/slash.txt" }),
      /INVALID_STORAGE_KEY|disallowed/i
    );

    const directKey = `tests/direct-${crypto.randomBytes(6).toString("hex")}.txt`;
    uploadedS3Keys.push(directKey);
    const content = Buffer.from("Newtoz private MinIO test payload");

    const putRes = await s3Adapter.putObject({
      storageKey: directKey,
      body: content,
      mimeType: "text/plain",
      metadata: { purpose: "phase2-step2-test" },
    });
    assert.equal(putRes.sizeBytes, content.byteLength);

    const head = await s3Adapter.headObject({ storageKey: directKey });
    assert.equal(head.exists, true);
    assert.equal(head.sizeBytes, content.byteLength);
    assert.equal(head.mimeType, "text/plain");

    const got = await s3Adapter.getObject({ storageKey: directKey });
    assert.equal(got.body.toString("utf8"), "Newtoz private MinIO test payload");
    assert.equal(got.metadata?.purpose, "phase2-step2-test");

    // Verify private bucket rejects unauthenticated direct HTTP GET
    const publicResp = await fetch(`http://127.0.0.1:${MINIO_API_PORT}/${S3_BUCKET}/${directKey}`);
    assert.equal(publicResp.status, 403, "MinIO bucket must reject unauthenticated public access");

    // Presigned upload & download roundtrip
    const presignKey = `tests/presigned-${crypto.randomBytes(6).toString("hex")}.png`;
    uploadedS3Keys.push(presignKey);
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

    const uploadSigned = await s3Adapter.createPresignedUploadUrl({
      storageKey: presignKey,
      mimeType: "image/png",
      sizeBytes: pngBytes.byteLength,
      ttlSeconds: 120,
    });
    const putHttp = await fetch(uploadSigned.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "image/png" },
      body: pngBytes,
    });
    assert.equal(putHttp.status, 200);

    const downloadSigned = await s3Adapter.createPresignedDownloadUrl({
      storageKey: presignKey,
      ttlSeconds: 120,
    });
    const getHttp = await fetch(downloadSigned.downloadUrl);
    assert.equal(getHttp.status, 200);
    const downloadedBuf = Buffer.from(await getHttp.arrayBuffer());
    assert.deepEqual(downloadedBuf, pngBytes);
  });

  it("5. End-to-end Mailpit SMTP (register + verify-email + forgot/reset-password) & File Management authorization with MinIO", async () => {
    assert.equal(await smtpAdapter.verifyConnection(), true);

    const uniqueSuffix = crypto.randomBytes(5).toString("hex");
    const studentEmail = `infra.student.${uniqueSuffix}@newtoz.local`;
    const otherEmail = `infra.other.${uniqueSuffix}@newtoz.local`;
    const initialPassword = "InitialPassword123!";
    const updatedPassword = "UpdatedPassword456!";

    // A) Register Student -> Mailpit receives verification email, API response has NO raw token
    const regRes = await request(apiApp)
      .post("/api/v1/auth/register")
      .send({
        email: studentEmail,
        password: initialPassword,
        role: "STUDENT",
        firstName: "Infra",
        lastName: "Student",
      })
      .expect(201);

    const studentUserId = regRes.body.data.user.id as string;
    createdUserIds.push(studentUserId);
    assert.equal(regRes.body.data.emailDelivered, true);
    assert.equal(JSON.stringify(regRes.body).includes("Verification Token"), false);
    assert.equal(regRes.body.data.rawVerificationToken, undefined);
    assert.equal(regRes.body.data.verificationToken, undefined);

    // Fetch verification email from Mailpit HTTP API
    const mailpitListResp = await fetch(
      `http://127.0.0.1:${MAILPIT_UI_PORT}/api/v1/search?query=${encodeURIComponent(studentEmail)}`
    );
    assert.equal(mailpitListResp.status, 200);
    const mailpitSearch = (await mailpitListResp.json()) as { messages: Array<{ ID: string; Subject: string }> };
    const verifyMsgSummary = mailpitSearch.messages.find((m) => m.Subject.includes("Verify your Newtoz LMS"));
    assert.ok(verifyMsgSummary, "Verification email must be visible in Mailpit");

    const verifyMsgResp = await fetch(`http://127.0.0.1:${MAILPIT_UI_PORT}/api/v1/message/${verifyMsgSummary.ID}`);
    const verifyMsg = (await verifyMsgResp.json()) as { Text: string };
    const verifyTokenMatch = verifyMsg.Text.match(/Verification Token:\s*([a-f0-9]+)/i);
    assert.ok(verifyTokenMatch?.[1], "Verification email body in Mailpit must contain the token");

    await request(apiApp)
      .post("/api/v1/auth/verify-email")
      .send({ token: verifyTokenMatch[1] })
      .expect(200);

    // B) Forgot password -> Mailpit receives reset email, API response has NO raw token
    const forgotRes = await request(apiApp)
      .post("/api/v1/auth/forgot-password")
      .send({ email: studentEmail })
      .expect(200);
    assert.equal(forgotRes.body.data.resetToken, undefined);

    const mailpitResetSearchResp = await fetch(
      `http://127.0.0.1:${MAILPIT_UI_PORT}/api/v1/search?query=${encodeURIComponent(studentEmail)}`
    );
    const mailpitResetSearch = (await mailpitResetSearchResp.json()) as {
      messages: Array<{ ID: string; Subject: string }>;
    };
    const resetMsgSummary = mailpitResetSearch.messages.find((m) => m.Subject.includes("Reset your Newtoz LMS"));
    assert.ok(resetMsgSummary, "Password reset email must be visible in Mailpit");

    const resetMsgResp = await fetch(`http://127.0.0.1:${MAILPIT_UI_PORT}/api/v1/message/${resetMsgSummary.ID}`);
    const resetMsg = (await resetMsgResp.json()) as { Text: string };
    const resetTokenMatch = resetMsg.Text.match(/Reset Token:\s*([a-f0-9]+)/i);
    assert.ok(resetTokenMatch?.[1], "Password reset email body in Mailpit must contain the reset token");

    await request(apiApp)
      .post("/api/v1/auth/reset-password")
      .send({ token: resetTokenMatch[1], newPassword: updatedPassword })
      .expect(200);

    // Login with new password
    const loginRes = await request(apiApp)
      .post("/api/v1/auth/login")
      .send({ email: studentEmail, password: updatedPassword })
      .expect(200);
    const studentToken = loginRes.body.data.tokens.accessToken as string;

    // C) End-to-end File Management upload -> real MinIO PUT -> confirm -> download -> cross-user rejection
    const avatarBytes = Buffer.from("fake-avatar-png-bytes-for-minio");
    const presignRes = await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({
        category: "PROFILE_AVATAR",
        entityType: "USER",
        entityId: studentUserId,
        originalFileName: "avatar.png",
        mimeType: "image/png",
        sizeBytes: avatarBytes.byteLength,
      })
      .expect(201);

    const fileId = presignRes.body.data.fileAsset.id as string;
    const uploadUrl = presignRes.body.data.uploadUrl as string;
    const keyRow = await adminPg.query(`SELECT storage_key FROM public."FileAsset" WHERE id = $1`, [fileId]);
    createdFileIds.push(fileId);
    if (keyRow.rows[0]?.storage_key) {
      uploadedS3Keys.push(keyRow.rows[0].storage_key as string);
    }

    // Upload real bytes to MinIO via presigned URL
    const minioPut = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "image/png" },
      body: avatarBytes,
    });
    assert.equal(minioPut.status, 200);

    // Confirm upload -> PENDING transitions to AVAILABLE via real MinIO HeadObject
    const confirmRes = await request(apiApp)
      .post(`/api/v1/files/${fileId}/confirm`)
      .set("Authorization", `Bearer ${studentToken}`)
      .expect(200);
    assert.equal(confirmRes.body.data.fileAsset.status, "AVAILABLE");

    // Download via presigned URL
    const dlRes = await request(apiApp)
      .get(`/api/v1/files/${fileId}/presign-download`)
      .set("Authorization", `Bearer ${studentToken}`)
      .expect(200);
    const minioGet = await fetch(dlRes.body.data.downloadUrl as string);
    assert.equal(minioGet.status, 200);
    assert.equal(await minioGet.text(), "fake-avatar-png-bytes-for-minio");

    // Another student cannot upload avatar for studentUserId or download studentUserId's file
    const otherReg = await request(apiApp)
      .post("/api/v1/auth/register")
      .send({
        email: otherEmail,
        password: initialPassword,
        role: "STUDENT",
        firstName: "Other",
        lastName: "Student",
      })
      .expect(201);
    createdUserIds.push(otherReg.body.data.user.id as string);

    const otherLogin = await request(apiApp)
      .post("/api/v1/auth/login")
      .send({ email: otherEmail, password: initialPassword })
      .expect(200);
    const otherToken = otherLogin.body.data.tokens.accessToken as string;

    await request(apiApp)
      .post("/api/v1/files/presign-upload")
      .set("Authorization", `Bearer ${otherToken}`)
      .send({
        category: "PROFILE_AVATAR",
        entityType: "USER",
        entityId: studentUserId,
        originalFileName: "hijack.png",
        mimeType: "image/png",
        sizeBytes: 128,
      })
      .expect(403);

    const unauthDownload = await request(apiApp)
      .get(`/api/v1/files/${fileId}/presign-download`)
      .set("Authorization", `Bearer ${otherToken}`);
    assert.ok(unauthDownload.status === 403 || unauthDownload.status === 404);
  });

  it("6. Redis-backed rate limiting enforces limits and fails safely if Redis is unavailable", async () => {
    const prefix = `rl:test:${crypto.randomBytes(4).toString("hex")}:`;
    const miniApp = express();
    miniApp.use(createApiRateLimiter(redisAdapter, { windowMs: 10_000, max: 3, prefix }));
    miniApp.get("/ping", (_req, res) => res.json({ ok: true }));

    await request(miniApp).get("/ping").expect(200);
    await request(miniApp).get("/ping").expect(200);
    await request(miniApp).get("/ping").expect(200);
    const blocked = await request(miniApp).get("/ping").expect(429);
    assert.equal(blocked.body.code, "RATE_LIMITED");

    // Simulate Redis outage -> rate limiter fails safely to local in-memory window without 500s
    const deadRedis = new IORedisAdapter({
      host: "127.0.0.1",
      port: REDIS_PORT,
      password: REDIS_PASSWORD,
      lazyConnect: true,
    });
    await deadRedis.disconnect();

    const fallbackApp = express();
    fallbackApp.use(createApiRateLimiter(deadRedis, { windowMs: 10_000, max: 2, prefix: "rl:fallback:" }));
    fallbackApp.get("/ping", (_req, res) => res.json({ ok: true }));

    await request(fallbackApp).get("/ping").expect(200);
    await request(fallbackApp).get("/ping").expect(200);
    const fallbackBlocked = await request(fallbackApp).get("/ping").expect(429);
    assert.equal(fallbackBlocked.body.code, "RATE_LIMITED");
  });

  it("7. Infrastructure runtime lifecycle shuts down gracefully", async () => {
    const runtimeConfig = loadApiConfig({
      NODE_ENV: "test",
      DATABASE_URL: `postgresql://newtoz_user_role@127.0.0.1:${PG_PORT}/${PG_DB}?schema=public`,
      NONCE_BROKER_URL: "http://127.0.0.1:8443",
      JWT_SECRET,
      QUIZ_ATTEMPT_SIGNING_SECRET: QUIZ_SECRET,
      REDIS_ENABLED: "true",
      REDIS_HOST: "127.0.0.1",
      REDIS_PORT: String(REDIS_PORT),
      REDIS_PASSWORD,
      S3_ENABLED: "true",
      S3_ENDPOINT: `http://127.0.0.1:${MINIO_API_PORT}`,
      S3_BUCKET,
      S3_REGION: "ap-south-1",
      S3_ACCESS_KEY_ID: MINIO_USER,
      S3_SECRET_ACCESS_KEY: MINIO_PASS,
      SMTP_ENABLED: "true",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(MAILPIT_SMTP_PORT),
      SMTP_FROM: "no-reply@newtoz.local",
    });

    const runtime = createInfrastructureRuntime(runtimeConfig);
    assert.ok(runtime.redisAdapter);
    assert.ok(runtime.queueManager);
    assert.ok(runtime.storageAdapter);
    assert.ok(runtime.emailAdapter);
    assert.equal(await runtime.redisAdapter.isHealthy(), true);

    await shutdownInfrastructureRuntime(runtime);
    assert.equal(await runtime.redisAdapter.isHealthy(), false);
  });
});
