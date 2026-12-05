import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { resolveTenantMutationScope } from '../utils/tenantAccess';


/**
 * 1. Get All Announcements (Filtered by Role & Search)
 * GET /api/announcements
 */
export const getAnnouncements = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const search = req.query.search ? String(req.query.search).trim() : '';
    const priority = req.query.priority ? String(req.query.priority).trim().toLowerCase() : 'all';
    const audience = req.query.audience ? String(req.query.audience).trim().toLowerCase() : 'all';
    const authReq = req as AuthenticatedRequest;
    if (!authReq.user) {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    const role = authReq.user?.role;
    const requestedTenantId = req.query.tenantId ? String(req.query.tenantId).trim() : undefined;
    const userTenantId = authReq.user?.tenantId;
    let tenantId: string | null | undefined = userTenantId;
    if (authReq.user?.role === 'SUPER_ADMIN') tenantId = requestedTenantId || undefined;
    else if (requestedTenantId && requestedTenantId !== userTenantId) {
      res.status(403).json({ success: false, message: 'Not authorized for this organization.' });
      return;
    } else if (!userTenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    const userRole = authReq.user?.role;
    const userId = authReq.user?.userId;

    const studentEnrollmentSelect = {
      gradeLevel: true,
      enrollments: {
        select: {
          course: {
            select: {
              tenantId: true,
              title: true,
              teacher: {
                select: {
                  user: { select: { firstName: true, lastName: true } },
                },
              },
            },
          },
        },
      },
      packageSubscriptions: {
        where: { status: 'ACTIVE' as const },
        select: {
          package: {
            select: {
              tenantId: true,
              title: true,
              teacher: {
                select: {
                  user: { select: { firstName: true, lastName: true } },
                },
              },
              courses: {
                select: {
                  course: { select: { title: true } },
                },
              },
            },
          },
        },
      },
    };

    const [enrollmentContext, currentTeacherUser] = await Promise.all([
      userRole === 'STUDENT' && userId
        ? prisma.studentProfile
            .findUnique({
              relationLoadStrategy: 'join',
              where: { userId },
              select: studentEnrollmentSelect,
            })
            .catch((err) => {
              console.warn('Error fetching student enrollment context for announcements:', err);
              return null;
            })
        : (userRole === 'PARENT' || role === 'PARENT') && userId
          ? prisma.parentProfile
              .findUnique({
                relationLoadStrategy: 'join',
                where: { userId },
                select: {
                  students: {
                    select: studentEnrollmentSelect,
                  },
                },
              })
              .catch((err) => {
                console.warn('Error fetching parent child enrollment context for announcements:', err);
                return null;
              })
          : Promise.resolve(null),
      (userRole === 'TEACHER' || role === 'TEACHER') && userId
        ? prisma.user
            .findUnique({
              where: { id: userId },
              select: { firstName: true, lastName: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const currentTeacherFullName = currentTeacherUser
      ? `${currentTeacherUser.firstName || ''} ${currentTeacherUser.lastName || ''}`.trim().toLowerCase()
      : '';
    const currentTeacherFirstName = (currentTeacherUser?.firstName || '').trim().toLowerCase();

    const studentEnrolledTeacherNames: string[] = [];
    const studentEnrolledBatchTitles: string[] = [];
    const studentGradeNumbers: string[] = [];
    const enrolledTenantIds = new Set<string>();

    const collectStudentEnrollments = (studentProfile: any) => {
      if (!studentProfile) return;
      const gradeMatch = (studentProfile.gradeLevel || '').match(/\d+/);
      if (gradeMatch && gradeMatch[0]) {
        studentGradeNumbers.push(gradeMatch[0]);
      }

      studentProfile.enrollments?.forEach((e: any) => {
        if (e.course?.tenantId) enrolledTenantIds.add(e.course.tenantId);
        if (e.course?.teacher?.user) {
          const u = e.course.teacher.user;
          if (u.firstName) studentEnrolledTeacherNames.push(u.firstName.toLowerCase());
          if (u.lastName) studentEnrolledTeacherNames.push(u.lastName.toLowerCase());
          studentEnrolledTeacherNames.push(`${u.firstName || ''} ${u.lastName || ''}`.trim().toLowerCase());
        }
        if (e.course?.title) {
          studentEnrolledBatchTitles.push(e.course.title.toLowerCase());
        }
      });

      studentProfile.packageSubscriptions?.forEach((sub: any) => {
        if (sub.package?.tenantId) enrolledTenantIds.add(sub.package.tenantId);
        if (sub.package?.teacher?.user) {
          const u = sub.package.teacher.user;
          if (u.firstName) studentEnrolledTeacherNames.push(u.firstName.toLowerCase());
          if (u.lastName) studentEnrolledTeacherNames.push(u.lastName.toLowerCase());
          studentEnrolledTeacherNames.push(`${u.firstName || ''} ${u.lastName || ''}`.trim().toLowerCase());
        }
        if (sub.package?.title) {
          studentEnrolledBatchTitles.push(sub.package.title.toLowerCase());
        }
        sub.package?.courses?.forEach((pc: any) => {
          if (pc.course?.title) {
            studentEnrolledBatchTitles.push(pc.course.title.toLowerCase());
          }
        });
      });
    };

    if (userRole === 'STUDENT' && enrollmentContext) {
      collectStudentEnrollments(enrollmentContext);
    } else if ((userRole === 'PARENT' || role === 'PARENT') && enrollmentContext && 'students' in enrollmentContext) {
      (enrollmentContext as any).students?.forEach((child: any) => collectStudentEnrollments(child));
    }

    const andConditions: any[] = [];
    if (tenantId) {
      if (enrolledTenantIds.size > 0) {
        const allowedTenants = Array.from(new Set([tenantId, ...enrolledTenantIds]));
        andConditions.push({ tenantId: { in: allowedTenants } });
      } else {
        andConditions.push({ tenantId });
      }
    } else if (role !== 'SUPER_ADMIN') {
      andConditions.push({ tenantId: null });
    }

    // Role filtering: Students see STUDENT or null (platform-wide)
    if (!role) {
      andConditions.push({ targetRole: null });
    } else if (role === 'STUDENT') {
      andConditions.push({
        OR: [{ targetRole: 'STUDENT' }, { targetRole: null }],
      });
    } else if (role === 'TEACHER') {
      // Teachers see all tenant notices: teacher guidelines, student batch notices, and platform-wide circulars
      andConditions.push({
        OR: [
          { targetRole: 'TEACHER' },
          { targetRole: 'STUDENT' },
          { targetRole: null },
        ],
      });
    } else if (role === 'PARENT') {
      andConditions.push({
        OR: [{ targetRole: 'PARENT' }, { targetRole: 'STUDENT' }, { targetRole: null }],
      });
    } else if (role) {
      andConditions.push({
        OR: [{ targetRole: role as any }, { targetRole: null }],
      });
    }

    if (search) {
      andConditions.push({
        OR: [
          { title: { contains: search, mode: 'insensitive' } },
          { content: { contains: search, mode: 'insensitive' } },
        ],
      });
    }

    const whereClause: any = andConditions.length > 0 ? { AND: andConditions } : {};

    const [records, readRecords] = await Promise.all([
      prisma.announcement.findMany({
        where: whereClause,
        orderBy: [
          { isPinned: 'desc' },
          { createdAt: 'desc' },
        ],
      }),
      userId
        ? prisma.announcementRead.findMany({
            where: { userId },
            select: { announcementId: true },
          })
        : Promise.resolve([]),
    ]);

    const readAnnouncementIdSet = new Set(readRecords.map((r) => r.announcementId));

    const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isBroadcastToAllTeacherStudents = (audienceLower: string): boolean => {
      const trimmed = audienceLower.trim();
      return (
        !trimmed ||
        trimmed === 'all enrolled students' ||
        trimmed === 'all students' ||
        trimmed === 'students & subscribers' ||
        trimmed === 'platform-wide (everyone)' ||
        trimmed === 'everyone' ||
        trimmed === 'all batches'
      );
    };
    const matchesBatchTitle = (audienceLower: string, batchTitle: string): boolean => {
      const a = audienceLower.trim();
      const b = batchTitle.trim();
      if (!a || !b) return false;
      if (a === b) return true;
      const shorter = a.length <= b.length ? a : b;
      const longer = a.length <= b.length ? b : a;
      const boundaryRegex = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(shorter)}(?:$|[^a-z0-9])`, 'i');
      return boundaryRegex.test(longer);
    };

    const eligibleRecords = records.filter((a) => {
      if (userRole === 'TEACHER' || role === 'TEACHER') {
        const author = (a.authorName || '').toLowerCase().trim();
        const isAuthoredByCurrentTeacher = Boolean(
          author &&
          ((currentTeacherFullName && (author === currentTeacherFullName || author.includes(currentTeacherFullName))) ||
            (currentTeacherFirstName && author === currentTeacherFirstName))
        );
        if (a.targetRole === 'STUDENT') {
          return isAuthoredByCurrentTeacher;
        }
        // If another teacher posted a general (targetRole: null) notice, don't leak it to other teachers
        const authorRoleUpper = (a.authorRole || '').toUpperCase();
        const isFromAnyTeacher =
          authorRoleUpper === 'TEACHER' ||
          authorRoleUpper === 'TUTOR' ||
          authorRoleUpper.includes('TUTOR') ||
          authorRoleUpper.includes('TEACHER');
        if (isFromAnyTeacher && !isAuthoredByCurrentTeacher && a.targetRole !== 'TEACHER') {
          return false;
        }
      }
      if (userRole === 'STUDENT' || userRole === 'PARENT' || role === 'STUDENT' || role === 'PARENT') {
        const authorRole = (a.authorRole || '').toUpperCase();
        const isFromTeacher =
          authorRole === 'TEACHER' ||
          authorRole === 'TUTOR' ||
          authorRole.includes('TUTOR') ||
          authorRole.includes('TEACHER') ||
          (a.authorName && a.authorName.toLowerCase().includes('tutor'));
        const audienceLower = (a.targetAudience || '').toLowerCase();
        const titleAndBody = `${a.title} ${a.content}`.toLowerCase();

        // 1. Grade-level filtering: If target audience or announcement explicitly names a grade
        const gradeMatchInAudience = audienceLower.match(/grade\s*(\d+)/i) || titleAndBody.match(/grade\s*(\d+)/i);
        if (gradeMatchInAudience && studentGradeNumbers.length > 0) {
          const targetGradeNum = gradeMatchInAudience[1];
          if (!studentGradeNumbers.includes(targetGradeNum)) {
            return false;
          }
        }

        // 2. Teacher notices filtering:
        if (isFromTeacher) {
          const author = (a.authorName || '').toLowerCase().trim();
          const isStudentOfTeacher = studentEnrolledTeacherNames.some(
            (name) => name && (author.includes(name) || name.includes(author))
          );
          const isEnrolledInBatch = studentEnrolledBatchTitles.some((title) =>
            matchesBatchTitle(audienceLower, title)
          );

          // Broadcast notices ("All Enrolled Students") go to all students of this teacher;
          // batch-targeted notices go ONLY to students enrolled in that specific batch/course/package.
          if (isBroadcastToAllTeacherStudents(audienceLower)) {
            if (!isStudentOfTeacher) return false;
          } else {
            if (!isEnrolledInBatch) return false;
          }
        }
      }
      return true;
    });

    const authorTenantIds = Array.from(new Set(eligibleRecords.map((r) => r.tenantId).filter(Boolean)));
    const potentialAuthors =
      authorTenantIds.length > 0
        ? await prisma.user.findMany({
            where: {
              tenantId: { in: authorTenantIds },
              role: { in: ['TEACHER', 'ADMIN', 'SUPER_ADMIN'] },
              avatarUrl: { not: null },
            },
            select: { firstName: true, lastName: true, avatarUrl: true, tenantId: true },
          })
        : [];

    const findAuthorAvatar = (tenant: string, authorName: string | null): string | undefined => {
      const target = (authorName || '').trim().toLowerCase();
      if (!target) return undefined;
      for (const u of potentialAuthors) {
        if (u.tenantId !== tenant || !u.avatarUrl) continue;
        const full = `${u.firstName || ''} ${u.lastName || ''}`.trim().toLowerCase();
        const first = (u.firstName || '').trim().toLowerCase();
        if (full === target || first === target || (full && target.includes(full))) {
          return u.avatarUrl;
        }
      }
      return undefined;
    };

    const formatted = eligibleRecords.map((a) => {
      let targetAudience = a.targetAudience || 'Platform-Wide (Everyone)';
      if (!a.targetAudience) {
        if (a.targetRole === 'STUDENT') targetAudience = 'Students & Subscribers';
        else if (a.targetRole === 'TEACHER') targetAudience = 'Tutors & Coaches';
        else if (a.targetRole === 'PARENT') targetAudience = 'Parents & Guardians';
      }

      const priorityVal: 'normal' | 'high' | 'urgent' = a.isPinned ? 'urgent' : 'normal';

      return {
        id: a.id,
        title: a.title,
        message: a.content,
        publishedAt: a.createdAt.toISOString().split('T')[0],
        createdAt: a.createdAt.toISOString(),
        authorName: a.authorName || 'Tutor Desk',
        authorRole: a.authorRole || 'Tutor',
        authorAvatar: findAuthorAvatar(a.tenantId, a.authorName),
        targetAudience,
        targetRole: a.targetRole,
        priority: priorityVal,
        isPinned: a.isPinned,
        isRead: readAnnouncementIdSet.has(a.id),
      };
    });

    // Optional frontend priority/audience in-memory filter
    let result = formatted;
    if (priority !== 'all') {
      result = result.filter((item) => item.priority.toLowerCase() === priority);
    }
    if (audience !== 'all') {
      result = result.filter((item) => {
        const lower = item.targetAudience.toLowerCase();
        if (audience === 'students') return lower.includes('student') || lower.includes('everyone');
        if (audience === 'teachers') return lower.includes('tutor') || lower.includes('teacher') || lower.includes('everyone');
        return true;
      });
    }

    res.status(200).json({
      success: true,
      data: result,
      readIds: Array.from(readAnnouncementIdSet),
      total: result.length,
    });
  } catch (error: any) {
    console.error('Error in getAnnouncements:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 2. Get Single Announcement by ID
 * GET /api/announcements/:id
 */
export const getAnnouncementById = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.user) {
      res.status(401).json({ success: false, message: 'Authentication required.' });
      return;
    }
    if (authReq.user.role !== 'SUPER_ADMIN' && !authReq.user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const id = String(req.params.id);
    const role = authReq.user?.role;
    const isMarketplaceViewer = role === 'STUDENT' || role === 'PARENT';
    const a = await prisma.announcement.findFirst({
      where: { id, ...(role === 'SUPER_ADMIN' || isMarketplaceViewer ? {} : { tenantId: authReq.user.tenantId! }) },
      include: { tenant: true },
    });

    if (!a) {
      res.status(404).json({ success: false, message: 'Announcement not found' });
      return;
    }

    if (isMarketplaceViewer && a.tenantId !== authReq.user.tenantId) {
      let studentIds: string[] = [];
      if (role === 'STUDENT') {
        const sp = await prisma.studentProfile.findUnique({ where: { userId: authReq.user.userId }, select: { id: true } });
        if (sp) studentIds = [sp.id];
      } else {
        const links = await prisma.parentStudentLinkRequest.findMany({
          where: { status: 'ACCEPTED', parent: { userId: authReq.user.userId } },
          select: { studentId: true },
        });
        studentIds = links.map((l) => l.studentId);
      }
      const [hasSub, hasEnroll] = studentIds.length > 0
        ? await Promise.all([
            prisma.packageSubscription.findFirst({
              where: { studentId: { in: studentIds }, status: 'ACTIVE', endDate: { gte: new Date() }, package: { tenantId: a.tenantId } },
              select: { id: true },
            }),
            prisma.enrollment.findFirst({
              where: { studentId: { in: studentIds }, course: { tenantId: a.tenantId } },
              select: { id: true },
            }),
          ])
        : [null, null];
      if (!hasSub && !hasEnroll) {
        res.status(404).json({ success: false, message: 'Announcement not found' });
        return;
      }
    }

    if (
      a.targetRole &&
      a.targetRole !== role &&
      !(role === 'TEACHER' && a.targetRole === 'STUDENT') &&
      !(role === 'PARENT' && a.targetRole === 'STUDENT')
    ) {
      res.status(404).json({ success: false, message: 'Announcement not found' });
      return;
    }

    let targetAudience = a.targetAudience || 'Platform-Wide (Everyone)';
    if (!a.targetAudience) {
      if (a.targetRole === 'STUDENT') targetAudience = 'Students & Subscribers';
      else if (a.targetRole === 'TEACHER') targetAudience = 'Tutors & Coaches';
      else if (a.targetRole === 'PARENT') targetAudience = 'Parents & Guardians';
    }

    res.status(200).json({
      success: true,
      data: {
        id: a.id,
        title: a.title,
        message: a.content,
        publishedAt: a.createdAt.toISOString().split('T')[0],
        authorName: a.authorName || 'Tutor Desk',
        authorRole: a.authorRole || 'Tutor',
        targetAudience,
        targetRole: a.targetRole,
        priority: a.isPinned ? 'urgent' : 'normal',
        isPinned: a.isPinned,
      },
    });
  } catch (error: any) {
    console.error('Error in getAnnouncementById:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 3. Create Announcement
 * POST /api/announcements
 */
export const createAnnouncement = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const { title, message, content, targetAudience, priority, isPinned } = req.body;

    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const cleanBody = typeof (message || content) === 'string' ? String(message || content).trim() : '';
    if (!cleanTitle || !cleanBody) {
      res.status(400).json({ success: false, message: 'Title and message are required' });
      return;
    }

    const scope = await resolveTenantMutationScope(req, res);
    if (!scope) return;
    const tenantId = scope.tenantId;

    let targetRole: any = null;
    const audienceStr = String(targetAudience || '').toLowerCase();
    if (
      audienceStr.includes('student') ||
      audienceStr.includes('batch') ||
      audienceStr.includes('grade') ||
      audienceStr.includes('class') ||
      audienceStr.includes('revision') ||
      audienceStr.includes('masterclass')
    ) {
      targetRole = 'STUDENT';
    } else if (audienceStr.includes('tutor') || audienceStr.includes('teacher') || audienceStr.includes('coach')) {
      targetRole = 'TEACHER';
    } else if (audienceStr.includes('parent')) {
      targetRole = 'PARENT';
    } else if (req.user?.role === 'TEACHER') {
      targetRole = 'STUDENT';
    }

    const pinned = Boolean(isPinned || priority === 'urgent');
    const userRole = req.user?.role || 'TEACHER';
    let authorName = req.body.authorName;
    if (!authorName && req.user?.userId) {
      const u = await prisma.user.findUnique({ where: { id: req.user.userId } });
      if (u) authorName = `${u.firstName || ''} ${u.lastName || ''}`.trim();
    }
    if (!authorName) authorName = 'Tutor';
    const authorRole = req.body.authorRole || (userRole === 'TEACHER' ? 'Tutor' : userRole);

    const created = await prisma.announcement.create({
      data: {
        tenantId,
        title,
        content: message || content,
        targetRole,
        isPinned: pinned,
        authorName,
        authorRole,
        priority: pinned ? 'urgent' : (priority || 'normal'),
        targetAudience: targetAudience || 'Platform-Wide (Everyone)',
      },
    });

    res.status(201).json({
      success: true,
      message: 'Announcement published successfully to Notice Board',
      data: {
        id: created.id,
        title: created.title,
        message: created.content,
        publishedAt: created.createdAt.toISOString().split('T')[0],
        authorName: created.authorName || authorName,
        authorRole: created.authorRole || authorRole,
        targetAudience: created.targetAudience || targetAudience || 'Platform-Wide (Everyone)',
        priority: created.priority || (pinned ? 'urgent' : 'normal'),
        isPinned: created.isPinned,
      },
    });
  } catch (error: any) {
    console.error('Error in createAnnouncement:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 4. Update Announcement
 * PUT /api/announcements/:id
 */
export const updateAnnouncement = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const id = String(req.params.id);
    const { title, message, content, targetAudience, priority, isPinned, authorName, authorRole } = req.body;

    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const tenantFilter = user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId! };

    const existing = await prisma.announcement.findFirst({ where: { id, ...tenantFilter } });
    if (!existing) {
      res.status(404).json({ success: false, message: 'Announcement not found' });
      return;
    }

    let targetRole = existing.targetRole;
    if (targetAudience) {
      const audienceStr = String(targetAudience).toLowerCase();
      if (audienceStr.includes('student')) targetRole = 'STUDENT';
      else if (audienceStr.includes('tutor') || audienceStr.includes('teacher')) targetRole = 'TEACHER';
      else if (audienceStr.includes('parent')) targetRole = 'PARENT';
      else targetRole = null;
    }

    const pinned = isPinned !== undefined ? Boolean(isPinned) : (priority === 'urgent' ? true : existing.isPinned);

    const updatedResult = await prisma.announcement.updateMany({
      where: { id, ...tenantFilter },
      data: {
        ...(title ? { title: title.trim() } : {}),
        ...(message || content ? { content: (message || content).trim() } : {}),
        ...(targetRole !== undefined ? { targetRole } : {}),
        ...(targetAudience ? { targetAudience } : {}),
        ...(priority ? { priority } : {}),
        ...(isPinned !== undefined ? { isPinned: pinned } : {}),
        ...(authorName ? { authorName } : {}),
        ...(authorRole ? { authorRole } : {}),
      },
    });
    if (updatedResult.count !== 1) {
      res.status(404).json({ success: false, message: 'Announcement not found' });
      return;
    }
    const updated = await prisma.announcement.findFirst({ where: { id, ...tenantFilter } });
    if (!updated) {
      res.status(404).json({ success: false, message: 'Announcement not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Announcement updated successfully',
      data: {
        id: updated.id,
        title: updated.title,
        message: updated.content,
        publishedAt: updated.createdAt.toISOString().split('T')[0],
        authorName: updated.authorName || 'Tutor',
        authorRole: updated.authorRole || 'Tutor',
        targetAudience: updated.targetAudience || targetAudience || 'Platform-Wide (Everyone)',
        priority: updated.priority || (updated.isPinned ? 'urgent' : 'normal'),
        isPinned: updated.isPinned,
      },
    });
  } catch (error: any) {
    console.error('Error in updateAnnouncement:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 5. Delete Announcement
 * DELETE /api/announcements/:id
 */
export const deleteAnnouncement = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const id = String(req.params.id);
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const tenantFilter = user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId! };

    const existing = await prisma.announcement.findFirst({ where: { id, ...tenantFilter } });
    if (!existing) {
      res.status(404).json({ success: false, message: 'Announcement not found' });
      return;
    }

    const deleted = await prisma.announcement.deleteMany({ where: { id, ...tenantFilter } });
    if (deleted.count !== 1) {
      res.status(404).json({ success: false, message: 'Announcement not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Announcement deleted successfully from Notice Board',
    });
  } catch (error: any) {
    console.error('Error in deleteAnnouncement:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 6. Toggle Pin Announcement
 * PATCH /api/announcements/:id/pin
 */
export const togglePinAnnouncement = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const id = String(req.params.id);
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (user.role !== 'SUPER_ADMIN' && !user.tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const tenantFilter = user.role === 'SUPER_ADMIN' ? {} : { tenantId: user.tenantId! };

    const existing = await prisma.announcement.findFirst({ where: { id, ...tenantFilter } });
    if (!existing) {
      res.status(404).json({ success: false, message: 'Announcement not found' });
      return;
    }

    const changed = await prisma.announcement.updateMany({
      where: { id, ...tenantFilter, isPinned: existing.isPinned },
      data: { isPinned: !existing.isPinned },
    });
    if (changed.count !== 1) {
      res.status(404).json({ success: false, message: 'Announcement not found' });
      return;
    }
    const updated = await prisma.announcement.findFirst({ where: { id, ...tenantFilter } });
    if (!updated) {
      res.status(404).json({ success: false, message: 'Announcement not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: updated.isPinned ? 'Announcement pinned to top' : 'Announcement unpinned',
      data: updated,
    });
  } catch (error: any) {
    console.error('Error in togglePinAnnouncement:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 7. Mark One or More Announcements as Read (Persistent per User)
 * POST /api/announcements/mark-read
 */
export const markAnnouncementsAsRead = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const rawIds = Array.isArray(req.body?.announcementIds)
      ? req.body.announcementIds
      : Array.isArray(req.body?.ids)
        ? req.body.ids
        : [];

    const uniqueIds: string[] = Array.from(
      new Set(
        rawIds
          .filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id: string) => id.trim())
      )
    );

    if (uniqueIds.length === 0) {
      res.status(200).json({
        success: true,
        markedCount: 0,
        readIds: [],
      });
      return;
    }

    // Only persist IDs that exist in the Announcement table to avoid FK errors on mock/local IDs
    const user = req.user;
    let allowedTenantFilter: any = user?.role === 'SUPER_ADMIN' ? {} : { tenantId: user?.tenantId || '' };
    if (user && (user.role === 'STUDENT' || user.role === 'PARENT')) {
      const allowedTenants = new Set<string>();
      if (user.tenantId) allowedTenants.add(user.tenantId);
      let studentIds: string[] = [];
      if (user.role === 'STUDENT') {
        const sp = await prisma.studentProfile.findUnique({ where: { userId: user.userId }, select: { id: true } });
        if (sp) studentIds = [sp.id];
      } else {
        const links = await prisma.parentStudentLinkRequest.findMany({
          where: { status: 'ACCEPTED', parent: { userId: user.userId } },
          select: { studentId: true },
        });
        studentIds = links.map((l) => l.studentId);
      }
      if (studentIds.length > 0) {
        const [subs, enrolls] = await Promise.all([
          prisma.packageSubscription.findMany({
            where: { studentId: { in: studentIds }, status: 'ACTIVE', endDate: { gte: new Date() } },
            select: { package: { select: { tenantId: true } } },
          }),
          prisma.enrollment.findMany({
            where: { studentId: { in: studentIds } },
            select: { course: { select: { tenantId: true } } },
          }),
        ]);
        subs.forEach((s) => s.package?.tenantId && allowedTenants.add(s.package.tenantId));
        enrolls.forEach((e) => e.course?.tenantId && allowedTenants.add(e.course.tenantId));
      }
      allowedTenantFilter = { tenantId: { in: Array.from(allowedTenants) } };
    }
    const existingAnnouncements = await prisma.announcement.findMany({
      where: {
        id: { in: uniqueIds },
        ...allowedTenantFilter,
      },
      select: { id: true },
    });

    const validIds = existingAnnouncements.map((a) => a.id);

    if (validIds.length > 0) {
      await prisma.announcementRead.createMany({
        data: validIds.map((announcementId) => ({
          announcementId,
          userId,
        })),
        skipDuplicates: true,
      });
    }

    res.status(200).json({
      success: true,
      markedCount: validIds.length,
      readIds: validIds,
    });
  } catch (error: any) {
    console.error('Error in markAnnouncementsAsRead:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};
