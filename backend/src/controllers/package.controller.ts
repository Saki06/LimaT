import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
<<<<<<< HEAD
import { safeLegacyFileReference } from '../utils/legacyFileReference';
import { resolveTenantMutationScope } from '../utils/tenantAccess';

const isRecordId = (value: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
=======
import { parsePaginationParams, buildCursorPage } from '../utils/pagination';
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11

/**
 * Helper to ensure a TeacherProfile exists for a user
 */
const getOrCreateTeacherProfile = async (userId: string, tenantId: string) => {
  let profile = await prisma.teacherProfile.findFirst({ where: { userId, user: { tenantId } } });

  if (!profile) {
    const user = await prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!user) return null;
    const employeeNo = `TUTOR-${userId.substring(0, 8).toUpperCase()}`;
    profile = await prisma.teacherProfile.create({
      data: {
        userId,
        employeeNo,
        specialization: 'General Tutor',
      },
    });
  }

  return profile;
};

/**
 * 1. Create a New Study Package
 * POST /api/packages
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const createPackage = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const {
      title,
      slug,
      description,
      price = 0,
      billingCycle = 'MONTHLY',
      durationDays = 30,
      features,
      isPublished = true,
      courseIds = [],
      teacherId: requestedTeacherId,
    } = req.body;

    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (!title || title.trim() === '') {
      res.status(400).json({ success: false, message: 'Package title is required' });
      return;
    }

    const numericPrice = Number(price);
    if (!Number.isFinite(numericPrice) || numericPrice < 0 || numericPrice > 10_000_000) {
      res.status(400).json({ success: false, message: 'Package price must be a non-negative number up to 10,000,000.' });
      return;
    }

    const numericDuration = Number(durationDays);
    if (!Number.isFinite(numericDuration) || numericDuration <= 0 || numericDuration > 3650) {
      res.status(400).json({ success: false, message: 'Package durationDays must be a positive number (1-3650 days).' });
      return;
    }

    const scope = await resolveTenantMutationScope(req, res);
    if (!scope) return;
    const tenantId = scope.tenantId;
    let teacherProfile;
    if (user.role === 'SUPER_ADMIN') {
      teacherProfile = typeof requestedTeacherId === 'string'
        ? await prisma.teacherProfile.findFirst({ where: { id: requestedTeacherId, user: { tenantId } } })
        : null;
    } else if (user.role === 'ADMIN' && typeof requestedTeacherId === 'string' && requestedTeacherId.trim()) {
      teacherProfile = await prisma.teacherProfile.findFirst({ where: { id: requestedTeacherId.trim(), user: { tenantId } } });
    } else {
      teacherProfile = await getOrCreateTeacherProfile(user.userId, tenantId);
    }
    if (!teacherProfile) {
      res.status(user.role === 'SUPER_ADMIN' ? 400 : 403).json({
        success: false,
        message: 'A teacher in the selected organization is required.',
      });
      return;
    }

const packageSlug = slug
      ? slug.trim().toLowerCase()
      : title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now().toString().slice(-4);

    // If no courseIds provided, automatically create the Course/Subject for this package
    let finalCourseIds: string[] = Array.isArray(courseIds) ? [...courseIds] : [];

    if (finalCourseIds.length === 0) {
      const cleanTitle = title.trim();
      const codeBase = cleanTitle.replace(/[^a-zA-Z0-9]/g, '').substring(0, 6).toUpperCase() || 'PKG';
      const courseCode = `${codeBase}-${Date.now().toString().slice(-4)}`;

      const autoCourse = await prisma.course.create({
        data: {
          tenantId,
          teacherId: teacherProfile.id,
          title: cleanTitle,
          code: courseCode,
          description: description ? description.trim() : `Syllabus & coursework for ${cleanTitle}`,
          syllabus: {
            units: [
              {
                id: `unt_${Date.now()}_1`,
                subjectId: courseCode,
                title: 'Unit 1: Course Overview & Foundation',
                order: 1,
                topics: [
                  {
                    id: `top_${Date.now()}_1`,
                    unitId: `unt_${Date.now()}_1`,
                    title: 'Topic 1: Introduction & Roadmap',
                    description: 'Introductory module and syllabus structure.',
                    order: 1,
                    lessons: [],
                  },
                ],
              },
            ],
          },
        },
      });
      finalCourseIds.push(autoCourse.id);
    }

    const distinctCourseIds = Array.from(new Set(finalCourseIds));
    if (distinctCourseIds.length !== finalCourseIds.length ||
        distinctCourseIds.some((courseId) => typeof courseId !== 'string' || courseId.length > 128)) {
      res.status(400).json({ success: false, message: 'Course selection is invalid.' });
      return;
    }
    const linkedCourses = await prisma.course.findMany({
      where: {
        id: { in: distinctCourseIds },
        tenantId,
        ...(user.role === 'TEACHER' ? { teacherId: teacherProfile.id } : {}),
      },
      select: { id: true },
    });
    if (linkedCourses.length !== distinctCourseIds.length) {
      res.status(404).json({ success: false, message: 'One or more selected courses are not available in this organization.' });
      return;
    }

    const newPackage = await prisma.package.create({
      data: {
        tenantId,
        teacherId: teacherProfile.id,
        title: title.trim(),
        slug: packageSlug,
        description: description ? description.trim() : null,
        price: parseFloat(price.toString()) || 0,
        billingCycle,
        durationDays: parseInt(durationDays.toString(), 10) || 30,
        features: features || [],
        isPublished: Boolean(isPublished),
        courses: {
          create: finalCourseIds.map((courseId: string) => ({
            courseId,
          })),
        },
      },
      include: {
        courses: {
          include: {
            course: {
              select: {
                id: true,
                title: true,
                code: true,
                description: true,
              },
            },
          },
        },
        _count: {
          select: { subscriptions: true },
        },
      },
    });

    res.status(201).json({
      success: true,
      message: 'Study package created successfully',
      data: newPackage,
    });
  } catch (error: any) {
    console.error('Error creating package:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while creating package',
    });
  }
};

/**
 * 2. List All Published Packages (Public / Catalog)
 * GET /api/packages
 */
