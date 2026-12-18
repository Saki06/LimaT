import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { AppError } from "../common/errors/app-error";
import { sendError } from "../common/responses/envelope";
import { mapDatabaseError } from "../database/errors";
import { logger } from "../utils/logger";

export function errorHandlerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : undefined;

  const bodyErr = err as { type?: string; status?: number };
  if (bodyErr?.type === "entity.parse.failed" || (err instanceof SyntaxError && bodyErr?.status === 400)) {
    sendError(res, 400, "Malformed JSON request body", "INVALID_JSON");
    return;
  }
  if (bodyErr?.type === "entity.too.large" || bodyErr?.status === 413) {
    sendError(res, 413, "Request payload too large", "PAYLOAD_TOO_LARGE");
    return;
  }

  if (err instanceof ZodError) {
    sendError(res, 400, "Validation failed", "VALIDATION_ERROR", err.flatten().fieldErrors);
    return;
  }

  const mapped = err instanceof AppError ? err : mapDatabaseError(err);

  if (mapped.statusCode >= 500) {
    logger.error({ requestId, path: req.path, method: req.method, code: mapped.code }, "Unhandled server error");
  } else {
    logger.warn({ requestId, path: req.path, method: req.method, code: mapped.code }, mapped.message);
  }

  const isProd = process.env.NODE_ENV === "production";
  const safeMessage =
    isProd && !mapped.isOperational ? "Internal server error" : mapped.message;
  const safeDetails = isProd && mapped.statusCode >= 500 ? undefined : mapped.details;

  sendError(res, mapped.statusCode, safeMessage, mapped.code, safeDetails);
}
