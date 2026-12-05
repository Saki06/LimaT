import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { resolveTenantMutationScope } from '../utils/tenantAccess';

const canAccessLiveSession = async (
  user: NonNullable<AuthenticatedRequest['user']>,
  session: { tenantId: string; teacherId: string; courseId: string | null; packageId: string | null },
): Promise<boolean> => {
  if (user.role === 'SUPER_ADMIN') return true;
  if (user.role === 'ADMIN') return Boolean(user.tenantId && user.tenantId === session.tenantId);
  if (user.role === 'TEACHER') {
    if (!user.tenantId || user.tenantId !== session.tenantId) return false;
    const teacher = await prisma.teacherProfile.findFirst({
      where: { userId: user.userId, user: { tenantId: user.tenantId } },
      select: { id: true },
    });
    return teacher?.id === session.teacherId;
  }

  let studentIds: string[] = [];
  if (user.role === 'STUDENT') {
    const student = await prisma.studentProfile.findFirst({
      where: { userId: user.userId },
      select: { id: true },
    });
    if (student) studentIds = [student.id];
  } else if (user.role === 'PARENT') {
    const links = await prisma.parentStudentLinkRequest.findMany({
      where: { status: 'ACCEPTED', parent: { userId: user.userId } },
      select: { studentId: true },
    });
    studentIds = links.map((l) => l.studentId);
  }
  if (studentIds.length === 0) return false;

  const now = new Date();
  const [enrollment, subscription] = await Promise.all([
    session.courseId
      ? prisma.enrollment.findFirst({
          where: { studentId: { in: studentIds }, courseId: session.courseId, course: { tenantId: session.tenantId } },
          select: { id: true },
        })
      : !session.packageId
        ? prisma.enrollment.findFirst({
            where: { studentId: { in: studentIds }, course: { tenantId: session.tenantId, teacherId: session.teacherId } },
            select: { id: true },
          })
        : Promise.resolve(null),
    session.packageId
      ? prisma.packageSubscription.findFirst({
          where: {
            studentId: { in: studentIds },
            packageId: session.packageId,
            status: 'ACTIVE',
            endDate: { gte: now },
            package: { tenantId: session.tenantId },
          },
          select: { id: true },
        })
      : session.courseId
        ? prisma.packageSubscription.findFirst({
            where: {
              studentId: { in: studentIds },
              status: 'ACTIVE',
              endDate: { gte: now },
              package: { tenantId: session.tenantId, courses: { some: { courseId: session.courseId } } },
            },
            select: { id: true },
          })
        : prisma.packageSubscription.findFirst({
            where: {
              studentId: { in: studentIds },
              status: 'ACTIVE',
              endDate: { gte: now },
              package: { tenantId: session.tenantId, teacherId: session.teacherId },
            },
            select: { id: true },
          }),
  ]);
  return Boolean(enrollment || subscription);
};

/**
 * 1. Create a New Live Class Session
 * POST /api/live-classes
 * Restricted to: TEACHER, ADMIN, SUPER_ADMIN
 */
