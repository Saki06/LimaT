import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../config/prisma';
<<<<<<< HEAD
import { invalidateCachedAuthUser } from '../middlewares/auth.middleware';
import { buildAccountActivationUrl, createAccountActivationToken, createUnusablePasswordHash } from './auth/auth.utils';
import { sendAccountActivationLink } from '../services/email.service';
=======
import { parsePaginationParams, buildCursorPage } from '../utils/pagination';
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11

export const listTenants = async (req: Request, res: Response): Promise<void> => {
  try {
    const { search, status } = req.query;
    const { limit: take, cursor } = parsePaginationParams(
      req.query as Record<string, any>,
      { defaultLimit: 50, maxLimit: 100 }
    );

    const whereClause: any = {
      deletedAt: null,
    };

    if (typeof status === 'string' && status.trim()) {
      whereClause.status = status.trim().toUpperCase();
    }

    if (typeof search === 'string' && search.trim()) {
      const searchTerm = search.trim();
      whereClause.OR = [
        { name: { contains: searchTerm, mode: 'insensitive' } },
        { slug: { contains: searchTerm, mode: 'insensitive' } },
        { domain: { contains: searchTerm, mode: 'insensitive' } },
      ];
    }

    // Run tenant directory query (cursor-paginated, without unbounded enrollments join) and DB-side COUNT(DISTINCT) in parallel
    const [tenantRows, enrolledCounts] = await Promise.all([
      prisma.tenant.findMany({
        relationLoadStrategy: 'join',
        where: whereClause,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        take: take + 1,
        include: {
          courses: {
            select: {
              id: true,
              title: true,
              code: true,
            },
          },
          users: {
            where: { role: 'TEACHER' },
            select: {
              id: true,
              role: true,
              firstName: true,
              lastName: true,
              email: true,
              teacherProfile: {
                select: {
                  phone: true,
                  specialization: true,
                  address: true,
                },
              },
            },
          },
          _count: {
            select: {
              users: true,
              courses: true,
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      prisma.$queryRaw<Array<{ tenantId: string; count: number }>>`
        SELECT c."tenantId" AS "tenantId", COUNT(DISTINCT e."studentId")::int AS count
        FROM "Enrollment" e
        INNER JOIN "Course" c ON c.id = e."courseId"
        GROUP BY c."tenantId"
      `,
    ]);

    const { items: tenants, hasMore, nextCursor } = buildCursorPage(tenantRows, take);

    const studentCountByTenant = new Map<string, number>();
    for (const row of enrolledCounts) {
      studentCountByTenant.set(row.tenantId, Number(row.count) || 0);
    }

    const enriched = tenants.map((t: any) => {
      const settings =
        t.settings && typeof t.settings === 'object' && !Array.isArray(t.settings)
          ? { ...(t.settings as Record<string, any>) }
          : {};
      if (settings.pendingPlanRequest) {
        // Do not ship the (large) slip image in the tenant directory listing
        settings.pendingPlanRequest = { ...settings.pendingPlanRequest, slipImage: undefined };
      }
      const teacherUsers = Array.isArray(t.users) ? t.users : [];
      const cleanCourses = Array.isArray(t.courses)
        ? t.courses.map((course: any) => ({ id: course.id, title: course.title, code: course.code }))
        : [];
      const primaryTutor = teacherUsers[0];
      const tutorFullName = primaryTutor
        ? `${primaryTutor.firstName || ''} ${primaryTutor.lastName || ''}`.trim()
        : '';

      const { users: _omitUsers, ...tenantWithoutUsers } = t;

      return {
        ...tenantWithoutUsers,
        courses: cleanCourses,
        settings: {
          ...settings,
          adminName: settings.adminName || tutorFullName || t.name,
          adminEmail: settings.adminEmail || primaryTutor?.email || '',
          contactPhone: settings.contactPhone || primaryTutor?.teacherProfile?.phone || '',
          address: settings.address || primaryTutor?.teacherProfile?.address || '',
          studentCount: studentCountByTenant.get(t.id) || 0,
          teacherCount: teacherUsers.length || 1,
          subjects:
            Array.isArray(settings.subjects) && settings.subjects.length > 0
              ? settings.subjects
              : primaryTutor?.teacherProfile?.specialization
              ? [primaryTutor.teacherProfile.specialization]
              : [],
        },
      };
    });

    res.status(200).json({
      success: true,
      data: enriched,
      pagination: {
        limit: take,
        hasMore,
        nextCursor,
      },
    });
  } catch (error: any) {
    console.error('Error listing tenants:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

export const createTenant = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      name,
      subdomain,
      plan,
      adminEmail,
      adminName,
      contactPhone,
      monthlyFeeLkr,
      address,
      tagline,
      type,
      enabledFeatures,
    } = req.body ?? {};

if (
  monthlyFeeLkr !== undefined &&
  monthlyFeeLkr !== null &&
  monthlyFeeLkr !== '' &&
  (
    typeof monthlyFeeLkr !== 'number' ||
    !Number.isFinite(monthlyFeeLkr) ||
    monthlyFeeLkr < 0
  )
) {
  res.status(400).json({
    success: false,
    message: 'Invalid monthly fee',
  });
  return;
}

    if (
  typeof name !== 'string' ||
  !name.trim() ||
  typeof subdomain !== 'string' ||
  !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subdomain.trim().toLowerCase())
) {
  res.status(400).json({
    success: false,
    message: 'Valid tenant name and subdomain are required',
  });
  return;
}

if (
  plan !== undefined &&
  (
    typeof plan !== 'string' ||
    !['STARTER', 'PRO', 'ENTERPRISE'].includes(plan.toUpperCase())
  )
) {
  res.status(400).json({
    success: false,
    message: 'Invalid tenant plan',
  });
  return;
}

if (
  enabledFeatures !== undefined &&
  (
    enabledFeatures === null ||
    typeof enabledFeatures !== 'object' ||
    Array.isArray(enabledFeatures) ||
    Object.values(enabledFeatures).some(
      value => typeof value !== 'boolean'
    )
  )
) {
  res.status(400).json({
    success: false,
    message: 'Invalid enabledFeatures. Expected an object with boolean values.',
  });
  return;
}

    const slug = subdomain.toLowerCase().replace(/[^a-z0-9]/g, '-');

    const existingTenant = await prisma.tenant.findUnique({
      where: { slug },
    });

    if (existingTenant) {
      res.status(409).json({ success: false, message: 'Tenant with this subdomain already exists' });
      return;
    }

    const newTenant = await prisma.tenant.create({
      data: {
        name,
        slug,
        domain: `${slug}.lms.edu`,
        plan: plan === undefined ? 'PRO' : plan.toUpperCase(),
        settings: {
  adminEmail: adminEmail || '',
  adminName: adminName || '',
  contactPhone: contactPhone || '',
 monthlyFeeLkr: monthlyFeeLkr === undefined ||
               monthlyFeeLkr === null ||
               monthlyFeeLkr === ''
  ? 0
  : monthlyFeeLkr,
  address: address || '',
  tagline: tagline || '',
  type: type || 'individual_teacher',
  enabledFeatures: enabledFeatures || {},
},
      },
    });

    // If an administrator email is provided, ensure a School Administrator User record is associated
    let activationStatus: 'sent' | 'simulated' | 'pending' | 'not_required' = 'not_required';
    if (adminEmail && typeof adminEmail === 'string' && adminEmail.trim()) {
      const normalizedEmail = adminEmail.trim().toLowerCase();
      const existingUser = await prisma.user.findFirst({
        where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
      });
      if (!existingUser) {
        const unusablePasswordHash = await createUnusablePasswordHash(bcrypt);
        const nameParts = (adminName || 'School Administrator').trim().split(' ');
        const firstName = nameParts[0] || 'School';
        const lastName = nameParts.slice(1).join(' ') || 'Admin';
        const provisioned = await prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              email: normalizedEmail,
              passwordHash: unusablePasswordHash,
              role: 'ADMIN',
              firstName,
              lastName,
              tenantId: newTenant.id,
              isActive: true,
              emailVerified: false,
              emailVerifiedAt: null,
              mustChangePassword: true,
            },
          });
          const { rawToken } = await createAccountActivationToken(user.id, newTenant.id, tx);
          return { user, rawToken };
        });
        const mailResult = await sendAccountActivationLink({
          to: provisioned.user.email,
          name: provisioned.user.firstName,
          activationUrl: buildAccountActivationUrl(provisioned.rawToken),
        });
        invalidateCachedAuthUser(provisioned.user.id);
        activationStatus = mailResult.success ? (mailResult.simulated ? 'simulated' : 'sent') : 'pending';
      } else if (!existingUser.tenantId) {
        const activation = await prisma.$transaction(async (tx) => {
          const user = await tx.user.update({
            where: { id: existingUser.id },
            data: {
              tenantId: newTenant.id,
              role: 'ADMIN',
              mustChangePassword: true,
              emailVerified: false,
              emailVerifiedAt: null,
              tokenVersion: { increment: 1 },
            },
          });
          const { rawToken } = await createAccountActivationToken(user.id, newTenant.id, tx);
          return { user, rawToken };
        });
        const mailResult = await sendAccountActivationLink({
          to: activation.user.email,
          name: activation.user.firstName,
          activationUrl: buildAccountActivationUrl(activation.rawToken),
        });
        activationStatus = mailResult.success ? (mailResult.simulated ? 'simulated' : 'sent') : 'pending';
      }
    }

    res.status(201).json({
      success: true,
      message: activationStatus === 'pending'
        ? 'Tenant created. The administrator activation email could not be delivered and must be resent.'
        : 'Tenant created successfully',
      data: newTenant,
      administratorActivationStatus: activationStatus,
    });
  } catch (error: any) {
    console.error('Error creating tenant:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

export const updateTenantFeatures = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const id = req.params.id;

if (typeof id !== 'string' || !id.trim()) {
  res.status(400).json({
    success: false,
    message: 'Invalid tenant ID'
  });
  return;
}
    const { enabledFeatures } = req.body;

    if (
      !enabledFeatures ||
      typeof enabledFeatures !== 'object' ||
      Array.isArray(enabledFeatures) ||
      Object.values(enabledFeatures).some(value => typeof value !== 'boolean')
    ) {
      res.status(400).json({
        success: false,
        message: 'Valid enabledFeatures object is required'
      });
      return;
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id }
    });

    if (!tenant) {
      res.status(404).json({
        success: false,
        message: 'Tenant not found'
      });
      return;
    }

    if (tenant.deletedAt !== null) {
  res.status(403).json({
    success: false,
    message: 'Archived tenant features cannot be updated',
  });
  return;
}

    const existingSettings =
      tenant.settings &&
      typeof tenant.settings === 'object' &&
      !Array.isArray(tenant.settings)
        ? tenant.settings
        : {};

    const updatedTenant = await prisma.tenant.update({
      where: { id },
      data: {
        settings: {
          ...existingSettings,
          enabledFeatures
        }
      }
    });

    res.status(200).json({
      success: true,
      message: 'Tenant features updated successfully',
      data: updatedTenant
    });
  } catch (error) {
    console.error('Error updating tenant features:', error);

    res.status(500).json({
      success: false,
      message: 'Failed to update tenant features'
    });
  }
};

