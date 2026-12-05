import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { resolveTenantMutationScope } from '../utils/tenantAccess';
import { parsePaginationParams, buildCursorPage } from '../utils/pagination';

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
 * 1. Create a New Subject / Course
 * POST /api/courses
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const createCourse = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { title, code, description, syllabus, teacherId } = req.body;
    const user = req.user;

    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (!title || !code || typeof title !== 'string' || !title.trim() || typeof code !== 'string' || !code.trim()) {
      res.status(400).json({
        success: false,
        message: 'Course title and course code are required',
      });
      return;
    }

    const scope = await resolveTenantMutationScope(req, res);
    if (!scope) return;
    const tenantId = scope.tenantId;

// Check if course code already exists in this tenant
    const existing = await prisma.course.findUnique({
      where: {
        tenantId_code: {
          tenantId,
          code: code.trim().toUpperCase(),
        },
      },
    });

    if (existing) {
      res.status(409).json({
        success: false,
        message: `Course with code '${code.trim().toUpperCase()}' already exists in your workspace`,
      });
      return;
    }

    // Determine target teacherProfileId
    let targetTeacherProfileId: string;
    if (user.role === 'SUPER_ADMIN') {
      if (typeof teacherId !== 'string' || !teacherId.trim()) {
        res.status(400).json({ success: false, message: 'A teacher in the selected organization is required.' });
        return;
      }
      targetTeacherProfileId = teacherId.trim();
    } else if (user.role === 'ADMIN' && typeof teacherId === 'string' && teacherId.trim()) {
      targetTeacherProfileId = teacherId.trim();
    } else {
      const teacherProfile = await getOrCreateTeacherProfile(user.userId, tenantId);
      if (!teacherProfile) {
        res.status(403).json({ success: false, message: 'A teacher in this organization is required.' });
        return;
      }
      targetTeacherProfileId = teacherProfile.id;
    }

    const targetTeacher = await prisma.teacherProfile.findFirst({
      where: { id: targetTeacherProfileId, user: { tenantId } },
      select: { id: true },
    });
    if (!targetTeacher) {
      res.status(404).json({ success: false, message: 'Teacher not found in this organization.' });
      return;
    }

    const course = await prisma.course.create({
      data: {
        tenantId,
        teacherId: targetTeacherProfileId,
        title: title.trim(),
        code: code.trim().toUpperCase(),
        description: description ? description.trim() : null,
        syllabus: syllabus || null,
      },
      include: {
        teacher: {
          include: {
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
        _count: {
          select: { enrollments: true },
        },
      },
    });

    res.status(201).json({
      success: true,
      message: 'Course created successfully',
      data: course,
    });
  } catch (error: any) {
    console.error('Error creating course:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while creating course',
    });
  }
};

/**
 * 2. Get All Courses (Public or Filtered by Tenant/Search)
 * GET /api/courses
 */
