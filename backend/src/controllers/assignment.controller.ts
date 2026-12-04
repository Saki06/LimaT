import { Response } from 'express';
import { randomUUID } from 'crypto';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
<<<<<<< HEAD
import { resolveTenantMutationScope } from '../utils/tenantAccess';
import { MAX_ASSIGNMENT_FILE_SIZE } from '../middlewares/privateFileUpload.middleware';
import { PrivateFileError, storePrivateFile, markPrivateFileForDeletion } from '../services/privateFileAssets.service';
import { safeLegacyFileReference } from '../utils/legacyFileReference';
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
 * Helper to ensure a StudentProfile exists for a user
 */
const getOrCreateStudentProfile = async (userId: string) => {
  let profile = await prisma.studentProfile.findUnique({
    where: { userId },
  });

  if (!profile) {
    const studentIdNo = `STU-${userId.substring(0, 8).toUpperCase()}`;
    profile = await prisma.studentProfile.create({
      data: {
        userId,
        studentIdNo,
        gradeLevel: 'Grade 12',
      },
    });
  }

  return profile;
};

const tenantRecordFilter = (user: NonNullable<AuthenticatedRequest['user']>) =>
  user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId || '' };

const teacherProfileForTenant = async (userId: string, tenantId: string) =>
  prisma.teacherProfile.findFirst({ where: { userId, user: { tenantId } }, select: { id: true } });

const teacherOwnsAssignment = async (user: NonNullable<AuthenticatedRequest['user']>, teacherId: string) => {
  if (user.role !== 'TEACHER' || !user.tenantId) return false;
  const teacher = await teacherProfileForTenant(user.userId, user.tenantId);
  return teacher?.id === teacherId;
};

/**
 * 1. Create a New Assignment
 * POST /api/assignments
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const createAssignment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }
    if (!['TEACHER', 'ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
      res.status(403).json({ success: false, message: 'Not authorized to create assignments.' });
      return;
    }

    const {
      title,
      instructions,
      courseId,
      subjectName,
      topicName,
      dueDate,
      maxMarks = 100,
      status = 'PUBLISHED',
      attachmentUrl,
      attachmentName,
      teacherId: requestedTeacherId,
    } = req.body;

    if (attachmentUrl !== undefined && attachmentUrl !== null && attachmentUrl !== '') {
      res.status(400).json({ success: false, message: 'Client-supplied attachment URLs are not accepted. Upload the file through the private assignment attachment endpoint.' });
      return;
    }

    const scope = await resolveTenantMutationScope(req, res);
    if (!scope) return;
    const tenantId = scope.tenantId;

    if (!title || !title.trim()) {
      res.status(400).json({ success: false, message: 'Assignment title is required' });
      return;
    }

    const numericMaxMarks = Number(maxMarks);
    if (!Number.isFinite(numericMaxMarks) || numericMaxMarks <= 0 || numericMaxMarks > 10000) {
      res.status(400).json({ success: false, message: 'Assignment maxMarks must be a positive number (1-10000).' });
      return;
    }

    const teacher = user.role === 'SUPER_ADMIN'
      ? (typeof requestedTeacherId === 'string'
          ? await prisma.teacherProfile.findFirst({ where: { id: requestedTeacherId, user: { tenantId } } })
          : null)
      : user.role === 'ADMIN' && typeof requestedTeacherId === 'string' && requestedTeacherId.trim()
        ? await prisma.teacherProfile.findFirst({ where: { id: requestedTeacherId.trim(), user: { tenantId } } })
        : await getOrCreateTeacherProfile(user.userId, tenantId);
    if (!teacher) {
      res.status(user.role === 'SUPER_ADMIN' ? 400 : 403).json({ success: false, message: 'A teacher in the selected organization is required.' });
      return;
    }

    // Validate courseId if provided
    let finalCourseId: string | null = null;
    let resolvedSubjectName = subjectName;

    if (courseId) {
      const course = await prisma.course.findFirst({ where: {
        id: courseId,
        tenantId,
        ...(user.role === 'TEACHER' ? { teacherId: teacher.id } : {}),
      } });
      if (!course) {
        res.status(404).json({ success: false, message: 'Course not found in this organization.' });
        return;
      }
      finalCourseId = course.id;
      if (!resolvedSubjectName) resolvedSubjectName = course.title;
    }

    let parsedDueDate: Date | null = null;
    if (dueDate) {
      const d = new Date(dueDate);
      if (isNaN(d.getTime())) {
        res.status(400).json({ success: false, message: 'Invalid dueDate format.' });
        return;
      }
      parsedDueDate = d;
    }

    const assignment = await prisma.assignment.create({
      data: {
        tenantId,
        teacherId: teacher.id,
        courseId: finalCourseId,
        subjectName: resolvedSubjectName || 'Combined Mathematics',
        title: title.trim(),
        instructions: instructions?.trim() || null,
        topicName: topicName?.trim() || 'General Topic',
        dueDate: parsedDueDate,
        maxMarks: Number(maxMarks) || 100,
        status: status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED',
        attachmentUrl: null,
        attachmentName: null,
      },
      include: {
        course: {
          select: { id: true, title: true, code: true },
        },
        teacher: {
          include: {
            user: {
              select: { firstName: true, lastName: true, avatarUrl: true },
            },
          },
        },
      },
    });

    res.status(201).json({
      success: true,
      message: 'Assignment created successfully',
      data: {
        ...assignment,
        submissionsCount: 0,
        pendingReviewCount: 0,
      },
    });
  } catch (error: any) {
    console.error('Error creating assignment:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 2. Get All Assignments (Filtered by tenant, course, role)
 * GET /api/assignments
 */
