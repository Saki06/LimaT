export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    message: string,
    code = "INTERNAL_ERROR",
    details?: unknown,
    isOperational = true
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message = "Invalid request", code = "BAD_REQUEST", details?: unknown): AppError {
    return new AppError(400, message, code, details);
  }

  static unauthorized(message = "Authentication required", code = "UNAUTHORIZED"): AppError {
    return new AppError(401, message, code);
  }

  static forbidden(message = "Access denied", code = "FORBIDDEN"): AppError {
    return new AppError(403, message, code);
  }

  static notFound(message = "Resource not found", code = "NOT_FOUND"): AppError {
    return new AppError(404, message, code);
  }

  static conflict(message = "Resource conflict", code = "CONFLICT"): AppError {
    return new AppError(409, message, code);
  }

  static tooManyRequests(message = "Too many requests", code = "RATE_LIMITED"): AppError {
    return new AppError(429, message, code);
  }

  static serviceUnavailable(message = "Service temporarily unavailable", code = "SERVICE_UNAVAILABLE"): AppError {
    return new AppError(503, message, code);
  }

  static internal(message = "Internal server error", code = "INTERNAL_ERROR"): AppError {
    return new AppError(500, message, code, undefined, false);
  }
}
