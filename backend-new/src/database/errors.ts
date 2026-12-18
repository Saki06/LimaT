import { Prisma } from "../../generated/prisma-client";
import { AppError } from "../common/errors/app-error";

export function mapDatabaseError(err: unknown): AppError {
  if (err instanceof AppError) {
    return err;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case "P2002":
        return AppError.conflict("A record with this unique value already exists", "UNIQUE_VIOLATION");
      case "P2003":
        return AppError.badRequest("Invalid reference or cross-tenant relation violation", "FOREIGN_KEY_VIOLATION");
      case "P2025":
        return AppError.notFound("Requested record was not found", "RECORD_NOT_FOUND");
      case "P2010": {
        const metaCode = typeof err.meta?.code === "string" ? err.meta.code : "";
        if (metaCode === "42501") {
          return AppError.forbidden("Database security policy denied this operation", "DB_PERMISSION_DENIED");
        }
        if (metaCode === "23505") {
          return AppError.conflict("Duplicate resource or nonce conflict", "UNIQUE_VIOLATION");
        }
        return AppError.internal("Database operation failed", "DB_RAW_ERROR");
      }
      default:
        return AppError.internal("Database request failed", "DB_REQUEST_ERROR");
    }
  }

  if (err instanceof Prisma.PrismaClientInitializationError) {
    return AppError.serviceUnavailable("Database service is temporarily unavailable", "DB_UNAVAILABLE");
  }

  const pgCode = typeof (err as { code?: unknown })?.code === "string" ? (err as { code: string }).code : "";
  if (pgCode === "42501") {
    return AppError.forbidden("Database security policy denied this operation", "DB_PERMISSION_DENIED");
  }
  if (pgCode === "23505") {
    return AppError.conflict("Duplicate value conflict", "UNIQUE_VIOLATION");
  }
  if (pgCode === "23503") {
    return AppError.badRequest("Invalid reference violation", "FOREIGN_KEY_VIOLATION");
  }

  return AppError.internal("Internal server error", "INTERNAL_ERROR");
}
