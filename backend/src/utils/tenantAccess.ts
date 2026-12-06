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

const getTenantType = (settings: unknown): string | null => {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null;
  const raw = (settings as Record<string, unknown>).type;
  return typeof raw === 'string' ? raw.trim().toLowerCase() : null;
};

/**
 * Deterministically resolve the shared/common platform tenant for public
 * student & parent registrations, never falling back to an individual_teacher studio.
 */
export async function resolveDefaultCommonTenant(
  db: Pick<typeof prisma, 'tenant'> = prisma,
): Promise<string | null> {
  const candidates = await db.tenant.findMany({
    where: {
      deletedAt: null,
      status: { notIn: ['SUSPENDED', 'INACTIVE'] },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, slug: true, settings: true },
  });

  const eligible = candidates.filter((t) => getTenantType(t.settings) !== 'individual_teacher');
  if (eligible.length === 0) return null;

  const explicitCommon = eligible.find(
    (t) => getTenantType(t.settings) === 'common' || t.slug === 'common' || t.slug === 'default',
  );
  return (explicitCommon || eligible[0]).id;
}

export interface ParentStudentLookupResult {
  status: 'ELIGIBLE' | 'NOT_FOUND' | 'ALREADY_LINKED' | 'CROSS_TENANT_BLOCKED';
  student?: {
    id: string;
    studentIdNo: string;
    guardianId: string | null;
    user: {
      id: string;
      firstName: string;
      lastName: string;
      email: string;
      tenantId: string | null;
    };
  };
}

/**
 * Look up a student by Student ID, WhatsApp/mobile number, or email and enforce
 * controlled cross-tenant linking (same-tenant OR eligible Solo Tutor students only;
 * unrelated formal school tenants remain strictly isolated).
 */
export async function findEligibleStudentForParentLink(
  rawLookup: string,
  parentTenantId: string,
  excludeParentId?: string,
): Promise<ParentStudentLookupResult> {
  const cleanRef = rawLookup.trim();
  if (!cleanRef) return { status: 'NOT_FOUND' };

  const digitsOnly = cleanRef.replace(/\D/g, '');
  const normalizedPhone = cleanRef.replace(/[\s\-()]/g, '');

  const parentTenant = await prisma.tenant.findFirst({
    where: { id: parentTenantId, deletedAt: null, status: { notIn: ['SUSPENDED', 'INACTIVE'] } },
    select: { id: true, settings: true },
  });
  if (!parentTenant) return { status: 'NOT_FOUND' };

  const matches = await prisma.studentProfile.findMany({
    where: {
      user: {
        isActive: true,
        role: 'STUDENT',
        tenant: { deletedAt: null, status: { notIn: ['SUSPENDED', 'INACTIVE'] } },
      },
      OR: [
        { studentIdNo: { equals: cleanRef, mode: 'insensitive' } },
        { phoneNumber: { equals: cleanRef } },
        ...(normalizedPhone.length >= 9 ? [{ phoneNumber: { contains: normalizedPhone.slice(-9) } }] : []),
        ...(digitsOnly.length >= 7 ? [{ phoneNumber: { contains: digitsOnly.slice(-9) } }] : []),
        { user: { email: { equals: cleanRef, mode: 'insensitive' } } },
      ],
    },
    include: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          tenantId: true,
          tenant: { select: { id: true, settings: true } },
        },
      },
      packageSubscriptions: {
        where: { package: { tenant: { deletedAt: null } } },
        select: { package: { select: { tenant: { select: { settings: true } } } } },
        take: 10,
      },
      enrollments: {
        where: { course: { tenant: { deletedAt: null } } },
        select: { course: { select: { tenant: { select: { settings: true } } } } },
        take: 10,
      },
    },
    take: 5,
  });

  if (matches.length === 0) return { status: 'NOT_FOUND' };

  // Prefer same-tenant match if multiple profiles share a phone suffix
  const matched = matches.find((m) => m.user.tenantId === parentTenantId) || matches[0];
  const studentTenantId = matched.user.tenantId;
  if (!studentTenantId) return { status: 'NOT_FOUND' };

  const parentTenantType = getTenantType(parentTenant.settings);
  const studentTenantType = getTenantType(matched.user.tenant?.settings);

  const isSameTenant = studentTenantId === parentTenantId;
  if (!isSameTenant) {
    const isFormalSchool = (t: string | null) => t === 'school' || t === 'institute';
    if (isFormalSchool(parentTenantType) || isFormalSchool(studentTenantType)) {
      return { status: 'CROSS_TENANT_BLOCKED' };
    }

    const hasSoloTutorLink =
      studentTenantType === 'individual_teacher' ||
      matched.packageSubscriptions.some((s) => getTenantType(s.package.tenant.settings) === 'individual_teacher') ||
      matched.enrollments.some((e) => getTenantType(e.course.tenant.settings) === 'individual_teacher');

    if (!hasSoloTutorLink) {
      return { status: 'CROSS_TENANT_BLOCKED' };
    }
  }

  if (matched.guardianId && matched.guardianId !== excludeParentId) {
    return { status: 'ALREADY_LINKED' };
  }

  return {
    status: 'ELIGIBLE',
    student: {
      id: matched.id,
      studentIdNo: matched.studentIdNo,
      guardianId: matched.guardianId,
      user: {
        id: matched.user.id,
        firstName: matched.user.firstName,
        lastName: matched.user.lastName,
        email: matched.user.email,
        tenantId: matched.user.tenantId,
      },
    },
  };
}