export const updateTenant = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const id = req.params.id;

    if (typeof id !== 'string' || !id.trim()) {
      res.status(400).json({
        success: false,
        message: 'Invalid tenant ID'
      });
      return;
    }

    const {
  name,
  plan,
  adminEmail,
  adminName,
  contactPhone,
  monthlyFeeLkr,
  address,
  type,
  status,
  tagline,
} = req.body ?? {};

    const updates = {
  name,
  plan,
  adminEmail,
  adminName,
  contactPhone,
  monthlyFeeLkr,
  address,
  type,
  status,
  tagline,
};

    if (
      req.body === null ||
      typeof req.body !== 'object' ||
      Array.isArray(req.body) ||
      Object.keys(req.body).some(
        key => !Object.prototype.hasOwnProperty.call(updates, key)
      )
    ) {
      res.status(400).json({
        success: false,
        message: 'Invalid tenant update fields'
      });
      return;
    }

    if (
      name !== undefined &&
      (typeof name !== 'string' || !name.trim())
    ) {
      res.status(400).json({
        success: false,
        message: 'Valid tenant name is required'
      });
      return;
    }

    if (
      plan !== undefined &&
      (typeof plan !== 'string' ||
        !['STARTER', 'PRO', 'ENTERPRISE'].includes(plan.toUpperCase()))
    ) {
      res.status(400).json({
        success: false,
        message: 'Invalid tenant plan'
      });
      return;
    }

    if (
      [adminEmail, adminName, contactPhone, address, type].some(
        value => value !== undefined && typeof value !== 'string'
      )
    ) {
      res.status(400).json({
        success: false,
        message: 'Invalid tenant details'
      });
      return;
    }

    if (
      monthlyFeeLkr !== undefined &&
      (typeof monthlyFeeLkr !== 'number' ||
        !Number.isFinite(monthlyFeeLkr) ||
        monthlyFeeLkr < 0)
    ) {
      res.status(400).json({
        success: false,
        message: 'Invalid monthly fee'
      });
      return;
    }

    if (
  status !== undefined &&
  !["ACTIVE", "INACTIVE", "SUSPENDED", "TRIAL"].includes(status)
) {
  res.status(400).json({
    success: false,
    message: "Invalid tenant status",
  });
  return;
}