export const listPackages = async (req: Request, res: Response): Promise<void> => {
  try {
    const { tenantId, teacherId, search } = req.query;
    const { limit: take, cursor, page: pageNumber, skip } = parsePaginationParams(
      req.query as Record<string, any>,
      { defaultLimit: 20, maxLimit: 50 }
    );

    const whereClause: any = {
      isPublished: true,
    };

    if (tenantId) whereClause.tenantId = tenantId as string;
    if (teacherId) whereClause.teacherId = teacherId as string;

    if (search) {
      const searchTerm = (search as string).trim();
      whereClause.OR = [
        { title: { contains: searchTerm, mode: 'insensitive' } },
        { description: { contains: searchTerm, mode: 'insensitive' } },
      ];
    }

    const packageInclude = {
      teacher: {
        select: {
          id: true,
          userId: true,
          specialization: true,
          title: true,
          rating: true,
          isVerified: true,
          district: true,
          city: true,
          publicSlug: true,
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              avatarUrl: true,
            },
          },
        },
      },
      courses: {
        select: {
          courseId: true,
          course: {
            select: {
              id: true,
              title: true,
              code: true,
            },
          },
        },
      },
      _count: {
        select: { subscriptions: true },
      },
    };

    if (cursor) {
      const rows = await prisma.package.findMany({
        relationLoadStrategy: 'join',
        where: whereClause,
        cursor: { id: cursor },
        skip: 1,
        take: take + 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: packageInclude,
      });

      const { items, hasMore, nextCursor } = buildCursorPage(rows, take);

      res.status(200).json({
        success: true,
        data: items,
        pagination: {
          limit: take,
          hasMore,
          nextCursor,
        },
      });
      return;
    }

    const [total, rows] = await Promise.all([
      prisma.package.count({ where: whereClause }),
      prisma.package.findMany({
        relationLoadStrategy: 'join',
        where: whereClause,
        skip,
        take: take + 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: packageInclude,
      }),
    ]);

    const { items, hasMore, nextCursor } = buildCursorPage(rows, take);

    res.status(200).json({
      success: true,
      data: items,
      pagination: {
        total,
        page: pageNumber,
        limit: take,
        totalPages: Math.ceil(total / take),
        hasMore,
        nextCursor,
      },
    });
  } catch (error: any) {
    console.error('Error listing packages:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while listing packages',
    });
  }
};

/**
 * 3. Get Logged-in Tutor's Packages
 * GET /api/packages/my-packages
 * Restricted to: TEACHER
 */
export const getMyPackages = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

