import {
  ConnectionOptions,
  Job,
  JobsOptions,
  Processor,
  Queue,
  QueueEvents,
  Worker,
  WorkerOptions,
} from "bullmq";
import { logger } from "../../utils/logger";
import { QUEUE_NAMES, QueueJobPayloads, QueueName } from "./queue.types";

export interface QueueManagerOptions {
  connection: ConnectionOptions;
  prefix?: string;
  defaultJobOptions?: JobsOptions;
}

const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: {
    type: "exponential",
    delay: 500,
  },
  removeOnComplete: {
    count: 1000,
  },
  removeOnFail: {
    count: 5000,
  },
};

/**
 * Reusable BullMQ queue, QueueEvents, & worker manager backed by Redis.
 * Supports email delivery, quiz grading, and notifications with idempotent
 * jobId deduplication, retries/backoff, structured logging, and graceful shutdown.
 */
/**
 * WBR-L02: Sanitize error messages before persisting to DEAD_LETTER so emails,
 * credentials, connection URLs, or tokens embedded in third-party errors are never stored in Redis.
 */
export function sanitizeDlqErrorReason(err: unknown): string {
  const name = err instanceof Error && err.name ? err.name : "Error";
  const raw = err instanceof Error && err.message ? err.message : "Unknown failure";
  const cleaned = raw
    .replace(/\b(?:postgres(?:ql)?|rediss?|https?|amqp|smtp):\/\/[^\s"'`]+/gi, "[REDACTED_URL]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[REDACTED]")
    .replace(/\b(?:eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g, "[REDACTED_JWT]")
    .replace(/(password|secret|token|apikey|api_key)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]");
  return `${name}: ${cleaned}`.slice(0, 200);
}

const DLQ_SENSITIVE_KEY_RE =
  /(password|secret|token|authorization|cookie|jwt|hmac|signature|apikey|api_key|private_?key|credential|email|text|html|payloadjson|answers)/i;

/**
 * WCR-M07: Extracts a bounded, redacted summary of original job data for DLQ triage/replayability
 * without persisting raw secrets, tokens, emails, or unbounded payloads in Redis.
 */
export function sanitizeDlqPayloadSummary(data: unknown): Record<string, unknown> | undefined {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return undefined;
  }
  const summary: Record<string, unknown> = {};
  const entries = Object.entries(data as Record<string, unknown>).slice(0, 16);
  for (const [key, value] of entries) {
    if (DLQ_SENSITIVE_KEY_RE.test(key)) {
      summary[key] = "[REDACTED]";
    } else if (typeof value === "string") {
      summary[key] = value.slice(0, 128);
    } else if (typeof value === "number" || typeof value === "boolean" || value === null) {
      summary[key] = value;
    } else if (Array.isArray(value)) {
      summary[key] = `[Array(${value.length})]`;
    } else if (typeof value === "object") {
      summary[key] = "[Object]";
    }
  }
  return summary;
}

const MAX_DLQ_WAITING_JOBS = 2000;
const DLQ_HIGH_WATER_ALERT_THRESHOLD = 50;

export class QueueManager {
  private readonly connection: ConnectionOptions;
  private readonly prefix: string;
  private readonly defaultJobOptions: JobsOptions;
  private readonly queues = new Map<QueueName, Queue>();
  private readonly queueEventsMap = new Map<QueueName, QueueEvents>();
  private readonly workers: Worker[] = [];
  private readonly registeredWorkerQueues = new Set<QueueName>();
  private closed = false;

  constructor(options: QueueManagerOptions) {
    this.connection = {
      ...options.connection,
      maxRetriesPerRequest: null,
    };
    this.prefix = options.prefix ?? "newtoz-bull";
    this.defaultJobOptions = {
      ...DEFAULT_JOB_OPTIONS,
      ...options.defaultJobOptions,
    };
  }

  getQueue<K extends QueueName>(name: K): Queue<QueueJobPayloads[K]> {
    if (this.closed) {
      throw new Error("QueueManager is closed");
    }
    let queue = this.queues.get(name);
    if (!queue) {
      queue = new Queue(name, {
        connection: this.connection,
        prefix: this.prefix,
        defaultJobOptions: this.defaultJobOptions,
      });
      queue.on("error", (err) => {
        logger.warn({ queue: name, errMessage: sanitizeDlqErrorReason(err) }, "BullMQ queue error");
      });
      this.queues.set(name, queue);
    }
    return queue as Queue<QueueJobPayloads[K]>;
  }

  getQueueEvents(name: QueueName): QueueEvents {
    if (this.closed) {
      throw new Error("QueueManager is closed");
    }
    let events = this.queueEventsMap.get(name);
    if (!events) {
      events = new QueueEvents(name, {
        connection: this.connection,
        prefix: this.prefix,
      });
      events.on("error", (err) => {
        logger.warn({ queue: name, errMessage: sanitizeDlqErrorReason(err) }, "BullMQ QueueEvents error");
      });
      this.queueEventsMap.set(name, events);
    }
    return events;
  }

  /**
   * Pre-initializes all standard Newtoz LMS queues (B1-M10: includes AUTH_CHALLENGES, AUDIT_LOGS, DEAD_LETTER).
   */
  initializeStandardQueues(): void {
    this.getQueue(QUEUE_NAMES.EMAIL_DELIVERY);
    this.getQueue(QUEUE_NAMES.AUTH_CHALLENGES);
    this.getQueue(QUEUE_NAMES.QUIZ_GRADING);
    this.getQueue(QUEUE_NAMES.NOTIFICATIONS);
    this.getQueue(QUEUE_NAMES.AUDIT_LOGS);
    this.getQueue(QUEUE_NAMES.PAYMENT_WEBHOOKS);
    this.getQueue(QUEUE_NAMES.DEAD_LETTER);
  }

  /**
   * Enqueues a typed job. Supply `options.jobId` (via `buildIdempotentJobId`) for idempotent deduplication.
   */
  async enqueue<K extends QueueName>(
    queueName: K,
    jobName: string,
    payload: QueueJobPayloads[K],
    options?: JobsOptions
  ): Promise<Job<QueueJobPayloads[K]>> {
    const queue = this.getQueue(queueName);
    return queue.add(jobName as never, payload as never, {
      ...this.defaultJobOptions,
      ...options,
    }) as Promise<Job<QueueJobPayloads[K]>>;
  }

  /**
   * Enqueues a typed job and awaits its completion result from an isolated worker via QueueEvents.
   */
  async enqueueAndWait<K extends QueueName, R = unknown>(
    queueName: K,
    jobName: string,
    payload: QueueJobPayloads[K],
    options?: JobsOptions,
    timeoutMs = 15_000
  ): Promise<R> {
    const events = this.getQueueEvents(queueName);
    await events.waitUntilReady();
    const job = await this.enqueue(queueName, jobName, payload, options);
    return (await job.waitUntilFinished(events, timeoutMs)) as R;
  }

  /**
   * Registers a BullMQ worker on the given queue and tracks it for graceful shutdown.
   */
  registerWorker<K extends QueueName, R = unknown>(
    queueName: K,
    processor: Processor<QueueJobPayloads[K], R>,
    options: Omit<WorkerOptions, "connection" | "prefix"> = {}
  ): Worker<QueueJobPayloads[K], R> {
    if (this.closed) {
      throw new Error("QueueManager is closed");
    }
    if (this.registeredWorkerQueues.has(queueName)) {
      throw new Error(
        `Duplicate BullMQ worker registration prevented (C.7): queue '${queueName}' already has a registered worker`
      );
    }
    this.registeredWorkerQueues.add(queueName);
    const worker = new Worker<QueueJobPayloads[K], R>(queueName, processor, {
      connection: this.connection,
      prefix: this.prefix,
      concurrency: options.concurrency ?? 5,
      lockDuration: options.lockDuration ?? 30_000,
      stalledInterval: options.stalledInterval ?? 30_000,
      maxStalledCount: options.maxStalledCount ?? 2,
      ...options,
    });

    worker.on("completed", (job) => {
      logger.info(
        { queue: queueName, jobId: job.id, jobName: job.name, attemptsMade: job.attemptsMade },
        "BullMQ job completed"
      );
    });

    worker.on("stalled", (jobId) => {
      logger.warn({ queue: queueName, jobId }, "BullMQ job stalled");
    });

    worker.on("failed", (job, err) => {
      logger.warn(
        {
          queue: queueName,
          jobId: job?.id,
          jobName: job?.name,
          attemptsMade: job?.attemptsMade,
          errMessage: sanitizeDlqErrorReason(err),
        },
        "BullMQ job failed"
      );

      // B1-M10, WBR-L01/WBR-L02 & WCR-M07: Route permanently exhausted jobs to bounded, sanitized DEAD_LETTER queue
      const maxAttempts = job?.opts?.attempts ?? this.defaultJobOptions.attempts ?? 3;
      if (job && !this.closed && queueName !== QUEUE_NAMES.DEAD_LETTER && job.attemptsMade >= maxAttempts) {
        this.enqueue(
          QUEUE_NAMES.DEAD_LETTER,
          "dead-letter-record",
          {
            originalQueue: queueName,
            originalJobId: job.id,
            jobName: job.name,
            failedReason: sanitizeDlqErrorReason(err),
            attemptsMade: job.attemptsMade,
            failedAt: new Date().toISOString(),
            payloadSummary: sanitizeDlqPayloadSummary(job.data),
          },
          { attempts: 1, removeOnComplete: { count: MAX_DLQ_WAITING_JOBS }, removeOnFail: { count: MAX_DLQ_WAITING_JOBS } }
        )
          .then(async () => {
            const dlq = this.queues.get(QUEUE_NAMES.DEAD_LETTER);
            if (!dlq) return;
            const waitingCount = await dlq.getWaitingCount();
            if (waitingCount >= DLQ_HIGH_WATER_ALERT_THRESHOLD) {
              logger.error(
                { dlqDepthAlert: true, queue: QUEUE_NAMES.DEAD_LETTER, waitingCount, threshold: DLQ_HIGH_WATER_ALERT_THRESHOLD },
                "ALERT (C.7): DEAD_LETTER queue depth reached alert threshold"
              );
            }
            if (waitingCount > MAX_DLQ_WAITING_JOBS) {
              const overflow = await dlq.getWaiting(0, waitingCount - MAX_DLQ_WAITING_JOBS - 1);
              await Promise.all(overflow.map((oldJob) => oldJob.remove().catch(() => {})));
            }
          })
          .catch((dlqErr: unknown) => {
            logger.error(
              {
                dlqWriteFailed: true,
                originalQueue: queueName,
                originalJobId: job.id,
                jobName: job.name,
                errMessage: sanitizeDlqErrorReason(dlqErr),
              },
              "CRITICAL (WCR-M07): Failed to enqueue exhausted job into DEAD_LETTER queue"
            );
          });
      }
    });

    worker.on("error", (err) => {
      logger.warn({ queue: queueName, errMessage: sanitizeDlqErrorReason(err) }, "BullMQ worker error");
    });

    this.workers.push(worker);
    return worker;
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;

    await Promise.allSettled(this.workers.map((worker) => worker.close()));
    this.workers.length = 0;

    await Promise.allSettled(Array.from(this.queueEventsMap.values()).map((ev) => ev.close()));
    this.queueEventsMap.clear();

    await Promise.allSettled(Array.from(this.queues.values()).map((queue) => queue.close()));
    this.queues.clear();
  }
}