export const getAssignments = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const { courseId, status, subjectName, search } = req.query;
    const { limit: take, cursor } = parsePaginationParams(
      req.query as Record<string, any>,
      { defaultLimit: 50, maxLimit: 100 }
    );

    let tenantId = user.tenantId;
    if (user.role === 'SUPER_ADMIN') {
      const selectedTenantId = typeof req.query.tenantId === 'string' ? req.query.tenantId : undefined;
      if (selectedTenantId) {
        const selectedTenant = await prisma.tenant.findFirst({ where: { id: selectedTenantId, deletedAt: null }, select: { id: true } });
        if (!selectedTenant) {
          res.status(404).json({ success: false, message: 'Organization not found.' });
          return;
        }
        tenantId = selectedTenant.id;
      } else {
        res.status(400).json({ success: false, message: 'Select an organization.' });
        return;
      }
    } else if (!tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    } else if (req.query.tenantId && req.query.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'Not authorized for this organization.' });
      return;
    }

    const whereClause: any = {
<<<<<<< HEAD
      ...(tenantId ? { tenantId } : {}),
      // Quizzes have dedicated, role-aware read projections in quiz.routes.ts.
      topicName: { not: 'ONLINE_QUIZ' },
=======
      ...(tenantId && user.role !== 'STUDENT' ? { tenantId } : {}),
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    };

    if (status && typeof status === 'string') {
      whereClause.status = status.toUpperCase();
    } else if (user.role === 'STUDENT') {
      whereClause.status = 'PUBLISHED';
    }

    if (courseId && typeof courseId === 'string') {
      whereClause.courseId = courseId;
    }

    if (subjectName && typeof subjectName === 'string') {
      whereClause.subjectName = {
        contains: subjectName,
        mode: 'insensitive',
      };
    }

    if (search && typeof search === 'string') {
      whereClause.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { topicName: { contains: search, mode: 'insensitive' } },
        { instructions: { contains: search, mode: 'insensitive' } },
      ];
    }

    // If teacher, optionally filter by teacher's profile
    if (user.role === 'TEACHER') {
<<<<<<< HEAD
      const teacher = tenantId ? await teacherProfileForTenant(user.userId, tenantId) : null;
      if (!teacher) {
        res.status(200).json({ success: true, data: [] });
        return;
=======
      const teacher = await prisma.teacherProfile.findUnique({
        where: { userId: user.userId },
        select: { id: true },
      });
      if (teacher) {
        whereClause.teacherId = teacher.id;
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
      }
      whereClause.teacherId = teacher.id;
    }

    // For student, identify student profile and filter strictly by enrollments / subscriptions
    let studentProfileId: string | null = null;
    if (user.role === 'STUDENT') {
<<<<<<< HEAD
      if (!tenantId) {
        res.status(403).json({ success: false, message: 'An organization is required.' });
        return;
      }
      const student = await prisma.studentProfile.findFirst({
        where: { userId: user.userId, user: { tenantId } },
=======
      const student = await prisma.studentProfile.findUnique({
        where: { userId: user.userId },
        select: { id: true },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
      });
      if (!student) {
        res.status(200).json({
          success: true,
          data: [],
          pagination: { limit: take, hasMore: false, nextCursor: null },
        });
        return;
      }
      studentProfileId = student.id;

<<<<<<< HEAD
      // 1. Direct course enrollments
      const enrollments = await prisma.enrollment.findMany({
        where: { studentId: student.id, course: { tenantId } },
        select: { courseId: true },
      });
      const enrolledCourseIds = enrollments.map((e) => e.courseId);

      // 2. Active package subscriptions
      const activeSubs = await prisma.packageSubscription.findMany({
        where: {
          studentId: student.id,
          status: 'ACTIVE',
          endDate: { gte: new Date() },
          package: { tenantId },
        },
        include: {
          package: {
            include: {
              courses: { select: { courseId: true } },
=======
      // Parallelize direct course enrollments & active package subscriptions (omitting slipUrl)
      const [enrollments, activeSubs] = await Promise.all([
        prisma.enrollment.findMany({
          where: { studentId: student.id },
          select: {
            courseId: true,
            course: { select: { teacherId: true } },
          },
        }),
        prisma.packageSubscription.findMany({
          relationLoadStrategy: 'join',
          where: {
            studentId: student.id,
            status: 'ACTIVE',
            endDate: { gte: new Date() },
          },
          select: {
            package: {
              select: {
                teacherId: true,
                courses: { select: { courseId: true } },
              },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
            },
          },
        }),
      ]);
      const enrolledCourseIds = enrollments.map((e) => e.courseId);
      const enrolledTeacherIds = enrollments
        .map((e) => e.course?.teacherId)
        .filter((id): id is string => Boolean(id));

      const subscribedCourseIds: string[] = [];
      const subscribedTeacherIds: string[] = [];
      activeSubs.forEach((sub) => {
        if (sub.package?.teacherId) {
          subscribedTeacherIds.push(sub.package.teacherId);
        }
        sub.package?.courses?.forEach((pc) => {
          subscribedCourseIds.push(pc.courseId);
        });
      });

      const allowedCourseIds = Array.from(new Set([...enrolledCourseIds, ...subscribedCourseIds]));
      const allowedTeacherIds = Array.from(new Set([...enrolledTeacherIds, ...subscribedTeacherIds]));

      if (allowedCourseIds.length === 0 && allowedTeacherIds.length === 0) {
        res.status(200).json({
          success: true,
          data: [],
          pagination: { limit: take, hasMore: false, nextCursor: null },
        });
        return;
      }

      const accessConditions: any[] = [];
      if (allowedCourseIds.length > 0) {
        accessConditions.push({ courseId: { in: allowedCourseIds } });
      }
      if (allowedTeacherIds.length > 0) {
        accessConditions.push({
          AND: [{ courseId: null }, { teacherId: { in: allowedTeacherIds } }],
        });
      }

      whereClause.AND = [
        ...(whereClause.AND || []),
        { OR: accessConditions },
      ];
    }

    let assignmentRows: any[];

    if (studentProfileId) {
      // Student list view: fetch ONLY this student's own submission (preserving full submission access)
      assignmentRows = await prisma.assignment.findMany({
        relationLoadStrategy: 'join',
        where: whereClause,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        take: take + 1,
        include: {
          course: {
            select: { id: true, title: true, code: true },
          },
          teacher: {
            select: {
              id: true,
              user: {
                select: { firstName: true, lastName: true, avatarUrl: true },
              },
            },
          },
          submissions: {
            where: { studentId: studentProfileId },
            select: {
              id: true,
              studentId: true,
              status: true,
              marksObtained: true,
              teacherFeedback: true,
              submittedAt: true,
              markedAt: true,
              textContent: true,
              fileAttachmentName: true,
              fileAttachmentUrl: true,
            },
          },
        },
<<<<<<< HEAD
        submissions: {
          ...(studentProfileId ? { where: { studentId: studentProfileId } } : {}),
          select: {
            id: true,
            studentId: true,
            status: true,
            marksObtained: true,
            teacherFeedback: true,
            submittedAt: true,
            markedAt: true,
            textContent: true,
            fileAttachmentName: true,
            fileAttachmentUrl: true,
=======
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
    } else {
      // Teacher / Admin / Staff list view: NEVER load submission textContent or fileAttachmentUrl blobs.
      // Single joined query uses _count for total submissions and selects only ungraded submission IDs
      // (avoids an extra sequential groupBy DB round trip).
      assignmentRows = await prisma.assignment.findMany({
        relationLoadStrategy: 'join',
        where: whereClause,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        take: take + 1,
        include: {
          course: {
            select: { id: true, title: true, code: true },
          },
          teacher: {
            select: {
              id: true,
              user: {
                select: { firstName: true, lastName: true, avatarUrl: true },
              },
            },
          },
          _count: {
            select: { submissions: true },
          },
          submissions: {
            where: { marksObtained: null },
            select: { id: true },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
    }

    const { items: assignments, hasMore, nextCursor } = buildCursorPage(assignmentRows, take);

    const formatted = assignments.map((asg: any) => {
      const totalSubs = studentProfileId
        ? (asg.submissions?.length || 0)
        : (asg._count?.submissions || 0);
      const pendingReview = studentProfileId
        ? (asg.submissions?.filter((s: any) => s.marksObtained === null || s.marksObtained === undefined).length || 0)
        : (asg.submissions?.length || 0);
      const mySubmission = studentProfileId
        ? asg.submissions?.find((s: any) => s.studentId === studentProfileId) || null
        : null;

      return {
        id: asg.id,
        courseId: asg.courseId || '',
        subjectName: asg.subjectName || asg.course?.title || 'Combined Mathematics',
        title: asg.title,
        instructions: asg.instructions || '',
        topicName: asg.topicName || 'General Topic',
        maxMarks: asg.maxMarks,
        dueDate: asg.dueDate ? asg.dueDate.toISOString() : '',
        status: asg.status.toLowerCase(),
        attachmentName: asg.attachmentName || undefined,
        attachmentUrl: safeLegacyFileReference(asg.attachmentUrl) || undefined,
        submissionsCount: totalSubs,
        pendingReviewCount: pendingReview,
        teacherName: asg.teacher?.user ? `${asg.teacher.user.firstName} ${asg.teacher.user.lastName}` : 'Teacher',
        createdAt: asg.createdAt.toISOString(),
        mySubmission,
      };
    });

    res.status(200).json({
      success: true,
      data: formatted,
      pagination: {
        limit: take,
        hasMore,
        nextCursor,
      },
    });
  } catch (error: any) {
    console.error('Error fetching assignments:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 3. Get Single Assignment by ID
 * GET /api/assignments/:id
 */
export const getAssignmentById = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;

<<<<<<< HEAD
    if (user.role === 'PARENT') {
      res.status(403).json({ success: false, message: 'Parent access to assignment records is not available here.' });
      return;
    }

    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    const assignment = await prisma.assignment.findFirst({
      where: { id, ...tenantRecordFilter(user) },
=======
    // Phase 3: For STUDENT callers, resolve studentProfile.id upfront so SQL filters
    // submissions directly instead of loading every student's submission into memory.
    let studentProfileId: string | null = null;
    if (user.role === 'STUDENT') {
      const student = await prisma.studentProfile.findUnique({
        where: { userId: user.userId },
        select: { id: true },
      });
      studentProfileId = student?.id ?? null;
    }

    const assignment = await prisma.assignment.findUnique({
      relationLoadStrategy: 'join',
      where: { id },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
      include: {
        course: true,
        teacher: {
          include: {
            user: {
              select: { firstName: true, lastName: true, avatarUrl: true },
            },
          },
        },
        submissions: {
          where: user.role === 'STUDENT'
            ? { studentId: studentProfileId ?? '__no_student_profile__' }
            : undefined,
          include: {
            student: {
              include: {
                user: {
                  select: { firstName: true, lastName: true, email: true, avatarUrl: true },
                },
              },
            },
          },
          orderBy: { submittedAt: 'desc' },
        },
      },
    });

<<<<<<< HEAD
    if (!assignment || assignment.topicName === 'ONLINE_QUIZ') {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    if (user.role === 'TEACHER' && !(await teacherOwnsAssignment(user, assignment.teacherId))) {
=======
    if (!assignment || (user.role !== 'STUDENT' && assignment.tenantId !== user.tenantId)) {
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    // If student, verify access (submissions are already SQL-filtered to this student)
    if (user.role === 'STUDENT') {
<<<<<<< HEAD
      const student = await prisma.studentProfile.findFirst({
        where: { userId: user.userId, user: { tenantId: assignment.tenantId } },
      });
      if (!student) {
=======
      if (!studentProfileId) {
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
        res.status(403).json({ success: false, message: 'You do not have access to this assignment' });
        return;
      }

<<<<<<< HEAD
      let hasAccess = false;
      if (assignment.courseId) {
        const enrollment = await prisma.enrollment.findFirst({
          where: { studentId: student.id, courseId: assignment.courseId, course: { tenantId: assignment.tenantId } },
        });
        if (enrollment) {
          hasAccess = true;
        }
      }
=======
      const enrollmentOr: any[] = assignment.courseId
        ? [{ courseId: assignment.courseId }]
        : [{ course: { teacherId: assignment.teacherId } }];
      const orConditions: any[] = assignment.courseId
        ? [{ package: { courses: { some: { courseId: assignment.courseId } } } }]
        : [{ package: { teacherId: assignment.teacherId } }];
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11

      const [enrollment, activeSub] = await Promise.all([
        prisma.enrollment.findFirst({
          where: { studentId: studentProfileId, OR: enrollmentOr },
          select: { id: true },
        }),
        prisma.packageSubscription.findFirst({
          where: {
            studentId: studentProfileId,
            status: 'ACTIVE',
            endDate: { gte: new Date() },
            package: { tenantId: assignment.tenantId },
            OR: orConditions,
          },
          select: { id: true },
        }),
      ]);

      if (!enrollment && !activeSub) {
        res.status(403).json({ success: false, message: 'You do not have access to this assignment' });
        return;
      }
    }

    res.status(200).json({
      success: true,
      data: assignment,
    });
  } catch (error: any) {
    console.error('Error fetching assignment by id:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 4. Update Assignment
 * PUT /api/assignments/:id
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const updateAssignment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;
    const {
      title,
      instructions,
      courseId,
      subjectName,
      topicName,
      dueDate,
      maxMarks,
      status,
      attachmentUrl,
      attachmentName,
    } = req.body;

    const existing = await prisma.assignment.findFirst({
      where: { id, ...tenantRecordFilter(user) },
    });

    if (!existing || existing.topicName === 'ONLINE_QUIZ') {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    if (user.role === 'TEACHER' && !(await teacherOwnsAssignment(user, existing.teacherId))) {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    if ((attachmentUrl !== undefined && attachmentUrl !== existing.attachmentUrl) ||
        (attachmentName !== undefined && attachmentName !== existing.attachmentName)) {
      res.status(400).json({ success: false, message: 'Assignment attachments must be uploaded through the private attachment endpoint.' });
      return;
    }

    let finalCourseId: string | null = existing.courseId;
    let resolvedSubjectName = subjectName !== undefined ? subjectName : existing.subjectName;

    if (courseId !== undefined) {
      if (courseId) {
        const course = await prisma.course.findFirst({
          where: { id: courseId, tenantId: existing.tenantId, ...(user.role === 'TEACHER' ? { teacherId: existing.teacherId } : {}) },
        });
        if (!course) {
          res.status(404).json({ success: false, message: 'Course not found in this organization.' });
          return;
        }
        finalCourseId = course.id;
        if (!subjectName) resolvedSubjectName = course.title;
      } else {
        finalCourseId = null;
      }
    }

    let parsedDueDate: Date | null = existing.dueDate;
    if (dueDate !== undefined) {
      if (dueDate) {
        const d = new Date(dueDate);
        parsedDueDate = !isNaN(d.getTime()) ? d : null;
      } else {
        parsedDueDate = null;
      }
    }

    const updated = await prisma.assignment.updateMany({
      where: { id, tenantId: existing.tenantId },
      data: {
        title: title !== undefined ? title.trim() : existing.title,
        instructions: instructions !== undefined ? instructions?.trim() : existing.instructions,
        courseId: finalCourseId,
        subjectName: resolvedSubjectName,
        topicName: topicName !== undefined ? topicName?.trim() : existing.topicName,
        dueDate: parsedDueDate,
        maxMarks: maxMarks !== undefined ? Number(maxMarks) : existing.maxMarks,
        status: status ? (status.toUpperCase() as any) : existing.status,
        attachmentUrl: safeLegacyFileReference(existing.attachmentUrl),
        attachmentName: existing.attachmentName,
      },
    });
    if (updated.count !== 1) {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }
    const updatedRecord = await prisma.assignment.findFirst({ where: { id, tenantId: existing.tenantId }, include: { course: { select: { id: true, title: true, code: true } } } });

    res.status(200).json({
      success: true,
      message: 'Assignment updated successfully',
      data: updatedRecord,
    });
  } catch (error: any) {
    console.error('Error updating assignment:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 5. Delete Assignment
 * DELETE /api/assignments/:id
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const deleteAssignment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;

    const existing = await prisma.assignment.findFirst({
      where: { id, ...tenantRecordFilter(user) },
    });

    if (!existing || existing.topicName === 'ONLINE_QUIZ') {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    if (user.role === 'TEACHER' && !(await teacherOwnsAssignment(user, existing.teacherId))) {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    const deleted = await prisma.$transaction(async (tx) => {
      const submissions = await tx.assignmentSubmission.findMany({ where: { assignmentId: id }, select: { id: true } });
      const result = await tx.assignment.deleteMany({ where: { id, tenantId: existing.tenantId } });
      if (result.count !== 1) return false;
      await tx.fileAsset.updateMany({
        where: { tenantId: existing.tenantId, entityType: 'ASSIGNMENT', entityId: id, category: 'ASSIGNMENT_ATTACHMENT', status: { in: ['AVAILABLE', 'PENDING'] } },
        data: { status: 'DELETE_PENDING' },
      });
      if (submissions.length) {
        await tx.fileAsset.updateMany({
          where: { tenantId: existing.tenantId, entityType: 'ASSIGNMENT_SUBMISSION', entityId: { in: submissions.map((submission) => submission.id) }, category: 'ASSIGNMENT_SUBMISSION', status: { in: ['AVAILABLE', 'PENDING'] } },
          data: { status: 'DELETE_PENDING' },
        });
      }
      return true;
    });
    if (!deleted) {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Assignment deleted successfully',
    });
  } catch (error: any) {
    console.error('Error deleting assignment:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 6. Submit an Assignment
 * POST /api/assignments/:id/submit
 * Restricted to: STUDENT
 */
export const submitAssignment = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  let uploadedAssetId: string | undefined;
  let uploadTenantId: string | undefined;
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = typeof (req.params.id || req.params.assignmentId) === 'string' ? String(req.params.id || req.params.assignmentId).trim() : '';
    if (!id) {
      res.status(400).json({ success: false, message: 'Invalid assignment ID' });
      return;
    }

    const { textContent, fileAttachmentUrl, fileAttachmentName } = req.body;
    const file = (req as any).file as Express.Multer.File | undefined;

    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const assignmentTenantId = user.role === 'SUPER_ADMIN' ? undefined : user.tenantId!;

    const assignment = await prisma.assignment.findFirst({
      where: { id, ...(assignmentTenantId ? { tenantId: assignmentTenantId } : {}) },
    });

<<<<<<< HEAD
    if (!assignment || assignment.topicName === 'ONLINE_QUIZ') {
=======
    if (
      !assignment ||
      assignment.topicName === 'ONLINE_QUIZ' ||
      (user.role !== 'STUDENT' && user.tenantId && assignment.tenantId !== user.tenantId)
    ) {
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    const actualAssignmentId = assignment.id;

    const student = await getOrCreateStudentProfile(user.userId);
    if (!student) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

<<<<<<< HEAD
    if (assignment.courseId) {
      const [enrollment, subscription] = await Promise.all([
        prisma.enrollment.findFirst({
          where: { studentId: student.id, courseId: assignment.courseId, course: { tenantId: assignment.tenantId } },
=======
    if (user.role === 'STUDENT') {
      const enrollmentOr: any[] = assignment.courseId
        ? [{ courseId: assignment.courseId }]
        : [{ course: { teacherId: assignment.teacherId } }];
      const subOr: any[] = assignment.courseId
        ? [{ package: { courses: { some: { courseId: assignment.courseId } } } }]
        : [{ package: { teacherId: assignment.teacherId } }];
      const [enrollment, activeSub] = await Promise.all([
        prisma.enrollment.findFirst({
          where: { studentId: student.id, OR: enrollmentOr },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
          select: { id: true },
        }),
        prisma.packageSubscription.findFirst({
          where: {
            studentId: student.id,
            status: 'ACTIVE',
            endDate: { gte: new Date() },
<<<<<<< HEAD
            package: {
              tenantId: assignment.tenantId,
              OR: [
                { teacherId: assignment.teacherId },
                { courses: { some: { courseId: assignment.courseId, course: { tenantId: assignment.tenantId } } } },
              ],
=======
            OR: subOr,
          },
          select: { id: true },
        }),
      ]);
      if (!enrollment && !activeSub) {
        res.status(403).json({ success: false, message: 'You do not have access to this assignment' });
        return;
      }
    }

    const submission = await (prisma.assignmentSubmission as any).upsert({
      where: {
        assignmentId_studentId: {
          assignmentId: actualAssignmentId,
          studentId: student.id,
        },
      },
      create: {
        assignmentId: actualAssignmentId,
        studentId: student.id,
        textContent: textContent || null,
        fileAttachmentUrl: fileAttachmentUrl || null,
        fileAttachmentName: fileAttachmentName || null,
        status: 'SUBMITTED',
        submittedAt: new Date(),
      },
      update: {
        textContent: textContent || null,
        fileAttachmentUrl: fileAttachmentUrl || null,
        fileAttachmentName: fileAttachmentName || null,
        status: 'SUBMITTED',
        submittedAt: new Date(),
      },
      include: {
        student: {
          include: {
            user: {
              select: { firstName: true, lastName: true, avatarUrl: true },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
            },
          },
          select: { id: true },
        }),
      ]);
      if (!enrollment && !subscription) {
        res.status(403).json({ success: false, message: 'You are not enrolled in this assignment.' });
        return;
      }
    } else {
      const teacherSubscription = await prisma.packageSubscription.findFirst({
        where: {
          studentId: student.id, status: 'ACTIVE', endDate: { gte: new Date() },
          package: { tenantId: assignment.tenantId, teacherId: assignment.teacherId },
        }, select: { id: true },
      });
      if (!teacherSubscription) {
        res.status(403).json({ success: false, message: 'You are not enrolled in this assignment.' });
        return;
      }
    }

    const existingSubmission = await prisma.assignmentSubmission.findFirst({ where: { assignmentId: actualAssignmentId, studentId: student.id } });
    if (!file && fileAttachmentUrl !== undefined && fileAttachmentUrl !== existingSubmission?.fileAttachmentUrl) {
      res.status(400).json({ success: false, message: 'Client-supplied submission file URLs are not accepted. Upload a file through the submission form.' });
      return;
    }
    if (!file && fileAttachmentName !== undefined && fileAttachmentName !== existingSubmission?.fileAttachmentName) {
      res.status(400).json({ success: false, message: 'Submission filenames are determined by the uploaded file.' });
      return;
    }
    if (file && (fileAttachmentUrl !== undefined || fileAttachmentName !== undefined && fileAttachmentName !== file.originalname)) {
      res.status(400).json({ success: false, message: 'Do not provide file URLs or filenames with an upload.' });
      return;
    }

    const submissionId = existingSubmission?.id || randomUUID();
    uploadTenantId = assignment.tenantId;
    const stored = file ? await storePrivateFile({
      file,
      tenantId: assignment.tenantId,
      uploaderId: user.userId,
      category: 'ASSIGNMENT_SUBMISSION',
      entityType: 'ASSIGNMENT_SUBMISSION',
      entityId: submissionId,
      keyPrefix: `tenants/${assignment.tenantId}/assignment-submissions/${submissionId}`,
      maxBytes: MAX_ASSIGNMENT_FILE_SIZE,
      allowedMimeTypes: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png', 'image/webp'],
    }) : null;
    if (stored) uploadedAssetId = stored.assetId;
    const fileUrl = stored ? `/api/assignments/submissions/${submissionId}/file` : existingSubmission?.fileAttachmentUrl || null;
    const fileName = stored ? stored.verified.displayName : existingSubmission?.fileAttachmentName || null;
    const submission = await prisma.$transaction(async (tx) => {
      const saved = await (tx.assignmentSubmission as any).upsert({
        where: { assignmentId_studentId: { assignmentId: actualAssignmentId, studentId: student.id } },
        create: {
          id: submissionId,
          assignmentId: actualAssignmentId,
          studentId: student.id,
          textContent: textContent || null,
          fileAttachmentUrl: fileUrl,
          fileAttachmentName: fileName,
          status: 'SUBMITTED',
          submittedAt: new Date(),
        },
        update: {
          textContent: textContent || null,
          ...(stored ? { fileAttachmentUrl: fileUrl, fileAttachmentName: fileName } : {}),
          status: 'SUBMITTED',
          submittedAt: new Date(),
        },
        include: { student: { include: { user: { select: { firstName: true, lastName: true, avatarUrl: true } } } } },
      });
      if (stored) {
        await tx.fileAsset.updateMany({ where: { tenantId: assignment.tenantId, entityType: 'ASSIGNMENT_SUBMISSION', entityId: saved.id, category: 'ASSIGNMENT_SUBMISSION', status: 'AVAILABLE', id: { not: stored.assetId } }, data: { status: 'DELETE_PENDING' } });
        await tx.fileAsset.update({ where: { id: stored.assetId }, data: { entityId: saved.id, status: 'AVAILABLE' } });
      }
      return saved;
    });

    res.status(200).json({
      success: true,
      message: 'Assignment submitted successfully',
      data: { ...submission, fileAttachmentUrl: safeLegacyFileReference(submission.fileAttachmentUrl) },
    });
  } catch (error: any) {
    if (uploadedAssetId && uploadTenantId) await markPrivateFileForDeletion(uploadedAssetId, uploadTenantId).catch(() => undefined);
    console.error('Error submitting assignment:', error);
    const statusCode = error instanceof PrivateFileError ? error.statusCode : 500;
    res.status(statusCode).json({ success: false, message: error instanceof PrivateFileError ? error.message : 'The assignment submission could not be saved.' });
  }
};

/**
 * 7. Grade an Assignment Submission
 * PATCH /api/assignments/submissions/:submissionId/grade
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const gradeSubmission = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const submissionId = req.params.submissionId as string;
    const { marksObtained, teacherFeedback, status = 'MARKED' } = req.body;

    const submission = await (prisma.assignmentSubmission as any).findFirst({
      where: { id: submissionId, assignment: tenantRecordFilter(user) },
      include: {
        assignment: true,
      },
    });

    if (
      !submission ||
      submission.assignment?.topicName === 'ONLINE_QUIZ' ||
      (user.tenantId && submission.assignment?.tenantId && submission.assignment.tenantId !== user.tenantId)
    ) {
      res.status(404).json({ success: false, message: 'Submission not found' });
      return;
    }

    if (user.role === 'TEACHER' && !(await teacherOwnsAssignment(user, submission.assignment.teacherId))) {
      res.status(404).json({ success: false, message: 'Submission not found' });
      return;
    }

    const numericMarks = marksObtained !== undefined ? parseFloat(marksObtained) : null;

    if (numericMarks !== null && (numericMarks < 0 || numericMarks > submission.assignment.maxMarks)) {
      res.status(400).json({
        success: false,
        message: `Marks must be between 0 and ${submission.assignment.maxMarks}`,
      });
      return;
    }

    const updatedCount = await (prisma.assignmentSubmission as any).updateMany({
      where: { id: submissionId, assignmentId: submission.assignmentId },
      data: {
        marksObtained: numericMarks,
        teacherFeedback: teacherFeedback !== undefined ? teacherFeedback : submission.teacherFeedback,
        status: status === 'RESULT_RELEASED' ? 'RESULT_RELEASED' : 'MARKED',
        markedAt: new Date(),
      },
    });
    if (updatedCount.count !== 1) {
      res.status(404).json({ success: false, message: 'Submission not found' });
      return;
    }
    const updated = await (prisma.assignmentSubmission as any).findFirst({
      where: { id: submissionId, assignmentId: submission.assignmentId },
      include: { student: { include: { user: { select: { firstName: true, lastName: true, avatarUrl: true, email: true } } } } },
    });

    res.status(200).json({
      success: true,
      message: 'Submission graded successfully',
      data: updated,
    });
  } catch (error: any) {
    console.error('Error grading submission:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 8. Get All Submissions for a specific Assignment
 * GET /api/assignments/:id/submissions
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const getAssignmentSubmissions = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;

    const assignment = await prisma.assignment.findFirst({
      where: { id, ...tenantRecordFilter(user) },
    });

    if (!assignment || assignment.topicName === 'ONLINE_QUIZ') {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    if (user.role === 'TEACHER' && !(await teacherOwnsAssignment(user, assignment.teacherId))) {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    const submissions = await (prisma.assignmentSubmission as any).findMany({
      where: { assignmentId: id, student: { user: { tenantId: assignment.tenantId } } },
      include: {
        student: {
          include: {
            user: {
              select: { firstName: true, lastName: true, email: true, avatarUrl: true },
            },
          },
        },
      },
      orderBy: { submittedAt: 'desc' },
    });

    const formatted = submissions.map((s: any) => ({
      id: s.id,
      assignmentId: s.assignmentId,
      assignmentTitle: assignment.title,
      studentId: s.studentId,
      studentName: s.student?.user ? `${s.student.user.firstName} ${s.student.user.lastName}` : 'Student',
      studentEmail: s.student?.user?.email,
      studentAvatar: s.student?.user?.avatarUrl || undefined,
      submittedAt: s.submittedAt ? new Date(s.submittedAt).toISOString() : new Date().toISOString(),
      status: s.status?.toLowerCase() || 'submitted',
      textContent: s.textContent || undefined,
      fileAttachmentName: s.fileAttachmentName || undefined,
      fileAttachmentUrl: safeLegacyFileReference(s.fileAttachmentUrl) || undefined,
      marksObtained: s.marksObtained !== null && s.marksObtained !== undefined ? s.marksObtained : undefined,
      maxMarks: assignment.maxMarks,
      teacherFeedback: s.teacherFeedback || undefined,
      markedAt: s.markedAt ? new Date(s.markedAt).toISOString() : undefined,
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching submissions:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 9. Get All Submissions for Teacher Grading Desk
 * GET /api/assignments/teacher/submissions
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const getTeacherSubmissions = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const { status, assignmentId, search } = req.query;

    const whereClause: any = {};

    // Filter by tenant if user has tenantId
    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    if (user.tenantId && user.role !== 'SUPER_ADMIN') {
      whereClause.assignment = {
        tenantId: user.tenantId,
        topicName: { not: 'ONLINE_QUIZ' },
      };
    } else {
      whereClause.assignment = { topicName: { not: 'ONLINE_QUIZ' } };
    }

    // If teacher, filter by teacherId unless admin/super_admin
    if (user.role === 'TEACHER') {
      const teacher = await teacherProfileForTenant(user.userId, user.tenantId || '');
      if (!teacher) {
        res.status(200).json({ success: true, data: [] });
        return;
      }
      whereClause.assignment = { ...(whereClause.assignment || {}), teacherId: teacher.id };
    }

    if (assignmentId && typeof assignmentId === 'string' && assignmentId !== 'all') {
      whereClause.assignmentId = assignmentId;
    }

    if (status && typeof status === 'string' && status !== 'all') {
      const upperStatus = status.toUpperCase();
      if (upperStatus === 'PENDING') {
        whereClause.status = { in: ['SUBMITTED', 'LATE'] };
      } else if (upperStatus === 'GRADED' || upperStatus === 'MARKED') {
        whereClause.status = { in: ['MARKED', 'RESULT_RELEASED'] };
      } else {
        whereClause.status = upperStatus;
      }
    }

    const submissions = await (prisma.assignmentSubmission as any).findMany({
      where: whereClause,
      include: {
        assignment: {
          select: {
            id: true,
            title: true,
            subjectName: true,
            maxMarks: true,
            dueDate: true,
          },
        },
        student: {
          include: {
            user: {
              select: {
                firstName: true,
                lastName: true,
                email: true,
                avatarUrl: true,
              },
            },
          },
        },
      },
      orderBy: { submittedAt: 'desc' },
    });

    let formatted = submissions.map((s: any) => {
      const st = s.status ? s.status.toLowerCase() : 'submitted';
      return {
        id: s.id,
        assignmentId: s.assignmentId,
        assignmentTitle: s.assignment?.title || 'Assignment',
        subjectName: s.assignment?.subjectName || 'Combined Mathematics',
        studentId: s.studentId,
        studentName: s.student?.user
          ? `${s.student.user.firstName} ${s.student.user.lastName || ''}`.trim()
          : 'Student Candidate',
        studentEmail: s.student?.user?.email || '',
        studentAvatar: s.student?.user?.avatarUrl || undefined,
        submittedAt: s.submittedAt ? new Date(s.submittedAt).toISOString() : new Date().toISOString(),
        status: (st === 'marked' ? 'marked' : st === 'result_released' ? 'result_released' : 'submitted') as
          | 'not_submitted'
          | 'submitted'
          | 'marked'
          | 'result_released',
        textContent: s.textContent || undefined,
        fileAttachmentName: s.fileAttachmentName || undefined,
        fileAttachmentUrl: safeLegacyFileReference(s.fileAttachmentUrl) || undefined,
        marksObtained: s.marksObtained !== null && s.marksObtained !== undefined ? Number(s.marksObtained) : undefined,
        maxMarks: s.assignment?.maxMarks || 100,
        teacherFeedback: s.teacherFeedback || undefined,
        markedAt: s.markedAt ? new Date(s.markedAt).toISOString() : undefined,
      };
    });

    if (search && typeof search === 'string' && search.trim()) {
      const q = search.trim().toLowerCase();
      formatted = formatted.filter(
        (item: any) =>
          item.studentName.toLowerCase().includes(q) ||
          item.assignmentTitle.toLowerCase().includes(q) ||
          item.studentEmail.toLowerCase().includes(q)
      );
    }

    res.status(200).json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error fetching teacher submissions:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 9. Extend Assignment or Quiz Deadline
 * PATCH /api/assignments/:id/extend-deadline
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const extendAssignmentDeadline = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = req.params.id as string;
    const { extensionHours, newDueDate } = req.body;

    const existing = await prisma.assignment.findFirst({
      where: { id, ...tenantRecordFilter(user) },
    });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    if (user.role === 'TEACHER' && !(await teacherOwnsAssignment(user, existing.teacherId))) {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    if (existing.topicName === 'ONLINE_QUIZ') {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    let finalDueDate: Date;
    if (newDueDate) {
      finalDueDate = new Date(newDueDate);
      if (isNaN(finalDueDate.getTime())) {
        res.status(400).json({ success: false, message: 'Invalid newDueDate format' });
        return;
      }
    } else if (extensionHours && Number(extensionHours) > 0) {
      const baseTime = existing.dueDate && new Date(existing.dueDate) > new Date()
        ? new Date(existing.dueDate).getTime()
        : Date.now();
      finalDueDate = new Date(baseTime + Number(extensionHours) * 60 * 60 * 1000);
    } else {
      res.status(400).json({ success: false, message: 'Please provide extensionHours or newDueDate' });
      return;
    }

    const updated = await prisma.assignment.updateMany({
      where: { id, tenantId: existing.tenantId },
      data: { dueDate: finalDueDate },
    });
    if (updated.count !== 1) {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: `Deadline extended successfully to ${finalDueDate.toISOString()}`,
      data: updated,
    });
  } catch (error: any) {
    console.error('Error extending assignment deadline:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};