<<<<<<< HEAD
    let tenantId = user.tenantId;
    if (user.role === 'SUPER_ADMIN') {
      const selectedTenantId = typeof req.query.tenantId === 'string' ? req.query.tenantId : '';
      const tenant = selectedTenantId
        ? await prisma.tenant.findFirst({ where: { id: selectedTenantId, deletedAt: null }, select: { id: true } })
        : null;
      if (!tenant) {
        res.status(400).json({ success: false, message: 'Select an organization to list its packages.' });
        return;
      }
      tenantId = tenant.id;
    }
    if (!tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    const teacherProfile = user.role === 'TEACHER'
      ? await prisma.teacherProfile.findFirst({ where: { userId: user.userId, user: { tenantId } } })
      : null;
=======
    const teacherProfile = await prisma.teacherProfile.findUnique({
      where: { userId: user.userId },
      select: { id: true },
    });
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11

    if (!teacherProfile) {
      if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
        if (user.role === 'ADMIN' && !user.tenantId) {
          res.status(200).json({ success: true, data: [] });
          return;
        }
        const packages = await prisma.package.findMany({
<<<<<<< HEAD
          where: { tenantId },
=======
          relationLoadStrategy: 'join',
          where: user.role === 'ADMIN' ? { tenantId: user.tenantId! } : undefined,
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
          orderBy: { createdAt: 'desc' },
          include: {
            courses: {
              select: {
                courseId: true,
                course: {
                  select: {
                    id: true,
                    title: true,
                    code: true,
                  },
                },
              },
            },
            _count: {
              select: { subscriptions: true },
            },
          },
        });
        res.status(200).json({ success: true, data: packages });
        return;
      }
      res.status(200).json({ success: true, data: [] });
      return;
    }

    const packages = await prisma.package.findMany({
<<<<<<< HEAD
      where: { tenantId, teacherId: teacherProfile.id },
=======
      relationLoadStrategy: 'join',
      where: { teacherId: teacherProfile.id },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
      orderBy: { createdAt: 'desc' },
      include: {
        courses: {
          select: {
            courseId: true,
            course: {
              select: {
                id: true,
                title: true,
                code: true,
              },
            },
          },
        },
        _count: {
          select: { subscriptions: true },
        },
      },
    });

    res.status(200).json({
      success: true,
      data: packages,
    });
  } catch (error: any) {
    console.error('Error fetching tutor packages:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while fetching your packages',
    });
  }
};

/**
 * 4. Get Single Package by ID
 * GET /api/packages/:id
 */
export const getPackageById = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const user = req.user;
    if (user && user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    const packageIdentity = await prisma.package.findFirst({
      where: {
        id,
        isPublished: true,
        ...(user && user.role !== 'SUPER_ADMIN' ? { tenantId: user.tenantId! } : {}),
      },
      select: { id: true, tenantId: true },
    });

    if (!packageIdentity) {
      res.status(404).json({ success: false, message: 'Package not found' });
      return;
    }

    const pkg = await prisma.package.findFirst({
      where: { id: packageIdentity.id, tenantId: packageIdentity.tenantId, isPublished: true },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
        teacher: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                avatarUrl: true,
              },
            },
          },
        },
        courses: {
          where: { course: { tenantId: packageIdentity.tenantId } },
          include: {
            course: {
              select: { id: true, tenantId: true, title: true, code: true, description: true },
            },
          },
        },
        _count: {
          select: { subscriptions: true },
        },
      },
    });

    if (!pkg) {
      res.status(404).json({ success: false, message: 'Package not found' });
      return;
    }

    res.status(200).json({
      success: true,
      data: pkg,
    });
  } catch (error: any) {
    console.error('Error fetching package:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while fetching package',
    });
  }
};

/**
 * 5. Update Package
 * PUT /api/packages/:id
 * Restricted to: Package Owner (Teacher) or ADMIN
 */
