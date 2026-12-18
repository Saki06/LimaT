import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import express from "express";
import request from "supertest";
import {
  AuditAction,
  FileAssetCategory,
  FileAssetEntityType,
  FileAssetStatus,
  PaymentProvider,
  Role,
} from "../generated/prisma-client";
import { loadAuthServiceConfig } from "../src/config/auth-service-env";
import { loadApiConfig } from "../src/config/env";
import { loadWorkerConfig } from "../src/config/worker-env";
import {
  normalizeDatabaseUrlWithPoolDefaults,
  validateDatabasePoolParams,
} from "../src/database/pool-config";
import { disconnectPrismaClients } from "../src/database/prisma";
import {
  AUDIT_SUB_ACTIONS,
  AuditLogEntry,
  AuditLogWriter,
  DirectWorkerAuditLogWriter,
} from "../src/infrastructure/audit/audit-log.service";
import { OrphanPendingFileCleanupProcessor } from "../src/infrastructure/queues/orphan-file-cleanup.worker";
import { QueueManager } from "../src/infrastructure/queues/queue.manager";
import { QUEUE_NAMES } from "../src/infrastructure/queues/queue.types";
import { errorHandlerMiddleware } from "../src/middleware/error-handler";
import { AuthController } from "../src/modules/auth/auth.controller";
import { createPaymentWebhookRouter } from "../src/modules/commerce/payment-webhook.routes";
import {
  PaymentWebhookIngestionService,
  PaymentWebhookWorkerProcessor,
  verifyWebhookHmacSignature,
} from "../src/modules/commerce/payment-webhook.service";
import { EnrollmentsController } from "../src/modules/enrollments/enrollments.controller";
import { FilesController } from "../src/modules/files/files.controller";
import { FilesService } from "../src/modules/files/files.service";
import { StubPrivateStorageAdapter } from "../src/modules/files/storage.adapter";
import { TeachersController } from "../src/modules/teachers/teachers.controller";
import { TenantController } from "../src/modules/tenant/tenant.controller";
import { UsersController } from "../src/modules/users/users.controller";
import { loadBrokerConfig } from "../src/services/nonce-broker/config";
import { HttpNonceBrokerClient } from "../src/services/nonce-broker/ipc.client";

const WEBHOOK_SECRET = "wave-c3-webhook-hmac-secret-minimum-32-chars-ok";