export const listCourses = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { search, tenantId, teacherId } = req.query;
    const { limit: take, cursor, page: pageNumber, skip } = parsePaginationParams(
      req.query as Record<string, any>,
      { defaultLimit: 20, maxLimit: 50 }
    );

    const whereClause: any = {};

    const user = req.user;
    if (user && user.role !== 'SUPER_ADMIN') {
      if (!user.tenantId) {
        res.status(403).json({ success: false, message: 'An organization is required.' });
        return;
      }
      if (tenantId && tenantId !== user.tenantId && user.role !== 'STUDENT' && user.role !== 'PARENT') {
        res.status(403).json({ success: false, message: 'Not authorized for this organization.' });
        return;
      }
      if (user.role !== 'STUDENT' && user.role !== 'PARENT') {
        whereClause.tenantId = user.tenantId;
      }
      if (user.role === 'TEACHER') {
        const teacher = await prisma.teacherProfile.findFirst({
          where: { userId: user.userId, user: { tenantId: user.tenantId } },
          select: { id: true },
        });
        if (!teacher) {
          res.status(200).json({ success: true, data: [], pagination: { total: 0, page: pageNumber, limit: take, totalPages: 0 } });
          return;
        }
        whereClause.teacherId = teacher.id;
      } else if (user.role === 'STUDENT') {
        const student = await prisma.studentProfile.findFirst({
          where: { userId: user.userId },
          select: { id: true },
        });
        if (!student) {
          res.status(200).json({ success: true, data: [], pagination: { total: 0, page: pageNumber, limit: take, totalPages: 0 } });
          return;
        }
        whereClause.AND = [
          ...(whereClause.AND || []),
          {
            OR: [
              { enrollments: { some: { studentId: student.id } } },
              {
                packageCourses: {
                  some: {
                    package: {
                      isPublished: true,
                      subscriptions: {
                        some: { studentId: student.id, status: 'ACTIVE', endDate: { gte: new Date() } },
                      },
                    },
                  },
                },
              },
            ],
          },
        ];
      } else if (user.role === 'PARENT') {
        const links = await prisma.parentStudentLinkRequest.findMany({
          where: { status: 'ACCEPTED', parent: { userId: user.userId } },
          select: { studentId: true },
        });
        const studentIds = links.map((l) => l.studentId);
        if (studentIds.length === 0) {
          res.status(200).json({ success: true, data: [], pagination: { total: 0, page: pageNumber, limit: take, totalPages: 0 } });
          return;
        }
        whereClause.AND = [
          ...(whereClause.AND || []),
          {
            OR: [
              { enrollments: { some: { studentId: { in: studentIds } } } },
              {
                packageCourses: {
                  some: {
                    package: {
                      isPublished: true,
                      subscriptions: {
                        some: { studentId: { in: studentIds }, status: 'ACTIVE', endDate: { gte: new Date() } },
                      },
                    },
                  },
                },
              },
            ],
          },
        ];
      }
    }

    if (tenantId && (!user || user.role === 'SUPER_ADMIN')) {
      whereClause.tenantId = tenantId as string;
    }

    if (teacherId && (!user || user.role === 'SUPER_ADMIN')) {
      whereClause.teacherId = teacherId as string;
    }

    if (search) {
      const searchTerm = (search as string).trim();
      whereClause.AND = [
        ...(whereClause.AND || []),
        {
          OR: [
            { title: { contains: searchTerm, mode: 'insensitive' } },
            { code: { contains: searchTerm, mode: 'insensitive' } },
            { description: { contains: searchTerm, mode: 'insensitive' } },
          ],
        },
      ];
    }

    const courseSelect = {
      id: true,
      tenantId: true,
      teacherId: true,
      title: true,
      code: true,
      description: true,
      createdAt: true,
      updatedAt: true,
      teacher: {
        select: {
          id: true,
          userId: true,
          specialization: true,
          title: true,
          rating: true,
          isVerified: true,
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
      _count: {
        select: { enrollments: true },
      },
    };

    if (cursor) {
      const rows = await prisma.course.findMany({
        relationLoadStrategy: 'join',
        where: whereClause,
        cursor: { id: cursor },
        skip: 1,
        take: take + 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: courseSelect,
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
      prisma.course.count({ where: whereClause }),
      prisma.course.findMany({
        relationLoadStrategy: 'join',
        where: whereClause,
        skip,
        take: take + 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: courseSelect,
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
    console.error('Error listing courses:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while listing courses',
    });
  }
};

/**
 * 3. Get Logged-in Tutor's Courses
 * GET /api/courses/my-courses
 * Restricted to: TEACHER
 */
export const getMyCourses = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (user.role === 'SUPER_ADMIN') {
      res.status(400).json({ success: false, message: 'Select an organization to list its courses.' });
      return;
    }
    if (!user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    const teacherProfile = user.role === 'TEACHER'
      ? await prisma.teacherProfile.findFirst({ where: { userId: user.userId, user: { tenantId: user.tenantId } } })
      : null;

    if (user.role === 'TEACHER' && !teacherProfile) {
      res.status(200).json({ success: true, data: [] });
      return;
    }

    const courses = await prisma.course.findMany({
      where: user.role === 'TEACHER'
        ? { tenantId: user.tenantId, teacherId: teacherProfile!.id }
        : { tenantId: user.tenantId },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: { enrollments: true },
        },
      },
    });

    res.status(200).json({
      success: true,
      data: courses,
    });
  } catch (error: any) {
    console.error('Error getting tutor courses:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while fetching your courses',
    });
  }
};

/**
 * 4. Get Single Course by ID
 * GET /api/courses/:id
 */