export const updatePackage = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const {
      title,
      description,
      price,
      billingCycle,
      durationDays,
      features,
      isPublished,
      courseIds,
    } = req.body;

    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const pkg: any = await prisma.package.findFirst({
      where: { id, ...(user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId || '' }) },
      include: { teacher: true },
    });

    if (!pkg) {
      res.status(404).json({ success: false, message: 'Package not found' });
      return;
    }

    if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      if (pkg.teacher?.userId !== user.userId) {
        res.status(403).json({ success: false, message: 'Forbidden: You can only edit your own packages' });
        return;
      }
    }

    if (Array.isArray(courseIds)) {
      const distinctCourseIds = Array.from(new Set(courseIds));
      if (distinctCourseIds.length !== courseIds.length || distinctCourseIds.some((courseId) => typeof courseId !== 'string')) {
        res.status(400).json({ success: false, message: 'Course selection is invalid.' });
        return;
      }
      const linkedCourses = await prisma.course.findMany({
        where: {
          id: { in: distinctCourseIds },
          tenantId: pkg.tenantId,
          ...(user.role === 'TEACHER' ? { teacherId: pkg.teacherId } : {}),
        },
        select: { id: true },
      });
      if (linkedCourses.length !== distinctCourseIds.length) {
        res.status(404).json({ success: false, message: 'One or more selected courses are not available in this organization.' });
        return;
      }
    }

    const updateData: any = {};
    if (title !== undefined) updateData.title = title.trim();
    if (description !== undefined) updateData.description = description ? description.trim() : null;
    if (price !== undefined) updateData.price = parseFloat(price.toString()) || 0;
    if (billingCycle !== undefined) updateData.billingCycle = billingCycle;
    if (durationDays !== undefined) updateData.durationDays = parseInt(durationDays.toString(), 10) || 30;
    if (features !== undefined) updateData.features = features;
    if (isPublished !== undefined) updateData.isPublished = Boolean(isPublished);

    // If courseIds were supplied, re-sync junction table
    if (Array.isArray(courseIds)) {
      updateData.courses = {
        create: courseIds.map((courseId: string) => ({
          courseId,
        })),
      };
    }

    const scalarUpdateData = { ...updateData };
    delete scalarUpdateData.courses;
    const updatedPackage = await prisma.$transaction(async (tx) => {
      if (Array.isArray(courseIds)) {
        await tx.packageCourse.deleteMany({ where: { packageId: id } });
        if (courseIds.length > 0) {
          await tx.packageCourse.createMany({ data: courseIds.map((courseId: string) => ({ packageId: id, courseId })) });
        }
      }
      const updated = await tx.package.updateMany({
        where: { id, tenantId: pkg.tenantId },
        data: scalarUpdateData,
      });
      if (updated.count !== 1) throw new Error('Package not found.');
      return tx.package.findFirst({
        where: { id, tenantId: pkg.tenantId },
        include: { courses: { include: { course: true } } },
      });
    });

    res.status(200).json({
      success: true,
      message: 'Package updated successfully',
      data: updatedPackage,
    });
  } catch (error: any) {
    console.error('Error updating package:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while updating package',
    });
  }
};

/**
 * 6. Delete Package
 * DELETE /api/packages/:id
 */
export const deletePackage = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const user = req.user;

    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const pkg: any = await prisma.package.findFirst({
      where: { id, ...(user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId || '' }) },
      include: { teacher: true },
    });

    if (!pkg) {
      res.status(404).json({ success: false, message: 'Package not found' });
      return;
    }

    if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      if (pkg.teacher?.userId !== user.userId) {
        res.status(403).json({ success: false, message: 'Forbidden: You can only delete your own packages' });
        return;
      }
    }

    const deleted = await prisma.package.deleteMany({
      where: { id, tenantId: pkg.tenantId },
    });
    if (deleted.count !== 1) {
      res.status(404).json({ success: false, message: 'Package not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Package deleted successfully',
    });
  } catch (error: any) {
    console.error('Error deleting package:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while deleting package',
    });
  }
};

/**
 * 7. Student Subscribe to Package
 * POST /api/packages/:id/subscribe
 * Restricted to: STUDENT
 * Auto-enrolls student into all courses bundled with this package!
 */
export const subscribeToPackage = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const user = req.user;

    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (user.role !== 'STUDENT' || !user.tenantId) {
      res.status(403).json({ success: false, message: 'Student organization access is required.' });
      return;
    }

    let studentProfile = await prisma.studentProfile.findUnique({
      where: { userId: user.userId },
    });

    if (!studentProfile) {
      const studentIdNo = `STU-${user.userId.substring(0, 8).toUpperCase()}`;
      studentProfile = await prisma.studentProfile.create({
        data: {
          userId: user.userId,
          studentIdNo,
          gradeLevel: 'General Batch',
        },
      });
    }

    const pkg = await prisma.package.findFirst({
      where: { id, tenantId: user.tenantId, isPublished: true },
      include: {
        courses: { include: { course: { select: { id: true, tenantId: true } } } },
      },
    });

    if (!pkg) {
      res.status(404).json({ success: false, message: 'Package not found' });
      return;
    }

    if (pkg.courses.some((item: any) => item.course?.tenantId !== pkg.tenantId)) {
      res.status(409).json({ success: false, message: 'Package course configuration is unavailable.' });
      return;
    }

    if (studentProfile.userId !== user.userId) {
      res.status(403).json({ success: false, message: 'Student ownership could not be verified.' });
      return;
    }
    const startDate = new Date();
    const endDate = new Date(startDate.getTime() + (pkg.durationDays || 30) * 24 * 60 * 60 * 1000);