if (tagline !== undefined && typeof tagline !== "string") {
  res.status(400).json({
    success: false,
    message: "Invalid tenant tagline",
  });
  return;
}

    const tenant = await prisma.tenant.findUnique({
      where: { id }
    });

    if (!tenant) {
      res.status(404).json({
        success: false,
        message: 'Tenant not found'
      });
      return;
    }

    if (tenant.deletedAt !== null) {
  res.status(403).json({
    success: false,
    message: 'Archived tenants cannot be updated',
  });
  return;
}

    const existingSettings =
      tenant.settings &&
      typeof tenant.settings === 'object' &&
      !Array.isArray(tenant.settings)
        ? tenant.settings
        : {};

    const settingsUpdates = {
  ...(adminEmail !== undefined && { adminEmail }),
  ...(adminName !== undefined && { adminName }),
  ...(contactPhone !== undefined && { contactPhone }),
  ...(monthlyFeeLkr !== undefined && { monthlyFeeLkr }),
  ...(address !== undefined && { address }),
  ...(type !== undefined && { type }),
  ...(tagline !== undefined && { tagline }),
};

    const updatedTenant = await prisma.tenant.update({
  where: { id },
  data: {
    ...(name !== undefined && { name: name.trim() }),
    ...(plan !== undefined && { plan: plan.toUpperCase() }),
    ...(status !== undefined && { status }),
    settings: {
      ...existingSettings,
      ...settingsUpdates,
    },
  },
});

    res.status(200).json({
      success: true,
      message: 'Tenant updated successfully',
      data: updatedTenant
    });

  } catch (error) {
    console.error('Error updating tenant:', error);

    res.status(500).json({
      success: false,
      message: 'Failed to update tenant'
    });
  }
};