export const createLiveClass = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const {
      title,
      description,
      topic,
      courseId,
      packageId,
      startTime,
      durationMinutes = 60,
      platform = 'JITSI',
      meetingUrl,
      meetingId,
      passcode,
      recordingUrl,
    } = req.body;

    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (!title || title.trim() === '') {
      res.status(400).json({ success: false, message: 'Live class title is required' });
      return;
    }

    if (!startTime) {
      res.status(400).json({ success: false, message: 'Class start time is required' });
      return;
    }

    const parsedStartTime = new Date(startTime);
    if (Number.isNaN(parsedStartTime.getTime())) {
      res.status(400).json({ success: false, message: 'Invalid class start time format' });
      return;
    }

    const numericDuration = Number(durationMinutes);
    if (!Number.isFinite(numericDuration) || numericDuration <= 0 || numericDuration > 1440) {
      res.status(400).json({ success: false, message: 'Duration must be a positive number (1-1440 minutes)' });
      return;
    }

    const scope = await resolveTenantMutationScope(req, res);
    if (!scope) return;
    const tenantId = scope.tenantId;

    let targetTeacherId: string;
    if (user.role === 'TEACHER') {
      const teacherProfile = await prisma.teacherProfile.findFirst({
        where: { userId: user.userId, user: { tenantId } },
        select: { id: true },
      });
      if (!teacherProfile) {
        res.status(403).json({ success: false, message: 'Teacher profile not found in this organization.' });
        return;
      }
      targetTeacherId = teacherProfile.id;
    } else {
      targetTeacherId = typeof req.body.teacherId === 'string' ? req.body.teacherId.trim() : '';
      if (!targetTeacherId) {
        res.status(400).json({ success: false, message: 'A teacher in the selected organization is required.' });
        return;
      }
    }

    const targetTeacher = await prisma.teacherProfile.findFirst({
      where: { id: targetTeacherId, user: { tenantId } }, select: { id: true },
    });
    if (!targetTeacher) {
      res.status(404).json({ success: false, message: 'Teacher not found in this organization.' });
      return;
    }
    if (courseId) {
      const course = await prisma.course.findFirst({ where: { id: courseId, tenantId, ...(user.role === 'TEACHER' ? { teacherId: targetTeacherId } : {}) }, select: { id: true } });
      if (!course) {
        res.status(404).json({ success: false, message: 'Course not found in this organization.' });
        return;
      }
    }
    if (packageId) {
      const pkg = await prisma.package.findFirst({ where: { id: packageId, tenantId, ...(user.role === 'TEACHER' ? { teacherId: targetTeacherId } : {}) }, select: { id: true } });
      if (!pkg) {
        res.status(404).json({ success: false, message: 'Package not found in this organization.' });
        return;
      }
    }

    if (user.role === 'TEACHER' && !packageId && !courseId) {
      res.status(400).json({
        success: false,
        message: 'Please create a Package in Tutor Connect first before scheduling a live class.',
      });
      return;
    }

    // Generate room identifier if JITSI and no URL is provided
    let finalMeetingUrl = meetingUrl;
    let finalMeetingId = meetingId;
    if (platform === 'JITSI') {
      const roomSlug = `limat-${tenantId.substring(0, 6)}-${Math.random().toString(36).substring(2, 9)}`;
      finalMeetingId = meetingId || roomSlug;
      finalMeetingUrl = meetingUrl || `https://meet.jit.si/${finalMeetingId}`;
    }

    const startDateTime = new Date(startTime);
    const endDateTime = new Date(startDateTime.getTime() + durationMinutes * 60 * 1000);

    const liveSession = await prisma.liveClassSession.create({
      data: {
        tenantId,
        teacherId: targetTeacherId,
        courseId: courseId || null,
        packageId: packageId || null,
        title,
        description: description || null,
        topic: topic || null,
        startTime: startDateTime,
        endTime: endDateTime,
        durationMinutes: Number(durationMinutes) || 60,
        platform: platform || 'JITSI',
        meetingUrl: finalMeetingUrl || null,
        meetingId: finalMeetingId || null,
        passcode: passcode || null,
        recordingUrl: recordingUrl || null,
        status: 'SCHEDULED',
      },
      include: {
        teacher: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                avatarUrl: true,
                email: true,
              },
            },
          },
        },
        course: {
          select: {
            id: true,
            title: true,
            code: true,
          },
        },
        package: {
          select: {
            id: true,
            title: true,
            price: true,
            billingCycle: true,
          },
        },
      },
    });

    res.status(201).json({
      success: true,
      message: 'Live class session scheduled successfully',
      data: liveSession,
    });
  } catch (error: any) {
    console.error('Error creating live class:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to schedule live class',
      error: error.message,
    });
  }
};

/**
 * 2. Get Live Class Sessions (Filtered by role / tenant)
 * GET /api/live-classes
 */