<<<<<<< HEAD
    const subscription = await prisma.$transaction(async (tx) => {
      const created = await tx.packageSubscription.create({
        data: {
          packageId: id,
          studentId: studentProfile.id,
          status: 'ACTIVE',
          startDate,
          endDate,
          paidAmount: pkg.price,
        },
=======

    // Create Package Subscription
    const subscription = await prisma.packageSubscription.create({
      data: {
        packageId: id,
        studentId: studentProfile.id,
        status: 'ACTIVE',
        startDate,
        endDate,
        paidAmount: pkg.price,
      },
    });

    // Auto-enroll student into all courses bundled in this package in a single batched insert
    if (pkg.courses.length > 0) {
      await prisma.enrollment.createMany({
        data: pkg.courses.map((item) => ({
          courseId: item.courseId,
          studentId: studentProfile.id,
        })),
        skipDuplicates: true,
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
      });
      for (const item of pkg.courses) {
        await tx.enrollment.upsert({
          where: { courseId_studentId: { courseId: item.courseId, studentId: studentProfile.id } },
          create: { courseId: item.courseId, studentId: studentProfile.id },
          update: {},
        });
      }
      return created;
    });

    res.status(201).json({
      success: true,
      message: `Successfully subscribed to "${pkg.title}"! Course access granted.`,
      data: subscription,
    });
  } catch (error: any) {
    console.error('Error subscribing to package:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while subscribing to package',
    });
  }
};

/**
 * 8. Get Subscribers for a Package
 * GET /api/packages/:id/subscribers
 * Restricted to: Package Owner (Teacher) or ADMIN
 */
export const getPackageSubscribers = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const user = req.user;

    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }
    if (!isRecordId(id)) {
      res.status(400).json({ success: false, message: 'Invalid package ID' });
      return;
    }

<<<<<<< HEAD
    const pkg: any = await prisma.package.findFirst({
      where: { id, ...(user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId || undefined }) },
      include: { teacher: true },
=======
    const pkg = await prisma.package.findUnique({
      where: { id },
      select: {
        id: true,
        tenantId: true,
        teacher: {
          select: { userId: true },
        },
      },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    });

    if (!pkg) {
      res.status(404).json({ success: false, message: 'Package not found' });
      return;
    }

<<<<<<< HEAD
    if (user.role === 'TEACHER') {
      if (pkg.tenantId !== user.tenantId || pkg.teacher?.userId !== user.userId) {
        res.status(403).json({ success: false, message: 'Forbidden: You can only view subscribers of your own packages' });
        return;
      }
    }

    const subscribers = await prisma.packageSubscription.findMany({
      where: { packageId: id, student: { user: { tenantId: pkg.tenantId } } },
      orderBy: { createdAt: 'desc' },
      include: {
        student: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                avatarUrl: true,
=======
    const isSuperAdmin = user.role === 'SUPER_ADMIN';
    const isTenantAdmin = user.role === 'ADMIN' && Boolean(user.tenantId) && pkg.tenantId === user.tenantId;
    const isOwningTeacher = user.role === 'TEACHER' && pkg.teacher?.userId === user.userId;

    if (!isSuperAdmin && !isTenantAdmin && !isOwningTeacher) {
      res.status(403).json({
        success: false,
        message: 'Forbidden: You do not have permission to view subscribers for this package',
      });
      return;
    }

    const [subscribers, subsWithSlips] = await Promise.all([
      prisma.packageSubscription.findMany({
        relationLoadStrategy: 'join',
        where: { packageId: id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          packageId: true,
          studentId: true,
          status: true,
          startDate: true,
          endDate: true,
          paidAmount: true,
          paymentMethod: true,
          receiptNo: true,
          bankRefNo: true,
          slipFileName: true,
          paymentNotes: true,
          createdAt: true,
          updatedAt: true,
          student: {
            select: {
              id: true,
              studentIdNo: true,
              gradeLevel: true,
              section: true,
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                  avatarUrl: true,
                },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
              },
            },
          },
        },
      }),
      prisma.packageSubscription.findMany({
        where: {
          packageId: id,
          AND: [{ slipUrl: { not: null } }, { slipUrl: { not: '' } }],
        },
        select: { id: true },
      }),
    ]);

    const slipIdSet = new Set(subsWithSlips.map((s) => s.id));
    const formatted = subscribers.map((sub) => ({
      ...sub,
      hasSlip: slipIdSet.has(sub.id) || Boolean(sub.slipFileName),
    }));

    res.status(200).json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error fetching package subscribers:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while fetching subscribers',
    });
  }
};

