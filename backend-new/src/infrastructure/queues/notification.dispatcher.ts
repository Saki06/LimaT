import { logger } from "../../utils/logger";
import { QueueManager } from "./queue.manager";
import { buildIdempotentJobId, NotificationJobPayload, QUEUE_NAMES } from "./queue.types";

/**
 * Enqueues durable, idempotent notification jobs onto BullMQ for processing
 * by the isolated worker process.
 */
export class NotificationQueueDispatcher {
  constructor(private readonly queueManager: QueueManager) {}

  async enqueueNotification(payload: NotificationJobPayload): Promise<{ jobId: string | undefined }> {
    const jobId = buildIdempotentJobId("notif", payload.tenantId, payload.recipientId, payload.idempotencyKey);
    const job = await this.queueManager.enqueue(QUEUE_NAMES.NOTIFICATIONS, "dispatch-notification", payload, {
      jobId,
      attempts: 5,
      backoff: { type: "exponential", delay: 500 },
    });

    logger.info(
      { queue: QUEUE_NAMES.NOTIFICATIONS, jobId: job.id, type: payload.type },
      "Enqueued notification job"
    );

    return { jobId: job.id };
  }
}
