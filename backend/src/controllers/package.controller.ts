import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { parsePaginationParams, buildCursorPage } from '../utils/pagination';

/**
 * Helper to ensure a TeacherProfile exists for a user
 */
const getOrCreateTeacherProfile = async (userId: string) => {
  let profile = await prisma.teacherProfile.findUnique({
    where: { userId },
  });

  if (!profile) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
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

    const tenantId = user.tenantId;

if (!tenantId) {
  res.status(403).json({
    success: false,
    message: 'A tenant is required to create packages.',
  });
  return;
}

const teacherProfile = await getOrCreateTeacherProfile(user.userId);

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

    const teacherProfile = await prisma.teacherProfile.findUnique({
      where: { userId: user.userId },
      select: { id: true },
    });

    if (!teacherProfile) {
      if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
        if (user.role === 'ADMIN' && !user.tenantId) {
          res.status(200).json({ success: true, data: [] });
          return;
        }
        const packages = await prisma.package.findMany({
          relationLoadStrategy: 'join',
          where: user.role === 'ADMIN' ? { tenantId: user.tenantId! } : undefined,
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
      relationLoadStrategy: 'join',
      where: { teacherId: teacherProfile.id },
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
export const getPackageById = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;

    const pkg = await prisma.package.findUnique({
      where: { id },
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
          include: {
            course: true,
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

    const pkg: any = await prisma.package.findUnique({
      where: { id },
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
      await prisma.packageCourse.deleteMany({
        where: { packageId: id },
      });

      updateData.courses = {
        create: courseIds.map((courseId: string) => ({
          courseId,
        })),
      };
    }

    const updatedPackage = await prisma.package.update({
      where: { id },
      data: updateData,
      include: {
        courses: {
          include: {
            course: true,
          },
        },
      },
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

    const pkg: any = await prisma.package.findUnique({
      where: { id },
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

    await prisma.package.delete({
      where: { id },
    });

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

    const pkg = await prisma.package.findUnique({
      where: { id },
      include: {
        courses: true,
      },
    });

    if (!pkg) {
      res.status(404).json({ success: false, message: 'Package not found' });
      return;
    }

    const startDate = new Date();
    const endDate = new Date(startDate.getTime() + (pkg.durationDays || 30) * 24 * 60 * 60 * 1000);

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
      });
    }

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

    const pkg = await prisma.package.findUnique({
      where: { id },
      select: {
        id: true,
        tenantId: true,
        teacher: {
          select: { userId: true },
        },
      },
    });

    if (!pkg) {
      res.status(404).json({ success: false, message: 'Package not found' });
      return;
    }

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
      const teacher = await getOrCreateTeacherProfile(user.userId);
      if (teacher) {
        whereClause.package = {
          teacherId: teacher.id,
        };
      }
    } else if (user.tenantId) {
      whereClause.package = {
        tenantId: user.tenantId,
      };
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
        amount: s.paidAmount || s.package?.price || 2500,
        currency: 'LKR',
        status: st as 'active' | 'pending_slip' | 'expired',
        paymentMethod: s.paymentMethod || 'Bank Deposit (Commercial Bank)',
        slipReference: s.bankRefNo || s.receiptNo || 'COMB-TXN-771204',
        slipFileName: s.slipFileName || 'Commercial_Bank_Slip.pdf',
        hasSlip,
        attendanceRate: 95,
      };
    });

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

    const subscriptionId = req.params.subscriptionId as string;
    const { action = 'APPROVE', notes } = req.body;

    const subscription = await prisma.packageSubscription.findUnique({
      where: { id: subscriptionId },
      include: {
        package: {
          include: {
            courses: true,
          },
        },
        student: {
          include: {
            user: true,
          },
        },
      },
    });

    if (!subscription) {
      res.status(404).json({ success: false, message: 'Subscription not found' });
      return;
    }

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
    }

    const studentName = subscription.student?.user
      ? `${subscription.student.user.firstName} ${subscription.student.user.lastName || ''}`.trim()
      : 'Student';

    res.status(200).json({
      success: true,
      message: isApprove
        ? `Bank Deposit Slip Approved! ${studentName}'s subscription is now ACTIVE with full course access.`
        : `Bank deposit slip for ${studentName} was rejected.`,
      data: updated,
    });
  } catch (error: any) {
    console.error('Error verifying bank slip:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};