export const getLiveClasses = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    let candidateTenantId = user.tenantId;
    if (user.role === 'SUPER_ADMIN') {
      const selectedTenantId = typeof req.query.tenantId === 'string' ? req.query.tenantId : undefined;
      const selectedTenant = selectedTenantId
        ? await prisma.tenant.findFirst({ where: { id: selectedTenantId, deletedAt: null }, select: { id: true } })
        : null;
      if (!selectedTenant) {
        res.status(400).json({ success: false, message: 'Select an organization.' });
        return;
      }
      candidateTenantId = selectedTenant.id;
    }
    if (!candidateTenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    const { status, courseId, packageId } = req.query;

    const whereClause: any = candidateTenantId && user.role !== 'STUDENT' && user.role !== 'PARENT'
      ? { tenantId: candidateTenantId }
      : {};

    if (status) {
      whereClause.status = status as string;
    }
    if (courseId) {
      whereClause.courseId = courseId as string;
    }
    if (packageId) {
      whereClause.packageId = packageId as string;
    }

    // Role-specific scoping
    if (user.role === 'TEACHER') {
      const teacherProfile = await prisma.teacherProfile.findFirst({
        where: { userId: user.userId, user: { tenantId: candidateTenantId } },
        select: { id: true },
      });
      if (teacherProfile) {
        whereClause.teacherId = teacherProfile.id;
      }
    } else if (user.role === 'STUDENT' || user.role === 'PARENT') {
      let studentIds: string[] = [];
      if (user.role === 'STUDENT') {
        const studentProfile = await prisma.studentProfile.findUnique({
          where: { userId: user.userId },
          select: { id: true },
        });
        if (studentProfile) studentIds = [studentProfile.id];
      } else {
        const links = await prisma.parentStudentLinkRequest.findMany({
          where: { status: 'ACCEPTED', parent: { userId: user.userId } },
          select: { studentId: true },
        });
        studentIds = links.map((l) => l.studentId);
      }

      if (studentIds.length === 0) {
        res.status(200).json({ success: true, data: [] });
        return;
      }

      const [enrollments, subscriptions] = await Promise.all([
        prisma.enrollment.findMany({
          where: { studentId: { in: studentIds } },
          select: {
            courseId: true,
            course: { select: { teacherId: true } },
          },
        }),
        prisma.packageSubscription.findMany({
          relationLoadStrategy: 'join',
          where: {
            studentId: { in: studentIds },
            status: 'ACTIVE',
            endDate: { gte: new Date() },
          },
          select: {
            packageId: true,
            package: {
              select: {
                teacherId: true,
                courses: { select: { courseId: true } },
              },
            },
          },
        }),
      ]);
      const enrolledCourseIds = enrollments.map((e) => e.courseId);
      const enrolledTeacherIds = enrollments
        .map((e) => e.course?.teacherId)
        .filter((id): id is string => Boolean(id));
      const subscribedPackageIds = subscriptions.map((s) => s.packageId);
      const subscribedCourseIds: string[] = [];
      const subscribedTeacherIds: string[] = [];
      subscriptions.forEach((sub) => {
        if (sub.package?.teacherId) {
          subscribedTeacherIds.push(sub.package.teacherId);
        }
        sub.package?.courses?.forEach((pc) => {
          subscribedCourseIds.push(pc.courseId);
        });
      });

      const allowedCourseIds = Array.from(new Set([...enrolledCourseIds, ...subscribedCourseIds]));
      const allowedTeacherIds = Array.from(new Set([...enrolledTeacherIds, ...subscribedTeacherIds]));

      // If student has not enrolled in any course or subscribed to any package, return empty
      if (
        allowedCourseIds.length === 0 &&
        subscribedPackageIds.length === 0 &&
        allowedTeacherIds.length === 0
      ) {
        res.status(200).json({ success: true, data: [] });
        return;
      }

      whereClause.OR = [
        ...(allowedCourseIds.length > 0 ? [{ courseId: { in: allowedCourseIds } }] : []),
        ...(subscribedPackageIds.length > 0 ? [{ packageId: { in: subscribedPackageIds } }] : []),
        ...(allowedTeacherIds.length > 0
          ? [{ AND: [{ courseId: null }, { packageId: null }, { teacherId: { in: allowedTeacherIds } }] }]
          : []),
      ];
    }

    let liveClasses = await prisma.liveClassSession.findMany({
      relationLoadStrategy: 'join',
      where: whereClause,
      include: {
        teacher: {
          select: {
            id: true,
            userId: true,
            specialization: true,
            title: true,
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                avatarUrl: true,
                email: true,
              },
            },
          },
        },
        course: {
          select: {
            id: true,
            title: true,
            code: true,
          },
        },
        package: {
          select: {
            id: true,
            title: true,
            price: true,
          },
        },
        _count: {
          select: {
            attendances: true,
          },
        },
      },
      orderBy: {
        startTime: 'asc',
      },
    });

    res.status(200).json({
      success: true,
      count: liveClasses.length,
      data: liveClasses,
    });
  } catch (error: any) {
    console.error('Error fetching live classes:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve live classes',
      error: error.message,
    });
  }
};

/**
 * 3. Get Single Live Class Session by ID
 * GET /api/live-classes/:id
 */
