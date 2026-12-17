import { Request, Response, NextFunction } from "express";
import { AppError } from "../common/errors/app-error";

/**
 * Enforces verified tenant identity from req.auth and rejects caller-supplied tenantId spoofing
 * in request body, query, or route params. Never replaces PostgreSQL RLS.
 */
export function tenantContextMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(AppError.unauthorized("Authentication required", "UNAUTHORIZED"));
    return;
  }

  const verifiedTenantId = req.auth.tenantId;
  if (!verifiedTenantId) {
    next(AppError.forbidden("Tenant context is required for this endpoint", "MISSING_TENANT_CONTEXT"));
    return;
  }

  const bodyTenantId = typeof req.body?.tenantId === "string" ? req.body.tenantId : undefined;
  const queryTenantId = typeof req.query?.tenantId === "string" ? req.query.tenantId : undefined;
  const paramTenantId = typeof req.params?.tenantId === "string" ? req.params.tenantId : undefined;

  if (
    (bodyTenantId && bodyTenantId !== verifiedTenantId) ||
    (queryTenantId && queryTenantId !== verifiedTenantId) ||
    (paramTenantId && paramTenantId !== verifiedTenantId)
  ) {
    next(AppError.forbidden("Cross-tenant access or tenantId spoofing is forbidden", "TENANT_SPOOF_REJECTED"));
    return;
  }

  req.verifiedTenantId = verifiedTenantId;
  next();
}
