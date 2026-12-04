import { Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { generateUniqueReferralCode } from './auth/auth.utils';
import { isSafePublicImageReference } from '../utils/publicImageReference';
import { safeLegacyFileReference } from '../utils/legacyFileReference';

const isRecordId = (value: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

/**
 * Helper to ensure a StudentProfile exists for the authenticated user
 */
const getOrCreateStudentProfile = async (userId: string) => {
  let profile = await prisma.studentProfile.findUnique({
    relationLoadStrategy: 'join',
    where: { userId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          avatarUrl: true,
          role: true,
          tenantId: true,
        },
      },
      guardian: {
        select: {
          id: true,
          phoneNumber: true,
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
  });

  if (!profile) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!user || user.role !== 'STUDENT') {
      return null;
    }

    const studentIdNo = `STU-${Math.floor(10000 + Math.random() * 90000)}`;
    const referralCode = await generateUniqueReferralCode();
    await prisma.studentProfile.create({
      data: {
        userId,
        studentIdNo,
        referralCode,
        gradeLevel: 'Grade 12',
        section: null,
      },
    });

    profile = await prisma.studentProfile.findUnique({
      relationLoadStrategy: 'join',
      where: { userId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
            role: true,
            tenantId: true,
          },
        },
        guardian: {
          select: {
            id: true,
            phoneNumber: true,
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
    });
  }

  return profile;
};

/**
 * Lightweight helper when a route only needs StudentProfile id & gradeLevel (avoids joining user + guardian)
 */
const getStudentProfileLight = async (userId: string) => {
  const light = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true, gradeLevel: true },
  });
  if (light) return light;
  const created = await getOrCreateStudentProfile(userId);
  return created ? { id: created.id, gradeLevel: created.gradeLevel } : null;
};

/**
 * 1. Get Current Student Profile
 * GET /api/students/me
 */