export const getLiveClassById = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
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
    const liveSession = await prisma.liveClassSession.findFirst({
      where: { id, ...(user.role === 'SUPER_ADMIN' || user.role === 'STUDENT' || user.role === 'PARENT' ? {} : { tenantId: user.tenantId! }) },
      include: {
        teacher: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                avatarUrl: true,
                email: true,
              },
            },
          },
        },
        course: true,
        package: true,
        attendances: {
          include: {
            student: {
              include: {
                user: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    avatarUrl: true,
                    email: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!liveSession) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }

    if (!(await canAccessLiveSession(user, liveSession))) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        ...liveSession,
        ...(user.role === 'STUDENT'
          ? { attendances: liveSession.attendances.filter((attendance: any) => attendance.student?.userId === user.userId) }
          : {}),
      },
    });
  } catch (error: any) {
    console.error('Error fetching live class session:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to retrieve live class session',
      error: error.message,
    });
  }
};

/**
 * 4. Update Live Class Session
 * PUT /api/live-classes/:id
 */
export const updateLiveClass = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const {
      title,
      description,
      topic,
      courseId,
      packageId,
      startTime,
      durationMinutes,
      platform,
      meetingUrl,
      meetingId,
      passcode,
      recordingUrl,
      status,
    } = req.body;

    const existing = await prisma.liveClassSession.findUnique({
      where: { id },
      include: { teacher: true },
    });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }

    // Tenant & teacher ownership authorization (VULN-01 fix)
    if (user.role !== 'SUPER_ADMIN') {
      if (!user.tenantId || existing.tenantId !== user.tenantId) {
        res.status(403).json({ success: false, message: 'Forbidden: Cross-tenant access denied' });
        return;
      }
      if (user.role === 'TEACHER' && existing.teacher?.userId !== user.userId) {
        res.status(403).json({ success: false, message: 'Forbidden: You can only update your own live classes' });
        return;
      }
    }

    if (courseId !== undefined && courseId !== null && courseId !== '') {
      const course = await prisma.course.findFirst({
        where: { id: String(courseId), tenantId: existing.tenantId, ...(user.role === 'TEACHER' ? { teacher: { userId: user.userId } } : {}) },
        select: { id: true },
      });
      if (!course) {
        res.status(404).json({ success: false, message: 'Course not found in this organization.' });
        return;
      }
    }
    if (packageId !== undefined && packageId !== null && packageId !== '') {
      const pkg = await prisma.package.findFirst({
        where: { id: String(packageId), tenantId: existing.tenantId, ...(user.role === 'TEACHER' ? { teacher: { userId: user.userId } } : {}) },
        select: { id: true },
      });
      if (!pkg) {
        res.status(404).json({ success: false, message: 'Package not found in this organization.' });
        return;
      }
    }

    const updateData: any = {};
    if (title !== undefined) updateData.title = title;
    if (description !== undefined) updateData.description = description;
    if (topic !== undefined) updateData.topic = topic;
    if (courseId !== undefined) updateData.courseId = courseId || null;
    if (packageId !== undefined) updateData.packageId = packageId || null;
    if (durationMinutes !== undefined) updateData.durationMinutes = Number(durationMinutes);
    if (platform !== undefined) updateData.platform = platform;
    if (meetingUrl !== undefined) updateData.meetingUrl = meetingUrl;
    if (meetingId !== undefined) updateData.meetingId = meetingId;
    if (passcode !== undefined) updateData.passcode = passcode;
    if (recordingUrl !== undefined) updateData.recordingUrl = recordingUrl;
    if (status !== undefined) updateData.status = status;

    if (startTime) {
      const startDateTime = new Date(startTime);
      updateData.startTime = startDateTime;
      const duration = durationMinutes ? Number(durationMinutes) : existing.durationMinutes;
      updateData.endTime = new Date(startDateTime.getTime() + duration * 60 * 1000);
    }

    const changed = await prisma.liveClassSession.updateMany({
      where: { id, tenantId: existing.tenantId },
      data: updateData,
    });
    if (changed.count !== 1) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }
    const updated = await prisma.liveClassSession.findFirst({
      where: { id, tenantId: existing.tenantId },
      include: { teacher: { include: { user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } } }, course: true, package: true },
    });

    res.status(200).json({
      success: true,
      message: 'Live class updated successfully',
      data: updated,
    });
  } catch (error: any) {
    console.error('Error updating live class:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update live class',
      error: error.message,
    });
  }
};

