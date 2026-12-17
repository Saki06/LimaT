import crypto from "node:crypto";
import { z } from "zod";
import { AuditAction, PaymentProvider, PrismaClient } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { AUDIT_SUB_ACTIONS, AuditLogWriter, NoopAuditLogWriter } from "../../infrastructure/audit/audit-log.service";
import { QueueManager, sanitizeDlqErrorReason } from "../../infrastructure/queues/queue.manager";
import { buildHashedIdempotentJobId, QUEUE_NAMES } from "../../infrastructure/queues/queue.types";
import { constantTimeEqualBytes } from "../../utils/crypto";
import { logger } from "../../utils/logger";

export const WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS = 300; // ±5 minutes

const ALLOWED_WEBHOOK_PROVIDERS = new Set<PaymentProvider>([PaymentProvider.PAYHERE, PaymentProvider.STRIPE]);

export const webhookEnvelopeSchema = z
  .object({
    eventId: z.string().trim().min(4).max(160),
    eventType: z.string().trim().min(2).max(120),
    occurredAt: z.string().datetime().optional(),
    payload: z.record(z.unknown()).default({}),
  })
  .strict();

export type VerifiedWebhookEnvelope = z.infer<typeof webhookEnvelopeSchema>;

export interface VerifyWebhookSignatureInput {
  rawBody: Buffer;
  signatureHeader: string | undefined;
  timestampHeader: string | undefined;
  secret: string;
  nowMs?: number;
  toleranceSeconds?: number;
}

/**
 * Wave C.3 — Provider-agnostic HMAC-SHA256 webhook signature & timestamp freshness verification.
 * Uses constant-time comparison (`crypto.timingSafeEqual`) over exact raw request bytes.
 */
export function verifyWebhookHmacSignature(input: VerifyWebhookSignatureInput): { timestampSeconds: number } {
  if (!Buffer.isBuffer(input.rawBody) || input.rawBody.length === 0) {
    throw AppError.badRequest("Webhook raw body is required", "WEBHOOK_EMPTY_BODY");
  }
  if (!input.secret || input.secret.length < 32) {
    throw AppError.serviceUnavailable("Webhook verification secret is not configured", "WEBHOOK_NOT_CONFIGURED");
  }
  if (!input.timestampHeader || !/^\d{9,12}$/.test(input.timestampHeader.trim())) {
    throw AppError.unauthorized("Missing or malformed webhook timestamp", "WEBHOOK_TIMESTAMP_INVALID");
  }

  const tsSec = Number(input.timestampHeader.trim());
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const tolerance = input.toleranceSeconds ?? WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS;
  if (!Number.isSafeInteger(tsSec) || Math.abs(nowSec - tsSec) > tolerance) {
    throw AppError.unauthorized("Webhook timestamp is outside allowed tolerance window", "WEBHOOK_TIMESTAMP_EXPIRED");
  }

  if (!input.signatureHeader) {
    throw AppError.unauthorized("Missing webhook signature header", "WEBHOOK_SIGNATURE_MISSING");
  }

  const normalizedSig = input.signatureHeader.trim().replace(/^sha256=/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalizedSig)) {
    throw AppError.unauthorized("Malformed webhook signature format", "WEBHOOK_SIGNATURE_INVALID");
  }

  const signedPayload = Buffer.concat([Buffer.from(`${tsSec}.`, "utf8"), input.rawBody]);
  const expectedHex = crypto.createHmac("sha256", input.secret).update(signedPayload).digest("hex");
  const actualBuf = Buffer.from(normalizedSig, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");

  if (!constantTimeEqualBytes(actualBuf, expectedBuf)) {
    throw AppError.unauthorized("Invalid webhook signature", "WEBHOOK_SIGNATURE_INVALID");
  }

  return { timestampSeconds: tsSec };
}

export function resolveWebhookProvider(rawProvider: string): PaymentProvider {
  const upper = rawProvider.trim().toUpperCase() as PaymentProvider;
  if (!ALLOWED_WEBHOOK_PROVIDERS.has(upper)) {
    throw AppError.badRequest(`Unsupported payment webhook provider '${rawProvider}'`, "WEBHOOK_PROVIDER_UNSUPPORTED");
  }
  return upper;
}

/**
 * Edge ingestion service (runs in `api-user` as `newtoz_user_role`).
 * Verifies signature & timestamp on raw bytes and enqueues to BullMQ for isolated `worker` persistence.
 * Never directly writes `PaymentWebhookEvent` (which is restricted to `newtoz_worker_role` ONLY).
 */
export class PaymentWebhookIngestionService {
  constructor(
    private readonly options: {
      webhookSecret?: string;
      queueManager?: QueueManager;
      auditLog?: AuditLogWriter;
    }
  ) {}