describe("Wave C Gate A — Operational Readiness & Reliability Tests (C.1-C.7)", () => {
  it("C.4 — Prisma connection pool validation enforces bounds, worker concurrency, pgbouncer, role allowlists & graceful disconnect", async () => {
    // Valid explicit params
    const ok = validateDatabasePoolParams(
      "postgresql://newtoz_user_role:pw@db.internal:5432/newtoz?connection_limit=20&pool_timeout=15&connect_timeout=5&pgbouncer=true",
      { processName: "api-user", allowedRole: "newtoz_user_role", defaultConnectionLimit: 20, maxConnectionLimit: 50 }
    );
    assert.equal(ok.connectionLimit, 20);
    assert.equal(ok.poolTimeoutSeconds, 15);
    assert.equal(ok.connectTimeoutSeconds, 5);
    assert.equal(ok.pgbouncer, true);
    assert.equal(ok.explicitlyConfigured, true);

    // Missing explicit params fails when requireExplicitParams=true
    assert.throws(
      () =>
        validateDatabasePoolParams("postgresql://newtoz_user_role:pw@db:5432/newtoz", {
          processName: "api-user",
          allowedRole: "newtoz_user_role",
          defaultConnectionLimit: 20,
          requireExplicitParams: true,
        }),
      /connection_limit, pool_timeout, and connect_timeout are required/
    );

    // Out-of-range connection_limit & invalid pgbouncer
    assert.throws(
      () =>
        validateDatabasePoolParams("postgresql://newtoz_user_role:pw@db:5432/newtoz?connection_limit=500", {
          processName: "api-user",
          allowedRole: "newtoz_user_role",
          defaultConnectionLimit: 20,
          maxConnectionLimit: 50,
        }),
      /connection_limit/
    );
    assert.throws(
      () =>
        validateDatabasePoolParams("postgresql://newtoz_user_role:pw@db:5432/newtoz?pgbouncer=yes", {
          processName: "api-user",
          allowedRole: "newtoz_user_role",
          defaultConnectionLimit: 20,
        }),
      /pgbouncer/
    );

    // Worker concurrency mismatch rejected
    assert.throws(
      () =>
        loadWorkerConfig({
          NODE_ENV: "development",
          WORKER_DATABASE_URL: "postgresql://newtoz_worker_role:pw@127.0.0.1:55432/newtoz?connection_limit=2",
          REDIS_URL: "redis://127.0.0.1:6379/0",
          WORKER_CONCURRENCY: "8",
        }),
      /connection_limit.*between 8 and 50/
    );

    // Role allowlists across all 4 processes
    assert.throws(
      () =>
        loadAuthServiceConfig({
          NODE_ENV: "development",
          AUTH_DATABASE_URL: "postgresql://newtoz_auth_role:pw@127.0.0.1:55432/newtoz?pool_timeout=999",
          JWT_SECRET: "a".repeat(32),
        }),
      /pool_timeout/
    );
    assert.throws(
      () =>
        loadBrokerConfig({
          NODE_ENV: "development",
          BROKER_DATABASE_URL: "postgresql://newtoz_broker_role:pw@127.0.0.1:55432/newtoz?connect_timeout=0",
          JWT_SECRET: "a".repeat(32),
          CONTEXT_HMAC_KEY_ID: "wave_c4_key_v1",
          CONTEXT_HMAC_SECRET: "b".repeat(32),
        }),
      /connect_timeout/
    );

    // Safe defaults normalized when omitted
    const normalized = normalizeDatabaseUrlWithPoolDefaults("postgresql://newtoz_user_role:pw@db:5432/newtoz", {
      processName: "api-user",
      allowedRole: "newtoz_user_role",
      defaultConnectionLimit: 20,
    });
    assert.ok(normalized.includes("connection_limit=20"));
    assert.ok(normalized.includes("pool_timeout=10"));
    assert.ok(normalized.includes("connect_timeout=5"));

    // Graceful disconnection helper swallows individual disconnect errors cleanly
    let disconnected = 0;
    await disconnectPrismaClients([
      { $disconnect: async () => { disconnected += 1; } } as never,
      { $disconnect: async () => { throw new Error("already closed"); } } as never,
      null,
    ]);
    assert.equal(disconnected, 1);
  });

  it("C.1 — S3 confirmUpload executes headObject strictly OUTSIDE DB transactions, enforces 5s timeout, and handles concurrency", async () => {
    let inTx = false;
    let headCalledInsideTx = false;
    let currentStatus: FileAssetStatus = FileAssetStatus.PENDING;
    const storageKey = "tenants/t-1/lesson_material/test.pdf";

    const fakeRepo = {
      findOwnedByUploader: async () => ({
        id: "f-1",
        tenantId: "t-1",
        uploaderId: "u-1",
        category: FileAssetCategory.LESSON_MATERIAL,
        entityType: FileAssetEntityType.LESSON,
        entityId: "c-1",
        storageKey,
        originalFileName: "test.pdf",
        mimeType: "application/pdf",
        sizeBytes: BigInt(1024),
        status: currentStatus,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      findOwnedLesson: async () => ({ id: "c-1", tenantId: "t-1" }),
      activatePendingAssetConditionally: async () => {
        if (currentStatus === FileAssetStatus.PENDING) {
          currentStatus = FileAssetStatus.AVAILABLE;
          return 1;
        }
        return 0;
      },
    };

    const storage = new StubPrivateStorageAdapter("test-bucket", "ap-south-1");
    storage.putObjectForTest(storageKey, { sizeBytes: 1024, mimeType: "application/pdf" });
    const origHead = storage.headObject.bind(storage);
    storage.headObject = async (params) => {
      if (inTx) headCalledInsideTx = true;
      assert.ok(params.signal, "AbortSignal timeout must be passed to headObject");
      return origHead(params);
    };

    const service = new FilesService(fakeRepo as never, storage);
    const runTx = async <T,>(fn: (tx: never) => Promise<T>): Promise<T> => {
      inTx = true;
      try {
        return await fn({} as never);
      } finally {
        inTx = false;
      }
    };

    const actor = { userId: "u-1", role: Role.TEACHER, verifiedTenantId: "t-1" };

    // 1. Concurrent confirmations: both succeed cleanly, exactly one transitions, zero headObject inside tx
    const [r1, r2] = await Promise.all([
      service.confirmUploadWithRunner(runTx, actor, "f-1"),
      service.confirmUploadWithRunner(runTx, actor, "f-1"),
    ]);
    assert.equal(headCalledInsideTx, false, "headObject MUST NEVER run inside an open DB transaction");
    assert.equal([r1.alreadyConfirmed, r2.alreadyConfirmed].filter((v) => !v).length, 1);
    assert.equal([r1.alreadyConfirmed, r2.alreadyConfirmed].filter(Boolean).length, 1);

    // 2. Duplicate sequential confirm returns alreadyConfirmed=true without calling S3
    const r3 = await service.confirmUploadWithRunner(runTx, actor, "f-1");
    assert.equal(r3.alreadyConfirmed, true);

    // 3. S3 timeout mapped cleanly to 503 STORAGE_TIMEOUT
    currentStatus = FileAssetStatus.PENDING;
    storage.headObject = async () => {
      const err = new Error("timed out");
      err.name = "TimeoutError";
      throw err;
    };
    await assert.rejects(
      () => service.confirmUploadWithRunner(runTx, actor, "f-1"),
      (err: unknown) => (err as { statusCode?: number; code?: string }).statusCode === 503 && (err as { code?: string }).code === "STORAGE_TIMEOUT"
    );
    assert.equal(currentStatus, FileAssetStatus.PENDING, "Failed S3 check must leave asset PENDING");

    // 4. Missing S3 object returns 400 FILE_OBJECT_NOT_FOUND
    storage.headObject = async () => ({ exists: false });
    await assert.rejects(
      () => service.confirmUploadWithRunner(runTx, actor, "f-1"),
      (err: unknown) => (err as { statusCode?: number; code?: string }).code === "FILE_OBJECT_NOT_FOUND"
    );
  });

  it("C.6 — HttpNonceBrokerClient validates basePath, protocol, mTLS certs, and timeout; broker defaults host to 127.0.0.1", () => {
    assert.throws(() => new HttpNonceBrokerClient({ baseUrl: "not-a-url" }), /C\.6/);
    assert.throws(() => new HttpNonceBrokerClient({ baseUrl: "ftp://broker:8443" }), /http:\/\/ or https:\/\//);
    assert.throws(() => new HttpNonceBrokerClient({ baseUrl: "https://broker:8443/v1/../admin" }), /Invalid Nonce Broker basePath/);
    assert.throws(() => new HttpNonceBrokerClient({ baseUrl: "https://broker:8443?foo=bar" }), /query or hash/);
    assert.throws(() => new HttpNonceBrokerClient({ baseUrl: "http://broker:8443", requireHttps: true }), /requireHttps/);
    assert.throws(
      () => new HttpNonceBrokerClient({ baseUrl: "https://broker:8443", caCertPath: "/tmp/ca.pem" }),
      /provided together/
    );
    assert.throws(() => new HttpNonceBrokerClient({ baseUrl: "https://broker:8443", timeoutMs: 50 }), /timeoutMs/);

    // Valid client accepted
    assert.doesNotThrow(
      () => new HttpNonceBrokerClient({ baseUrl: "https://broker.internal:8443/v1", sharedAuthToken: "t".repeat(32) })
    );

    // Nonce broker host config optional (defaults to 127.0.0.1 in startNonceBrokerServer)
    const cfg = loadBrokerConfig({
      NODE_ENV: "development",
      BROKER_DATABASE_URL: "postgresql://newtoz_broker_role:pw@127.0.0.1:55432/newtoz",
      JWT_SECRET: "a".repeat(32),
      CONTEXT_HMAC_KEY_ID: "wave_c6_key_v1",
      CONTEXT_HMAC_SECRET: "b".repeat(32),
    });
    assert.equal(cfg.NONCE_BROKER_HOST, undefined);
  });

  it("C.7 — Production Redis TLS enforced on api-user & worker, and QueueManager prevents duplicate worker registration", () => {
    // api-user prod rejects non-TLS redis://
    assert.throws(
      () =>
        loadApiConfig({
          NODE_ENV: "production",
          DATABASE_URL: "postgresql://newtoz_user_role:pw@db.internal:5432/newtoz",
          REDIS_ENABLED: "true",
          REDIS_URL: "redis://redis.internal:6379/0",
          JWT_SECRET: "a".repeat(32),
          QUIZ_ATTEMPT_SIGNING_SECRET: "b".repeat(32),
          AUTH_SERVICE_URL: "https://auth.internal:4002",
          AUTH_SERVICE_SHARED_AUTH_TOKEN: "c".repeat(32),
          NONCE_BROKER_URL: "https://broker.internal:8443",
          NONCE_BROKER_SHARED_AUTH_TOKEN: "d".repeat(32),
        }),
      /SECURITY VIOLATION \(C\.7\)/
    );

    // worker prod rejects non-TLS redis://
    assert.throws(
      () =>
        loadWorkerConfig({
          NODE_ENV: "production",
          WORKER_DATABASE_URL: "postgresql://newtoz_worker_role:pw@db.internal:5432/newtoz",
          REDIS_URL: "redis://redis.internal:6379/0",
          OUTBOX_ENCRYPTION_KEY_HEX: "a".repeat(64),
          SMTP_HOST: "smtp.example.com",
          SMTP_FROM: "no-reply@example.com",
          APP_BASE_URL: "https://app.example.com",
        }),
      /SECURITY VIOLATION \(C\.7\)/
    );

    // QueueManager blocks duplicate worker registration on same queue
    const qm = new QueueManager({ connection: { host: "127.0.0.1", port: 6379 } });
    // Prevent real TCP connection attempts by marking closed only after testing duplicate guard via stubbed map
    const registered = (qm as unknown as { registeredWorkerQueues: Set<string> }).registeredWorkerQueues;
    registered.add(QUEUE_NAMES.AUDIT_LOGS);
    assert.throws(
      () => qm.registerWorker(QUEUE_NAMES.AUDIT_LOGS, async () => ({ persisted: true })),
      /Duplicate BullMQ worker registration prevented/
    );
  });

  it("C.5 — AuditLogWriter Option 1 (CONFIG_UPDATE + metadataJson.subAction + reason) wired across Tenant, Teachers, Enrollments, Users, Files & Auth", async () => {
    const events: AuditLogEntry[] = [];
    const spyWriter: AuditLogWriter = {
      async record(entry) {
        events.push(entry);
      },
    };
    const makeRes = () => ({ locals: { requestId: "req-c5" }, status() { return this; }, json() { return this; } });
    const baseReq = {
      auth: { userId: "u-1", role: Role.TEACHER, rawToken: "tok" },
      verifiedTenantId: "t-1",
      ip: "127.0.0.1",
      header: (h: string) => (h.toLowerCase() === "x-request-id" ? "req-c5" : undefined),
      body: { name: "Updated" },
      params: { id: "e-1", fileId: "f-1" },
      runVerifiedTx: async (fn: (tx: never) => Promise<unknown>) => fn({} as never),
    };

    // Tenant
    const tenantCtrl = new TenantController({ updateVerifiedTenantProfile: async () => ({ id: "t-1", name: "Updated" }) } as never, spyWriter);
    await tenantCtrl.updateMe(baseReq as never, makeRes() as never, (e) => { throw e; });

    // Teachers
    const teacherCtrl = new TeachersController({ updateMyTeacherProfile: async () => ({ id: "tp-1" }) } as never, spyWriter);
    await teacherCtrl.updateMe(baseReq as never, makeRes() as never, (e) => { throw e; });

    // Enrollments
    const enrollCtrl = new EnrollmentsController({ enrollStudent: async () => ({ id: "en-1", studentId: "s-1", courseId: "c-1", status: "ACTIVE" }) } as never, spyWriter);
    await enrollCtrl.create(baseReq as never, makeRes() as never, (e) => { throw e; });

    // Users
    const userCtrl = new UsersController({ updateMyProfile: async () => ({ id: "u-1" }) } as never, spyWriter);
    await userCtrl.updateMe(baseReq as never, makeRes() as never, (e) => { throw e; });

    // Files
    const filesCtrl = new FilesController({
      confirmUploadWithRunner: async () => ({
        alreadyConfirmed: false,
        fileAsset: { id: "f-1", tenantId: "t-1", category: "LESSON_MATERIAL", status: "AVAILABLE" },
      }),
    } as never, spyWriter);
    await filesCtrl.confirmUpload(baseReq as never, makeRes() as never, (e) => { throw e; });

    // Auth
    const authCtrl = new AuthController({ logout: async () => {} } as never, spyWriter);
    await authCtrl.logout(baseReq as never, makeRes() as never, (e) => { throw e; });

    assert.equal(events.length, 6);
    assert.ok(events.every((e) => e.action === AuditAction.CONFIG_UPDATE));
    assert.ok(events.every((e) => typeof e.reason === "string" && e.reason.length > 0));
    assert.deepEqual(
      events.map((e) => e.metadataJson?.subAction),
      [
        AUDIT_SUB_ACTIONS.TENANT_SETTINGS_UPDATED,
        AUDIT_SUB_ACTIONS.TEACHER_PROFILE_UPDATED,
        AUDIT_SUB_ACTIONS.ENROLLMENT_CREATED,
        AUDIT_SUB_ACTIONS.USER_PROFILE_UPDATED,
        AUDIT_SUB_ACTIONS.FILE_UPLOAD_CONFIRMED,
        AUDIT_SUB_ACTIONS.AUTH_LOGOUT,
      ]
    );

    // DirectWorkerAuditLogWriter persists `reason` column without RETURNING
    let sqlText = "";
    const writer = new DirectWorkerAuditLogWriter({
      $executeRaw: async (strings: TemplateStringsArray) => {
        sqlText = strings.join("?");
        return 1;
      },
    } as never);
    await writer.record({
      idempotencyKey: "c5-reason-1",
      action: AuditAction.CONFIG_UPDATE,
      entityType: "Tenant",
      reason: "Settings changed",
      metadataJson: { subAction: AUDIT_SUB_ACTIONS.TENANT_SETTINGS_UPDATED },
    });
    assert.ok(sqlText.includes("reason"));
    assert.equal(sqlText.includes("RETURNING"), false);
  });

  it("C.2 — Orphan PENDING file cleanup enforces cutoff, tenantId, cursor pagination (WCR-M12), 60s cooldown (WCR-L07), and skips referenced", async () => {
    const now = new Date("2026-12-14T12:00:00.000Z");
    const expiredAt = new Date(now.getTime() - 90 * 60 * 1000);
    const freshAt = new Date(now.getTime() - 10 * 60 * 1000);
    const assets: Array<{
      id: string;
      tenantId: string;
      storageKey: string;
      status: FileAssetStatus;
      deletedAt: Date | null;
      updatedAt: Date;
    }> = [
      { id: "a-01-referenced", tenantId: "t-1", storageKey: "tenants/t-1/ref.pdf", status: FileAssetStatus.PENDING, deletedAt: null, updatedAt: expiredAt },
      { id: "a-02-tenant-ref", tenantId: "t-1", storageKey: "tenants/t-1/tref.pdf", status: FileAssetStatus.PENDING, deletedAt: null, updatedAt: expiredAt },
      { id: "a-03-expired", tenantId: "t-1", storageKey: "tenants/t-1/orphan.pdf", status: FileAssetStatus.PENDING, deletedAt: null, updatedAt: expiredAt },
      { id: "a-04-s3fail", tenantId: "t-1", storageKey: "tenants/t-1/fail.pdf", status: FileAssetStatus.PENDING, deletedAt: null, updatedAt: expiredAt },
      { id: "a-05-fresh", tenantId: "t-1", storageKey: "tenants/t-1/fresh.pdf", status: FileAssetStatus.PENDING, deletedAt: null, updatedAt: freshAt },
      { id: "a-06-available", tenantId: "t-1", storageKey: "tenants/t-1/avail.pdf", status: FileAssetStatus.AVAILABLE, deletedAt: null, updatedAt: expiredAt },
      { id: "a-07-other-tenant", tenantId: "t-2", storageKey: "tenants/t-2/other.pdf", status: FileAssetStatus.PENDING, deletedAt: null, updatedAt: expiredAt },
    ];

    const storage = new StubPrivateStorageAdapter("test-bucket", "ap-south-1");
    storage.putObjectForTest("tenants/t-1/orphan.pdf", { sizeBytes: 100, mimeType: "application/pdf" });
    storage.putObjectForTest("tenants/t-1/fail.pdf", { sizeBytes: 100, mimeType: "application/pdf" });
    let failOnce = true;
    const origDel = storage.deleteObject.bind(storage);
    storage.deleteObject = async (params) => {
      if (params.storageKey === "tenants/t-1/fail.pdf" && failOnce) {
        failOnce = false;
        throw new Error("Transient S3 503");
      }
      return origDel(params);
    };

    const fakePrisma = {
      fileAsset: {
        findMany: async (args: {
          where: {
            status: FileAssetStatus;
            deletedAt?: null;
            tenantId?: string;
            updatedAt?: { lt?: Date; lte?: Date };
            id?: { gt?: string };
          };
          take?: number;
        }) => {
          const filtered = assets
            .filter((a) => {
              if (a.status !== args.where.status) return false;
              if (args.where.deletedAt === null && a.deletedAt !== null) return false;
              if (args.where.tenantId && a.tenantId !== args.where.tenantId) return false;
              if (args.where.updatedAt?.lt && !(a.updatedAt < args.where.updatedAt.lt)) return false;
              if (args.where.updatedAt?.lte && !(a.updatedAt <= args.where.updatedAt.lte)) return false;
              if (args.where.id?.gt && !(a.id > args.where.id.gt)) return false;
              return true;
            })
            .sort((a, b) => a.id.localeCompare(b.id));
          return args.take ? filtered.slice(0, args.take) : filtered;
        },
        updateMany: async (args: {
          where: { id: string; tenantId: string; status: FileAssetStatus; deletedAt?: null; updatedAt?: { lt?: Date } };
          data: { status?: FileAssetStatus; deletedAt?: Date; updatedAt?: Date };
        }) => {
          const found = assets.find((a) => {
            if (a.id !== args.where.id || a.tenantId !== args.where.tenantId || a.status !== args.where.status) return false;
            if (args.where.deletedAt === null && a.deletedAt !== null) return false;
            if (args.where.updatedAt?.lt && !(a.updatedAt < args.where.updatedAt.lt)) return false;
            return true;
          });
          if (!found) return { count: 0 };
          if (args.data.status !== undefined) found.status = args.data.status;
          if (args.data.deletedAt !== undefined) found.deletedAt = args.data.deletedAt;
          if (args.data.updatedAt !== undefined) found.updatedAt = args.data.updatedAt;
          return { count: 1 };
        },
      },
      packageSubscription: {
        findFirst: async (args: { where: { slipFileAssetId: string } }) =>
          args.where.slipFileAssetId === "a-01-referenced" ? { id: "sub-ref" } : null,
      },
      tenantSubscription: {
        findFirst: async (args: { where: { slipFileAssetId: string } }) =>
          args.where.slipFileAssetId === "a-02-tenant-ref" ? { id: "tsub-ref" } : null,
      },
    };

    const processor = new OrphanPendingFileCleanupProcessor(fakePrisma as never, storage);
    // Use batchSize=2 to prove cursor pagination advances past the 2 referenced rows (WCR-M12)
    const m1 = await processor.runCleanupBatch({ now, batchSize: 2, tenantId: "t-1" });
    assert.equal(m1.skippedReferenced, 2);
    assert.equal(m1.deleted, 1);
    assert.equal(m1.s3Failed, 1);
    assert.equal(assets.find((a) => a.id === "a-03-expired")!.status, FileAssetStatus.DELETED);
    assert.equal(assets.find((a) => a.id === "a-04-s3fail")!.status, FileAssetStatus.DELETE_PENDING);
    assert.equal(assets.find((a) => a.id === "a-05-fresh")!.status, FileAssetStatus.PENDING, "Fresh PENDING must not be touched");
    assert.equal(assets.find((a) => a.id === "a-06-available")!.status, FileAssetStatus.AVAILABLE, "AVAILABLE must not be touched");
    assert.equal(assets.find((a) => a.id === "a-07-other-tenant")!.status, FileAssetStatus.PENDING, "Other tenant must not be touched");

    // WCR-L07: Immediate retry within 60s cooldown must skip a-04-s3fail
    const mCooldown = await processor.runCleanupBatch({ now: new Date(now.getTime() + 10_000), tenantId: "t-1" });
    assert.equal(mCooldown.scannedDeletePending, 0);
    assert.equal(assets.find((a) => a.id === "a-04-s3fail")!.status, FileAssetStatus.DELETE_PENDING);

    // After 60s cooldown, retry pass resumes DELETE_PENDING and finalizes cleanly
    const m2 = await processor.runCleanupBatch({ now: new Date(now.getTime() + 65_000), tenantId: "t-1" });
    assert.equal(m2.scannedDeletePending, 1);
    assert.equal(m2.deleted, 1);
    assert.equal(assets.find((a) => a.id === "a-04-s3fail")!.status, FileAssetStatus.DELETED);
  });

  it("C.3 — Payment webhook verifies HMAC-SHA256 on raw bytes, enforces ±300s timestamp, and deduplicates replays", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const rawStr = JSON.stringify({
      eventId: "evt_2026_0001",
      eventType: "payment.captured",
      payload: { orderRef: "ORD-1" },
    });
    const rawBuf = Buffer.from(rawStr, "utf8");
    const validSig = crypto
      .createHmac("sha256", WEBHOOK_SECRET)
      .update(Buffer.concat([Buffer.from(`${nowSec}.`, "utf8"), rawBuf]))
      .digest("hex");

    // 1. Direct verifier checks
    assert.doesNotThrow(() =>
      verifyWebhookHmacSignature({
        rawBody: rawBuf,
        signatureHeader: `sha256=${validSig}`,
        timestampHeader: String(nowSec),
        secret: WEBHOOK_SECRET,
      })
    );
    assert.throws(
      () =>
        verifyWebhookHmacSignature({
          rawBody: rawBuf,
          signatureHeader: `sha256=${"0".repeat(64)}`,
          timestampHeader: String(nowSec),
          secret: WEBHOOK_SECRET,
        }),
      (err: unknown) => (err as { code?: string }).code === "WEBHOOK_SIGNATURE_INVALID"
    );
    assert.throws(
      () =>
        verifyWebhookHmacSignature({
          rawBody: rawBuf,
          signatureHeader: `sha256=${validSig}`,
          timestampHeader: String(nowSec - 600),
          secret: WEBHOOK_SECRET,
        }),
      (err: unknown) => (err as { code?: string }).code === "WEBHOOK_TIMESTAMP_EXPIRED"
    );
    assert.throws(
      () =>
        verifyWebhookHmacSignature({
          rawBody: rawBuf,
          signatureHeader: `sha256=${validSig}`,
          timestampHeader: String(nowSec + 600),
          secret: WEBHOOK_SECRET,
        }),
      (err: unknown) => (err as { code?: string }).code === "WEBHOOK_TIMESTAMP_EXPIRED"
    );

    // 2. Express middleware ordering (express.raw() before express.json())
    const enqueued: unknown[] = [];
    const app = express();
    const ingestion = new PaymentWebhookIngestionService({
      webhookSecret: WEBHOOK_SECRET,
      queueManager: {
        enqueue: async (_q: string, _name: string, payload: unknown) => {
          enqueued.push(payload);
        },
      } as never,
    });
    app.use("/api/v1/webhooks/payments", createPaymentWebhookRouter(ingestion));
    app.use(express.json());
    app.use(errorHandlerMiddleware);

    const resOk = await request(app)
      .post("/api/v1/webhooks/payments/stripe")
      .set("Content-Type", "application/json")
      .set("x-webhook-timestamp", String(nowSec))
      .set("x-webhook-signature", `sha256=${validSig}`)
      .send(rawStr);
    assert.equal(resOk.status, 202);
    assert.equal(enqueued.length, 1);

    const resBadSig = await request(app)
      .post("/api/v1/webhooks/payments/stripe")
      .set("Content-Type", "application/json")
      .set("x-webhook-timestamp", String(nowSec))
      .set("x-webhook-signature", `sha256=${"f".repeat(64)}`)
      .send(rawStr);
    assert.equal(resBadSig.status, 401);

    // 3. Worker idempotent persistence deduplicates replay via P2002
    const seen = new Set<string>();
    const workerProcessor = new PaymentWebhookWorkerProcessor({
      paymentWebhookEvent: {
        create: async (args: { data: { provider: PaymentProvider; providerEventId: string } }) => {
          const k = `${args.data.provider}:${args.data.providerEventId}`;
          if (seen.has(k)) {
            const err = new Error("dup") as Error & { code: string };
            err.code = "P2002";
            throw err;
          }
          seen.add(k);
          return { id: "whe-1" };
        },
        update: async () => ({ id: "whe-1" }),
      },
    } as never);

    const first = await workerProcessor.processEvent({
      provider: PaymentProvider.STRIPE,
      providerEventId: "evt_2026_0001",
      eventType: "payment.captured",
      occurredAt: new Date().toISOString(),
      payloadJson: { orderRef: "ORD-1" },
      requestId: "req-1",
    });
    assert.deepEqual(first, { persisted: true, duplicate: false });

    const replay = await workerProcessor.processEvent({
      provider: PaymentProvider.STRIPE,
      providerEventId: "evt_2026_0001",
      eventType: "payment.captured",
      occurredAt: new Date().toISOString(),
      payloadJson: { orderRef: "ORD-1" },
      requestId: "req-2",
    });
    assert.deepEqual(replay, { persisted: false, duplicate: true });
  });

  it("Gate A Remediation Regression — WCR-H01/L06 pool normalization, WCR-H02 REDIS_HOST TLS, WCR-M02/L01 IPC, WCR-M08/M09 audit, WCR-M11/I02 webhooks", async () => {
    // WCR-H01: Config loaders actually populate normalized pool defaults on returned URLs
    const normWorker = loadWorkerConfig({
      NODE_ENV: "development",
      WORKER_DATABASE_URL: "postgresql://newtoz_worker_role:pw@127.0.0.1:55432/db",
      REDIS_URL: "redis://127.0.0.1:6379",
    });
    const normWorkerUrl = new URL(normWorker.WORKER_DATABASE_URL);
    assert.equal(normWorkerUrl.searchParams.get("connection_limit"), "20");
    assert.equal(normWorkerUrl.searchParams.get("pool_timeout"), "10");
    assert.equal(normWorkerUrl.searchParams.get("connect_timeout"), "5");

    // WCR-L06: Duplicate query parameters rejected
    assert.throws(
      () =>
        validateDatabasePoolParams(
          "postgresql://newtoz_user_role:pw@127.0.0.1:55432/db?connection_limit=10&connection_limit=999",
          { processName: "api-user", allowedRole: "newtoz_user_role", defaultConnectionLimit: 20, maxConnectionLimit: 50 }
        ),
      /duplicate 'connection_limit'/i
    );

    // WCR-H02: REDIS_HOST + REDIS_URL=rediss:// without REDIS_TLS=true MUST fail in production
    assert.throws(
      () =>
        loadApiConfig({
          NODE_ENV: "production",
          DATABASE_URL: "postgresql://newtoz_user_role:pw@127.0.0.1:55432/db",
          JWT_SECRET: "a".repeat(32),
          QUIZ_ATTEMPT_SIGNING_SECRET: "b".repeat(32),
          AUTH_SERVICE_URL: "https://auth.internal:4002",
          AUTH_SERVICE_SHARED_AUTH_TOKEN: "c".repeat(32),
          NONCE_BROKER_URL: "https://broker.internal:8443",
          NONCE_BROKER_SHARED_AUTH_TOKEN: "d".repeat(32),
          CORS_ALLOWED_ORIGINS: "https://app.newtoz.lk",
          REDIS_ENABLED: "true",
          REDIS_HOST: "redis.prod.internal",
          REDIS_URL: "rediss://unused:6379",
        }),
      /Production Redis requires TLS/i
    );
    assert.throws(
      () =>
        loadWorkerConfig({
          NODE_ENV: "production",
          WORKER_DATABASE_URL: "postgresql://newtoz_worker_role:pw@127.0.0.1:55432/db",
          OUTBOX_ENCRYPTION_KEY_HEX: "e".repeat(64),
          SMTP_ENABLED: "false",
          APP_BASE_URL: "https://app.newtoz.lk",
          REDIS_HOST: "redis.prod.internal",
          REDIS_URL: "rediss://unused:6379",
        }),
      /Production Worker Redis requires TLS/i
    );

    // WCR-M02 & WCR-L01: Percent-encoded traversal & HttpAuthServiceClient parity
    const { HttpAuthServiceClient } = await import("../src/services/auth-service/ipc.client");
    assert.throws(
      () => new HttpNonceBrokerClient({ baseUrl: "https://broker.internal/%2e%2e/admin" }),
      /Invalid Nonce Broker basePath/i
    );
    assert.throws(
      () =>
        new HttpAuthServiceClient({
          baseUrl: "https://auth.internal/%2e%2e/admin",
          sharedAuthToken: "a".repeat(32),
        }),
      /Invalid AUTH_SERVICE_URL basePath/i
    );
    assert.throws(
      () =>
        new HttpAuthServiceClient({
          baseUrl: "http://auth.internal:4002",
          sharedAuthToken: "a".repeat(32),
          requireHttps: true,
        }),
      /must use https:\/\//i
    );
    assert.throws(
      () =>
        new HttpAuthServiceClient({
          baseUrl: "https://auth.internal:4002",
          sharedAuthToken: "a".repeat(32),
          timeoutMs: 0,
        }),
      /Invalid auth-service timeoutMs/i
    );

    // WCR-M11: buildHashedIdempotentJobId prevents punctuation collisions
    const { buildHashedIdempotentJobId } = await import("../src/infrastructure/queues/queue.types");
    assert.notEqual(
      buildHashedIdempotentJobId("pwh", "STRIPE", "evt:100"),
      buildHashedIdempotentJobId("pwh", "STRIPE", "evt.100")
    );

    // WCR-M08 & WCR-M09: Trusted requestId & safe post-commit audit helper
    const { getTrustedRequestId, recordPostCommitAuditSafely } = await import("../src/infrastructure/audit/audit-log.service");
    assert.equal(getTrustedRequestId({ locals: { requestId: "srv-req-123" } }), "srv-req-123");
    assert.equal(getTrustedRequestId({ locals: {} }), null);
    const okAfterRedisErr = await recordPostCommitAuditSafely(
      {
        record: async () => {
          throw new Error("Redis ECONNREFUSED");
        },
      },
      { action: AuditAction.CONFIG_UPDATE, entityType: "User", entityId: "u-1" }
    );
    assert.equal(okAfterRedisErr, false, "Post-commit helper must return false without throwing 500");

    // WCR-I02: Queue enqueue error maps cleanly to 503 WEBHOOK_QUEUE_UNAVAILABLE
    const secret = "whsec_test_secret_0123456789abcdef0123456789";
    const ts = Math.floor(Date.now() / 1000);
    const body = Buffer.from(JSON.stringify({ eventId: "evt_qfail_1", eventType: "payment.captured", payload: {} }), "utf8");
    const sig = crypto.createHmac("sha256", secret).update(Buffer.concat([Buffer.from(`${ts}.`, "utf8"), body])).digest("hex");
    const failingQueueIngest = new PaymentWebhookIngestionService({
      webhookSecret: secret,
      queueManager: {
        enqueue: async () => {
          throw new Error("Redis connection closed");
        },
      } as never,
    });
    await assert.rejects(
      () =>
        failingQueueIngest.ingest({
          providerParam: "stripe",
          rawBody: body,
          signatureHeader: `sha256=${sig}`,
          timestampHeader: String(ts),
          requestId: "srv-req-qfail",
        }),
      (err: { statusCode?: number; code?: string }) =>
        err.statusCode === 503 && err.code === "WEBHOOK_QUEUE_UNAVAILABLE"
    );
  });
});