export const getMyStudentProfile = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getOrCreateStudentProfile(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    // Counts for summary
    const [enrolledCoursesCount, activePackagesCount, submissionsCount] = await Promise.all([
      prisma.enrollment.count({ where: { studentId: profile.id, course: { tenantId: req.user?.tenantId || '' } } }),
      prisma.packageSubscription.count({ where: { studentId: profile.id, status: 'ACTIVE', package: { tenantId: req.user?.tenantId || '' } } }),
      prisma.assignmentSubmission.count({ where: { studentId: profile.id, assignment: { tenantId: req.user?.tenantId || '' } } }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        ...profile,
        stats: {
          enrolledCoursesCount,
          activePackagesCount,
          submissionsCount,
        },
      },
    });
  } catch (error: any) {
    console.error('Error in getMyStudentProfile:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 2. Update Current Student Profile
 * PUT /api/students/me
 */
export const updateMyStudentProfile = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const {
      firstName,
      lastName,
      avatarUrl,
      gradeLevel,
      section,
      phoneNumber,
      dob,
      gender,
      medium,
      address,
      city,
      district,
      province,
      postalCode,
      indexNumber,
      examYear,
      guardianName,
      guardianPhone,
      guardianEmail,
      guardianRelationship,
      guardianOccupation,
      emergencyContact,
      bio,
    } = req.body;

    if (avatarUrl !== undefined && !isSafePublicImageReference(avatarUrl)) {
      res.status(400).json({ success: false, message: 'Profile images must use an approved HTTPS image provider.' });
      return;
    }

    // Update User record if names or avatar provided
    if (firstName !== undefined || lastName !== undefined || avatarUrl !== undefined) {
      await prisma.user.update({
        where: { id: userId },
        data: {
          ...(firstName !== undefined ? { firstName } : {}),
          ...(lastName !== undefined ? { lastName } : {}),
          ...(avatarUrl !== undefined ? { avatarUrl } : {}),
        },
      });
    }

    // Update StudentProfile record
    const existingProfile = await prisma.studentProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    const fallbackReferralCode = existingProfile ? undefined : await generateUniqueReferralCode();

    const updatedProfile = await prisma.studentProfile.upsert({
      where: { userId },
      create: {
        userId,
        studentIdNo: `STU-${Math.floor(10000 + Math.random() * 90000)}`,
        referralCode: fallbackReferralCode,
        gradeLevel: gradeLevel || 'Grade 12',
        section: section || 'Physical Sciences',
        phoneNumber: phoneNumber || null,
        dob: dob || null,
        gender: gender || null,
        medium: medium || null,
        address: address || null,
        city: city || null,
        district: district || null,
        province: province || null,
        postalCode: postalCode || null,
        indexNumber: indexNumber || null,
        examYear: examYear || null,
        guardianName: guardianName || null,
        guardianPhone: guardianPhone || null,
        guardianEmail: guardianEmail || null,
        guardianRelationship: guardianRelationship || null,
        guardianOccupation: guardianOccupation || null,
        emergencyContact: emergencyContact || null,
        bio: bio || null,
      },
      update: {
        ...(gradeLevel !== undefined ? { gradeLevel } : {}),
        ...(section !== undefined ? { section } : {}),
        ...(phoneNumber !== undefined ? { phoneNumber } : {}),
        ...(dob !== undefined ? { dob } : {}),
        ...(gender !== undefined ? { gender } : {}),
        ...(medium !== undefined ? { medium } : {}),
        ...(address !== undefined ? { address } : {}),
        ...(city !== undefined ? { city } : {}),
        ...(district !== undefined ? { district } : {}),
        ...(province !== undefined ? { province } : {}),
        ...(postalCode !== undefined ? { postalCode } : {}),
        ...(indexNumber !== undefined ? { indexNumber } : {}),
        ...(examYear !== undefined ? { examYear } : {}),
        ...(guardianName !== undefined ? { guardianName } : {}),
        ...(guardianPhone !== undefined ? { guardianPhone } : {}),
        ...(guardianEmail !== undefined ? { guardianEmail } : {}),
        ...(guardianRelationship !== undefined ? { guardianRelationship } : {}),
        ...(guardianOccupation !== undefined ? { guardianOccupation } : {}),
        ...(emergencyContact !== undefined ? { emergencyContact } : {}),
        ...(bio !== undefined ? { bio } : {}),
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
            role: true,
            tenantId: true,
          },
        },
        guardian: {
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
      },
    });

    res.status(200).json({
      success: true,
      message: 'Student profile updated successfully',
      data: updatedProfile,
    });
  } catch (error: any) {
    console.error('Error in updateMyStudentProfile:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 3. Get Student Dashboard Overview Cockpit Data
 * GET /api/students/dashboard
 */
export const getStudentDashboardOverview = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getOrCreateStudentProfile(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    const studentId = profile.id;
    const tenantId = req.user?.tenantId;
    if (!tenantId || profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    // Batch 1: Parallelize Enrollments, Active Package Subscriptions (without slipUrl/syllabus blobs),
    // Recent 5 Submissions (DB-side limit), Submission Aggregate Stats, Attendance Count, and Pending Guardian Requests
    const [
      enrollments,
      activeSubscriptions,
      recentSubmissions,
      submissionStats,
      totalLiveAttendances,
      pendingGuardianRequests,
    ] = await Promise.all([
      prisma.enrollment.findMany({
<<<<<<< HEAD
        where: { studentId, course: { tenantId } },
        include: {
=======
        relationLoadStrategy: 'join',
        where: { studentId },
        select: {
          id: true,
          courseId: true,
          studentId: true,
          enrolledAt: true,
          grade: true,
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
          course: {
            select: {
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
                  title: true,
                  specialization: true,
                  user: {
                    select: {
                      firstName: true,
                      lastName: true,
                      avatarUrl: true,
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: { enrolledAt: 'desc' },
      }),
      prisma.packageSubscription.findMany({
        relationLoadStrategy: 'join',
        where: {
          studentId,
          status: 'ACTIVE',
          endDate: { gte: new Date() },
          package: { tenantId },
        },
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
          createdAt: true,
          package: {
            select: {
              id: true,
              title: true,
              slug: true,
              description: true,
              price: true,
              billingCycle: true,
              durationDays: true,
              features: true,
              teacherId: true,
              teacher: {
                select: {
                  id: true,
                  userId: true,
                  title: true,
                  specialization: true,
                  user: {
                    select: {
                      firstName: true,
                      lastName: true,
                      avatarUrl: true,
                    },
                  },
                },
              },
              courses: {
<<<<<<< HEAD
                where: { course: { tenantId } },
                include: { course: true },
=======
                select: {
                  courseId: true,
                  course: {
                    select: {
                      id: true,
                      title: true,
                      code: true,
                      description: true,
                      teacherId: true,
                    },
                  },
                },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
              },
            },
          },
        },
      }),
      prisma.assignmentSubmission.findMany({
<<<<<<< HEAD
        where: { studentId, assignment: { tenantId } },
        select: { assignmentId: true, marksObtained: true, status: true },
      }),
      prisma.assignmentSubmission.findMany({
        where: { studentId, assignment: { tenantId } },
        include: {
=======
        relationLoadStrategy: 'join',
        where: { studentId },
        select: {
          id: true,
          assignmentId: true,
          studentId: true,
          status: true,
          marksObtained: true,
          teacherFeedback: true,
          submittedAt: true,
          markedAt: true,
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
          assignment: {
            select: {
              id: true,
              title: true,
              maxMarks: true,
              subjectName: true,
            },
          },
        },
        orderBy: { submittedAt: 'desc' },
        take: 5,
      }),
      prisma.assignmentSubmission.aggregate({
        where: { studentId },
        _count: { id: true },
        _avg: { marksObtained: true },
      }),
      prisma.liveClassAttendance.count({
        where: { studentId, session: { tenantId } },
      }),
      prisma.parentStudentLinkRequest.findMany({
        relationLoadStrategy: 'join',
        where: {
<<<<<<< HEAD
          tenantId,
          OR: [
            { courseId: { in: enrolledCourseIds }, course: { tenantId } },
            { packageId: { in: subscribedPackageIds }, package: { tenantId } },
          ],
          startTime: { gte: new Date(Date.now() - 3600000) }, // from 1 hour ago into future
          status: { in: ['SCHEDULED', 'LIVE'] },
=======
          studentId,
          status: 'PENDING',
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
        },
        select: {
          id: true,
          parentId: true,
          studentId: true,
          status: true,
          createdAt: true,
          parent: {
            select: {
              id: true,
              phoneNumber: true,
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
        orderBy: { createdAt: 'desc' },
      }),
<<<<<<< HEAD
      prisma.assignment.findMany({
        where: {
          courseId: { in: enrolledCourseIds },
          course: { tenantId },
          status: 'PUBLISHED',
          id: { notIn: submittedAssignmentIds },
          topicName: { not: 'ONLINE_QUIZ' },
        },
        include: {
=======
    ]);

    const enrolledCourseIds = enrollments.map((e) => e.courseId);
    const enrolledTeacherIds = enrollments
      .map((e) => e.course?.teacherId)
      .filter((id): id is string => Boolean(id));
    const subscribedPackageIds = activeSubscriptions.map((s) => s.packageId);
    const subscribedCourseIds: string[] = [];
    const subscribedTeacherIds: string[] = [];
    activeSubscriptions.forEach((sub) => {
      if (sub.package?.teacherId) {
        subscribedTeacherIds.push(sub.package.teacherId);
      }
      sub.package?.courses?.forEach((pc) => {
        subscribedCourseIds.push(pc.courseId);
      });
    });

    const allowedCourseIds = Array.from(new Set([...enrolledCourseIds, ...subscribedCourseIds]));
    const allowedTeacherIds = Array.from(new Set([...enrolledTeacherIds, ...subscribedTeacherIds]));

    const liveAccessOr: any[] = [
      ...(allowedCourseIds.length > 0 ? [{ courseId: { in: allowedCourseIds } }] : []),
      ...(subscribedPackageIds.length > 0 ? [{ packageId: { in: subscribedPackageIds } }] : []),
      ...(allowedTeacherIds.length > 0
        ? [{ AND: [{ courseId: null }, { packageId: null }, { teacherId: { in: allowedTeacherIds } }] }]
        : []),
    ];
    const assignmentAccessOr: any[] = [
      ...(allowedCourseIds.length > 0 ? [{ courseId: { in: allowedCourseIds } }] : []),
      ...(allowedTeacherIds.length > 0
        ? [{ AND: [{ courseId: null }, { teacherId: { in: allowedTeacherIds } }] }]
        : []),
    ];

    // Batch 2: Parallelize Upcoming Live Classes & Pending Assignments
    const [upcomingLiveClasses, pendingAssignments] = await Promise.all([
      liveAccessOr.length === 0
        ? Promise.resolve([])
        : prisma.liveClassSession.findMany({
            relationLoadStrategy: 'join',
            where: {
              OR: liveAccessOr,
              startTime: { gte: new Date(Date.now() - 3600000) }, // from 1 hour ago into future
              status: { in: ['SCHEDULED', 'LIVE'] },
            },
            include: {
              teacher: {
                select: {
                  id: true,
                  userId: true,
                  title: true,
                  specialization: true,
                  user: {
                    select: {
                      firstName: true,
                      lastName: true,
                      avatarUrl: true,
                    },
                  },
                },
              },
              course: {
                select: { id: true, title: true, code: true },
              },
              package: {
                select: { id: true, title: true },
              },
            },
            orderBy: { startTime: 'asc' },
            take: 6,
          }),
      assignmentAccessOr.length === 0
        ? Promise.resolve([])
        : prisma.assignment.findMany({
            relationLoadStrategy: 'join',
            where: {
              OR: assignmentAccessOr,
              status: 'PUBLISHED',
              submissions: { none: { studentId } },
              topicName: { not: 'ONLINE_QUIZ' },
            },
        select: {
          id: true,
          courseId: true,
          title: true,
          subjectName: true,
          topicName: true,
          dueDate: true,
          maxMarks: true,
          status: true,
          createdAt: true,
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
          course: {
            select: { id: true, title: true, code: true },
          },
        },
        orderBy: { dueDate: 'asc' },
        take: 5,
      }),
    ]);

    // 6. Metrics Calculations (DB-side aggregate avoids loading full submission history)
    const averageScore =
      submissionStats._avg.marksObtained !== null && submissionStats._avg.marksObtained !== undefined
        ? Math.round(submissionStats._avg.marksObtained)
        : 88; // friendly baseline if fresh student

<<<<<<< HEAD
    const pendingGuardianRequests = await prisma.parentStudentLinkRequest.findMany({
      where: {
        studentId,
        tenantId: profile.user?.tenantId || tenantId,
        status: 'PENDING',
        parent: { user: { tenantId: profile.user?.tenantId || tenantId } },
      },
      include: {
        parent: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                avatarUrl: true,
                tenantId: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

=======
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    const metrics = {
      enrolledCoursesCount: enrollments.length,
      activePackagesCount: activeSubscriptions.length,
      upcomingLiveClassesCount: upcomingLiveClasses.length,
      pendingAssignmentsCount: pendingAssignments.length,
      submittedAssignmentsCount: submissionStats._count.id,
      attendanceSessionsCount: totalLiveAttendances,
      averageScore,
      attendanceRate: 94, // baseline %
      pendingGuardianRequestsCount: pendingGuardianRequests.length,
    };

    res.status(200).json({
      success: true,
      data: {
        student: profile,
        metrics,
        enrollments,
        activeSubscriptions,
        upcomingLiveClasses,
        pendingAssignments,
        recentSubmissions,
        pendingGuardianRequests: pendingGuardianRequests.map((r: any) => ({
          id: r.id,
          parentId: r.parentId,
          parentName: `${r.parent.user.firstName} ${r.parent.user.lastName}`.trim(),
          parentEmail: r.parent.user.email,
          parentAvatar: r.parent.user.avatarUrl || null,
          createdAt: r.createdAt.toISOString(),
        })),
      },
    });
  } catch (error: any) {
    console.error('Error in getStudentDashboardOverview:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 4. Get Student's Enrolled Courses & Learning Progress
 * GET /api/students/my-courses
 */
export const getMyCourses = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getStudentProfileLight(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

<<<<<<< HEAD
    const tenantId = req.user?.tenantId;
    if (!tenantId || profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    // 1. Direct course enrollments
    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: profile.id, course: { tenantId } },
      include: {
        course: {
          include: {
            teacher: {
              include: {
                user: {
                  select: {
                    firstName: true,
                    lastName: true,
                    avatarUrl: true,
                    email: true,
                  },
                },
              },
            },
            assignments: {
              select: { id: true, title: true, dueDate: true, maxMarks: true },
            },
            liveClasses: {
              where: { status: { in: ['SCHEDULED', 'LIVE'] } },
              take: 3,
=======
    const courseInclude = {
      teacher: {
        select: {
          id: true,
          userId: true,
          title: true,
          specialization: true,
          user: {
            select: {
              firstName: true,
              lastName: true,
              avatarUrl: true,
              email: true,
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
            },
          },
        },
      },
      assignments: {
        select: { id: true, title: true, dueDate: true, maxMarks: true },
      },
      liveClasses: {
        where: { status: { in: ['SCHEDULED' as const, 'LIVE' as const] } },
        select: {
          id: true,
          title: true,
          topic: true,
          startTime: true,
          endTime: true,
          status: true,
          platform: true,
          meetingUrl: true,
        },
        take: 3,
      },
    };

<<<<<<< HEAD
    // 2. Courses from active tuition package subscriptions
    const activeSubs = await prisma.packageSubscription.findMany({
      where: {
        studentId: profile.id,
        status: 'ACTIVE',
        endDate: { gte: new Date() },
        package: { tenantId },
      },
      include: {
        package: {
          include: {
            courses: {
              include: {
                course: {
                  include: {
                    teacher: {
                      include: {
                        user: {
                          select: {
                            firstName: true,
                            lastName: true,
                            avatarUrl: true,
                            email: true,
                          },
                        },
                      },
                    },
                    assignments: {
                      select: { id: true, title: true, dueDate: true, maxMarks: true },
                    },
                    liveClasses: {
                      where: { status: { in: ['SCHEDULED', 'LIVE'] } },
                      take: 3,
                    },
=======
    // Parallelize direct course enrollments & active tuition package subscriptions (omitting slipUrl)
    const [enrollments, activeSubs] = await Promise.all([
      prisma.enrollment.findMany({
        relationLoadStrategy: 'join',
        where: { studentId: profile.id },
        select: {
          enrolledAt: true,
          grade: true,
          course: {
            include: courseInclude,
          },
        },
        orderBy: { enrolledAt: 'desc' },
      }),
      prisma.packageSubscription.findMany({
        relationLoadStrategy: 'join',
        where: {
          studentId: profile.id,
          status: 'ACTIVE',
          endDate: { gte: new Date() },
        },
        select: {
          startDate: true,
          package: {
            select: {
              id: true,
              title: true,
              courses: {
                select: {
                  course: {
                    include: courseInclude,
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
                  },
                },
              },
            },
          },
        },
      }),
    ]);

    // Map unique courses
    const directCourseList = enrollments.map((e) => ({
      ...e.course,
      enrolledAt: e.enrolledAt,
      grade: e.grade,
      enrollmentType: 'DIRECT',
    }));

    const packageCourseList: any[] = [];
    activeSubs.forEach((sub) => {
      sub.package.courses.forEach((pc) => {
        if (!directCourseList.some((dc) => dc.id === pc.course.id)) {
          packageCourseList.push({
            ...pc.course,
            enrolledAt: sub.startDate,
            grade: null,
            enrollmentType: 'PACKAGE',
            packageName: sub.package.title,
            packageId: sub.package.id,
          });
        }
      });
    });

    const allCourses = [...directCourseList, ...packageCourseList];

    res.status(200).json({
      success: true,
      data: allCourses,
    });
  } catch (error: any) {
    console.error('Error in getMyCourses:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 5. Self-Enroll Student into a Course
 * POST /api/students/courses/:courseId/enroll
 */
export const enrollInCourse = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const courseId = String(req.params.courseId);
    const profile = await getOrCreateStudentProfile(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    // Verify course exists
    const tenantId = req.user?.tenantId;
    if (!tenantId || profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const course = await prisma.course.findFirst({
      where: { id: courseId, tenantId },
      include: {
        teacher: {
          include: {
            user: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    if (!course) {
      res.status(404).json({ success: false, message: 'Course not found' });
      return;
    }

    // Check existing enrollment
    const existing = await prisma.enrollment.findUnique({
      where: {
        courseId_studentId: {
          courseId,
          studentId: profile.id,
        },
      },
    });

    if (existing) {
      res.status(200).json({
        success: true,
        message: 'You are already enrolled in this course',
        data: existing,
      });
      return;
    }

    const enrollment = await prisma.enrollment.create({
      data: {
        courseId,
        studentId: profile.id,
      },
      include: {
        course: true,
      },
    });

    res.status(201).json({
      success: true,
      message: `Enrolled successfully in ${course.title}`,
      data: enrollment,
    });
  } catch (error: any) {
    console.error('Error in enrollInCourse:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 6. Get Student's Subscribed Tuition Packages
 * GET /api/students/my-packages
 */
export const getMyPackages = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getOrCreateStudentProfile(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

<<<<<<< HEAD
    const subscriptions = await prisma.packageSubscription.findMany({
      where: { studentId: profile.id, package: { tenantId: req.user?.tenantId || '' } },
      include: {
        package: {
          include: {
            teacher: {
              include: {
                user: {
                  select: {
                    firstName: true,
                    lastName: true,
                    avatarUrl: true,
                    email: true,
=======
    const [subscriptions, subsWithSlips] = await Promise.all([
      prisma.packageSubscription.findMany({
        relationLoadStrategy: 'join',
        where: { studentId: profile.id },
        select: {
          id: true,
          studentId: true,
          packageId: true,
          status: true,
          paymentMethod: true,
          paidAmount: true,
          startDate: true,
          endDate: true,
          bankRefNo: true,
          slipFileName: true,
          paymentNotes: true,
          receiptNo: true,
          createdAt: true,
          updatedAt: true,
          package: {
            select: {
              id: true,
              tenantId: true,
              teacherId: true,
              title: true,
              slug: true,
              description: true,
              price: true,
              billingCycle: true,
              durationDays: true,
              features: true,
              isPublished: true,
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
                  district: true,
                  city: true,
                  publicSlug: true,
                  user: {
                    select: {
                      firstName: true,
                      lastName: true,
                      avatarUrl: true,
                      email: true,
                    },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
                  },
                },
              },
              courses: {
                select: {
                  courseId: true,
                  course: {
                    select: { id: true, title: true, code: true },
                  },
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.packageSubscription.findMany({
        where: {
          studentId: profile.id,
          NOT: { slipUrl: null },
        },
        select: { id: true },
      }),
    ]);

    const slipIdSet = new Set(subsWithSlips.map((s) => s.id));
    const safeSubscriptions = subscriptions.map((sub) => ({
      ...sub,
      hasSlip: slipIdSet.has(sub.id),
    }));

    res.status(200).json({
      success: true,
      data: safeSubscriptions,
    });
  } catch (error: any) {
    console.error('Error in getMyPackages:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 7. Subscribe Student to a Tuition Package
 * POST /api/students/packages/:packageId/subscribe
 */
export const subscribePackage = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const packageId = String(req.params.packageId);
    const tenantId = req.user?.tenantId;
    if (!tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const { paymentMethod = 'CARD', bankRefNo, slipUrl, slipFileName, paymentNotes } = req.body || {};
    const profile = await getOrCreateStudentProfile(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }
    if (profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'Not authorized for this organization.' });
      return;
    }

    const pkg = await prisma.package.findFirst({
      where: { id: packageId, tenantId, isPublished: true },
      include: {
        courses: true,
      },
    });

    if (!pkg) {
      res.status(404).json({ success: false, message: 'Package not found' });
      return;
    }

    const normalizedMethod = String(paymentMethod).toUpperCase() === 'BANK_SLIP' ? 'BANK_SLIP' : 'CARD';
    if (normalizedMethod === 'BANK_SLIP' && !slipUrl && !slipFileName) {
      res.status(400).json({
        success: false,
        message: 'Bank deposit slip upload is required to verify your payment.',
      });
      return;
    }

    const durationDays = pkg.durationDays || 30;
    const startDate = new Date();
    const endDate = new Date(startDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
    const year = new Date().getFullYear();
    const randomSuffix = Math.floor(100000 + Math.random() * 900000);
    const receiptNo = `REC-${year}-${randomSuffix}`;

    const isBankSlip = normalizedMethod === 'BANK_SLIP';
    const subStatus = isBankSlip ? 'PENDING' : 'ACTIVE';

    const subscription = await prisma.packageSubscription.create({
      data: {
        packageId,
        studentId: profile.id,
        startDate,
        endDate,
        paidAmount: Number(pkg.price || 0),
        status: subStatus,
        paymentMethod: normalizedMethod,
        receiptNo,
        bankRefNo: bankRefNo || null,
        slipUrl: slipUrl || null,
        slipFileName: slipFileName || null,
        paymentNotes: paymentNotes || (isBankSlip ? 'Bank deposit slip submitted, awaiting approval' : null),
      },
      include: {
        package: true,
      },
    });

    // Automatically enroll student in all courses included in this package ONLY FOR CARD PAYMENTS
    // For BANK_SLIP, enrollment happens after manual approval by tutor/admin
    if (!isBankSlip && pkg.courses && pkg.courses.length > 0) {
      await prisma.enrollment.createMany({
        data: pkg.courses.map((pc) => ({
          courseId: pc.courseId,
          studentId: profile.id,
        })),
        skipDuplicates: true,
      });
    }

    res.status(201).json({
      success: true,
      message: isBankSlip
        ? `Bank deposit slip uploaded successfully! Your subscription is pending tutor review.`
        : `Subscribed successfully to ${pkg.title}`,
      data: subscription,
    });
  } catch (error: any) {
    console.error('Error in subscribePackage:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 7b. Get Student's Subscriptions and Invoices / Purchases
 * GET /api/students/my-purchases
 */
export const getMyPurchases = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getStudentProfileLight(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    const [subscriptions, subsWithSlips] = await Promise.all([
      prisma.packageSubscription.findMany({
        relationLoadStrategy: 'join',
        where: { studentId: profile.id },
        select: {
          id: true,
          packageId: true,
          status: true,
          startDate: true,
          endDate: true,
          paidAmount: true,
          paymentMethod: true,
          receiptNo: true,
          bankRefNo: true,
          slipFileName: true,
          createdAt: true,
          package: {
            select: {
              id: true,
              title: true,
              price: true,
              teacherId: true,
              teacher: {
                select: {
                  id: true,
                  websiteUrl: true,
                  user: {
                    select: {
                      firstName: true,
                      lastName: true,
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.packageSubscription.findMany({
        where: {
          studentId: profile.id,
          AND: [{ slipUrl: { not: null } }, { slipUrl: { not: '' } }],
        },
        select: { id: true },
      }),
    ]);

    const slipIdSet = new Set(subsWithSlips.map((s) => s.id));

    const purchases = subscriptions.map((sub) => {
      const teacherUser = sub.package?.teacher?.user;
      const teacherName = teacherUser ? `${teacherUser.firstName} ${teacherUser.lastName}` : 'Tutor Specialist';
      const nameParts = teacherName.split(' ');
      const initials = nameParts.length > 1
        ? `${nameParts[0][0]}${nameParts[1][0]}`.toUpperCase()
        : teacherName.substring(0, 2).toUpperCase();

      const receiptNo = sub.receiptNo || `REC-2026-${sub.id.substring(0, 6).toUpperCase()}`;
      const now = new Date();
      const isActive = sub.status === 'ACTIVE' && new Date(sub.endDate) > now;
      const isPending = sub.status === 'PENDING';
      const statusStr = isPending ? 'pending_slip' : isActive ? 'active' : 'expired';

      return {
        id: sub.id,
        packageId: sub.packageId,
        packageName: sub.package?.title || 'Tuition Plan',
        teacherId: sub.package?.teacherId || '',
        teacherName,
        teacherInitials: initials,
        teacherColor: 'bg-[#0d5c4d]',
        subject: sub.package?.title || 'Specialist Tuition',
        amount: sub.paidAmount || sub.package?.price || 0,
        currency: 'LKR',
        date: sub.createdAt.toISOString().split('T')[0],
        validUntil: sub.endDate.toISOString().split('T')[0],
        status: statusStr,
        paymentMethod: sub.paymentMethod === 'BANK_SLIP' ? 'Bank Deposit (Commercial Bank)' : 'Card (Visa/Mastercard)',
        receiptNo,
        bankRefNo: sub.bankRefNo,
<<<<<<< HEAD
        slipUrl: safeLegacyFileReference(sub.slipUrl),
=======
        hasSlip: slipIdSet.has(sub.id) || Boolean(sub.slipFileName),
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
        slipFileName: sub.slipFileName,
        meetUrl: sub.package?.teacher?.websiteUrl || `https://meet.google.com/limat-${sub.packageId.slice(0, 8)}`,
      };
    });

    res.status(200).json({
      success: true,
      data: purchases,
    });
  } catch (error: any) {
    console.error('Error in getMyPurchases:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 7c. Checkout Tuition Package via Card or Bank Deposit Slip
 * POST /api/students/packages/:packageId/checkout
 */
export const checkoutPackage = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const packageId = String(req.params.packageId);
    const tenantId = req.user?.tenantId;
    const { paymentMethod = 'CARD', bankRefNo, slipUrl, slipFileName, paymentNotes, cardNumber, cardExpiry, cardCvc } = req.body || {};

    const profile = await getOrCreateStudentProfile(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    if (!tenantId || profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    const normalizedMethod = String(paymentMethod).toUpperCase() === 'BANK_SLIP' ? 'BANK_SLIP' : 'CARD';

    // Strict validation: Require card details or bank slip upload
    if (normalizedMethod === 'BANK_SLIP') {
      if (!slipUrl && !slipFileName) {
        res.status(400).json({
          success: false,
          message: 'Bank deposit slip upload is required to verify your bank transfer payment.',
        });
        return;
      }
    } else {
      const rawCard = String(cardNumber || '').replace(/\s+/g, '');
      if (!rawCard || rawCard.length < 15 || rawCard.length > 19) {
        res.status(400).json({
          success: false,
          message: 'A valid card number is required to process card checkout.',
        });
        return;
      }
      if (!cardExpiry || !/^(0[1-9]|1[0-2])\/\d{2}$/.test(String(cardExpiry).trim())) {
        res.status(400).json({
          success: false,
          message: 'A valid expiry date (MM/YY) is required.',
        });
        return;
      }
      if (!cardCvc || String(cardCvc).trim().length < 3) {
        res.status(400).json({
          success: false,
          message: 'A valid 3 or 4-digit CVC code is required.',
        });
        return;
      }
    }

    const pkg = await prisma.package.findFirst({
      where: { id: packageId, tenantId, isPublished: true },
      include: {
        teacher: {
          include: {
            user: { select: { firstName: true, lastName: true } },
          },
        },
        courses: true,
      },
    });

    if (!pkg) {
      res.status(404).json({ success: false, message: 'Package or tutor not found' });
      return;
    }

    const durationDays = pkg.durationDays || 30;
    const startDate = new Date();
    const endDate = new Date(startDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
    const year = new Date().getFullYear();
    const randomSuffix = Math.floor(100000 + Math.random() * 900000);
    const receiptNo = `REC-${year}-${randomSuffix}`;

    const isBankSlip = normalizedMethod === 'BANK_SLIP';
    const subStatus = isBankSlip ? 'PENDING' : 'ACTIVE';

    // Check if subscription already exists
    const existing = await prisma.packageSubscription.findFirst({
      where: {
        packageId,
        studentId: profile.id,
      },
    });

    let subscription;
    if (existing) {
      subscription = await prisma.packageSubscription.update({
        where: { id: existing.id },
        data: {
          status: subStatus,
          startDate,
          endDate,
          paidAmount: Number(pkg.price || 0),
          paymentMethod: normalizedMethod,
          receiptNo,
          bankRefNo: bankRefNo || (normalizedMethod === 'CARD' ? `TXN-CARD-${Date.now().toString().slice(-6)}` : `BOC-${Date.now().toString().slice(-6)}`),
          slipUrl: slipUrl || null,
          slipFileName: slipFileName || (isBankSlip ? 'deposit_slip.pdf' : null),
          paymentNotes: paymentNotes || (isBankSlip ? 'Bank deposit slip submitted by student, awaiting tutor approval' : null),
        },
      });
    } else {
      subscription = await prisma.packageSubscription.create({
        data: {
          packageId,
          studentId: profile.id,
          startDate,
          endDate,
          paidAmount: Number(pkg.price || 0),
          status: subStatus,
          paymentMethod: normalizedMethod,
          receiptNo,
          bankRefNo: bankRefNo || (normalizedMethod === 'CARD' ? `TXN-CARD-${Date.now().toString().slice(-6)}` : `BOC-${Date.now().toString().slice(-6)}`),
          slipUrl: slipUrl || null,
          slipFileName: slipFileName || (isBankSlip ? 'deposit_slip.pdf' : null),
          paymentNotes: paymentNotes || (isBankSlip ? 'Bank deposit slip submitted by student, awaiting tutor approval' : null),
        },
      });
    }

    // Automatically enroll student in all courses included in this package ONLY FOR CARD PAYMENTS
    // For BANK_SLIP, enrollment happens after manual approval by tutor/admin via verifyBankSlip
    if (!isBankSlip && pkg.courses && pkg.courses.length > 0) {
      await prisma.enrollment.createMany({
        data: pkg.courses.map((pc) => ({
          courseId: pc.courseId,
          studentId: profile.id,
        })),
        skipDuplicates: true,
      });
    }

    const teacherName = pkg.teacher?.user ? `${pkg.teacher.user.firstName} ${pkg.teacher.user.lastName}` : 'Tutor Specialist';

    res.status(201).json({
      success: true,
      message: isBankSlip
        ? `Bank deposit slip uploaded successfully! Your subscription is pending tutor review and will be activated once approved.`
        : `Online card payment processed successfully for ${pkg.title}. Receipt #${receiptNo} issued!`,
      data: {
        id: subscription.id,
        receiptNo,
        packageId: pkg.id,
        packageName: pkg.title,
        amount: subscription.paidAmount,
        currency: 'LKR',
        paymentMethod: normalizedMethod === 'CARD' ? 'Card (Visa/Mastercard)' : 'Bank Deposit (Commercial Bank)',
        bankRefNo: subscription.bankRefNo,
        slipUrl: subscription.slipUrl,
        slipFileName: subscription.slipFileName,
        status: subscription.status.toLowerCase(),
        date: subscription.createdAt.toISOString().split('T')[0],
        validUntil: subscription.endDate.toISOString().split('T')[0],
        teacherName,
        teacherId: pkg.teacherId,
        meetUrl: pkg.teacher?.websiteUrl || `https://meet.google.com/limat-${pkg.id.slice(0, 8)}`,
      },
    });
  } catch (error: any) {
    console.error('Error in checkoutPackage:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 8. Get Student's Assignments with Submission Status & Deadlines
 * GET /api/students/my-assignments
 */
export const getMyAssignments = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getStudentProfileLight(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

<<<<<<< HEAD
    const tenantId = req.user?.tenantId;
    if (!tenantId || profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    // 1. Get student course IDs
    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: profile.id, course: { tenantId } },
      select: { courseId: true },
    });
    const enrolledCourseIds = enrollments.map((e) => e.courseId);

    const subscriptions = await prisma.packageSubscription.findMany({
      where: { studentId: profile.id, status: 'ACTIVE', endDate: { gte: new Date() }, package: { tenantId } },
      select: { package: { select: { courses: { select: { courseId: true, course: { select: { tenantId: true } } } } } } },
    });
    const packageCourseIds = subscriptions.flatMap((subscription) =>
      subscription.package.courses.filter((item) => item.course.tenantId === tenantId).map((item) => item.courseId),
    );
    const entitledCourseIds = Array.from(new Set([...enrolledCourseIds, ...packageCourseIds]));

    // Only assignments connected to a same-tenant course the student can access.
=======
    let tenantId = req.user?.tenantId;
    if (!tenantId) {
      const activeTenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' }, select: { id: true } });
      tenantId = activeTenant?.id || undefined;
    }

    // 1. Get student's enrolled courses/teachers & active package subscriptions
    const [enrollments, activeSubs] = await Promise.all([
      prisma.enrollment.findMany({
        where: { studentId: profile.id },
        select: {
          courseId: true,
          course: { select: { teacherId: true } },
        },
      }),
      prisma.packageSubscription.findMany({
        relationLoadStrategy: 'join',
        where: {
          studentId: profile.id,
          status: 'ACTIVE',
          endDate: { gte: new Date() },
        },
        select: {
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
      res.status(200).json({ success: true, data: [] });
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

    // 2. Fetch assignments strictly for student's enrolled courses / enrolled tutors / active subscriptions
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    const assignments = await prisma.assignment.findMany({
      relationLoadStrategy: 'join',
      where: {
<<<<<<< HEAD
        tenantId,
        courseId: { in: entitledCourseIds },
        topicName: { not: 'ONLINE_QUIZ' },
=======
        OR: accessConditions,
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
        status: { in: ['PUBLISHED', 'ARCHIVED'] },
      },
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
          where: { studentId: profile.id },
        },
      },
      orderBy: { dueDate: 'asc' },
    });

    const formatted = assignments.map((asg) => {
      const mySub = asg.submissions && asg.submissions.length > 0 ? asg.submissions[0] : null;
      const isOverdue = asg.dueDate ? new Date(asg.dueDate).getTime() < Date.now() : false;

      let studentStatus = 'NOT_SUBMITTED';
      if (mySub) {
        studentStatus = mySub.status; // SUBMITTED, MARKED, RESULT_RELEASED
      } else if (isOverdue) {
        studentStatus = 'OVERDUE';
      }

      return {
        id: asg.id,
        courseId: asg.courseId,
        subjectName: asg.subjectName || asg.course?.title || 'General Curriculum',
        title: asg.title,
        instructions: asg.instructions,
        topicName: asg.topicName || 'General Topic',
        dueDate: asg.dueDate ? asg.dueDate.toISOString() : null,
        maxMarks: asg.maxMarks,
        attachmentUrl: asg.attachmentUrl,
        attachmentName: asg.attachmentName,
        teacherName: asg.teacher?.user
          ? `${asg.teacher.user.firstName} ${asg.teacher.user.lastName}`
          : 'Instructor',
        status: studentStatus,
        submission: mySub
          ? {
            id: mySub.id,
            status: mySub.status,
            marksObtained: mySub.marksObtained,
            teacherFeedback: mySub.teacherFeedback,
            submittedAt: mySub.submittedAt.toISOString(),
            markedAt: mySub.markedAt ? mySub.markedAt.toISOString() : null,
            fileAttachmentUrl: mySub.fileAttachmentUrl,
            fileAttachmentName: mySub.fileAttachmentName,
          }
          : null,
      };
    });

    res.status(200).json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error in getMyAssignments:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 9. Submit Assignment Solution (Homework PDF / Text)
 * POST /api/students/assignments/:assignmentId/submit
 */
export const submitMyAssignment = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const assignmentId = typeof req.params.assignmentId === 'string' ? req.params.assignmentId.trim() : '';
    if (!assignmentId) {
      res.status(400).json({ success: false, message: 'Invalid assignment ID' });
      return;
    }

    const { textContent, fileAttachmentUrl, fileAttachmentName } = req.body;

    const profile = await getOrCreateStudentProfile(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    const tenantId = req.user?.tenantId;
    if (!tenantId || profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    const assignment = await prisma.assignment.findFirst({
      where: { id: assignmentId, tenantId },
    });

    if (
      !assignment ||
      assignment.topicName === 'ONLINE_QUIZ' ||
      assignment.tenantId !== tenantId
    ) {
      res.status(404).json({ success: false, message: 'Assignment not found' });
      return;
    }

    if (!assignment.courseId) {
      res.status(403).json({ success: false, message: 'You are not enrolled in this assignment.' });
      return;
    }
    const [enrollment, subscription] = await Promise.all([
      prisma.enrollment.findFirst({
        where: { studentId: profile.id, courseId: assignment.courseId, course: { tenantId } },
        select: { id: true },
      }),
      prisma.packageSubscription.findFirst({
        where: {
          studentId: profile.id,
          status: 'ACTIVE',
          endDate: { gte: new Date() },
          package: {
            tenantId,
            courses: { some: { courseId: assignment.courseId, course: { tenantId } } },
          },
        },
        select: { id: true },
      }),
    ]);
    if (!enrollment && !subscription) {
      res.status(403).json({ success: false, message: 'You are not enrolled in this assignment.' });
      return;
    }

    const actualAssignmentId = assignment.id;

    const submission = await (prisma.assignmentSubmission as any).upsert({
      where: {
        assignmentId_studentId: {
          assignmentId: actualAssignmentId,
          studentId: profile.id,
        },
      },
      create: {
        assignmentId: actualAssignmentId,
        studentId: profile.id,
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
    });

    res.status(200).json({
      success: true,
      message: 'Assignment submitted successfully for tutor review',
      data: submission,
    });
  } catch (error: any) {
    console.error('Error in submitMyAssignment:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 10. Get Student's Academic Evaluation Results & Grades
 * GET /api/students/my-results
 */
export const getMyResults = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getStudentProfileLight(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    const submissions = await prisma.assignmentSubmission.findMany({
      relationLoadStrategy: 'join',
      where: {
        studentId: profile.id,
        marksObtained: { not: null },
        assignment: { tenantId: profile.user?.tenantId || '' },
      },
      select: {
        id: true,
        marksObtained: true,
        teacherFeedback: true,
        markedAt: true,
        updatedAt: true,
        assignment: {
          select: {
            title: true,
            subjectName: true,
            maxMarks: true,
            course: { select: { title: true, code: true } },
            teacher: {
              select: {
                user: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
      orderBy: { markedAt: 'desc' },
    });

    const calculateGrade = (score: number, max: number) => {
      const pct = max > 0 ? (score / max) * 100 : 0;
      if (pct >= 75) return { grade: 'A', designation: 'Distinction' };
      if (pct >= 65) return { grade: 'B', designation: 'Very Good' };
      if (pct >= 55) return { grade: 'C', designation: 'Credit' };
      if (pct >= 35) return { grade: 'S', designation: 'Ordinary Pass' };
      return { grade: 'F', designation: 'Referral' };
    };

    const formatted = submissions.map((sub) => {
      const maxMarks = sub.assignment?.maxMarks || 100;
      const score = sub.marksObtained || 0;
      const pct = Math.round((score / maxMarks) * 100);
      const gradeInfo = calculateGrade(score, maxMarks);

      return {
        id: sub.id,
        assignmentTitle: sub.assignment?.title,
        subjectName: sub.assignment?.subjectName || sub.assignment?.course?.title || 'Subject',
        marksObtained: score,
        maxMarks,
        percentage: pct,
        grade: gradeInfo.grade,
        designation: gradeInfo.designation,
        teacherFeedback: sub.teacherFeedback || 'Marked and verified by tutor.',
        markedAt: sub.markedAt ? sub.markedAt.toISOString() : sub.updatedAt.toISOString(),
        instructor: sub.assignment?.teacher?.user
          ? `${sub.assignment.teacher.user.firstName} ${sub.assignment.teacher.user.lastName}`
          : 'Tutor',
      };
    });

    const avgScore =
      formatted.length > 0
        ? Math.round(formatted.reduce((acc, curr) => acc + curr.percentage, 0) / formatted.length)
        : 0;

    res.status(200).json({
      success: true,
      data: {
        results: formatted,
        summary: {
          totalEvaluated: formatted.length,
          averageScore: avgScore,
          distinctionsCount: formatted.filter((r) => r.grade === 'A').length,
        },
      },
    });
  } catch (error: any) {
    console.error('Error in getMyResults:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 11. Get Student's Live Classes & Masterclasses
 * GET /api/students/my-live-classes
 */
export const getMyLiveClasses = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getStudentProfileLight(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

<<<<<<< HEAD
    const tenantId = req.user?.tenantId;
    if (!tenantId || profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    // 1. Enrolled course IDs
    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: profile.id, course: { tenantId } },
      select: { courseId: true },
    });
    const enrolledCourseIds = enrollments.map((e) => e.courseId);

    // 2. Subscribed tuition packages
    const subscriptions = await prisma.packageSubscription.findMany({
      where: {
        studentId: profile.id,
        status: 'ACTIVE',
        endDate: { gte: new Date() },
        package: { tenantId },
      },
      select: { packageId: true },
    });
=======
    let tenantId = req.user?.tenantId;
    if (!tenantId) {
      const activeTenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' }, select: { id: true } });
      tenantId = activeTenant?.id || undefined;
    }

    // Parallelize enrolled course IDs & active package subscriptions
    const [enrollments, subscriptions] = await Promise.all([
      prisma.enrollment.findMany({
        where: { studentId: profile.id },
        select: {
          courseId: true,
          course: { select: { teacherId: true } },
        },
      }),
      prisma.packageSubscription.findMany({
        relationLoadStrategy: 'join',
        where: {
          studentId: profile.id,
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
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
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

    // If student has no enrollments and no active subscriptions, return empty
    if (
      allowedCourseIds.length === 0 &&
      subscribedPackageIds.length === 0 &&
      allowedTeacherIds.length === 0
    ) {
      res.status(200).json({ success: true, data: [] });
      return;
    }

    // 3. Fetch all live sessions strictly for student's enrolled courses or active packages
    const sessions = await prisma.liveClassSession.findMany({
      relationLoadStrategy: 'join',
      where: {
<<<<<<< HEAD
        tenantId,
=======
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
        OR: [
          ...(allowedCourseIds.length > 0 ? [{ courseId: { in: allowedCourseIds } }] : []),
          ...(subscribedPackageIds.length > 0 ? [{ packageId: { in: subscribedPackageIds } }] : []),
          ...(allowedTeacherIds.length > 0
            ? [{ AND: [{ courseId: null }, { packageId: null }, { teacherId: { in: allowedTeacherIds } }] }]
            : []),
        ],
      },
      include: {
        course: { select: { id: true, title: true, code: true } },
        package: { select: { id: true, title: true, price: true } },
        teacher: {
          select: {
            id: true,
            user: { select: { firstName: true, lastName: true, avatarUrl: true } },
          },
        },
        attendances: {
          where: { studentId: profile.id },
        },
      },
      orderBy: { startTime: 'asc' },
    });

    const now = new Date();
    const formatted = sessions.map((sess) => {
      const isAttended = sess.attendances && sess.attendances.length > 0;
      const myAttendance = isAttended ? sess.attendances[0] : null;
      const isPast = sess.endTime ? sess.endTime < now : sess.startTime < new Date(now.getTime() - 2 * 3600000);
      const isLiveNow = sess.status === 'LIVE' || (!isPast && sess.startTime <= now);

      return {
        id: sess.id,
        title: sess.title,
        description: sess.description,
        topic: sess.topic || 'Curriculum Masterclass',
        subject: sess.course?.title || sess.package?.title || 'Combined Mathematics',
        courseId: sess.courseId,
        packageId: sess.packageId,
        startTime: sess.startTime.toISOString(),
        endTime: sess.endTime ? sess.endTime.toISOString() : null,
        durationMinutes: sess.durationMinutes || 60,
        status: isLiveNow ? 'LIVE' : isPast ? 'COMPLETED' : sess.status,
        platform: sess.platform,
        meetingUrl: sess.meetingUrl,
        meetingId: sess.meetingId,
        passcode: sess.passcode,
        recordingUrl: sess.recordingUrl,
        instructor: sess.teacher?.user
          ? `${sess.teacher.user.firstName} ${sess.teacher.user.lastName}`
          : 'Instructor',
        instructorAvatar: sess.teacher?.user?.avatarUrl,
        hasAttended: isAttended,
        joinedAt: myAttendance?.joinedAt ? myAttendance.joinedAt.toISOString() : null,
      };
    });

    res.status(200).json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error in getMyLiveClasses:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 12. Student Joins Live Class & Confirms Attendance
 * POST /api/students/live-classes/:sessionId/join
 */
export const joinMyLiveClass = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const sessionId = String(req.params.sessionId);
    const profile = await getOrCreateStudentProfile(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    const tenantId = req.user?.tenantId;
    if (!tenantId || profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    const session = await prisma.liveClassSession.findFirst({
      where: { id: sessionId, tenantId },
      include: {
        teacher: {
          include: {
            user: { select: { firstName: true, lastName: true, avatarUrl: true } },
          },
        },
        course: { select: { title: true } },
        package: { select: { title: true } },
      },
    });

    if (!session) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }

    const [enrollment, subscription] = await Promise.all([
      session.courseId
        ? prisma.enrollment.findFirst({
            where: { studentId: profile.id, courseId: session.courseId, course: { tenantId } },
            select: { id: true },
          })
        : Promise.resolve(null),
      session.packageId
        ? prisma.packageSubscription.findFirst({
            where: {
              studentId: profile.id,
              packageId: session.packageId,
              status: 'ACTIVE',
              endDate: { gte: new Date() },
              package: { tenantId },
            },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);
    if (!enrollment && !subscription) {
      res.status(404).json({ success: false, message: 'Live class session not found' });
      return;
    }

    // Upsert attendance record
    const attendance = await prisma.liveClassAttendance.upsert({
      where: {
        sessionId_studentId: {
          sessionId,
          studentId: profile.id,
        },
      },
      create: {
        sessionId,
        studentId: profile.id,
        joinedAt: new Date(),
      },
      update: {
        joinedAt: new Date(),
      },
    });

    res.status(200).json({
      success: true,
      message: 'Attendance verified and recorded',
      data: {
        attendance,
        session: {
          id: session.id,
          title: session.title,
          platform: session.platform,
          meetingUrl: session.meetingUrl,
          meetingId: session.meetingId,
          passcode: session.passcode,
          instructor: session.teacher?.user
            ? `${session.teacher.user.firstName} ${session.teacher.user.lastName}`
            : 'Instructor',
        },
      },
    });
  } catch (error: any) {
    console.error('Error in joinMyLiveClass:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 13. Get Student Weekly Timetable Schedule
 * GET /api/students/my-timetable
 */
export const getMyTimetable = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getStudentProfileLight(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

<<<<<<< HEAD
    const tenantId = req.user?.tenantId;
    if (!tenantId || profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }

    // 1. Enrolled courses
    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: profile.id, course: { tenantId } },
      select: { courseId: true },
    });
    const enrolledCourseIds = enrollments.map((e) => e.courseId);

    // 2. Subscribed tuition packages
    const subscriptions = await prisma.packageSubscription.findMany({
      where: {
        studentId: profile.id,
        status: 'ACTIVE',
        endDate: { gte: new Date() },
        package: { tenantId },
      },
      select: { packageId: true },
    });
=======
    let tenantId = req.user?.tenantId;
    if (!tenantId) {
      const activeTenant = await prisma.tenant.findFirst({ where: { status: 'ACTIVE' }, select: { id: true } });
      tenantId = activeTenant?.id || undefined;
    }

    // Parallelize enrolled courses & active package subscriptions
    const [enrollments, subscriptions] = await Promise.all([
      prisma.enrollment.findMany({
        where: { studentId: profile.id },
        select: {
          courseId: true,
          course: { select: { teacherId: true } },
        },
      }),
      prisma.packageSubscription.findMany({
        relationLoadStrategy: 'join',
        where: {
          studentId: profile.id,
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
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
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

    // If student has no enrollments and no active subscriptions, return empty
    if (
      allowedCourseIds.length === 0 &&
      subscribedPackageIds.length === 0 &&
      allowedTeacherIds.length === 0
    ) {
      res.status(200).json({ success: true, data: [] });
      return;
    }

    // 3. Live sessions scheduled for this week
    const liveSessions = await prisma.liveClassSession.findMany({
      relationLoadStrategy: 'join',
      where: {
<<<<<<< HEAD
        tenantId,
=======
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
        OR: [
          ...(allowedCourseIds.length > 0 ? [{ courseId: { in: allowedCourseIds } }] : []),
          ...(subscribedPackageIds.length > 0 ? [{ packageId: { in: subscribedPackageIds } }] : []),
          ...(allowedTeacherIds.length > 0
            ? [{ AND: [{ courseId: null }, { packageId: null }, { teacherId: { in: allowedTeacherIds } }] }]
            : []),
        ],
        status: { in: ['SCHEDULED', 'LIVE'] },
      },
      select: {
        id: true,
        courseId: true,
        teacherId: true,
        topic: true,
        startTime: true,
        endTime: true,
        platform: true,
        meetingUrl: true,
        status: true,
        course: { select: { title: true, code: true } },
        teacher: {
          select: {
            user: { select: { firstName: true, lastName: true } },
          },
        },
      },
      orderBy: { startTime: 'asc' },
    });

    const daysName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
    const timetableEntries: any[] = liveSessions.map((sess) => {
      const d = new Date(sess.startTime);
      const day = daysName[d.getDay()];
      const hours = d.getHours().toString().padStart(2, '0');
      const minutes = d.getMinutes().toString().padStart(2, '0');
      const startTime = `${hours}:${minutes}`;

      let endTime = '10:30';
      if (sess.endTime) {
        const ed = new Date(sess.endTime);
        endTime = `${ed.getHours().toString().padStart(2, '0')}:${ed.getMinutes().toString().padStart(2, '0')}`;
      } else {
        const endHour = ((d.getHours() + 2) % 24).toString().padStart(2, '0');
        endTime = `${endHour}:${minutes}`;
      }

      return {
        id: sess.id,
        day,
        classId: sess.courseId || 'cls_cohort',
        className: profile.gradeLevel || 'Grade 12 / 13 A/L',
        subjectId: sess.courseId || 'subj_live',
        subjectName: sess.course?.title || sess.topic || 'Academic Masterclass',
        subjectCode: sess.course?.code || 'LIVE-101',
        teacherId: sess.teacherId,
        teacherName: sess.teacher?.user
          ? `${sess.teacher.user.firstName} ${sess.teacher.user.lastName}`
          : 'Lead Specialist Educator',
        startTime,
        endTime,
        room: `Live Studio (${sess.platform || 'Jitsi HD'})`,
        periodType: 'MASTERCLASS',
        platform: sess.platform || 'JITSI',
        meetingUrl: sess.meetingUrl || `https://meet.jit.si/LimatLive_${sess.id.slice(0, 8)}`,
        isLiveNow: sess.status === 'LIVE',
      };
    });

    res.status(200).json({
      success: true,
      data: timetableEntries,
    });
  } catch (error: any) {
    console.error('Error in getMyTimetable:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 14. Get Student's Accessible Library Resources & Past Papers
 * GET /api/students/my-resources
 */
export const getMyLibraryResources = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getStudentProfileLight(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    const tenantId = req.user?.tenantId;
    if (!tenantId || profile.user?.tenantId !== tenantId) {
      res.status(403).json({ success: false, message: 'An organization is required.' });
      return;
    }
    const { resourceType, subject, year, medium, search } = req.query;

<<<<<<< HEAD
    // Get student's active package subscriptions
    const subscriptions = await prisma.packageSubscription.findMany({
      where: {
        studentId: profile.id,
        status: 'ACTIVE',
        endDate: { gte: new Date() },
        package: { tenantId },
      },
      include: {
        package: {
          select: { id: true, teacherId: true },
=======
    // Parallelize active package subscriptions (without slipUrl) & direct course enrollments
    const [subscriptions, enrollments] = await Promise.all([
      prisma.packageSubscription.findMany({
        relationLoadStrategy: 'join',
        where: {
          studentId: profile.id,
          status: 'ACTIVE',
          endDate: { gte: new Date() },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
        },
        select: {
          packageId: true,
          package: {
            select: { id: true, teacherId: true },
          },
        },
      }),
      prisma.enrollment.findMany({
        relationLoadStrategy: 'join',
        where: { studentId: profile.id },
        select: {
          course: { select: { id: true, teacherId: true } },
        },
      }),
    ]);
    const subscribedPackageIds = subscriptions.map((s) => s.packageId);
    const subscribedTeacherIds = subscriptions
      .map((s) => s.package?.teacherId)
      .filter((tId): tId is string => Boolean(tId));
<<<<<<< HEAD

    // Get student's direct course enrollments
    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: profile.id, course: { tenantId } },
      include: {
        course: { select: { id: true, teacherId: true } },
      },
    });
=======
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    const enrolledTeacherIds = enrollments
      .map((e) => e.course?.teacherId)
      .filter((tId): tId is string => Boolean(tId));

    const allAllowedTeacherIds = Array.from(new Set([...subscribedTeacherIds, ...enrolledTeacherIds]));

    const accessConditions: any[] = [
      { visibility: 'PUBLIC' },
      { packageId: { in: subscribedPackageIds } },
    ];
    if (allAllowedTeacherIds.length > 0) {
      accessConditions.push({ teacherId: { in: allAllowedTeacherIds } });
    }

    const whereClause: any = {
      status: 'published',
      tenantId,
      AND: [
        { OR: accessConditions },
      ],
    };

    if (resourceType && typeof resourceType === 'string' && resourceType !== 'all') {
      const typeUpper = resourceType.toUpperCase();
      if (['PAST_PAPER', 'TUTE', 'BOOK'].includes(typeUpper)) {
        whereClause.resourceType = typeUpper;
      }
    }

    if (subject && typeof subject === 'string' && subject !== 'all') {
      whereClause.subject = { contains: subject, mode: 'insensitive' };
    }

    if (year && typeof year === 'string' && year !== 'all') {
      whereClause.year = parseInt(year, 10);
    }

    if (medium && typeof medium === 'string' && medium !== 'all') {
      whereClause.medium = { contains: medium, mode: 'insensitive' };
    }

    if (search && typeof search === 'string' && search.trim()) {
      whereClause.AND.push({
        OR: [
          { title: { contains: search, mode: 'insensitive' } },
          { subject: { contains: search, mode: 'insensitive' } },
          { topic: { contains: search, mode: 'insensitive' } },
        ],
      });
    }

    const resources = await prisma.libraryResource.findMany({
      relationLoadStrategy: 'join',
      where: whereClause,
      include: {
        teacher: {
          select: {
            id: true,
            user: {
              select: { firstName: true, lastName: true, avatarUrl: true },
            },
          },
        },
        package: {
          select: { id: true, title: true, price: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const formatted = resources.map((r) => {
      const isSubOnly = r.visibility === 'SUBSCRIBERS_ONLY';
      const hasAccess =
        !isSubOnly ||
        (r.packageId ? subscribedPackageIds.includes(r.packageId) : false) ||
        (r.teacherId ? subscribedTeacherIds.includes(r.teacherId) : false);

      return {
        id: r.id,
        title: r.title,
        description: r.description || '',
        resourceType: r.resourceType.toLowerCase(),
        subject: r.subject,
        topic: r.topic || undefined,
        category: r.category || 'General',
        year: r.year || undefined,
        medium: r.medium || undefined,
        examType: r.examType || undefined,
        paperPart: r.paperPart || undefined,
        fileUrl: hasAccess ? r.fileUrl : null,
        fileName: r.fileName || 'Resource.pdf',
        fileSize: r.fileSize || '2.4 MB',
        fileType: r.fileType || 'pdf',
        coverImage: r.coverImage || undefined,
        hasMarkingScheme: r.hasMarkingScheme,
        markingSchemeUrl: hasAccess ? r.markingSchemeUrl : null,
        markingSchemeNotes: hasAccess ? r.markingSchemeNotes : null,
        timeAllowedMinutes: r.timeAllowedMinutes || 180,
        visibility: r.visibility.toLowerCase(),
        status: r.status,
        allowDownload: r.allowDownload,
        viewsCount: r.viewsCount,
        downloadsCount: r.downloadsCount,
        author: r.teacher?.user ? `${r.teacher.user.firstName} ${r.teacher.user.lastName}` : 'Tutor',
        authorAvatar: r.teacher?.user?.avatarUrl || undefined,
        teacherId: r.teacherId,
        packageId: r.packageId,
        packageName: r.package?.title || undefined,
        isLocked: !hasAccess,
        createdAt: r.createdAt.toISOString(),
      };
    });

    res.status(200).json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error in getMyLibraryResources:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 10. Get Student's Pending Guardian Link Requests
 * GET /api/students/guardian-requests
 */
export const getGuardianRequests = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const studentProfile = await prisma.studentProfile.findUnique({
      where: { userId },
      include: { user: { select: { tenantId: true } } },
    });

    if (!studentProfile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }
    const studentTenantId = studentProfile.user?.tenantId;
    if (!studentTenantId) {
      res.status(403).json({ success: false, message: 'Student account is not assigned to an organization' });
      return;
    }

    const requests = await prisma.parentStudentLinkRequest.findMany({
      where: {
        studentId: studentProfile.id,
        tenantId: studentTenantId,
        status: 'PENDING',
        parent: { user: { tenantId: studentTenantId } },
      },
      include: {
        parent: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                avatarUrl: true,
                tenantId: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.status(200).json({
      success: true,
      data: requests.map((r: any) => ({
        id: r.id,
        parentId: r.parentId,
        parentName: `${r.parent.user.firstName} ${r.parent.user.lastName}`.trim(),
        parentEmail: r.parent.user.email,
        parentAvatar: r.parent.user.avatarUrl || null,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error: any) {
    console.error('Error in getGuardianRequests:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 11. Respond to Guardian Link Request (Accept or Decline)
 * POST /api/students/guardian-requests/:requestId/respond
 */
export const respondToGuardianRequest = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const requestId = String(req.params.requestId || '').trim();
    const action = String(req.body?.action || '').trim().toUpperCase();

    if (!isRecordId(requestId) || !['ACCEPT', 'DECLINE'].includes(action)) {
      res.status(400).json({ success: false, message: 'Valid action (ACCEPT or DECLINE) required' });
      return;
    }

    const studentProfile = await prisma.studentProfile.findUnique({
      where: { userId },
      include: { user: { select: { tenantId: true } } },
    });

    if (!studentProfile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }
    const studentTenantId = studentProfile.user?.tenantId;
    if (!studentTenantId) {
      res.status(403).json({ success: false, message: 'Student account is not assigned to an organization' });
      return;
    }

    const linkRequest: any = await prisma.parentStudentLinkRequest.findFirst({
      where: {
        id: requestId,
        studentId: studentProfile.id,
        tenantId: studentTenantId,
        status: 'PENDING',
        parent: { user: { tenantId: studentTenantId } },
      },
      include: {
        parent: {
          include: {
            user: {
              select: { firstName: true, lastName: true, email: true, tenantId: true },
            },
          },
        },
      },
    });

    if (!linkRequest) {
      res.status(404).json({ success: false, message: 'Pending guardian link request not found or already processed' });
      return;
    }

    if (linkRequest.tenantId !== studentTenantId || linkRequest.parent?.user?.tenantId !== studentTenantId) {
      res.status(404).json({ success: false, message: 'Pending guardian link request not found or already processed' });
      return;
    }

    if (action === 'ACCEPT') {
      await prisma.$transaction(async (tx: any) => {
        const requestUpdate = await tx.parentStudentLinkRequest.updateMany({
          where: {
            id: requestId,
            studentId: studentProfile.id,
            tenantId: studentTenantId,
            status: 'PENDING',
          },
          data: { status: 'ACCEPTED' },
        });
        if (requestUpdate.count !== 1) {
          throw Object.assign(new Error('Request is no longer pending'), { statusCode: 409 });
        }
        const studentUpdate = await tx.studentProfile.updateMany({
          where: { id: studentProfile.id, OR: [{ guardianId: null }, { guardianId: linkRequest.parentId }] },
          data: { guardianId: linkRequest.parentId },
        });
        if (studentUpdate.count !== 1) {
          throw Object.assign(new Error('Student already has another parent'), { statusCode: 409 });
        }
      });

      const parentName = `${linkRequest.parent.user.firstName} ${linkRequest.parent.user.lastName}`.trim();
      res.status(200).json({
        success: true,
        message: `Approved! ${parentName} is now connected as your Guardian.`,
        data: { status: 'ACCEPTED' },
      });
    } else {
      const declined = await prisma.parentStudentLinkRequest.updateMany({
        where: {
          id: requestId,
          studentId: studentProfile.id,
          tenantId: studentTenantId,
          status: 'PENDING',
        },
        data: { status: 'REJECTED' },
      });
      if (declined.count !== 1) {
        res.status(409).json({ success: false, message: 'Request is no longer pending' });
        return;
      }

      res.status(200).json({
        success: true,
        message: 'Guardian link request declined.',
        data: { status: 'REJECTED' },
      });
    }
  } catch (error: any) {
    if (error?.statusCode === 409) {
      res.status(409).json({ success: false, message: 'The guardian request can no longer be accepted' });
      return;
    }
    console.error('Error in respondToGuardianRequest:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 16. Get Persistent Completed Lesson IDs for Student
 * GET /api/students/completed-lessons
 */
export const getCompletedLessons = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const profile = await getOrCreateStudentProfile(userId);
    if (!profile) {
      res.status(200).json({ success: true, data: [] });
      return;
    }

    const rows = await prisma.studentLessonCompletion.findMany({
      where: { studentId: profile.id },
      select: { lessonId: true },
      orderBy: { completedAt: 'asc' },
    });

    res.status(200).json({
      success: true,
      data: rows.map((r) => r.lessonId),
    });
  } catch (error: any) {
    console.error('Error in getCompletedLessons:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 17. Toggle / Persist Student Lesson Completion
 * POST /api/students/completed-lessons/toggle
 */
export const toggleLessonCompletion = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const lessonId = typeof req.body?.lessonId === 'string' ? req.body.lessonId.trim() : '';
    const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId.trim() : undefined;
    const explicitCompleted = typeof req.body?.completed === 'boolean' ? req.body.completed : undefined;

    if (!lessonId) {
      res.status(400).json({ success: false, message: 'lessonId is required' });
      return;
    }

    const profile = await getOrCreateStudentProfile(userId);
    if (!profile) {
      res.status(404).json({ success: false, message: 'Student profile not found' });
      return;
    }

    const existing = await prisma.studentLessonCompletion.findUnique({
      where: {
        studentId_lessonId: {
          studentId: profile.id,
          lessonId,
        },
      },
    });

    const targetCompleted = explicitCompleted !== undefined ? explicitCompleted : !existing;

    if (targetCompleted && !existing) {
      await prisma.studentLessonCompletion.create({
        data: {
          studentId: profile.id,
          lessonId,
          courseId: courseId || null,
        },
      });
    } else if (!targetCompleted && existing) {
      await prisma.studentLessonCompletion.delete({
        where: { id: existing.id },
      });
    }

    const rows = await prisma.studentLessonCompletion.findMany({
      where: { studentId: profile.id },
      select: { lessonId: true },
    });

    res.status(200).json({
      success: true,
      lessonId,
      completed: targetCompleted,
      data: rows.map((r) => r.lessonId),
    });
  } catch (error: any) {
    console.error('Error in toggleLessonCompletion:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};
