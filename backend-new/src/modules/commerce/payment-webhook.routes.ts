import express, { NextFunction, Request, Response, Router } from "express";
import { sendSuccess } from "../../common/responses/envelope";
import { PaymentWebhookIngestionService } from "./payment-webhook.service";

/**
 * Wave C.3 — Provider-agnostic payment webhook router.
 * MUST be mounted BEFORE `express.json()` so `express.raw()` preserves exact raw request bytes
 * for constant-time HMAC-SHA256 verification.
 */
export function createPaymentWebhookRouter(service: PaymentWebhookIngestionService): Router {
  const router = Router();

  router.post(
    "/:provider",
    express.raw({ type: "application/json", limit: "64kb" }),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const result = await service.ingest({
          providerParam: String(req.params.provider ?? ""),
          rawBody,
          signatureHeader: req.header("x-webhook-signature"),
          timestampHeader: req.header("x-webhook-timestamp"),
          // WCR-M08: Use trusted server-generated requestId (never raw untrusted x-request-id header)
          requestId: typeof res.locals.requestId === "string" ? res.locals.requestId : null,
          ipAddress: req.ip ?? null,
        });
        sendSuccess(res, result, "Webhook event verified and queued", 202);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
