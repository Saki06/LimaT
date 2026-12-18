import crypto from "node:crypto";
import { QueueManager } from "./queue.manager";
import { AuthChallengeJobPayload, QUEUE_NAMES, buildIdempotentJobId } from "./queue.types";

export interface AuthChallengeDispatcher {
  enqueueRegistrationChallenge(params: {
    email: string;
    intent: "STUDENT" | "PARENT" | "SOLO_TUTOR";
  }): Promise<{ deliveryJobId: string }>;
  enqueuePasswordReset(params: { email: string }): Promise<{ deliveryJobId: string }>;
  enqueueResendVerification(params: { email: string }): Promise<{ deliveryJobId: string }>;
}

/**
 * Enqueues strictly token-free auth challenge jobs onto BullMQ (`newtoz-auth-challenges`).
 * Zero raw verification or password-reset tokens ever touch Redis/BullMQ.
 */
export class BullMQAuthChallengeDispatcher implements AuthChallengeDispatcher {
  constructor(private readonly queueManager: QueueManager) {}

  async enqueueRegistrationChallenge(params: {
    email: string;
    intent: "STUDENT" | "PARENT" | "SOLO_TUTOR";
  }): Promise<{ deliveryJobId: string }> {
    const emailLower = params.email.trim().toLowerCase();
    const deliveryJobId = buildIdempotentJobId("reg_ch", params.intent, crypto.randomUUID().slice(0, 12));
    const payload: AuthChallengeJobPayload = {
      kind: "REGISTER_CHALLENGE",
      deliveryJobId,
      email: emailLower,
      intent: params.intent,
    };
    await this.queueManager.getQueue(QUEUE_NAMES.AUTH_CHALLENGES).add("process-register-challenge", payload, {
      jobId: deliveryJobId,
      removeOnComplete: true,
    });
    return { deliveryJobId };
  }

  async enqueuePasswordReset(params: { email: string }): Promise<{ deliveryJobId: string }> {
    const emailLower = params.email.trim().toLowerCase();
    const deliveryJobId = buildIdempotentJobId("pw_rst", crypto.randomUUID().slice(0, 12));
    const payload: AuthChallengeJobPayload = {
      kind: "PASSWORD_RESET",
      deliveryJobId,
      email: emailLower,
    };
    await this.queueManager.getQueue(QUEUE_NAMES.AUTH_CHALLENGES).add("process-password-reset", payload, {
      jobId: deliveryJobId,
      removeOnComplete: true,
    });
    return { deliveryJobId };
  }

  async enqueueResendVerification(params: { email: string }): Promise<{ deliveryJobId: string }> {
    const emailLower = params.email.trim().toLowerCase();
    const deliveryJobId = buildIdempotentJobId("resend_v", crypto.randomUUID().slice(0, 12));
    const payload: AuthChallengeJobPayload = {
      kind: "RESEND_VERIFY",
      deliveryJobId,
      email: emailLower,
    };
    await this.queueManager.getQueue(QUEUE_NAMES.AUTH_CHALLENGES).add("process-resend-verification", payload, {
      jobId: deliveryJobId,
      removeOnComplete: true,
    });
    return { deliveryJobId };
  }
}
