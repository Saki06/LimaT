import { Request, Response, NextFunction } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { Role } from "../../generated/prisma-client";
import { AppError } from "../common/errors/app-error";

export interface AuthenticatedActor {
  userId: string;
  role: Role;
  tenantId: string | null;
  tokenVersion: number;
  rawToken: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedActor;
      verifiedTenantId?: string;
    }
  }
}

export interface AuthMiddlewareOptions {
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
}

export function createAuthMiddleware(options: AuthMiddlewareOptions) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.header("authorization");
    if (!header || !header.startsWith("Bearer ")) {
      next(AppError.unauthorized("Authentication required", "MISSING_AUTH_HEADER"));
      return;
    }

    const rawToken = header.slice("Bearer ".length).trim();
    if (!rawToken) {
      next(AppError.unauthorized("Authentication required", "EMPTY_TOKEN"));
      return;
    }

    try {
      const decoded = jwt.verify(rawToken, options.jwtSecret, {
        issuer: options.jwtIssuer,
        audience: options.jwtAudience,
        algorithms: ["HS256"],
      }) as JwtPayload;

      if (
        typeof decoded.sub !== "string" ||
        typeof decoded.role !== "string" ||
        typeof decoded.tokenVersion !== "number"
      ) {
        next(AppError.unauthorized("Invalid authentication token", "INVALID_TOKEN_CLAIMS"));
        return;
      }

      req.auth = {
        userId: decoded.sub,
        role: decoded.role as Role,
        tenantId: typeof decoded.tenantId === "string" ? decoded.tenantId : null,
        tokenVersion: decoded.tokenVersion,
        rawToken,
      };
      next();
    } catch {
      next(AppError.unauthorized("Invalid or expired authentication token", "INVALID_TOKEN"));
    }
  };
}
