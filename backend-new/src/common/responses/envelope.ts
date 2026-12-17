import { Response } from "express";

export interface ResponseMeta {
  requestId?: string;
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  [key: string]: unknown;
}

export interface ApiSuccessEnvelope<T = unknown> {
  success: true;
  message: string;
  data: T;
  meta: ResponseMeta;
}

export interface ApiErrorEnvelope {
  success: false;
  message: string;
  code: string;
  details?: unknown;
  meta: ResponseMeta;
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  message = "Request completed",
  statusCode = 200,
  meta: ResponseMeta = {}
): Response<ApiSuccessEnvelope<T>> {
  const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : undefined;
  return res.status(statusCode).json({
    success: true,
    message,
    data,
    meta: { ...(requestId ? { requestId } : {}), ...meta },
  });
}

export function sendError(
  res: Response,
  statusCode: number,
  message: string,
  code = "INTERNAL_ERROR",
  details?: unknown
): Response<ApiErrorEnvelope> {
  const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : undefined;
  const payload: ApiErrorEnvelope = {
    success: false,
    message,
    code,
    ...(details !== undefined ? { details } : {}),
    meta: requestId ? { requestId } : {},
  };
  return res.status(statusCode).json(payload);
}