  async ingest(params: {
    providerParam: string;
    rawBody: Buffer;
    signatureHeader?: string;
    timestampHeader?: string;
    requestId?: string | null;
    ipAddress?: string | null;
  }): Promise<{ accepted: boolean; provider: PaymentProvider; eventId: string; jobId: string }> {
    const provider = resolveWebhookProvider(params.providerParam);
    const auditLog = this.options.auditLog ?? new NoopAuditLogWriter();

    if (!this.options.webhookSecret) {
      throw AppError.serviceUnavailable("Payment webhook secret is not configured", "WEBHOOK_NOT_CONFIGURED");
    }
    if (!this.options.queueManager) {
      throw AppError.serviceUnavailable("Payment webhook queue is not configured", "WEBHOOK_QUEUE_UNAVAILABLE");
    }

    try {
      verifyWebhookHmacSignature({
        rawBody: params.rawBody,
        signatureHeader: params.signatureHeader,
        timestampHeader: params.timestampHeader,
        secret: this.options.webhookSecret,
      });
    } catch (err) {
      await auditLog
        .record({
          idempotencyKey: `webhook_reject:${provider}:${params.requestId ?? crypto.randomUUID()}`,
          action: AuditAction.CONFIG_UPDATE,
          entityType: "PaymentWebhookEvent",
          reason: `Webhook verification rejected (${err instanceof AppError ? err.code : "INVALID"})`,
          metadataJson: {
            subAction: AUDIT_SUB_ACTIONS.WEBHOOK_SIGNATURE_REJECTED,
            provider,
            errorCode: err instanceof AppError ? err.code : "UNKNOWN",
          },
          requestId: params.requestId ?? null,
          ipAddress: params.ipAddress ?? null,
        })
        .catch(() => {});
      throw err;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(params.rawBody.toString("utf8"));
    } catch {
      throw AppError.badRequest("Malformed webhook JSON payload", "WEBHOOK_INVALID_JSON");
    }

    const parsed = webhookEnvelopeSchema.safeParse(parsedJson);
    if (!parsed.success) {
      throw AppError.badRequest("Invalid webhook event envelope", "WEBHOOK_INVALID_PAYLOAD");
    }

    // WCR-M11: Use collision-resistant SHA-256 jobId so distinct providerEventIds never collide
    const jobId = buildHashedIdempotentJobId("pwh", provider, parsed.data.eventId);
    try {
      await this.options.queueManager.enqueue(
        QUEUE_NAMES.PAYMENT_WEBHOOKS,
        "process-payment-webhook",
        {
          provider,
          providerEventId: parsed.data.eventId,
          eventType: parsed.data.eventType,
          occurredAt: parsed.data.occurredAt ?? new Date().toISOString(),
          payloadJson: parsed.data.payload,
          requestId: params.requestId ?? null,
        },
        {
          jobId,
          attempts: 5,
          backoff: { type: "exponential", delay: 1000 },
          removeOnComplete: true,
        }
      );
    } catch (queueErr) {
      // WCR-I02: Return explicit 503 WEBHOOK_QUEUE_UNAVAILABLE so payment providers retry cleanly
      logger.error(
        {
          provider,
          eventId: parsed.data.eventId,
          errMessage: sanitizeDlqErrorReason(queueErr),
        },
        "Failed to enqueue verified payment webhook event"
      );
      throw AppError.serviceUnavailable("Payment webhook queue is temporarily unavailable", "WEBHOOK_QUEUE_UNAVAILABLE");
    }

    return {
      accepted: true,
      provider,
      eventId: parsed.data.eventId,
      jobId,
    };
  }
}

/**
 * Isolated worker processor (runs as `newtoz_worker_role` with `INSERT` & `UPDATE (processed_at, processing_error)`
 * on `public."PaymentWebhookEvent"` per `000002:956, 989-991, 1588-1591`).
 *
 * IMPORTANT: Real payment gateway reconciliation is explicitly deferred. This processor enforces
 * idempotent persistence via `@@unique([provider, providerEventId])` without faking payment confirmations.
 */
export class PaymentWebhookWorkerProcessor {
  constructor(
    private readonly workerPrisma: PrismaClient,
    private readonly auditLog: AuditLogWriter = new NoopAuditLogWriter()
  ) {}

  async processEvent(data: {
    provider: PaymentProvider;
    providerEventId: string;
    eventType: string;
    occurredAt: string;
    payloadJson: Record<string, unknown>;
    requestId: string | null;
  }): Promise<{ persisted: boolean; duplicate: boolean }> {
    // WCR-M10: Persist processedAt atomically inside create() so retries can never orphan processed_at = NULL.
    let recordId: string;
    let recoveredPartial = false;
    try {
      const created = await this.workerPrisma.paymentWebhookEvent.create({
        data: {
          provider: data.provider,
          providerEventId: data.providerEventId,
          eventType: data.eventType,
          payloadJson: data.payloadJson as never,
          signatureValid: true,
          processedAt: new Date(),
          processingError: null,
        },
        select: { id: true },
      });
      recordId = created.id;
    } catch (err) {
      const e = err as { code?: string; meta?: { code?: string } };
      if (e?.code === "P2002" || e?.meta?.code === "23505") {
        // Defensive recovery: if a legacy partial row exists with processedAt = null, finalize it cleanly
        const existing = await this.workerPrisma.paymentWebhookEvent
          .findFirst?.({
            where: { provider: data.provider, providerEventId: data.providerEventId },
            select: { id: true, processedAt: true },
          })
          .catch(() => null);
        if (existing && existing.processedAt === null) {
          await this.workerPrisma.paymentWebhookEvent.update({
            where: { id: existing.id },
            data: { processedAt: new Date(), processingError: null },
            select: { id: true },
          });
          recordId = existing.id;
          recoveredPartial = true;
        } else {
          logger.info(
            { provider: data.provider, providerEventId: data.providerEventId },
            "Duplicate payment webhook event ignored via unique constraint"
          );
          return { persisted: false, duplicate: true };
        }
      } else {
        throw err;
      }
    }

    await this.auditLog.record({
      idempotencyKey: `webhook_verified:${data.provider}:${data.providerEventId}`,
      occurredAt: data.occurredAt,
      action: AuditAction.CONFIG_UPDATE,
      entityType: "PaymentWebhookEvent",
      entityId: recordId,
      reason: "Verified payment webhook event persisted (gateway reconciliation deferred)",
      metadataJson: {
        subAction: AUDIT_SUB_ACTIONS.WEBHOOK_EVENT_VERIFIED,
        provider: data.provider,
        eventType: data.eventType,
        recoveredPartial,
      },
      requestId: data.requestId,
    });

    return { persisted: true, duplicate: false };
  }
}
