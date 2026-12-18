import crypto from "node:crypto";
import http from "node:http";
import { UnrecoverableError } from "bullmq";
import { PrismaClient } from "../generated/prisma-client";
import { AppError } from "./common/errors/app-error";
import { loadWorkerConfig, WorkerEnvConfig } from "./config/worker-env";
import { installProcessFatalHandlers } from "./common/runtime/http-hardening";
import { checkDatabaseHealth } from "./database/health";
import { validateDatabasePoolParams } from "./database/pool-config";
import { createPrismaClient, disconnectPrismaClients } from "./database/prisma";
import { DirectWorkerAuditLogWriter } from "./infrastructure/audit/audit-log.service";
import { OutboxTokenCipher } from "./infrastructure/crypto/outbox-crypto";
import { AuditIdempotencyPurgeProcessor, DEFAULT_AUDIT_IDEMPOTENCY_PURGE_INTERVAL_MS } from "./infrastructure/queues/audit-idempotency-purge.worker";
import { ChallengeOutboxProcessResult, ChallengeOutboxProcessor } from "./infrastructure/queues/challenge-outbox.worker";
import { OrphanPendingFileCleanupProcessor } from "./infrastructure/queues/orphan-file-cleanup.worker";
import {
  DEFAULT_USER_ANONYMIZATION_INTERVAL_MS,
  UserAnonymizationProcessor,
} from "./infrastructure/queues/user-anonymization.worker";
import { QueueManager, sanitizeDlqErrorReason } from "./infrastructure/queues/queue.manager";
import {
  AuditLogJobPayload,
  AuthChallengeJobPayload,
  EmailDeliveryJobPayload,
  NotificationJobPayload,
  QUEUE_NAMES,
  QuizGradingJobOutcome,
  QuizGradingJobPayload,
} from "./infrastructure/queues/queue.types";
import { IORedisAdapter } from "./infrastructure/redis/redis.adapter";
import { PaymentWebhookWorkerProcessor } from "./modules/commerce/payment-webhook.service";
import { S3PrivateStorageAdapter } from "./modules/files/s3-storage.adapter";
import { PrivateStorageAdapter } from "./modules/files/storage.adapter";
import { QuizGraderWorker } from "./modules/quizzes/quiz-grader.worker";
import { EmailDeliveryAdapter, UnconfiguredEmailDeliveryAdapter } from "./utils/email.adapter";
import { createLogger } from "./utils/logger";
import { SmtpEmailDeliveryAdapter } from "./utils/smtp-email.adapter";

const workerLogger = createLogger("newtoz-worker");

/**
 * Generates a deterministic RFC-4122-formatted UUID from an idempotency key so
 * replayed or retried Notification jobs are 100% idempotent at the database primary key level.
 */
