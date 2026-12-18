import { createHash } from "crypto";
import { AuditAction, NotificationType, PaymentProvider, Role } from "../../../generated/prisma-client";

export const QUEUE_NAMES = {
  EMAIL_DELIVERY: "newtoz-email-delivery",
  AUTH_CHALLENGES: "newtoz-auth-challenges",
  QUIZ_GRADING: "newtoz-quiz-grading",
  NOTIFICATIONS: "newtoz-notifications",
  AUDIT_LOGS: "newtoz-audit-logs",
  PAYMENT_WEBHOOKS: "newtoz-payment-webhooks",
  DEAD_LETTER: "newtoz-dead-letter",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

/**
 * Non-auth transactional email job payload for BullMQ.
 * B1-H03: Plaintext authentication tokens (verification/reset) are STRICTLY FORBIDDEN here;
 * all auth emails MUST use the token-free AUTH_CHALLENGES queue + encrypted outbox.
 */
export interface EmailDeliveryJobPayload {
  kind: "TRANSACTIONAL";
  to: string;
  subject: string;
  text: string;
  html?: string;
  correlationId?: string;
}

/**
 * Token-free auth challenge job payload for BullMQ.
 * NEVER contains raw verification tokens, reset tokens, or passwords.
 * All tokens are generated and encrypted inside the isolated worker process.
 */
export type AuthChallengeJobPayload =
  | {
      kind: "REGISTER_CHALLENGE";
      deliveryJobId: string;
      email: string;
      intent: "STUDENT" | "PARENT" | "SOLO_TUTOR";
    }
  | {
      kind: "PASSWORD_RESET";
      deliveryJobId: string;
      email: string;
    }
  | {
      kind: "RESEND_VERIFY";
      deliveryJobId: string;
      email: string;
    };

export interface QuizGradingJobPayload {
  quizId: string;
  studentId: string;
  answers: Record<string, unknown>;
  timeSpentSeconds: number;
  idempotencyKey?: string;
}

export interface SerializedQuizGradingJobResult {
  ok: true;
  attempt: {
    id: string;
    tenantId: string;
    quizId: string;
    studentId: string;
    attemptNumber: number;
    score: string;
    maxScore: string;
    percentage: string;
    grade: string;
    timeSpentSeconds: number;
    submittedAt: string;
  };
  passed: boolean;
  alreadyGraded: boolean;
}

export interface SerializedQuizGradingJobError {
  ok: false;
  statusCode: number;
  code: string;
  message: string;
}

export type QuizGradingJobOutcome = SerializedQuizGradingJobResult | SerializedQuizGradingJobError;

export interface NotificationJobPayload {
  tenantId: string;
  recipientId: string;
  type: NotificationType;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  idempotencyKey: string;
}

export interface AuditLogJobPayload {
  idempotencyKey: string;
  occurredAt: string;
  tenantId: string | null;
  actorUserId: string | null;
  actorRole: Role | null;
  action: AuditAction;
  entityType: string;
  entityId: string | null;
  reason?: string | null;
  beforeJson: Record<string, unknown> | null;
  afterJson: Record<string, unknown> | null;
  metadataJson: Record<string, unknown> | null;
  requestId: string | null;
  ipAddress: string | null;
}

export interface PaymentWebhookJobPayload {
  provider: PaymentProvider;
  providerEventId: string;
  eventType: string;
  occurredAt: string;
  payloadJson: Record<string, unknown>;
  requestId: string | null;
}

export interface DeadLetterJobPayload {
  originalQueue: string;
  originalJobId: string | undefined;
  jobName: string;
  failedReason: string;
  attemptsMade: number;
  failedAt: string;
  /** WCR-M07: Sanitized, bounded summary of original job data for triage/replay inspection (secrets redacted). */
  payloadSummary?: Record<string, unknown>;
}

export interface QueueJobPayloads {
  [QUEUE_NAMES.EMAIL_DELIVERY]: EmailDeliveryJobPayload;
  [QUEUE_NAMES.AUTH_CHALLENGES]: AuthChallengeJobPayload;
  [QUEUE_NAMES.QUIZ_GRADING]: QuizGradingJobPayload;
  [QUEUE_NAMES.NOTIFICATIONS]: NotificationJobPayload;
  [QUEUE_NAMES.AUDIT_LOGS]: AuditLogJobPayload;
  [QUEUE_NAMES.PAYMENT_WEBHOOKS]: PaymentWebhookJobPayload;
  [QUEUE_NAMES.DEAD_LETTER]: DeadLetterJobPayload;
}

/**
 * Sanitizes an idempotency key into a BullMQ-safe jobId (BullMQ forbids ":" in custom job IDs).
 */
export function buildIdempotentJobId(...parts: string[]): string {
  return parts
    .map((part) => part.trim().replace(/[^a-zA-Z0-9_-]/g, "_"))
    .filter((part) => part.length > 0)
    .join("__");
}

/**
 * WCR-M11: Collision-resistant BullMQ jobId using SHA-256 over length-delimited parts.
 * Prevents distinct IDs differing only in punctuation (e.g. "evt:100" vs "evt.100") from colliding.
 */
export function buildHashedIdempotentJobId(prefix: string, ...parts: string[]): string {
  const safePrefix = prefix.trim().replace(/[^a-zA-Z0-9_-]/g, "_") || "job";
  const canonical = parts.map((p) => `${p.length}:${p}`).join("|");
  const digest = createHash("sha256").update(canonical, "utf8").digest("hex").slice(0, 32);
  return `${safePrefix}_${digest}`;
}
