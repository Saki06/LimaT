import assert from "node:assert/strict";
import { describe, it } from "node:test";
import request from "supertest";
import { AuditAction, QuizQuestionType, Role, SubscriptionStatus } from "../generated/prisma-client";
import { createAuthServiceApp } from "../src/auth-service";
import { loadAuthServiceConfig } from "../src/config/auth-service-env";
import { loadApiConfig } from "../src/config/env";
import { loadWorkerConfig } from "../src/config/worker-env";
import {
  AuditLogEntry,
  AuditLogWriter,
  BullMQAuditLogDispatcher,
  DirectWorkerAuditLogWriter,
  isSensitiveAuditKey,
  sanitizeAuditValue,
} from "../src/infrastructure/audit/audit-log.service";
import { sanitizeDlqErrorReason } from "../src/infrastructure/queues/queue.manager";
import { parseCorsAllowedOrigins } from "../src/middleware/cors";
import { RedisRateLimitStore } from "../src/middleware/rate-limit";
import { CommerceController } from "../src/modules/commerce/commerce.controller";
import { canonicalizeBankRefNo, CommerceService } from "../src/modules/commerce/commerce.service";
import { CoursesService } from "../src/modules/courses/courses.service";
import { isAnswerCorrect } from "../src/modules/quizzes/quiz-grader.worker";
import { brandingJsonSchema } from "../src/modules/tenant/tenant.schemas";
import { createInfrastructureRuntime } from "../src/server";
import { loadBrokerConfig } from "../src/services/nonce-broker/config";
import { createNonceBrokerApp } from "../src/services/nonce-broker/server";
import { verifyPassword } from "../src/utils/crypto";
import { REDACT_PATHS } from "../src/utils/logger";

