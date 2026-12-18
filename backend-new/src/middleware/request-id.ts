import crypto from "node:crypto";
import { Request, Response, NextFunction } from "express";

export function requestIdMiddleware(_req: Request, res: Response, next: NextFunction): void {
  // WCR-M08: Always generate a fresh server-side UUID; never trust client-supplied x-request-id
  // so clients cannot cause audit idempotencyKey collisions or forge correlation IDs.
  const requestId = crypto.randomUUID();
  res.locals.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  next();
}
