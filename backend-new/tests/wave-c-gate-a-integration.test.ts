import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { describe, it } from "node:test";
import request from "supertest";
import { FileAssetStatus } from "../generated/prisma-client";
import { loadApiConfig } from "../src/config/env";
import { QueueManager } from "../src/infrastructure/queues/queue.manager";
import { QUEUE_NAMES } from "../src/infrastructure/queues/queue.types";
import { IORedisAdapter } from "../src/infrastructure/redis/redis.adapter";
import { FilesService } from "../src/modules/files/files.service";
import { StubPrivateStorageAdapter } from "../src/modules/files/storage.adapter";
import { createApp } from "../src/server";
import { HttpAuthServiceClient } from "../src/services/auth-service/ipc.client";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";
import { createWorkerShutdownHandler } from "../src/worker";

describe("Wave C Gate A — Isolated Integration & Security Regression Tests (WCR-H03, WCR-H04, WCR-M01, WCR-M04, WCR-M05, WCR-M07, WCR-L02)", () => {
  it("INT-1 (WCR-L02 & C.6): Real loopback HTTP IPC enforces basePath and total wall-clock deadline against trickle responses", async () => {
    let seenBrokerPath = "";
    let seenAuthPath = "";
    const server = http.createServer((req, res) => {
      if (req.url === "/prefix/internal/bind-nonce") {
        seenBrokerPath = req.url;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            success: true,
            data: { nonce: "n-1", hmac: "h-1", keyId: "k-1", expiresAt: new Date(Date.now() + 60_000).toISOString() },
          })
        );
        return;
      }
      if (req.url === "/slow/internal/bind-nonce" || req.url === "/slow/internal/auth/logout") {
        seenAuthPath = req.url;
        res.writeHead(200, { "Content-Type": "application/json" });
        // Trickle 1 byte every 80ms so idle timeout would never fire, testing total wall-clock deadline (250ms)
        const iv = setInterval(() => {
          if (!res.writableEnded) {
            res.write(" ");
          }
        }, 80);
        res.on("close", () => clearInterval(iv));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };
    try {
      const okBroker = new HttpNonceBrokerClient({
        baseUrl: `http://127.0.0.1:${addr.port}/prefix`,
        timeoutMs: 1000,
      });
      const bound = await okBroker.bindNonce({ token: "tok", targetTxid: "12345" });
      assert.equal(bound.nonce, "n-1");
      assert.equal(seenBrokerPath, "/prefix/internal/bind-nonce");

      const slowBroker = new HttpNonceBrokerClient({
        baseUrl: `http://127.0.0.1:${addr.port}/slow`,
        timeoutMs: 250,
      });
      await assert.rejects(
        () => slowBroker.bindNonce({ token: "tok", targetTxid: "12345" }),
        (err: { code?: string }) => err.code === "BROKER_TIMEOUT"
      );

      const slowAuth = new HttpAuthServiceClient({
        baseUrl: `http://127.0.0.1:${addr.port}/slow`,
        sharedAuthToken: "s".repeat(32),
        timeoutMs: 250,
      });
      await assert.rejects(
        () => slowAuth.logout({ accessToken: "jwt" }),
        (err: { code?: string }) => err.code === "AUTH_SERVICE_TIMEOUT"
      );
      assert.equal(seenAuthPath, "/slow/internal/auth/logout");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("INT-2 (WCR-H03 & WCR-M08): Payment webhook endpoint is rate-limited BEFORE HMAC/AuditLog amplification and uses trusted requestId", async () => {
    const secret = "whsec_int_test_secret_0123456789abcdef01234567";
    const cfg = loadApiConfig({
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://newtoz_user_role:pw@127.0.0.1:55432/newtoz_phase22_test",
      JWT_SECRET: "j".repeat(32),
      NONCE_BROKER_URL: "http://127.0.0.1:8443",
      PAYMENT_WEBHOOK_SECRET: secret,
    });

    let hits = 0;
    const tightRateLimiter = (_req: unknown, res: { status: (code: number) => { json: (b: unknown) => void } }, next: () => void) => {
      hits += 1;
      if (hits > 2) {
        res.status(429).json({ success: false, code: "RATE_LIMIT_EXCEEDED" });
        return;
      }
      next();
    };

    const enqueued: Array<{ queue: string; jobId?: string; requestId?: string | null }> = [];
    const fakeQueueManager = {
      enqueue: async (queue: string, _name: string, payload: { requestId?: string | null }, opts?: { jobId?: string }) => {
        enqueued.push({ queue, jobId: opts?.jobId, requestId: payload.requestId });
        return { id: opts?.jobId ?? "j1" };
      },
    };

    const app = createApp({
      config: cfg,
      userPrisma: {} as never,
      brokerClient: { bindNonce: async () => { throw new Error("unused"); } },
      queueManager: fakeQueueManager as never,
      apiRateLimiter: tightRateLimiter as never,
    });

    const ts = Math.floor(Date.now() / 1000);
    const rawStr = JSON.stringify({ eventId: "evt_rl_1", eventType: "payment.captured", payload: {} });
    const sig = crypto
      .createHmac("sha256", secret)
      .update(Buffer.concat([Buffer.from(`${ts}.`, "utf8"), Buffer.from(rawStr, "utf8")]))
      .digest("hex");

    // Request 1: valid webhook passes rate limiter, preserves raw bytes, ignores spoofed x-request-id
    const r1 = await request(app)
      .post("/api/v1/webhooks/payments/stripe")
      .set("Content-Type", "application/json")
      .set("x-webhook-timestamp", String(ts))
      .set("x-webhook-signature", `sha256=${sig}`)
      .set("x-request-id", "spoofed-client-id")
      .send(rawStr);
    assert.equal(r1.status, 202);
    const webhookJob = enqueued.find((e) => e.queue === QUEUE_NAMES.PAYMENT_WEBHOOKS);
    assert.ok(webhookJob);
    assert.notEqual(webhookJob!.requestId, "spoofed-client-id", "Must use trusted server requestId, not client header");
    assert.ok(webhookJob!.requestId && webhookJob!.requestId.length > 0);

    // Request 2: invalid signature rejected with 401
    const r2 = await request(app)
      .post("/api/v1/webhooks/payments/stripe")
      .set("Content-Type", "application/json")
      .set("x-webhook-timestamp", String(ts))
      .set("x-webhook-signature", "0".repeat(64))
      .send(rawStr);
    assert.equal(r2.status, 401);

    // Request 3: rate limiter blocks BEFORE HMAC or AuditLog enqueue
    const enqueuedBefore = enqueued.length;
    const r3 = await request(app)
      .post("/api/v1/webhooks/payments/stripe")
      .set("Content-Type", "application/json")
      .set("x-webhook-timestamp", String(ts))
      .set("x-webhook-signature", "0".repeat(64))
      .send(rawStr);
    assert.equal(r3.status, 429);
    assert.equal(enqueued.length, enqueuedBefore, "Rate-limited request must NOT enqueue AuditLog or webhook jobs");
  });

  it("INT-3 (WCR-M01): FilesService.finalizeConfirmUpload never leaks internal storageKey or uploaderId", async () => {
    const storage = new StubPrivateStorageAdapter("bucket", "ap-south-1");
    const fakeRepo = {
      activatePendingAssetConditionally: async () => 1,
      findOwnedByUploader: async () => ({
        id: "f-1",
        tenantId: "t-1",
        uploaderId: "secret-uploader-uuid",
        storageKey: "tenants/t-1/LESSON_MATERIAL/secret-key.pdf",
        category: "LESSON_MATERIAL",
        entityType: "Lesson",
        entityId: "l-1",
        originalFileName: "notes.pdf",
        mimeType: "application/pdf",
        sizeBytes: BigInt(1024),
        status: FileAssetStatus.AVAILABLE,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    };
    const svc = new FilesService(fakeRepo as never, storage);
    const res = await svc.finalizeConfirmUpload({} as never, { userId: "secret-uploader-uuid", role: "TEACHER" as never, verifiedTenantId: "t-1" }, "f-1", "t-1");
    assert.equal("storageKey" in res.fileAsset, false, "storageKey must NOT be exposed in confirmUpload response");
    assert.equal("uploaderId" in res.fileAsset, false, "uploaderId must NOT be exposed in confirmUpload response");
    assert.equal(res.fileAsset.id, "f-1");
    assert.equal(res.fileAsset.status, FileAssetStatus.AVAILABLE);
  });

  it("INT-4 (WCR-M04): Worker shutdown handler is re-entrant on duplicate signals and force-closes + exits 1 on timeout", async () => {
    // Case A: Re-entrant duplicate SIGTERM awaits single stop() and exits 0 once
    let stopCalls = 0;
    const exitCodesA: number[] = [];
    const handlerA = createWorkerShutdownHandler(
      {
        stop: async () => {
          stopCalls += 1;
          await new Promise((r) => setTimeout(r, 40));
        },
        redisAdapter: { disconnect: async () => {} } as never,
        workerPrisma: { $disconnect: async () => {} } as never,
      },
      { timeoutMs: 1000, exitFn: (code) => exitCodesA.push(code), disconnectPrisma: false }
    );
    const [c1, c2] = await Promise.all([handlerA("SIGTERM"), handlerA("SIGTERM")]);
    assert.equal(stopCalls, 1, "stop() must run only once across concurrent signals");
    assert.equal(c1, 0);
    assert.equal(c2, 0);
    assert.deepEqual(exitCodesA, [0]);

    // Case B: Hung stop() exceeds deadline -> force disconnects Redis and exits 1
    let forcedRedisDisconnect = false;
    const exitCodesB: number[] = [];
    const handlerB = createWorkerShutdownHandler(
      {
        stop: () => new Promise<void>(() => {}), // never resolves
        redisAdapter: {
          disconnect: async () => {
            forcedRedisDisconnect = true;
          },
        } as never,
        workerPrisma: { $disconnect: async () => {} } as never,
      },
      { timeoutMs: 60, exitFn: (code) => exitCodesB.push(code), disconnectPrisma: false }
    );
    const codeB = await handlerB("SIGTERM");
    assert.equal(codeB, 1);
    assert.equal(forcedRedisDisconnect, true, "Must force-disconnect Redis on shutdown timeout");
    assert.deepEqual(exitCodesB, [1]);
  });

  it("INT-5 (WCR-M05, WCR-M07, WCR-H04): Live local Redis/BullMQ preserves reconnectOnError, blocks real duplicate registerWorker, and routes exhausted jobs to DLQ with sanitized payloadSummary", async () => {
    const dockerEnv: Record<string, string> = {};
    const dockerEnvPath = path.resolve(__dirname, "..", ".env.docker.local");
    if (fs.existsSync(dockerEnvPath)) {
      for (const line of fs.readFileSync(dockerEnvPath, "utf8").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const idx = trimmed.indexOf("=");
        if (idx !== -1) dockerEnv[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
      }
    }
    const prefix = `newtoz-wcr-int-${crypto.randomBytes(4).toString("hex")}`;
    const redis = new IORedisAdapter({
      host: "127.0.0.1",
      port: Number(dockerEnv.REDIS_PORT ?? "6379"),
      password: dockerEnv.REDIS_PASSWORD || undefined,
      db: 0,
      lazyConnect: true,
    });
    const bullOpts = redis.getBullMQConnectionOptions() as { retryStrategy?: unknown; reconnectOnError?: (err: Error) => boolean };
    assert.equal(typeof bullOpts.retryStrategy, "function", "WCR-M05: retryStrategy must be preserved");
    assert.equal(typeof bullOpts.reconnectOnError, "function", "WCR-M05: reconnectOnError must be preserved");
    assert.equal(bullOpts.reconnectOnError!(new Error("READONLY You can't write against a read only replica")), true);

    const qm = new QueueManager({ connection: redis.getBullMQConnectionOptions(), prefix });
    try {
      await redis.connect();
      const pong = await redis.ping();
      assert.equal(pong, "PONG");

      // Real duplicate registerWorker() call (NO private Set mutation!)
      const w = qm.registerWorker(QUEUE_NAMES.NOTIFICATIONS, async () => {
        throw new Error("Simulated failure for user@example.com with token=secret123");
      });
      await w.waitUntilReady();
      assert.throws(
        () => qm.registerWorker(QUEUE_NAMES.NOTIFICATIONS, async () => ({})),
        /Duplicate BullMQ worker registration prevented/i
      );

      // Enqueue a 1-attempt job that exhausts immediately -> verify DLQ receives sanitized payloadSummary
      await qm.enqueue(
        QUEUE_NAMES.NOTIFICATIONS,
        "test-dlq-job",
        {
          tenantId: "t-1",
          recipientId: "u-1",
          type: "SYSTEM_ALERT" as never,
          title: "Test",
          message: "Body",
          idempotencyKey: "dlq-test-1",
        },
        { attempts: 1 }
      );

      const dlq = qm.getQueue(QUEUE_NAMES.DEAD_LETTER);
      let dlqJobs = await dlq.getWaiting(0, 10);
      for (let i = 0; i < 30 && dlqJobs.length === 0; i++) {
        await new Promise((r) => setTimeout(r, 100));
        dlqJobs = await dlq.getWaiting(0, 10);
      }
      assert.ok(dlqJobs.length >= 1, "Exhausted job must be routed to DEAD_LETTER queue");
      const dlqData = dlqJobs[0]!.data;
      assert.equal(dlqData.originalQueue, QUEUE_NAMES.NOTIFICATIONS);
      assert.ok(dlqData.failedReason.includes("[REDACTED_EMAIL]"), "DLQ failedReason must redact emails");
      assert.ok(dlqData.failedReason.includes("token=[REDACTED]"), "DLQ failedReason must redact tokens");
      assert.equal(dlqData.payloadSummary?.tenantId, "t-1", "WCR-M07: DLQ must retain sanitized payloadSummary");

      // Clean up test keys in Redis
      await dlq.obliterate({ force: true }).catch(() => {});
      await qm.getQueue(QUEUE_NAMES.NOTIFICATIONS).obliterate({ force: true }).catch(() => {});
    } finally {
      await qm.close();
      await redis.disconnect();
    }
  });
});
