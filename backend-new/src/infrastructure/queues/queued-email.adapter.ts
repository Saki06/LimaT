import crypto from "node:crypto";
import {
  EmailDeliveryAdapter,
  EmailDeliveryResult,
  PasswordResetEmailPayload,
  TransactionalEmailPayload,
  VerificationEmailPayload,
} from "../../utils/email.adapter";
import { logger } from "../../utils/logger";
import { QueueManager } from "./queue.manager";
import { buildIdempotentJobId, QUEUE_NAMES } from "./queue.types";

/**
 * BullMQ-backed transactional email dispatcher.
 * B1-H03: Plaintext authentication tokens (verification/password-reset) are STRICTLY FORBIDDEN
 * from being enqueued in Redis/BullMQ. All auth flows must use `BullMQAuthChallengeDispatcher`
 * (`QUEUE_NAMES.AUTH_CHALLENGES`) + encrypted `auth_internal.challenge_delivery_outbox`.
 */
export class QueuedEmailDeliveryAdapter implements EmailDeliveryAdapter {
  constructor(private readonly queueManager: QueueManager) {}

  async sendVerificationEmail(_payload: VerificationEmailPayload): Promise<EmailDeliveryResult> {
    throw new Error(
      "SECURITY VIOLATION (B1-H03): Plaintext verification tokens must never be enqueued in EMAIL_DELIVERY; use AUTH_CHALLENGES."
    );
  }

  async sendPasswordResetEmail(_payload: PasswordResetEmailPayload): Promise<EmailDeliveryResult> {
    throw new Error(
      "SECURITY VIOLATION (B1-H03): Plaintext password-reset tokens must never be enqueued in EMAIL_DELIVERY; use AUTH_CHALLENGES."
    );
  }

  async sendTransactionalEmail(
    payload: TransactionalEmailPayload & { correlationId?: string }
  ): Promise<EmailDeliveryResult> {
    const fingerprint = crypto
      .createHash("sha256")
      .update(`${payload.to}|${payload.subject}|${payload.correlationId ?? crypto.randomUUID()}`)
      .digest("hex")
      .slice(0, 16);
    const jobId = buildIdempotentJobId("email_tx", fingerprint);

    const job = await this.queueManager.enqueue(
      QUEUE_NAMES.EMAIL_DELIVERY,
      "send-transactional-email",
      {
        kind: "TRANSACTIONAL",
        to: payload.to,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        correlationId: payload.correlationId,
      },
      {
        jobId,
        attempts: 5,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: true,
      }
    );

    logger.info(
      { queue: QUEUE_NAMES.EMAIL_DELIVERY, jobId: job.id, kind: "TRANSACTIONAL" },
      "Enqueued non-auth transactional email"
    );

    return {
      delivered: true,
      provider: "bullmq",
      messageId: job.id,
    };
  }
}