export function deriveDeterministicUuid(seed: string): string {
  const hash = crypto.createHash("sha256").update(seed).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export interface WorkerRuntime {
  config: WorkerEnvConfig;
  workerPrisma: PrismaClient;
  redisAdapter: IORedisAdapter;
  queueManager: QueueManager;
  emailAdapter: EmailDeliveryAdapter;
  smtpAdapter?: SmtpEmailDeliveryAdapter;
  challengeProcessor?: ChallengeOutboxProcessor;
  orphanFileCleanupProcessor?: OrphanPendingFileCleanupProcessor;
  auditIdempotencyPurgeProcessor?: AuditIdempotencyPurgeProcessor;
  userAnonymizationProcessor?: UserAnonymizationProcessor;
  healthServer?: http.Server;
  dbQueueConcurrency: number;
  getHealthStatus: () => Promise<{
    status: "ready" | "degraded";
    redisOk: boolean;
    dbOk: boolean;
    dlqWaitingCount: number;
  }>;
  stop: () => Promise<void>;
}

export interface StartWorkerOptions {
  config: WorkerEnvConfig;
  workerPrisma?: PrismaClient;
  emailAdapter?: EmailDeliveryAdapter;
  storageAdapter?: PrivateStorageAdapter;
  enableCleanupInterval?: boolean;
  cleanupIntervalMs?: number;
  enableOrphanFileCleanupInterval?: boolean;
  orphanFileCleanupIntervalMs?: number;
  enableAuditIdempotencyPurgeInterval?: boolean;
  auditIdempotencyPurgeIntervalMs?: number;
  enableUserAnonymizationInterval?: boolean;
  userAnonymizationIntervalMs?: number;
  healthPort?: number;
  healthHost?: string;
}

const DB_USING_QUEUE_COUNT = 5;

/**
 * WCR-M04: Creates a re-entrant shutdown handler that guarantees:
 * 1. Duplicate SIGINT/SIGTERM signals await the in-flight shutdown instead of exiting early.
 * 2. On shutdown timeout, logs an error, force-closes Redis/Prisma, and exits non-zero (1).
 */
export function createWorkerShutdownHandler(
  runtime: Pick<WorkerRuntime, "stop" | "redisAdapter" | "workerPrisma">,
  options: { timeoutMs?: number; exitFn?: (code: number) => void; disconnectPrisma?: boolean } = {}
): (signal: string) => Promise<number> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const exitFn = options.exitFn ?? ((code: number) => process.exit(code));
  const disconnectPrisma = options.disconnectPrisma ?? true;
  let shutdownPromise: Promise<number> | null = null;

  return (signal: string): Promise<number> => {
    if (shutdownPromise) {
      workerLogger.warn({ signal }, "Shutdown already in progress; awaiting active worker shutdown");
      return shutdownPromise;
    }

    shutdownPromise = (async () => {
      workerLogger.info({ signal }, "Received termination signal");
      let timer: NodeJS.Timeout | undefined;
      let timedOut = false;
      try {
        await Promise.race([
          runtime.stop(),
          new Promise<void>((resolve) => {
            timer = setTimeout(() => {
              timedOut = true;
              resolve();
            }, timeoutMs);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }

      if (timedOut) {
        workerLogger.error(
          { signal, timeoutMs },
          "CRITICAL (WCR-M04): Worker graceful shutdown timed out; forcing Redis/Prisma disconnect and exiting non-zero"
        );
        await runtime.redisAdapter.disconnect().catch(() => {});
        if (disconnectPrisma) {
          await disconnectPrismaClients([runtime.workerPrisma]).catch(() => {});
        }
        exitFn(1);
        return 1;
      }

      exitFn(0);
      return 0;
    })();

    return shutdownPromise;
  };
}

/**
 * Starts the isolated Newtoz LMS background worker runtime.
 * Exclusively owns `newtoz_worker_role` database access for:
 *  - Quiz grading (`QuizGraderWorker` + `pg_advisory_xact_lock`)
 *  - Email delivery (`SmtpEmailDeliveryAdapter` / Mailpit)
 *  - Notification persistence (`Notification` table)
 */
export async function startWorkerRuntime(options: StartWorkerOptions): Promise<WorkerRuntime> {
  const { config } = options;
  const workerPrisma = options.workerPrisma ?? createPrismaClient(config.WORKER_DATABASE_URL);
  const ownsPrisma = !options.workerPrisma;

  const redisAdapter = new IORedisAdapter({
    url: config.REDIS_HOST ? undefined : config.REDIS_URL,
    host: config.REDIS_HOST,
    port: config.REDIS_PORT,
    password: config.REDIS_PASSWORD,
    db: config.REDIS_DB,
    tls: config.REDIS_TLS,
  });

  const queueManager = new QueueManager({
    connection: redisAdapter.getBullMQConnectionOptions(),
    prefix: config.BULLMQ_PREFIX,
  });
  queueManager.initializeStandardQueues();

  let smtpAdapter: SmtpEmailDeliveryAdapter | undefined;
  let emailAdapter: EmailDeliveryAdapter;
  if (options.emailAdapter) {
    emailAdapter = options.emailAdapter;
  } else if (config.SMTP_ENABLED) {
    smtpAdapter = new SmtpEmailDeliveryAdapter({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      requireTls: config.NODE_ENV === "production" && !config.SMTP_SECURE,
      user: config.SMTP_USER || undefined,
      pass: config.SMTP_PASS || undefined,
      from: config.SMTP_FROM,
      appBaseUrl: config.APP_BASE_URL,
    });
    emailAdapter = smtpAdapter;
  } else {
    emailAdapter = new UnconfiguredEmailDeliveryAdapter();
  }

  // WCR-M13: Budget per-queue DB concurrency across all 5 DB-using queues so total concurrent DB jobs <= connection_limit
  const poolConfig = validateDatabasePoolParams(config.WORKER_DATABASE_URL, {
    processName: "worker",
    allowedRole: "newtoz_worker_role",
    minConnectionLimit: Math.max(DB_USING_QUEUE_COUNT, config.WORKER_CONCURRENCY),
    maxConnectionLimit: 50,
    defaultConnectionLimit: Math.max(20, config.WORKER_CONCURRENCY),
  });
  const dbQueueConcurrency = Math.min(
    config.WORKER_CONCURRENCY,
    Math.max(1, Math.floor(poolConfig.connectionLimit / DB_USING_QUEUE_COUNT))
  );

  const quizGrader = new QuizGraderWorker(workerPrisma);
  let healthServer: http.Server | undefined;

  try {
  // 1. Quiz Grading Worker (isolated newtoz_worker_role + pg_advisory_xact_lock)
  const quizWorker = queueManager.registerWorker<typeof QUEUE_NAMES.QUIZ_GRADING, QuizGradingJobOutcome>(
    QUEUE_NAMES.QUIZ_GRADING,
    async (job) => {
      const data: QuizGradingJobPayload = job.data;
      workerLogger.info(
        {
          event: "job_started",
          queue: QUEUE_NAMES.QUIZ_GRADING,
          jobId: job.id,
          quizId: data.quizId,
          attemptsMade: job.attemptsMade,
        },
        "Processing quiz grading job"
      );

      try {
        const graded = await quizGrader.gradeAndPersistAttempt({
          quizId: data.quizId,
          studentId: data.studentId,
          answers: data.answers,
          timeSpentSeconds: data.timeSpentSeconds,
          idempotencyKey: data.idempotencyKey,
        });

        return {
          ok: true,
          attempt: {
            id: graded.attempt.id,
            tenantId: graded.attempt.tenantId,
            quizId: graded.attempt.quizId,
            studentId: graded.attempt.studentId,
            attemptNumber: graded.attempt.attemptNumber,
            score: graded.attempt.score.toString(),
            maxScore: graded.attempt.maxScore.toString(),
            percentage: graded.attempt.percentage.toString(),
            grade: graded.attempt.grade,
            timeSpentSeconds: graded.attempt.timeSpentSeconds,
            submittedAt: graded.attempt.submittedAt.toISOString(),
          },
          passed: graded.passed,
          alreadyGraded: graded.alreadyGraded,
        };
      } catch (err) {
        // Deterministic 4xx business errors (e.g. MAX_ATTEMPTS_REACHED, DEADLINE_PASSED) should NOT retry
        if (err instanceof AppError && err.statusCode >= 400 && err.statusCode < 500) {
          return {
            ok: false,
            statusCode: err.statusCode,
            code: err.code,
            message: err.message,
          };
        }
        // Rethrow transient DB/infrastructure failures so BullMQ retries with exponential backoff
        throw err;
      }
    },
    { concurrency: dbQueueConcurrency }
  );

  // 2. Non-Auth Transactional Email Delivery Worker (B1-H03: rejects any legacy plaintext-token payload)
  const emailWorker = queueManager.registerWorker<typeof QUEUE_NAMES.EMAIL_DELIVERY, { delivered: boolean; messageId?: string }>(
    QUEUE_NAMES.EMAIL_DELIVERY,
    async (job) => {
      const data = job.data as EmailDeliveryJobPayload & { token?: unknown };
      if ("token" in data && data.token !== undefined) {
        throw new UnrecoverableError(
          "SECURITY VIOLATION (B1-H03): Refusing to process plaintext auth token in EMAIL_DELIVERY queue"
        );
      }
      workerLogger.info(
        {
          event: "job_started",
          queue: QUEUE_NAMES.EMAIL_DELIVERY,
          jobId: job.id,
          kind: data.kind,
          attemptsMade: job.attemptsMade,
        },
        "Processing transactional email delivery job"
      );

      if (!emailAdapter.sendTransactionalEmail) {
        throw new UnrecoverableError("Configured emailAdapter does not support transactional emails");
      }

      const res = await emailAdapter.sendTransactionalEmail({
        to: data.to,
        subject: data.subject,
        text: data.text,
        html: data.html,
      });

      if (!res.delivered) {
        throw new Error(res.reason ?? "Transactional email delivery failed");
      }

      return { delivered: true, messageId: res.messageId };
    },
    { concurrency: config.WORKER_CONCURRENCY }
  );

  // 3. Notifications Worker (idempotent persistence via deterministic UUID primary key)
  const notificationsWorker = queueManager.registerWorker<
    typeof QUEUE_NAMES.NOTIFICATIONS,
    { notificationId: string; deduplicated: boolean }
  >(
    QUEUE_NAMES.NOTIFICATIONS,
    async (job) => {
      const data: NotificationJobPayload = job.data;
      workerLogger.info(
        {
          event: "job_started",
          queue: QUEUE_NAMES.NOTIFICATIONS,
          jobId: job.id,
          type: data.type,
          attemptsMade: job.attemptsMade,
        },
        "Processing notification job"
      );

      const deterministicId = deriveDeterministicUuid(
        `notification:${data.tenantId}:${data.recipientId}:${data.idempotencyKey}`
      );

      const existing = await workerPrisma.notification.findUnique({
        where: { id: deterministicId },
        select: { id: true },
      });

      if (existing) {
        return { notificationId: existing.id, deduplicated: true };
      }

      try {
        const created = await workerPrisma.notification.create({
          data: {
            id: deterministicId,
            tenantId: data.tenantId,
            recipientId: data.recipientId,
            type: data.type,
            title: data.title,
            message: data.message,
            entityType: data.entityType ?? null,
            entityId: data.entityId ?? null,
          },
          select: { id: true },
        });
        return { notificationId: created.id, deduplicated: false };
      } catch (err) {
        // Handle concurrent race on deterministic PK gracefully
        if ((err as { code?: string })?.code === "P2002") {
          return { notificationId: deterministicId, deduplicated: true };
        }
        throw err;
      }
    },
    { concurrency: dbQueueConcurrency }
  );

  // 4. Encrypted Auth Challenge & Outbox Worker (token-free BullMQ -> AES-256-GCM outbox -> SMTP)
  let challengeProcessor: ChallengeOutboxProcessor | undefined;
  if (config.OUTBOX_ENCRYPTION_KEY_HEX) {
    const cipher = new OutboxTokenCipher(config.OUTBOX_ENCRYPTION_KEY_HEX, config.OUTBOX_ENCRYPTION_KEY_VERSION);
    challengeProcessor = new ChallengeOutboxProcessor(workerPrisma, cipher, emailAdapter);
  }

  const authChallengeWorker = queueManager.registerWorker<
    typeof QUEUE_NAMES.AUTH_CHALLENGES,
    ChallengeOutboxProcessResult
  >(
    QUEUE_NAMES.AUTH_CHALLENGES,
    async (job) => {
      const data: AuthChallengeJobPayload = job.data;
      workerLogger.info(
        {
          event: "job_started",
          queue: QUEUE_NAMES.AUTH_CHALLENGES,
          jobId: job.id,
          kind: data.kind,
          attemptsMade: job.attemptsMade,
        },
        "Processing token-free auth challenge job"
      );
      if (!challengeProcessor) {
        throw new UnrecoverableError(
          "SECURITY VIOLATION: OUTBOX_ENCRYPTION_KEY_HEX is not configured; refusing to process auth challenge without encryption"
        );
      }
      return challengeProcessor.processJob(data);
    },
    { concurrency: dbQueueConcurrency }
  );

  // 5. Immutable AuditLog Worker (B1-H04: persists redacted audit events as newtoz_worker_role)
  const auditLogWriter = new DirectWorkerAuditLogWriter(workerPrisma);
  const auditWorker = queueManager.registerWorker<typeof QUEUE_NAMES.AUDIT_LOGS, { persisted: boolean }>(
    QUEUE_NAMES.AUDIT_LOGS,
    async (job) => {
      const data: AuditLogJobPayload = job.data;
      await auditLogWriter.record(data);
      return { persisted: true };
    },
    { concurrency: dbQueueConcurrency }
  );

  // 6. Payment Webhook Persistence Worker (C.3: runs exclusively as newtoz_worker_role)
  const paymentWebhookProcessor = new PaymentWebhookWorkerProcessor(workerPrisma, auditLogWriter);
  const paymentWebhookWorker = queueManager.registerWorker<
    typeof QUEUE_NAMES.PAYMENT_WEBHOOKS,
    { persisted: boolean; duplicate: boolean }
  >(
    QUEUE_NAMES.PAYMENT_WEBHOOKS,
    async (job) => paymentWebhookProcessor.processEvent(job.data),
    { concurrency: dbQueueConcurrency }
  );

  await Promise.all([
    quizWorker.waitUntilReady(),
    emailWorker.waitUntilReady(),
    notificationsWorker.waitUntilReady(),
    authChallengeWorker.waitUntilReady(),
    auditWorker.waitUntilReady(),
    paymentWebhookWorker.waitUntilReady(),
  ]);

  // WCR-C01: Wire OrphanPendingFileCleanupProcessor when S3 storage is configured or injected
  let storageAdapter: PrivateStorageAdapter | undefined = options.storageAdapter;
  if (!storageAdapter && config.S3_ENABLED && config.S3_ACCESS_KEY_ID && config.S3_SECRET_ACCESS_KEY) {
    storageAdapter = new S3PrivateStorageAdapter({
      bucket: config.S3_BUCKET,
      region: config.S3_REGION,
      endpoint: config.S3_ENDPOINT || undefined,
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
    });
  }
  const orphanFileCleanupProcessor = storageAdapter
    ? new OrphanPendingFileCleanupProcessor(workerPrisma, storageAdapter)
    : undefined;
  const auditIdempotencyPurgeProcessor = new AuditIdempotencyPurgeProcessor(workerPrisma);

  // B1-M10: Periodic expired outbox cleanup timer (cleared cleanly on stop)
  let cleanupTimer: NodeJS.Timeout | undefined;
  let outboxCleanupInFlight = false;
  const shouldScheduleCleanup = options.enableCleanupInterval ?? config.NODE_ENV !== "test";
  if (challengeProcessor && shouldScheduleCleanup) {
    const intervalMs = options.cleanupIntervalMs ?? 5 * 60 * 1000;
    cleanupTimer = setInterval(() => {
      if (outboxCleanupInFlight) return;
      outboxCleanupInFlight = true;
      challengeProcessor!
        .purgeExpiredOutbox()
        .then((deleted) => {
          if (deleted > 0) {
            workerLogger.info({ deleted }, "Purged expired challenge delivery outbox rows");
          }
        })
        .catch((err) => {
          workerLogger.warn(
            { errMessage: sanitizeDlqErrorReason(err) },
            "Periodic challenge outbox cleanup error"
          );
        })
        .finally(() => {
          outboxCleanupInFlight = false;
        });
    }, intervalMs);
    cleanupTimer.unref();
  }

  // WCR-C01: Periodic orphan PENDING file cleanup timer with overlap protection
  let orphanCleanupTimer: NodeJS.Timeout | undefined;
  let orphanCleanupInFlight: Promise<unknown> | null = null;
  const shouldScheduleOrphanCleanup = options.enableOrphanFileCleanupInterval ?? config.NODE_ENV !== "test";
  if (orphanFileCleanupProcessor && shouldScheduleOrphanCleanup) {
    const orphanIntervalMs = options.orphanFileCleanupIntervalMs ?? config.ORPHAN_FILE_CLEANUP_INTERVAL_MS;
    orphanCleanupTimer = setInterval(() => {
      if (orphanCleanupInFlight) {
        workerLogger.warn({ event: "orphan_cleanup_overlap_skipped" }, "Skipping orphan file cleanup tick: previous run still active");
        return;
      }
      orphanCleanupInFlight = orphanFileCleanupProcessor
        .runCleanupBatch()
        .catch((err) => {
          workerLogger.warn(
            { errMessage: sanitizeDlqErrorReason(err) },
            "Periodic orphan PENDING file cleanup error"
          );
        })
        .finally(() => {
          orphanCleanupInFlight = null;
        });
    }, orphanIntervalMs);
    orphanCleanupTimer.unref();
  }

  // Gate B B7.4 (B12-G02): Periodic audit_idempotency_keys purge timer with overlap protection
  let auditPurgeTimer: NodeJS.Timeout | undefined;
  let auditPurgeInFlight: Promise<unknown> | null = null;
  const shouldScheduleAuditPurge = options.enableAuditIdempotencyPurgeInterval ?? config.NODE_ENV !== "test";
  if (shouldScheduleAuditPurge) {
    const auditPurgeIntervalMs = options.auditIdempotencyPurgeIntervalMs ?? DEFAULT_AUDIT_IDEMPOTENCY_PURGE_INTERVAL_MS;
    auditPurgeTimer = setInterval(() => {
      if (auditPurgeInFlight) return;
      auditPurgeInFlight = auditIdempotencyPurgeProcessor
        .runPurgePass()
        .catch((err) => {
          workerLogger.warn(
            { errMessage: sanitizeDlqErrorReason(err) },
            "Periodic audit idempotency purge error"
          );
        })
        .finally(() => {
          auditPurgeInFlight = null;
        });
    }, auditPurgeIntervalMs);
    auditPurgeTimer.unref();
  }

  // PAR-AUTH-02: Periodic 90-day soft-deleted user anonymization timer with overlap protection
  const userAnonymizationProcessor = new UserAnonymizationProcessor(workerPrisma);
  let userAnonymizationTimer: NodeJS.Timeout | undefined;
  let userAnonymizationInFlight: Promise<unknown> | null = null;
  const shouldScheduleUserAnonymization = options.enableUserAnonymizationInterval ?? config.NODE_ENV !== "test";
  if (shouldScheduleUserAnonymization) {
    const anonIntervalMs = options.userAnonymizationIntervalMs ?? DEFAULT_USER_ANONYMIZATION_INTERVAL_MS;
    userAnonymizationTimer = setInterval(() => {
      if (userAnonymizationInFlight) return;
      userAnonymizationInFlight = userAnonymizationProcessor
        .runOnce()
        .catch((err) => {
          workerLogger.warn(
            { errMessage: sanitizeDlqErrorReason(err) },
            "Periodic 90-day user anonymization error"
          );
        })
        .finally(() => {
          userAnonymizationInFlight = null;
        });
    }, anonIntervalMs);
    userAnonymizationTimer.unref();
  }

  const getHealthStatus = async () => {
    const [redisOk, dbOk] = await Promise.all([
      redisAdapter.isHealthy(),
      checkDatabaseHealth(workerPrisma),
    ]);
    let dlqWaitingCount = 0;
    if (redisOk) {
      try {
        dlqWaitingCount = await queueManager.getQueue(QUEUE_NAMES.DEAD_LETTER).getWaitingCount();
      } catch {
        dlqWaitingCount = -1;
      }
    }
    return {
      status: redisOk && dbOk ? ("ready" as const) : ("degraded" as const),
      redisOk,
      dbOk,
      dlqWaitingCount,
    };
  };

  // WCR-M06: Optional loopback HTTP liveness/readiness server for orchestrator probes
  const effectiveHealthPort = options.healthPort ?? config.WORKER_HEALTH_PORT;
  const effectiveHealthHost = options.healthHost ?? config.WORKER_HEALTH_HOST;
  if (effectiveHealthPort > 0) {
    healthServer = http.createServer((req, res) => {
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok", service: "newtoz-worker" }));
        return;
      }
      if (req.method === "GET" && req.url === "/health/ready") {
        void getHealthStatus()
          .then((health) => {
            res.writeHead(health.status === "ready" ? 200 : 503, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ service: "newtoz-worker", ...health }));
          })
          .catch(() => {
            res.writeHead(503, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ service: "newtoz-worker", status: "degraded" }));
          });
        return;
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    });
    await new Promise<void>((resolve, reject) => {
      healthServer!.once("error", reject);
      healthServer!.listen(effectiveHealthPort, effectiveHealthHost, () => {
        healthServer!.removeListener("error", reject);
        resolve();
      });
    });
  }

  workerLogger.info(
    {
      queues: [
        QUEUE_NAMES.QUIZ_GRADING,
        QUEUE_NAMES.EMAIL_DELIVERY,
        QUEUE_NAMES.NOTIFICATIONS,
        QUEUE_NAMES.AUTH_CHALLENGES,
        QUEUE_NAMES.AUDIT_LOGS,
        QUEUE_NAMES.PAYMENT_WEBHOOKS,
      ],
      concurrency: config.WORKER_CONCURRENCY,
      dbQueueConcurrency,
      orphanFileCleanupEnabled: Boolean(orphanFileCleanupProcessor),
      healthPort: effectiveHealthPort,
      prefix: config.BULLMQ_PREFIX,
    },
    "Newtoz LMS isolated worker runtime ready"
  );

  let stopPromise: Promise<void> | null = null;
  const stop = async () => {
    if (stopPromise) {
      return stopPromise;
    }
    stopPromise = (async () => {
      if (cleanupTimer) {
        clearInterval(cleanupTimer);
        cleanupTimer = undefined;
      }
      if (orphanCleanupTimer) {
        clearInterval(orphanCleanupTimer);
        orphanCleanupTimer = undefined;
      }
      if (orphanCleanupInFlight) {
        await orphanCleanupInFlight.catch(() => {});
      }
      if (auditPurgeTimer) {
        clearInterval(auditPurgeTimer);
        auditPurgeTimer = undefined;
      }
      if (auditPurgeInFlight) {
        await auditPurgeInFlight.catch(() => {});
      }
      if (userAnonymizationTimer) {
        clearInterval(userAnonymizationTimer);
        userAnonymizationTimer = undefined;
      }
      if (userAnonymizationInFlight) {
        await userAnonymizationInFlight.catch(() => {});
      }
      if (healthServer) {
        await new Promise<void>((resolve) => healthServer!.close(() => resolve()));
        healthServer = undefined;
      }
      workerLogger.info({ event: "worker_shutdown" }, "Gracefully shutting down Newtoz LMS worker runtime...");
      try {
        await queueManager.close();
      } catch (err) {
        workerLogger.warn({ errMessage: sanitizeDlqErrorReason(err) }, "Queue close failed");
      }
      if (smtpAdapter) {
        smtpAdapter.close();
      }
      try {
        await redisAdapter.disconnect();
      } catch {
        // ignore
      }
      if (ownsPrisma) {
        await disconnectPrismaClients([workerPrisma]).catch(() => {});
      }
    })();
    return stopPromise;
  };

  return {
    config,
    workerPrisma,
    redisAdapter,
    queueManager,
    emailAdapter,
    smtpAdapter,
    challengeProcessor,
    orphanFileCleanupProcessor,
    auditIdempotencyPurgeProcessor,
    userAnonymizationProcessor,
    healthServer,
    dbQueueConcurrency,
    getHealthStatus,
    stop,
  };
  } catch (startupErr) {
    // WCR-M14: Clean up all opened resources on startup failure
    if (healthServer) {
      await new Promise<void>((resolve) => healthServer!.close(() => resolve())).catch(() => {});
    }
    await queueManager.close().catch(() => {});
    if (smtpAdapter) {
      smtpAdapter.close();
    }
    await redisAdapter.disconnect().catch(() => {});
    if (ownsPrisma) {
      await disconnectPrismaClients([workerPrisma]).catch(() => {});
    }
    throw startupErr;
  }
}

if (require.main === module) {
  const config = loadWorkerConfig();
  void startWorkerRuntime({ config })
    .then((runtime) => {
      const handleSignal = createWorkerShutdownHandler(runtime, { timeoutMs: 10_000 });
      process.on("SIGINT", () => void handleSignal("SIGINT"));
      process.on("SIGTERM", () => void handleSignal("SIGTERM"));
      // WBR-L12: Bound fatal shutdown to 5000ms so stuck BullMQ jobs cannot hang process.exit(1)
      installProcessFatalHandlers(workerLogger, async () => {
        const fatalShutdown = createWorkerShutdownHandler(runtime, { timeoutMs: 5000, exitFn: () => {} });
        await fatalShutdown("FATAL");
      });
    })
    .catch((err) => {
      workerLogger.fatal({ errMessage: sanitizeDlqErrorReason(err) }, "Failed to start Newtoz LMS worker");
      process.exit(1);
    });
}
