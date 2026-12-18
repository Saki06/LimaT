import { Request, Response, NextFunction } from "express";
import { Role } from "../../generated/prisma-client";
import { AppError } from "../common/errors/app-error";

/**
 * Application-layer RBAC guard (defense-in-depth; never replaces PostgreSQL RLS).
 */
export function requireRoles(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(AppError.unauthorized("Authentication required", "UNAUTHORIZED"));
      return;
    }
    if (!allowedRoles.includes(req.auth.role)) {
      next(AppError.forbidden("Insufficient role permissions", "FORBIDDEN_ROLE"));
      return;
    }
    next();
  };
}