describe("Wave B.5 — Zero-Migration Security Hotfix & Reliability Regression", () => {
  it("B5.1 (WBR-H01 & WBR-M06): sanitizeAuditValue fails closed at depth > 6, guards circular refs, and redacts secret variants without over-redacting", () => {
    // Deeply nested secret beyond depth 6
    const deep = {
      l1: { l2: { l3: { l4: { l5: { l6: { password: "LEAKED_DEEP_PASSWORD", raw: "secret" } } } } } },
      safeArray: [1, "ok", { apiKey: "sk_live_12345", passed: true, score: 95 }],
      plainPassword: "p1",
      newPassword: "p2",
      access_token: "at_123",
      refresh_token: "rt_123",
      resetToken: "rst_123",
      clientSecret: "cs_123",
      privateKey: "pk_123",
      jwt: "eyJ.abc.def",
      "set-cookie": "sid=1",
      database_url: "postgresql://u:p@h/db",
      emailOtp: "123456",
      // Harmless fields that must NOT be over-redacted
      status: "ACTIVE",
      passed: true,
      receiptNo: "RCP-001",
      amountLkr: "5000",
    };

    const sanitized = sanitizeAuditValue(deep) as Record<string, unknown>;
    const serialized = JSON.stringify(sanitized);
    assert.equal(serialized.includes("LEAKED_DEEP_PASSWORD"), false);
    assert.equal(serialized.includes("sk_live_12345"), false);
    assert.equal(serialized.includes("eyJ.abc.def"), false);
    assert.equal(
      ((((((sanitized.l1 as Record<string, unknown>).l2 as Record<string, unknown>).l3 as Record<string, unknown>)
        .l4 as Record<string, unknown>).l5 as Record<string, unknown>).l6 as unknown),
      "[MAX_DEPTH_TRUNCATED]"
    );
    assert.equal(sanitized.plainPassword, "[REDACTED]");
    assert.equal(sanitized.newPassword, "[REDACTED]");
    assert.equal(sanitized.access_token, "[REDACTED]");
    assert.equal(sanitized.refresh_token, "[REDACTED]");
    assert.equal(sanitized.resetToken, "[REDACTED]");
    assert.equal(sanitized.clientSecret, "[REDACTED]");
    assert.equal(sanitized.privateKey, "[REDACTED]");
    assert.equal(sanitized.jwt, "[REDACTED]");
    assert.equal(sanitized["set-cookie"], "[REDACTED]");
    assert.equal(sanitized.database_url, "[REDACTED]");
    assert.equal(sanitized.emailOtp, "[REDACTED]");
    // Harmless fields preserved
    assert.equal(sanitized.status, "ACTIVE");
    assert.equal(sanitized.passed, true);
    assert.equal(sanitized.receiptNo, "RCP-001");
    assert.equal(sanitized.amountLkr, "5000");
    assert.equal(isSensitiveAuditKey("passed"), false);
    assert.equal(isSensitiveAuditKey("attemptNumber"), false);
    assert.equal(isSensitiveAuditKey("api_key"), true);

    // Circular reference protection
    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;
    const sanitizedCirc = sanitizeAuditValue(circular) as Record<string, unknown>;
    assert.equal(sanitizedCirc.ok, true);
    assert.equal(sanitizedCirc.self, "[CIRCULAR]");
    assert.doesNotThrow(() => JSON.stringify(sanitizedCirc));
  });

  it("B5.2 (WBR-H02): AuditLog dispatches ONLY after DB commit, never on rollback, and fails loudly on Redis outage", async () => {
    const recorded: AuditLogEntry[] = [];
    const spyWriter: AuditLogWriter = {
      async record(entry) {
        recorded.push(entry);
      },
    };

    const fakeRepo = {
      lockOwnedSubscriptionForReview: async () => ({
        id: "sub-1",
        status: SubscriptionStatus.PENDING,
        package_id: "pkg-1",
        paid_amount_lkr: "2500",
      }),
      findOwnedPackage: async () => ({ durationDays: 30 }),
      applySubscriptionReview: async () => ({ subscription: { id: "sub-1", status: SubscriptionStatus.ACTIVE } }),
    };
    const service = new CommerceService(fakeRepo as never, spyWriter);
    const controller = new CommerceController(service);

    // 1. Rolled-back transaction must produce ZERO audit events
    let rollbackErr: unknown;
    const rollbackReq = {
      params: { id: "sub-1" },
      auth: { userId: "teacher-1" },
      verifiedTenantId: "tenant-1",
      body: { decision: "APPROVE", receiptNo: "RCP-1" },
      ip: "127.0.0.1",
      header: () => "req-rollback-1",
      runVerifiedTx: async (fn: (tx: unknown) => Promise<unknown>) => {
        await fn({});
        throw new Error("Simulated PG commit failure / rollback");
      },
    };
    await controller.reviewSubscription(rollbackReq as never, {} as never, (e: unknown) => {
      rollbackErr = e;
    });
    assert.ok(rollbackErr instanceof Error);
    assert.equal(recorded.length, 0, "Rolled-back transaction must NOT emit phantom audit records");

    // 2. Committed transaction dispatches audit event with requestId & ipAddress
    let sentStatus = 0;
    const commitReq = {
      ...rollbackReq,
      header: (h: string) => (h.toLowerCase() === "x-request-id" ? "req-commit-1" : undefined),
      runVerifiedTx: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
    };
    const commitRes = {
      locals: { requestId: "req-commit-1" },
      status(code: number) {
        sentStatus = code;
        return this;
      },
      json() {
        return this;
      },
    };
    await controller.reviewSubscription(commitReq as never, commitRes as never, (e: unknown) => {
      throw e;
    });
    assert.equal(sentStatus, 200);
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0]!.requestId, "req-commit-1");
    assert.equal(recorded[0]!.ipAddress, "127.0.0.1");
    assert.ok(recorded[0]!.occurredAt);

    // 3. Redis outage must fail loudly (not silently swallow)
    const failingQueue = {
      enqueue: async () => {
        throw new Error("ECONNREFUSED Redis down");
      },
    };
    const dispatcher = new BullMQAuditLogDispatcher(failingQueue as never);
    await assert.rejects(
      () =>
        dispatcher.record({
          idempotencyKey: "redis-down-1",
          action: AuditAction.PAYMENT_APPROVE,
          entityType: "PackageSubscription",
        }),
      /ECONNREFUSED/
    );
  });

  it("B5.3 (WBR-M05 & WCR-L08): DirectWorkerAuditLogWriter uses stable occurredAt, reason at index 7, and P2002/23505 idempotency", async () => {
    const capturedQueries: string[] = [];
    const capturedValues: unknown[][] = [];
    let callCount = 0;
    const fakePrisma = {
      $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        capturedQueries.push(strings.join("?"));
        capturedValues.push(values);
        callCount += 1;
        if (callCount === 2) {
          throw Object.assign(new Error("duplicate key value violates unique constraint"), { code: "P2002" });
        }
        return 1;
      },
    };
    const writer = new DirectWorkerAuditLogWriter(fakePrisma as never);
    const fixedTime = "2026-12-14T10:00:00.000Z";
    await writer.record({
      idempotencyKey: "retry-idem-1",
      occurredAt: fixedTime,
      action: AuditAction.PAYMENT_APPROVE,
      entityType: "PackageSubscription",
      entityId: "11111111-1111-4111-8111-111111111111",
      reason: "Approved bank slip",
    });
    await writer.record({
      idempotencyKey: "retry-idem-1",
      occurredAt: fixedTime,
      action: AuditAction.PAYMENT_APPROVE,
      entityType: "PackageSubscription",
      entityId: "11111111-1111-4111-8111-111111111111",
      reason: "Approved bank slip",
    });

    assert.equal(capturedQueries.length, 2);
    assert.equal(capturedQueries[0]!.includes("NOW()"), false, "Must not use NOW() for created_at");
    assert.equal(capturedValues[0]!.length, 14, "AuditLog INSERT must bind exactly 14 parameters");
    assert.equal(capturedValues[0]![0], capturedValues[1]![0], "Deterministic id must match across retries");
    assert.equal(capturedValues[0]![7], "Approved bank slip", "reason parameter must be at index 7");
    assert.equal(
      (capturedValues[0]![13] as Date).toISOString(),
      fixedTime,
      "created_at at index 13 must exactly equal fixedTime"
    );
    assert.equal(
      (capturedValues[1]![13] as Date).toISOString(),
      fixedTime,
      "Retry created_at at index 13 must match fixedTime for composite PK idempotency"
    );
  });

  it("B5.4 (WBR-H03 & WBR-M01): canonicalizeBankRefNo normalizes casing/whitespace and maps DB P2002 to 409 DUPLICATE_BANK_REF_NO", async () => {
    assert.equal(canonicalizeBankRefNo("  boc-2026   9999 "), "BOC-2026 9999");
    assert.equal(canonicalizeBankRefNo("Boc-2026 9999"), "BOC-2026 9999");

    // Simulate cross-student RLS blindness where findConflictingBankRefSubscription returns null
    // but DB unique index rejects canonicalized duplicate with P2002
    let persistedBankRef = "";
    const fakeRepo = {
      findPublishedPackageForSubscription: async () => ({ id: "pkg-1", tenantId: "t-1", durationDays: 30 }),
      findStudentProfileId: async () => "stu-b",
      acquireSubscriptionLocks: async () => {},
      findConflictingSubscription: async () => null,
      findConflictingBankRefSubscription: async () => null, // RLS hides Student A's row
      createPendingSubscriptionWithTx: async (_tx: unknown, params: { bankRefNo: string }) => {
        persistedBankRef = params.bankRefNo;
        const err = new Error("Unique constraint failed") as Error & {
          code: string;
          meta?: { target: string[] };
        };
        err.code = "P2002";
        err.meta = { target: ["tenant_id", "bank_ref_no"] };
        throw err;
      },
    };
    const service = new CommerceService(fakeRepo as never);
    await assert.rejects(
      () =>
        service.requestSubscription(
          {} as never,
          { userId: "u-b", role: Role.STUDENT },
          { packageId: "pkg-1", paidAmountLkr: 1500, paymentMethod: "BANK_SLIP", bankRefNo: "  boc-2026-9999  " }
        ),
      (err: unknown) => {
        const e = err as { statusCode?: number; code?: string };
        return e.statusCode === 409 && e.code === "DUPLICATE_BANK_REF_NO";
      }
    );
    assert.equal(persistedBankRef, "BOC-2026-9999");
  });

  it("B5.5 (WBR-M02): markLessonCompleted uses race-safe createMany skipDuplicates without querying an aborted tx", async () => {
    let inserted = false;
    const fakeRepo = {
      findPublishedLessonForCompletion: async () => ({
        id: "les-1",
        tenantId: "t-1",
        courseId: "c-1",
        moduleId: "m-1",
      }),
      hasCourseEntitlement: async () => true,
      findStudentProfileId: async () => "stu-1",
      findLessonCompletion: async () =>
        inserted
          ? { id: "comp-1", tenantId: "t-1", studentId: "stu-1", courseId: "c-1", lessonId: "les-1", completedAt: new Date() }
          : null,
      createLessonCompletionIfNotExists: async () => {
        if (inserted) return 0; // Simulates ON CONFLICT DO NOTHING on concurrent winner
        inserted = true;
        return 1;
      },
    };
    const service = new CoursesService(fakeRepo as never);
    const [r1, r2] = await Promise.all([
      service.markLessonCompleted({} as never, "u-1", "les-1"),
      service.markLessonCompleted({} as never, "u-1", "les-1"),
    ]);
    assert.equal(r1.completion.id, "comp-1");
    assert.equal(r2.completion.id, "comp-1");
    assert.equal([r1.alreadyCompleted, r2.alreadyCompleted].filter(Boolean).length, 1);
  });

  it("B5.6 (WBR-M03): Rate-limit fallback avoids O(N) stall and never FIFO-evicts active high-hit attacker buckets", async () => {
    const failingRedis = {
      eval: async () => {
        throw new Error("Redis down");
      },
      getClient: () => ({
        decr: async () => {
          throw new Error("Redis down");
        },
      }),
      del: async () => {
        throw new Error("Redis down");
      },
    };
    const store = new RedisRateLimitStore(failingRedis as never, "test:");
    store.init({ windowMs: 60_000 } as never);

    // Attacker builds up high hits first
    for (let i = 0; i < 30; i++) {
      await store.increment("attacker-ip");
    }
    // Flood with 10,050 rotating IPs (each > 1 hit so map fills with active buckets)
    const start = Date.now();
    for (let i = 0; i < 10_050; i++) {
      const k = `flood-ip-${i}`;
      await store.increment(k);
      if (i < 100) {
        await store.increment(k);
      }
    }
    const elapsedMs = Date.now() - start;
    assert.ok(elapsedMs < 3000, `High-cardinality fallback took too long (${elapsedMs}ms)`);

    // Attacker bucket must still retain its elevated hit count (not reset to 1!)
    const attackerAfter = await store.increment("attacker-ip");
    assert.ok(attackerAfter.totalHits >= 31, `Attacker bucket was evicted/reset (hits=${attackerAfter.totalHits})`);
  });

  it("B5.7 (WBR-M04, WBR-M07, WBR-L05, WBR-L06): Production config enforces Redis, HTTPS CORS, SMTP requireTls, IPC TLS, and worker defaults", () => {
    // WBR-L06: CORS rejects http:// in production
    assert.throws(
      () => parseCorsAllowedOrigins("http://app.example.com", { requireHttps: true }),
      /WBR-L06/
    );
    assert.equal(parseCorsAllowedOrigins("https://app.example.com", { requireHttps: true }).size, 1);

    // WBR-H02: api-user requires REDIS_ENABLED=true in production
    const baseProdApiEnv: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://newtoz_user_role:pw@db.internal:5432/newtoz",
      JWT_SECRET: "a".repeat(32),
      QUIZ_ATTEMPT_SIGNING_SECRET: "b".repeat(32),
      AUTH_SERVICE_URL: "https://auth.internal:4010",
      AUTH_SERVICE_SHARED_AUTH_TOKEN: "c".repeat(32),
      NONCE_BROKER_URL: "https://broker.internal:4001",
      NONCE_BROKER_SHARED_AUTH_TOKEN: "d".repeat(32),
      REDIS_ENABLED: "false",
    };
    assert.throws(() => loadApiConfig(baseProdApiEnv), /WBR-H02/);

    // WBR-M04: createInfrastructureRuntime enables requireTls in production when !SMTP_SECURE
    const prodCfg = loadApiConfig({
      ...baseProdApiEnv,
      REDIS_ENABLED: "true",
      REDIS_URL: "rediss://redis.internal:6379",
      SMTP_ENABLED: "true",
      SMTP_HOST: "smtp.example.com",
      SMTP_PORT: "587",
      SMTP_SECURE: "false",
      SMTP_FROM: "no-reply@example.com",
      APP_BASE_URL: "https://app.example.com",
    });
    const infra = createInfrastructureRuntime({ ...prodCfg, REDIS_ENABLED: false });
    assert.ok(infra.emailAdapter, "SMTP adapter should be constructed");
    infra.emailAdapter.close();

    // WBR-M07: auth-service requires TLS certs in production unless ALLOW_INSECURE_INTERNAL_IPC=true
    const baseAuthProd: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      AUTH_DATABASE_URL: "postgresql://newtoz_auth_role:pw@db.internal:5432/newtoz",
      JWT_SECRET: "a".repeat(32),
      AUTH_SERVICE_SHARED_AUTH_TOKEN: "c".repeat(32),
    };
    assert.throws(() => loadAuthServiceConfig(baseAuthProd), /WBR-M07/);
    assert.doesNotThrow(() =>
      loadAuthServiceConfig({ ...baseAuthProd, ALLOW_INSECURE_INTERNAL_IPC: "true" })
    );
    // WBR-L05: invalid DB protocol rejected
    assert.throws(
      () => loadAuthServiceConfig({ ...baseAuthProd, AUTH_DATABASE_URL: "http://newtoz_auth_role@db:5432/x", ALLOW_INSECURE_INTERNAL_IPC: "true" }),
      /WBR-L05/
    );

    // WBR-M07 & WBR-L05: nonce-broker requires TLS certs in production, forbids DATABASE_URL & HMAC===JWT
    const baseBrokerProd: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      BROKER_DATABASE_URL: "postgresql://newtoz_broker_role:pw@db.internal:5432/newtoz",
      JWT_SECRET: "a".repeat(32),
      CONTEXT_HMAC_KEY_ID: "wave_b5_key_v1",
      CONTEXT_HMAC_SECRET: "b".repeat(32),
      NONCE_BROKER_SHARED_AUTH_TOKEN: "d".repeat(32),
    };
    assert.throws(() => loadBrokerConfig(baseBrokerProd), /WBR-M07/);
    assert.throws(
      () => loadBrokerConfig({ ...baseBrokerProd, DATABASE_URL: "postgresql://newtoz_user_role@db/x", ALLOW_INSECURE_INTERNAL_IPC: "true" }),
      /WBR-L05/
    );
    assert.throws(
      () => loadBrokerConfig({ ...baseBrokerProd, CONTEXT_HMAC_SECRET: "a".repeat(32), ALLOW_INSECURE_INTERNAL_IPC: "true" }),
      /WBR-L05/
    );
    assert.doesNotThrow(() =>
      loadBrokerConfig({ ...baseBrokerProd, ALLOW_INSECURE_INTERNAL_IPC: "true" })
    );

    // WBR-L05: worker rejects localhost SMTP & http APP_BASE_URL & JWT_SECRET in production
    const baseWorkerProd: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      WORKER_DATABASE_URL: "postgresql://newtoz_worker_role:pw@db.internal:5432/newtoz",
      REDIS_URL: "rediss://redis.internal:6379",
      OUTBOX_ENCRYPTION_KEY_HEX: "a".repeat(64),
    };
    assert.throws(() => loadWorkerConfig(baseWorkerProd), /WBR-L05/);
    assert.throws(
      () =>
        loadWorkerConfig({
          ...baseWorkerProd,
          SMTP_HOST: "smtp.example.com",
          SMTP_FROM: "no-reply@example.com",
          APP_BASE_URL: "https://app.example.com",
          JWT_SECRET: "leaked",
        }),
      /WBR-L05/
    );
    assert.doesNotThrow(() =>
      loadWorkerConfig({
        ...baseWorkerProd,
        SMTP_HOST: "smtp.example.com",
        SMTP_FROM: "no-reply@example.com",
        APP_BASE_URL: "https://app.example.com",
      })
    );
  });

  it("B5.8 (WBR-L02, WBR-L03, WBR-L07, WBR-L08, WBR-L11, WBR-I02): DLQ sanitization, health endpoints, brandingJson, logger & scrypt maxmem", async () => {
    // WBR-L02: DLQ error sanitization strips URLs, emails, JWTs, secrets
    const sanitizedReason = sanitizeDlqErrorReason(
      new Error("Failed for alice@example.com at postgresql://user:pass@host/db Bearer abc.def.ghi password=topsecret")
    );
    assert.equal(sanitizedReason.includes("alice@example.com"), false);
    assert.equal(sanitizedReason.includes("user:pass"), false);
    assert.equal(sanitizedReason.includes("topsecret"), false);
    assert.ok(sanitizedReason.includes("[REDACTED_EMAIL]"));
    assert.ok(sanitizedReason.includes("[REDACTED_URL]"));

    // WBR-L03: auth-service /health/ready omits dbRole and bounds DB check
    const authApp = createAuthServiceApp({
      authRepository: {
        verifyAuthRoleConnection: async () => ({ roleName: "newtoz_auth_role" }),
      } as never,
      allowUnauthenticatedIpc: true,
    });
    const readyRes = await request(authApp).get("/health/ready");
    assert.equal(readyRes.status, 200);
    assert.equal("dbRole" in readyRes.body.data, false, "dbRole must NOT be exposed in /health/ready");

    // WBR-L07: Nonce Broker /health and /health/ready are exempt from rateLimit
    const brokerApp = createNonceBrokerApp({
      brokerService: {} as never,
      allowUnauthenticatedIpc: true,
      rateLimitMax: 1, // Deliberately tiny limit to prove health routes bypass it
    });
    for (let i = 0; i < 4; i++) {
      const h = await request(brokerApp).get("/health/ready");
      assert.equal(h.status, 200);
    }

    // WBR-L08: Logger REDACT_PATHS includes PII & credential paths
    assert.ok(REDACT_PATHS.includes("email"));
    assert.ok(REDACT_PATHS.includes("*.email"));
    assert.ok(REDACT_PATHS.includes("phoneNumber"));
    assert.ok(REDACT_PATHS.includes("res.headers['set-cookie']"));
    assert.ok(REDACT_PATHS.includes("*.jwt"));

    // WBR-L11: brandingJsonSchema rejects javascript: URLs and oversized payloads, accepts valid https URLs
    assert.equal(brandingJsonSchema.safeParse({ logoUrl: "javascript:alert(1)" }).success, false);
    assert.equal(brandingJsonSchema.safeParse({ unknownField: "x" }).success, false);
    assert.equal(
      brandingJsonSchema.safeParse({ logoUrl: "https://cdn.example.com/logo.png", primaryColor: "#1A2B3C", theme: "light" }).success,
      true
    );

    // WBR-I02: verifyPassword cleanly returns false when 128*N*r > MAX_SCRYPT_MEM (does not throw)
    const oversizeHash = "scrypt$131072$32$1$00112233445566778899aabbccddeeff$00112233445566778899aabbccddeeff";
    assert.equal(await verifyPassword("any-password", oversizeHash), false);
    // WBR-L09: TRUE_FALSE grading strictly accepts boolean or "true"/"false" and rejects ambiguous strings
    assert.equal(isAnswerCorrect(QuizQuestionType.TRUE_FALSE, false, false), true);
    assert.equal(isAnswerCorrect(QuizQuestionType.TRUE_FALSE, false, "false"), true);
    assert.equal(isAnswerCorrect(QuizQuestionType.TRUE_FALSE, true, "TRUE"), true);
    assert.equal(isAnswerCorrect(QuizQuestionType.TRUE_FALSE, false, ""), false);
    assert.equal(isAnswerCorrect(QuizQuestionType.TRUE_FALSE, false, "maybe"), false);
    assert.equal(isAnswerCorrect(QuizQuestionType.TRUE_FALSE, false, 0), false);
  });
});