/**
 * 9. Get All Subscribers for the Authenticated Teacher's Packages
 * GET /api/packages/teacher/subscribers
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const getAllTeacherSubscribers = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const { status, search } = req.query;

    const whereClause: any = {};

    if (user.role === 'TEACHER') {
      const teacher = user.tenantId ? await getOrCreateTeacherProfile(user.userId, user.tenantId) : null;
      if (!teacher || !user.tenantId) {
        res.status(403).json({ success: false, message: 'Teacher package access is not available' });
        return;
      }
      whereClause.package = { tenantId: user.tenantId, teacherId: teacher.id };
      whereClause.student = { user: { tenantId: user.tenantId } };
    } else if (user.tenantId) {
      whereClause.package = {
        tenantId: user.tenantId,
      };
      whereClause.student = { user: { tenantId: user.tenantId } };
    } else if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ success: false, message: 'Organization access is required' });
      return;
    }

    if (status && typeof status === 'string' && status !== 'all') {
      const s = status.toUpperCase();
      if (s === 'PENDING_SLIP' || s === 'PENDING') {
        whereClause.status = 'PENDING';
      } else if (s === 'ACTIVE') {
        whereClause.status = 'ACTIVE';
      } else if (s === 'EXPIRED') {
        whereClause.status = { in: ['EXPIRED', 'CANCELLED'] };
      }
    }

<<<<<<< HEAD
    let subscriptions = await prisma.packageSubscription.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        package: true,
        student: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                avatarUrl: true,
                tenantId: true,
=======
    const [subscriptions, subsWithSlips] = await Promise.all([
      prisma.packageSubscription.findMany({
        relationLoadStrategy: 'join',
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          studentId: true,
          status: true,
          startDate: true,
          endDate: true,
          paidAmount: true,
          paymentMethod: true,
          bankRefNo: true,
          receiptNo: true,
          slipFileName: true,
          package: {
            select: {
              id: true,
              title: true,
              price: true,
            },
          },
          student: {
            select: {
              id: true,
              gradeLevel: true,
              section: true,
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                  avatarUrl: true,
                },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
              },
            },
          },
        },
      }),
      prisma.packageSubscription.findMany({
        where: {
          ...whereClause,
          AND: [{ slipUrl: { not: null } }, { slipUrl: { not: '' } }],
        },
        select: { id: true },
      }),
    ]);

    const slipIdSet = new Set(subsWithSlips.map((s) => s.id));

    let formatted = subscriptions.map((s: any) => {
      if (s.student?.user?.tenantId !== s.package?.tenantId) return null;
      const st = s.status === 'PENDING' ? 'pending_slip' : s.status === 'ACTIVE' ? 'active' : 'expired';
      const studentName = s.student?.user
        ? `${s.student.user.firstName} ${s.student.user.lastName || ''}`.trim()
        : 'Student Candidate';
      const initials = s.student?.user
        ? `${s.student.user.firstName[0] || 'S'}${(s.student.user.lastName || 'C')[0] || ''}`.toUpperCase()
        : 'SC';

        const studentGrade = s.student?.gradeLevel || 'Student';
        const rawSection = s.student?.section || '';
        const studentStream = rawSection && rawSection !== studentGrade ? rawSection : '';
        const hasSlip = slipIdSet.has(s.id) || Boolean(s.slipFileName) || Boolean(s.bankRefNo);

        return {
          id: s.id,
          studentId: s.studentId,
          studentUserId: s.student?.user?.id || s.studentId,
          studentName,
          studentInitials: initials,
          studentEmail: s.student?.user?.email || '',
          studentAvatarUrl: s.student?.user?.avatarUrl || null,
          avatarColor: 'bg-emerald-600',
          grade: studentGrade,
          stream: studentStream,
          school: s.student?.schoolName || '',
        subscribedDate: s.startDate
          ? new Date(s.startDate).toISOString().split('T')[0]
          : new Date().toISOString().split('T')[0],
        validUntil: s.endDate
          ? new Date(s.endDate).toISOString().split('T')[0]
          : new Date().toISOString().split('T')[0],
        planName: s.package?.title || 'Tutor Masterclass Pass',
        amount: s.paidAmount ?? s.package?.price ?? 0,
        currency: 'LKR',
        status: st as 'active' | 'pending_slip' | 'expired',
<<<<<<< HEAD
        paymentMethod: s.paymentMethod || null,
        slipReference: s.bankRefNo || null,
        bankName: s.bankName || null,
        branchName: s.bankBranch || null,
        depositedAt: s.depositedAt || null,
        slipFileName: s.slipFileName || null,
        slipUrl: safeLegacyFileReference(s.slipUrl),
        attendanceRate: null,
=======
        paymentMethod: s.paymentMethod || 'Bank Deposit (Commercial Bank)',
        slipReference: s.bankRefNo || s.receiptNo || 'COMB-TXN-771204',
        slipFileName: s.slipFileName || 'Commercial_Bank_Slip.pdf',
        hasSlip,
        attendanceRate: 95,
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
      };
    });

    formatted = formatted.filter(Boolean);

    if (search && typeof search === 'string' && search.trim()) {
      const q = search.trim().toLowerCase();
      formatted = formatted.filter(
        (sub: any) =>
          sub.studentName.toLowerCase().includes(q) ||
          (sub.school && sub.school.toLowerCase().includes(q)) ||
          sub.planName.toLowerCase().includes(q)
      );
    }

    res.status(200).json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error fetching teacher subscribers:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 9b. On-Demand Authorized Bank Deposit Slip Retrieval
 * GET /api/packages/subscriptions/:subscriptionId/slip
 * Strictly scoped to: owning TEACHER, owning STUDENT, linked PARENT, tenant ADMIN, or SUPER_ADMIN
 */