export const getCourseById = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const user = req.user;
    if (user && user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    const course = await prisma.course.findFirst({
      relationLoadStrategy: 'join',
      where: {
        id,
        ...(user && user.role !== 'SUPER_ADMIN' && user.role !== 'STUDENT' && user.role !== 'PARENT' ? { tenantId: user.tenantId! } : {}),
      },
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
                email: true,
                avatarUrl: true,
              },
            },
          },
        },
        _count: {
          select: { enrollments: true },
        },
      },
    });

    if (!course) {
      res.status(404).json({ success: false, message: 'Course not found' });
      return;
    }

    if (user && user.role !== 'SUPER_ADMIN') {
      if (user.role !== 'STUDENT' && user.role !== 'PARENT' && (!user.tenantId || course.tenantId !== user.tenantId)) {
        res.status(404).json({ success: false, message: 'Course not found' });
        return;
      }
      if (user.role === 'TEACHER') {
        const teacher = await prisma.teacherProfile.findFirst({
          where: { id: course.teacherId, userId: user.userId, user: { tenantId: user.tenantId! } },
          select: { id: true },
        });
        if (!teacher) {
          res.status(404).json({ success: false, message: 'Course not found' });
          return;
        }
      } else if (user.role === 'STUDENT' || user.role === 'PARENT') {
        let studentIds: string[] = [];
        if (user.role === 'STUDENT') {
          const student = await prisma.studentProfile.findFirst({
            where: { userId: user.userId },
            select: { id: true },
          });
          if (student) studentIds = [student.id];
        } else {
          const links = await prisma.parentStudentLinkRequest.findMany({
            where: { status: 'ACCEPTED', parent: { userId: user.userId } },
            select: { studentId: true },
          });
          studentIds = links.map((l) => l.studentId);
        }
        const entitled = studentIds.length > 0 && (
          await prisma.enrollment.findFirst({
            where: { studentId: { in: studentIds }, courseId: course.id, course: { tenantId: course.tenantId } },
            select: { id: true },
          }) || await prisma.packageSubscription.findFirst({
            where: {
              studentId: { in: studentIds },
              status: 'ACTIVE',
              endDate: { gte: new Date() },
              package: {
                tenantId: course.tenantId,
                isPublished: true,
                courses: { some: { courseId: course.id, course: { tenantId: course.tenantId } } },
              },
            },
            select: { id: true },
          })
        );
        if (!entitled) {
          res.status(404).json({ success: false, message: 'Course not found' });
          return;
        }
      }
    }

    res.status(200).json({
      success: true,
      data: course,
    });
  } catch (error: any) {
    console.error('Error fetching course:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while fetching course',
    });
  }
};

/**
 * 5. Update Course
 * PUT /api/courses/:id
 * Restricted to: Course Owner (Teacher) or ADMIN
 */
export const updateCourse = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const { title, description, syllabus, code } = req.body;
    const user = req.user;

    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const course: any = await prisma.course.findFirst({
      where: { id, ...(user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId! }) },
      include: { teacher: true },
    });

    if (!course) {
      res.status(404).json({ success: false, message: 'Course not found' });
      return;
    }

    // Authorization: Must be ADMIN or the owner teacher
    if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      if (course.teacher?.userId !== user.userId) {
        res.status(403).json({
          success: false,
          message: 'Forbidden: You can only edit your own courses',
        });
        return;
      }
    }

    const updateData: any = {};
    if (title !== undefined) updateData.title = title.trim();
    if (description !== undefined) updateData.description = description ? description.trim() : null;
    if (syllabus !== undefined) updateData.syllabus = syllabus;
    if (code !== undefined) updateData.code = code.trim().toUpperCase();

    const updated = await prisma.course.updateMany({
      where: { id, ...(user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId! }) },
      data: updateData,
    });
    if (updated.count !== 1) {
      res.status(404).json({ success: false, message: 'Course not found' });
      return;
    }
    const updatedCourse = await prisma.course.findFirst({
      where: { id, ...(user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId! }) },
      include: {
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
      },
    });

    res.status(200).json({
      success: true,
      message: 'Course updated successfully',
      data: updatedCourse,
    });
  } catch (error: any) {
    console.error('Error updating course:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while updating course',
    });
  }
};

/**
 * 6. Delete Course
 * DELETE /api/courses/:id
 * Restricted to: Course Owner (Teacher) or ADMIN
 */
export const deleteCourse = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const user = req.user;

    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const course: any = await prisma.course.findFirst({
      where: { id, ...(user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId! }) },
      include: { teacher: true },
    });

    if (!course) {
      res.status(404).json({ success: false, message: 'Course not found' });
      return;
    }

    // Authorization: Must be ADMIN or the owner teacher
    if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      if (course.teacher?.userId !== user.userId) {
        res.status(403).json({
          success: false,
          message: 'Forbidden: You can only delete your own courses',
        });
        return;
      }
    }

    const deleted = await prisma.course.deleteMany({
      where: { id, ...(user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId! }) },
    });
    if (deleted.count !== 1) {
      res.status(404).json({ success: false, message: 'Course not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Course deleted successfully',
    });
  } catch (error: any) {
    console.error('Error deleting course:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error while deleting course',
    });
  }
};