export const listArchivedTenants = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const tenants = await prisma.tenant.findMany({
      where: {
        deletedAt: {
          not: null,
        },
      },
      include: {
        _count: {
          select: {
            users: true,
            courses: true,
          },
        },
      },
      orderBy: {
        deletedAt: 'desc',
      },
    });

    res.status(200).json({
      success: true,
      data: tenants,
    });
  } catch (error: any) {
    console.error('Error listing archived tenants:', error);

    res.status(500).json({
      success: false,
      message: 'Failed to list archived tenants',
    });
  }
};


export const archiveTenant = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const id = req.params.id;

if (typeof id !== 'string' || !id.trim()) {
  res.status(400).json({
    success: false,
    message: 'Invalid tenant ID',
  });
  return;
}

    const tenant = await prisma.tenant.findUnique({
      where: { id },
    });

    if (!tenant) {
      res.status(404).json({
        success: false,
        message: 'Tenant not found',
      });
      return;
    }

    if (tenant.deletedAt !== null) {
      res.status(409).json({
        success: false,
        message: 'Tenant is already archived',
      });
      return;
    }

    const result = await prisma.tenant.updateMany({
      where: {
        id,
        deletedAt: null,
      },
      data: {
        deletedAt: new Date(),
      },
    });

    if (result.count === 0) {
      res.status(409).json({
        success: false,
        message: 'Tenant is already archived',
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Tenant archived successfully',
    });
  } catch (error) {
    console.error('Error archiving tenant:', error);

    res.status(500).json({
      success: false,
      message: 'Failed to archive tenant',
    });
  }
};


export const restoreTenant = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const id = req.params.id;

    if (typeof id !== 'string' || !id.trim()) {
      res.status(400).json({
        success: false,
        message: 'Invalid tenant ID',
      });
      return;
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id },
      select: {
        id: true,
        deletedAt: true,
      },
    });

    if (!tenant) {
      res.status(404).json({
        success: false,
        message: 'Tenant not found',
      });
      return;
    }

    if (tenant.deletedAt === null) {
      res.status(409).json({
        success: false,
        message: 'Tenant is not archived',
      });
      return;
    }

    const result = await prisma.tenant.updateMany({
      where: {
        id,
        deletedAt: { not: null },
      },
      data: {
        deletedAt: null,
      },
    });

    if (result.count === 0) {
      res.status(409).json({
        success: false,
        message: 'Tenant is already restored',
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Tenant restored successfully',
    });
  } catch (error) {
    console.error('Error restoring tenant:', error);

    res.status(500).json({
      success: false,
      message: 'Failed to restore tenant',
    });
  }
};

// Any authenticated user: read the enabled-features map of their own tenant
export const getMyTenantFeatures = async (req: Request, res: Response): Promise<void> => {
  try {
    const tenantId = (req as any).user?.tenantId;
    if (!tenantId) {
      res.status(200).json({ success: true, data: { tenantId: null, enabledFeatures: {} } });
      return;
    }
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, settings: true } });
    const settings = tenant?.settings && typeof tenant.settings === 'object' && !Array.isArray(tenant.settings) ? (tenant.settings as Record<string, any>) : {};
    const enabledFeatures = settings.enabledFeatures && typeof settings.enabledFeatures === 'object' ? settings.enabledFeatures : {};
    res.status(200).json({ success: true, data: { tenantId: tenant?.id ?? null, enabledFeatures } });
  } catch (error) {
    console.error('getMyTenantFeatures error:', error);
    res.status(500).json({ success: false, message: 'Failed to load tenant features' });
  }
};