/**
 * 5. Update Status (START / END / CANCEL Live Class)
 * PATCH /api/live-classes/:id/status
 */
export const updateLiveClassStatus = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const { status } = req.body; // SCHEDULED, LIVE, COMPLETED, CANCELLED

    if (!['SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED'].includes(status)) {
      res.status(400).json({
        success: false,
        message: 'Invalid status. Must be SCHEDULED, LIVE, COMPLETED, or CANCELLED',
      });
      return;
    }

    const existing = await prisma.liveClassSession.findUnique({
      where: { id },
      include: { teacher: true },
    });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }

    // Tenant & teacher ownership authorization (VULN-01 fix)
    if (user.role !== 'SUPER_ADMIN') {
      if (!user.tenantId || existing.tenantId !== user.tenantId) {
        res.status(403).json({ success: false, message: 'Forbidden: Cross-tenant access denied' });
        return;
      }
      if (user.role === 'TEACHER' && existing.teacher?.userId !== user.userId) {
        res.status(403).json({ success: false, message: 'Forbidden: You can only manage your own live classes' });
        return;
      }
    }

    const changed = await prisma.liveClassSession.updateMany({
      where: { id, tenantId: existing.tenantId },
      data: { status },
    });
    if (changed.count !== 1) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }
    const updated = await prisma.liveClassSession.findFirst({
      where: { id, tenantId: existing.tenantId },
      include: { teacher: { include: { user: { select: { firstName: true, lastName: true } } } }, course: true },
    });

    res.status(200).json({
      success: true,
      message: `Live class status updated to ${status}`,
      data: updated,
    });
  } catch (error: any) {
    console.error('Error updating live class status:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update live class status',
      error: error.message,
    });
  }
};

/**
 * 6. Delete Live Class
 * DELETE /api/live-classes/:id
 */
export const deleteLiveClass = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = req.params.id as string;
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const existing = await prisma.liveClassSession.findUnique({
      where: { id },
      include: { teacher: true },
    });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }

    // Tenant & teacher ownership authorization (VULN-01 fix)
    if (user.role !== 'SUPER_ADMIN') {
      if (!user.tenantId || existing.tenantId !== user.tenantId) {
        res.status(403).json({ success: false, message: 'Forbidden: Cross-tenant access denied' });
        return;
      }
      if (user.role === 'TEACHER' && existing.teacher?.userId !== user.userId) {
        res.status(403).json({ success: false, message: 'Forbidden: You can only delete your own live classes' });
        return;
      }
    }

    const deleted = await prisma.liveClassSession.deleteMany({ where: { id, tenantId: existing.tenantId } });
    if (deleted.count !== 1) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Live class session deleted successfully',
    });
  } catch (error: any) {
    console.error('Error deleting live class:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete live class',
      error: error.message,
    });
  }
};

/**
 * 7. Student Join Live Class & Record Attendance
 * POST /api/live-classes/:id/join
 */
export const joinLiveClass = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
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
    const session = await prisma.liveClassSession.findFirst({
      where: { id, ...(user.role === 'SUPER_ADMIN' || user.role === 'STUDENT' ? {} : { tenantId: user.tenantId! }) },
      include: {
        course: true,
        package: true,
        teacher: {
          include: {
            user: true,
          },
        },
      },
    });

    if (!session) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }

    if (!(await canAccessLiveSession(user, session))) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }

    // If user is a student, record or update attendance
    if (user.role === 'STUDENT') {
      const studentProfile = await prisma.studentProfile.findFirst({
        where: { userId: user.userId },
      });
      if (!studentProfile) {
        res.status(404).json({ success: false, message: 'Student profile not found' });
        return;
      }

      await prisma.liveClassAttendance.upsert({
        where: {
          sessionId_studentId: {
            sessionId: session.id,
            studentId: studentProfile.id,
          },
        },
        create: {
          sessionId: session.id,
          studentId: studentProfile.id,
          joinedAt: new Date(),
        },
        update: {
          leftAt: null,
        },
      });
    }

    res.status(200).json({
      success: true,
      message: 'Joined live class session successfully',
      data: {
        sessionId: session.id,
        title: session.title,
        status: session.status,
        platform: session.platform,
        meetingUrl: session.meetingUrl,
        meetingId: session.meetingId,
        passcode: session.passcode,
      },
    });
  } catch (error: any) {
    console.error('Error joining live class:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to join live class',
      error: error.message,
    });
  }
};