export const getSubscriptionSlip = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const subscriptionId = String(req.params.subscriptionId || '').trim();
    if (!subscriptionId) {
      res.status(400).json({ success: false, message: 'Subscription ID is required' });
      return;
    }

    // Verify authorization BEFORE loading the potentially large Base64 slipUrl column
    const subscription = await prisma.packageSubscription.findUnique({
      relationLoadStrategy: 'join',
      where: { id: subscriptionId },
      select: {
        id: true,
        slipFileName: true,
        bankRefNo: true,
        receiptNo: true,
        package: {
          select: {
            tenantId: true,
            teacher: {
              select: { userId: true },
            },
          },
        },
        student: {
          select: {
            userId: true,
            guardian: {
              select: { userId: true },
            },
          },
        },
      },
    });

    if (!subscription) {
      res.status(404).json({ success: false, message: 'Subscription record not found' });
      return;
    }

    const isSuperAdmin = user.role === 'SUPER_ADMIN';
    const isTenantAdmin = user.role === 'ADMIN' && Boolean(user.tenantId) && subscription.package?.tenantId === user.tenantId;
    const isOwningTeacher = user.role === 'TEACHER' && subscription.package?.teacher?.userId === user.userId;
    const isOwningStudent = user.role === 'STUDENT' && subscription.student?.userId === user.userId;
    const isLinkedParent = user.role === 'PARENT' && subscription.student?.guardian?.userId === user.userId;

    if (!isSuperAdmin && !isTenantAdmin && !isOwningTeacher && !isOwningStudent && !isLinkedParent) {
      res.status(403).json({ success: false, message: 'Forbidden: you do not have access to this payment slip.' });
      return;
    }

    const slipRow = await prisma.packageSubscription.findUnique({
      where: { id: subscriptionId },
      select: { slipUrl: true },
    });

    res.status(200).json({
      success: true,
      data: {
        id: subscription.id,
        slipUrl: slipRow?.slipUrl || null,
        slipFileName: subscription.slipFileName || null,
        bankRefNo: subscription.bankRefNo || null,
        receiptNo: subscription.receiptNo || null,
      },
    });
  } catch (error: any) {
    console.error('Error fetching subscription slip:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 10. Verify / Approve or Reject Bank Deposit Slip
 * PATCH /api/packages/subscriptions/:subscriptionId/verify
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const verifyBankSlip = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const subscriptionId = typeof req.params.subscriptionId === 'string' ? req.params.subscriptionId.trim() : '';
    const action = typeof req.body?.action === 'string' ? req.body.action.toUpperCase() : 'APPROVE';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 1000) : '';
    if (!isRecordId(subscriptionId) || !['APPROVE', 'REJECT'].includes(action)) {
      res.status(400).json({ success: false, message: 'A valid subscription and action are required' });
      return;
    }

<<<<<<< HEAD
    let teacherId: string | undefined;
    let selectedTenantId = user.tenantId || undefined;
    if (user.role === 'TEACHER') {
      const teacher = await prisma.teacherProfile.findFirst({ where: { userId: user.userId, user: { tenantId: user.tenantId } }, select: { id: true } });
      if (!teacher || !user.tenantId) {
        res.status(403).json({ success: false, message: 'Teacher package access is not available' });
        return;
      }
      teacherId = teacher.id;
    }
    if (user.role === 'SUPER_ADMIN') {
      selectedTenantId = typeof req.query.tenantId === 'string' ? req.query.tenantId : undefined;
      if (!selectedTenantId) {
        res.status(400).json({ success: false, message: 'Select an organization for this review.' });
        return;
      }
=======
    const isApprove = action.toUpperCase() === 'APPROVE';
    const newStatus = isApprove ? 'ACTIVE' : 'CANCELLED';

    const now = new Date();
    const durationDays = subscription.package?.durationDays || 30;
    const newEndDate = isApprove ? new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000) : subscription.endDate;

    const updated = await prisma.packageSubscription.update({
      where: { id: subscriptionId },
      data: {
        status: newStatus,
        endDate: newEndDate,
        paymentNotes: notes || (isApprove ? 'Bank deposit slip approved by tutor' : 'Bank deposit slip rejected'),
      },
    });

    // If approved, enroll student in all bundled courses in one batched insert; if rejected, remove in one deleteMany
    const bundledCourseIds = (subscription.package?.courses || []).map((item) => item.courseId);
    if (isApprove && bundledCourseIds.length > 0) {
      await prisma.enrollment.createMany({
        data: bundledCourseIds.map((courseId) => ({
          courseId,
          studentId: subscription.studentId,
        })),
        skipDuplicates: true,
      });
    } else if (!isApprove && bundledCourseIds.length > 0) {
      await prisma.enrollment.deleteMany({
        where: {
          courseId: { in: bundledCourseIds },
          studentId: subscription.studentId,
        },
      });
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    }
    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'Organization access is required' });
      return;
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const subscription = await tx.packageSubscription.findFirst({
        where: {
          id: subscriptionId,
          package: {
            tenantId: selectedTenantId,
            ...(teacherId ? { teacherId } : {}),
          },
          student: { user: { tenantId: selectedTenantId } },
        },
        include: {
          package: { include: { courses: { include: { course: { select: { id: true, tenantId: true } } } } } },
          student: { include: { user: { select: { firstName: true, lastName: true, tenantId: true } } } },
        },
      });
      if (!subscription) throw Object.assign(new Error('Subscription not found'), { statusCode: 404 });
      if (subscription.student?.user?.tenantId !== subscription.package?.tenantId) {
        throw Object.assign(new Error('Subscription not found'), { statusCode: 404 });
      }
      if (subscription.status !== 'PENDING') throw Object.assign(new Error('Subscription is no longer awaiting review'), { statusCode: 409 });
      if (subscription.package?.courses?.some((item: any) => item.course?.tenantId !== subscription.package.tenantId)) {
        throw Object.assign(new Error('Package data is inconsistent'), { statusCode: 409 });
      }

      const isApprove = action === 'APPROVE';
      const now = new Date();
      const newEndDate = isApprove
        ? new Date(now.getTime() + Math.max(1, Number(subscription.package.durationDays) || 30) * 24 * 60 * 60 * 1000)
        : subscription.endDate;
      const update = await tx.packageSubscription.updateMany({
        where: { id: subscriptionId, status: 'PENDING' },
        data: {
          status: isApprove ? 'ACTIVE' : 'CANCELLED',
          ...(isApprove ? { startDate: now, endDate: newEndDate } : {}),
          paymentNotes: notes || (isApprove ? 'Payment evidence approved' : 'Payment evidence rejected'),
        },
      });
      if (update.count !== 1) throw Object.assign(new Error('Subscription is no longer awaiting review'), { statusCode: 409 });

      if (isApprove) {
        for (const item of subscription.package?.courses || []) {
          await tx.enrollment.upsert({
            where: { courseId_studentId: { courseId: item.courseId, studentId: subscription.studentId } },
            create: { courseId: item.courseId, studentId: subscription.studentId },
            update: {},
          });
        }
      }
      return {
        id: subscription.id,
        status: isApprove ? 'ACTIVE' : 'CANCELLED',
        studentId: subscription.studentId,
        packageId: subscription.packageId,
        paidAmount: subscription.paidAmount,
        bankRefNo: subscription.bankRefNo,
        endDate: newEndDate,
      };
    });

    res.status(200).json({
      success: true,
      message: action === 'APPROVE' ? 'Payment evidence approved' : 'Payment evidence rejected',
      data: result,
    });
  } catch (error: any) {
    if (error?.statusCode === 404 || error?.statusCode === 409) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    console.error('Payment evidence review failed');
    res.status(500).json({ success: false, message: 'Unable to review payment evidence' });
  }
};
