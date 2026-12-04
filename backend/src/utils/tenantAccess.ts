import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';

export interface TenantMutationScope {
  tenantId: string;
  isSuperAdmin: boolean;
}

/**
 * Resolve a tenant for a tenant-owned create. Tenant members are always bound
 * to the tenant loaded by authenticateToken; only a database-authenticated
 * Super Admin may select another tenant explicitly.
 */
export async function resolveTenantMutationScope(
  req: Request,
  res: Response,
): Promise<TenantMutationScope | null> {
  const actor = (req as AuthenticatedRequest).user;
  if (!actor) {
    res.status(401).json({ success: false, message: 'Authentication required.' });
    return null;
  }

  const bodyTenantId = (req.body as any)?.tenantId;
  const queryTenantId = req.query.tenantId;
  const pathTenantId = req.params.tenantId;
  const supplied = [bodyTenantId, queryTenantId, pathTenantId].filter(
    (value) => value !== undefined && value !== null && value !== '',
  );
  if (supplied.some((value) => typeof value !== 'string' || value.length > 128) ||
      new Set(supplied).size > 1) {
    res.status(400).json({ success: false, message: 'Invalid organization selection.' });
    return null;
  }
  const requestedTenantId = supplied[0] as string | undefined;

  if (actor.role !== 'SUPER_ADMIN') {
    if (!actor.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return null;
    }
    if (requestedTenantId && requestedTenantId !== actor.tenantId) {
      res.status(403).json({ success: false, message: 'Not authorized for this organization.' });
      return null;
    }
    return { tenantId: actor.tenantId, isSuperAdmin: false };
  }

  if (!requestedTenantId) {
    res.status(400).json({ success: false, message: 'Select an organization for this operation.' });
    return null;
  }
  const tenant = await prisma.tenant.findFirst({
    where: { id: requestedTenantId, deletedAt: null },
    select: { id: true },
  });
  if (!tenant) {
    res.status(404).json({ success: false, message: 'Organization not found.' });
    return null;
  }
  return { tenantId: tenant.id, isSuperAdmin: true };
}

export function actorCanAccessTenant(
  actor: AuthenticatedRequest['user'],
  tenantId: string | null | undefined,
): boolean {
  if (!actor || !tenantId) return false;
  return actor.role === 'SUPER_ADMIN' || actor.tenantId === tenantId;
}
