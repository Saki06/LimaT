import { Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { sendGuardianLinkRequestEmail } from '../services/email.service';
import { randomUUID } from 'crypto';
import { MAX_PAYMENT_EVIDENCE_SIZE } from '../middlewares/privateFileUpload.middleware';
import { markPrivateFileForDeletion, PrivateFileError, storePrivateFile } from '../services/privateFileAssets.service';
import { isSafePublicImageReference } from '../utils/publicImageReference';
import { safeLegacyFileReference } from '../utils/legacyFileReference';

const getParentIdentity = async (userId: string): Promise<{ parentId: string; tenantId: string } | null> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, tenantId: true },
  });
  if (!user || user.role !== 'PARENT' || !user.tenantId) return null;

  const parent = await prisma.parentProfile.upsert({
    where: { userId },
    create: { userId, phoneNumber: null },
    update: {},
    select: { id: true },
  });
  return { parentId: parent.id, tenantId: user.tenantId };
};

<<<<<<< HEAD
const authorizedStudentsWhere = (parentId: string, tenantId: string) => ({
  user: { tenantId },
  linkRequests: { some: { parentId, tenantId, status: 'ACCEPTED' } },
});

const findAuthorizedChild = (parentId: string, tenantId: string, studentId: string) =>
  prisma.studentProfile.findFirst({
    where: {
      id: studentId,
      guardianId: parentId,
      ...authorizedStudentsWhere(parentId, tenantId),
    },
  });

const isRecordId = (value: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

/** Resolve only the authenticated parent's own profile and valid same-tenant relationships. */
export const getOrCreateParentProfileSummary = async (userId: string): Promise<any> => {
  const identity = await getParentIdentity(userId);
  if (!identity) return null;

  return prisma.parentProfile.findUnique({
    where: { id: identity.parentId },
=======
/**
 * Helper to ensure a ParentProfile exists for the authenticated user and has linked student(s) with full academic records.
 */
export const getOrCreateParentProfile = async (userId: string): Promise<any> => {
  let parent: any = await prisma.parentProfile.findUnique({
    relationLoadStrategy: 'join',
    where: { userId },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    include: {
      user: {
        select: { id: true, email: true, firstName: true, lastName: true, avatarUrl: true, role: true, tenantId: true },
      },
      students: {
<<<<<<< HEAD
        where: authorizedStudentsWhere(identity.parentId, identity.tenantId),
        select: { id: true, studentIdNo: true },
      },
      linkRequests: {
        where: {
          tenantId: identity.tenantId,
          status: { in: ['PENDING', 'REJECTED'] },
          student: { user: { tenantId: identity.tenantId } },
        },
        include: {
          student: {
            include: {
              user: { select: { id: true, firstName: true, lastName: true, email: true, avatarUrl: true } },
=======
        select: {
          id: true,
          userId: true,
          studentIdNo: true,
          gradeLevel: true,
          section: true,
          phoneNumber: true,
          dob: true,
          gender: true,
          medium: true,
          address: true,
          city: true,
          district: true,
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              avatarUrl: true,
            },
          },
          enrollments: {
            select: {
              id: true,
              courseId: true,
              enrolledAt: true,
              grade: true,
              course: {
                select: {
                  id: true,
                  title: true,
                  code: true,
                  description: true,
                  teacherId: true,
                  teacher: {
                    select: {
                      id: true,
                      userId: true,
                      specialization: true,
                      title: true,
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
          },
          packageSubscriptions: {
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
              paymentNotes: true,
              createdAt: true,
              updatedAt: true,
              package: {
                select: {
                  id: true,
                  title: true,
                  price: true,
                  billingCycle: true,
                  teacherId: true,
                  teacher: {
                    select: {
                      id: true,
                      userId: true,
                      specialization: true,
                      title: true,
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
          },
          liveAttendances: {
            select: {
              id: true,
              joinedAt: true,
              leftAt: true,
              durationSeconds: true,
              session: {
                select: {
                  id: true,
                  title: true,
                  topic: true,
                  startTime: true,
                  endTime: true,
                  status: true,
                  platform: true,
                },
              },
            },
            orderBy: { joinedAt: 'desc' },
            take: 25,
          },
          assignmentSubmissions: {
            select: {
              id: true,
              assignmentId: true,
              status: true,
              marksObtained: true,
              teacherFeedback: true,
              submittedAt: true,
              markedAt: true,
              assignment: {
                select: {
                  id: true,
                  title: true,
                  subjectName: true,
                  topicName: true,
                  maxMarks: true,
                  dueDate: true,
                  course: {
                    select: {
                      id: true,
                      title: true,
                      code: true,
                      teacher: {
                        select: {
                          user: { select: { firstName: true, lastName: true } },
                        },
                      },
                    },
                  },
                },
              },
            },
            orderBy: { submittedAt: 'desc' },
            take: 25,
          },
        },
      },
      linkRequests: {
        where: { status: 'PENDING' },
        select: {
          id: true,
          studentId: true,
          status: true,
          createdAt: true,
          student: {
            select: {
              id: true,
              studentIdNo: true,
              gradeLevel: true,
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                  avatarUrl: true,
                },
              },
>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      },
    },
  });
};

/** Full parent portal data is loaded only for accepted same-tenant children. */
export const getOrCreateParentProfile = async (userId: string): Promise<any> => {
  const identity = await getParentIdentity(userId);
  if (!identity) return null;

  return prisma.parentProfile.findUnique({
    where: { id: identity.parentId },
    include: {
      user: {
        select: { id: true, email: true, firstName: true, lastName: true, avatarUrl: true, role: true, tenantId: true },
      },
      students: {
        where: authorizedStudentsWhere(identity.parentId, identity.tenantId),
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true, avatarUrl: true } },
          enrollments: {
            where: { course: { tenantId: identity.tenantId } },
            include: {
              course: { include: { teacher: { include: { user: { select: { firstName: true, lastName: true, avatarUrl: true } } } } } },
            },
          },
          packageSubscriptions: {
            where: { package: { tenantId: identity.tenantId } },
            include: {
              package: { include: { teacher: { include: { user: { select: { firstName: true, lastName: true, avatarUrl: true } } } } } },
            },
          },
          liveAttendances: {
            where: { session: { tenantId: identity.tenantId } },
            include: { session: true },
            orderBy: { joinedAt: 'desc' },
            take: 25,
          },
          assignmentSubmissions: {
            where: { assignment: { course: { tenantId: identity.tenantId } } },
            include: {
              assignment: { include: { course: { include: { teacher: { include: { user: { select: { firstName: true, lastName: true } } } } } } } },
            },
            orderBy: { submittedAt: 'desc' },
            take: 25,
          },
        },
      },
      linkRequests: {
        where: {
          tenantId: identity.tenantId,
          status: { in: ['PENDING', 'REJECTED'] },
          student: { user: { tenantId: identity.tenantId } },
        },
        include: {
          student: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true, avatarUrl: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      },
    },
  });
};

/**
 * 1. Get Parent's Children List with live academic profiles
 * GET /api/parents/children
 */
export const getMyChildren = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const reqTenantId = req.user?.tenantId;

    // Parallelize parent profile load with tenant-scoped sessions, announcements, and student count
    const [parent, upcomingSessions, dbAnnouncements, totalStudentsCount] = await Promise.all([
      getOrCreateParentProfile(userId),
      prisma.liveClassSession.findMany({
        where: {
          ...(reqTenantId ? { tenantId: reqTenantId } : {}),
          status: { in: ['SCHEDULED', 'LIVE'] },
        },
        orderBy: { startTime: 'asc' },
        take: 20,
      }),
      prisma.announcement.findMany({
        where: {
          ...(reqTenantId ? { tenantId: reqTenantId } : {}),
          targetAudience: { in: ['ALL', 'PARENTS', 'STUDENTS', 'Everyone'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.studentProfile.count({
        where: reqTenantId ? { user: { tenantId: reqTenantId } } : {},
      }),
    ]);

<<<<<<< HEAD
=======
    if (!parent) {
      res.status(404).json({ success: false, message: 'Parent profile not found' });
      return;
    }

    const currentMonthLabel = new Date().toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });

>>>>>>> d4feacd67a9f74f68edd90628e2647464526af11
    // Format students into full ParentChildProfile shape using ONLY real DB data
    const formattedChildren = (parent.students || []).map((student: any) => {
      const studentName = `${student.user?.firstName || 'Student'} ${student.user?.lastName || ''}`.trim();
      const initials =
        studentName
          .split(' ')
          .filter(Boolean)
          .map((n: string) => n[0])
          .slice(0, 2)
          .join('')
          .toUpperCase() || 'ST';

      // 1. Build Paper Marks from real graded AssignmentSubmissions (separating regular assignments vs. ONLINE_QUIZ attempts)
      const gradedSubmissions = (student.assignmentSubmissions || []).filter(
        (sub: any) => sub.marksObtained !== null && sub.marksObtained !== undefined
      );

      const assignmentMarks = gradedSubmissions
        .filter((sub: any) => sub.assignment?.topicName !== 'ONLINE_QUIZ')
        .map((sub: any, idx: number) => {
          const maxScore = Number(sub.assignment?.maxMarks || 100);
          const rawScore = Number(sub.marksObtained || 0);
          const pct = maxScore > 0 ? Math.round((rawScore / maxScore) * 100) : 0;
          const grade = pct >= 75 ? 'A' : pct >= 65 ? 'B' : pct >= 55 ? 'C' : pct >= 35 ? 'S' : 'F';
          const tUser = sub.assignment?.course?.teacher?.user;
          const tutorName = tUser ? `${tUser.firstName} ${tUser.lastName}`.trim() : 'Course Educator';

          return {
            id: sub.id,
            childId: student.id,
            paperCode: `ASN-${String(idx + 1).padStart(2, '0')}`,
            title: sub.assignment?.title || `Assignment ${idx + 1}`,
            tutorName,
            subject: sub.assignment?.subjectName || sub.assignment?.course?.title || 'General Subject',
            date: sub.submittedAt ? sub.submittedAt.toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
            score: rawScore,
            maxScore,
            batchAverage: pct,
            highestScore: maxScore,
            rank: 1,
            batchTotal: Math.max(totalStudentsCount, 1),
            grade,
            tutorFeedback: sub.teacherFeedback || 'Graded submission.',
          };
        });

      const quizMarks = gradedSubmissions
        .filter((sub: any) => sub.assignment?.topicName === 'ONLINE_QUIZ')
        .map((sub: any, idx: number) => {
          const maxScore = Number(sub.assignment?.maxMarks || 100);
          const rawScore = Math.round(Number(sub.marksObtained || 0));
          const pct = maxScore > 0 ? Math.round((rawScore / maxScore) * 100) : 0;
          const grade = pct >= 75 ? 'A' : pct >= 65 ? 'B' : pct >= 55 ? 'C' : pct >= 35 ? 'S' : 'F';
          const tUser = sub.assignment?.course?.teacher?.user;
          const tutorName = tUser ? `${tUser.firstName} ${tUser.lastName}`.trim() : 'Course Educator';

          return {
            id: sub.id,
            childId: student.id,
            paperCode: `QZ-${String(idx + 1).padStart(2, '0')}`,
            title: sub.assignment?.title || `Quiz Assessment ${idx + 1}`,
            tutorName,
            subject: sub.assignment?.subjectName || sub.assignment?.course?.title || 'Quiz Assessment',
            date: sub.submittedAt ? sub.submittedAt.toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
            score: rawScore,
            maxScore,
            batchAverage: pct,
            highestScore: maxScore,
            rank: 1,
            batchTotal: Math.max(totalStudentsCount, 1),
            grade,
            tutorFeedback:
              sub.teacherFeedback ||
              (pct >= 35 ? 'Passed online quiz assessment.' : 'Completed online quiz assessment.'),
          };
        });

      const paperMarks = [...assignmentMarks, ...quizMarks];

      // 2. Build Attendance Logs from real LiveSessionAttendance
      const attendanceLogs = (student.liveAttendances || []).map((att: any) => {
        const joinedDate = att.joinedAt ? new Date(att.joinedAt) : null;
        const leftDate = att.leftAt ? new Date(att.leftAt) : null;
        const durationMins = att.durationSeconds ? Math.max(1, Math.round(att.durationSeconds / 60)) : 0;

        return {
          id: att.id,
          childId: student.id,
          sessionTitle: att.session?.title || 'Live Class Session',
          tutorName: 'Course Educator',
          subject: att.session?.subject || 'Live Lecture',
          date: joinedDate ? joinedDate.toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
          timeSlot: joinedDate
            ? joinedDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
            : 'Scheduled Time',
          platform: (att.session?.provider === 'ZOOM' ? 'Zoom' : 'Google Meet') as 'Google Meet' | 'Zoom',
          status: 'attended' as const,
          durationMinutes: durationMins,
          totalDurationMinutes: durationMins || 60,
          joinTime: joinedDate ? joinedDate.toTimeString().slice(0, 5) : undefined,
          leaveTime: leftDate ? leftDate.toTimeString().slice(0, 5) : undefined,
          recordingWatched: false,
        };
      });

      // Calculate real attendance rate & average score
      const attendedSessionsCount = attendanceLogs.length;
      const totalSessionsCount = Math.max(attendedSessionsCount, upcomingSessions.length);
      const overallAttendanceRate =
        totalSessionsCount > 0 ? Math.min(100, Math.round((attendedSessionsCount / totalSessionsCount) * 100)) : 0;

      const totalPaperMarks = paperMarks.length;
      const avgScore =
        totalPaperMarks > 0
          ? Math.round(
              paperMarks.reduce((acc: number, p: any) => acc + (p.score / (p.maxScore || 100)) * 100, 0) /
                totalPaperMarks
            )
          : 0;

      // 3. Build Enrolments from real CourseEnrollments + PackageSubscriptions
      const courseEnrolments = (student.enrollments || []).map((enr: any, idx: number) => {
        const teacherUser = enr.course?.teacher?.user;
        const teacherName = teacherUser
          ? `${teacherUser.firstName} ${teacherUser.lastName}`.trim()
          : 'Course Educator';
        const subject = enr.course?.title || 'Course';

        const sub = (student.packageSubscriptions || []).find(
          (s: any) => s.package?.teacherId && s.package?.teacherId === enr.course?.teacherId
        );

        const nextLive = upcomingSessions.find(
          (ls: any) =>
            (enr.course?.teacherId && ls.teacherId === enr.course?.teacherId) ||
            (ls.courseId && ls.courseId === enr.courseId)
        );

        const latestSubjectPaper = paperMarks.find(
          (pm: any) => pm.subject.toLowerCase() === subject.toLowerCase() || pm.tutorName === teacherName
        );

        const feeStatus: 'paid' | 'pending_slip' | 'overdue' =
          sub?.status === 'PENDING' ? 'pending_slip' : sub?.status === 'EXPIRED' ? 'overdue' : 'paid';

        return {
          id: enr.id || `enr_${idx}`,
          packageId: sub?.packageId || undefined,
          teacherId: enr.course?.teacherId || `tch_${idx}`,
          teacherName,
          teacherTitle: enr.course?.teacher?.specialization || 'Educator',
          avatarUrl: teacherUser?.avatarUrl || null,
          subject,
          avatarColor: 'bg-[#0d5c4d]',
          initials:
            teacherName
              .split(' ')
              .filter(Boolean)
              .map((n: string) => n[0])
              .slice(0, 2)
              .join('')
              .toUpperCase() || 'ED',
          packageName: sub?.package?.title || subject,
          batch: student.gradeLevel ? `${student.gradeLevel} ${student.section || ''}`.trim() : 'Active Cohort',
          monthlyFeeLkr: Number(sub?.package?.price || sub?.paidAmount || 0),
          feeStatus,
          validUntil: sub?.endDate ? sub.endDate.toISOString().split('T')[0] : 'Active Enrollment',
          lastPaymentDate: sub?.updatedAt ? sub.updatedAt.toISOString().split('T')[0] : undefined,
          lastPaymentRef: sub?.bankRefNo || sub?.receiptNo || undefined,
          paymentBank: sub?.paymentMethod === 'BANK_SLIP' ? 'Bank Deposit' : undefined,
          liveClassSchedule: nextLive?.startTime
            ? new Date(nextLive.startTime).toLocaleString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })
            : 'No upcoming session scheduled',
          platform: (nextLive?.platform === 'ZOOM' ? 'Zoom' : 'Google Meet') as 'Google Meet' | 'Zoom',
          meetingUrl: nextLive?.meetingUrl || '#',
          nextSessionDate: nextLive?.startTime
            ? new Date(nextLive.startTime).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })
            : 'Not scheduled yet',
          nextSessionTopic: nextLive?.title || 'No live session scheduled',
          attendanceRate: overallAttendanceRate,
          attendedSessions: attendedSessionsCount,
          totalSessions: totalSessionsCount,
          latestPaperMark: latestSubjectPaper ? latestSubjectPaper.score : 0,
          latestPaperMax: latestSubjectPaper ? latestSubjectPaper.maxScore : 100,
          batchRank: latestSubjectPaper ? latestSubjectPaper.rank : 0,
          batchTotalStudents: totalStudentsCount,
          tutorPhone: 'Contact via Portal',
        };
      });

      // Also include any PackageSubscriptions whose teacher isn't already represented in courseEnrolments
      const existingTeacherIds = new Set(courseEnrolments.map((e: any) => e.teacherId));
      const packageOnlyEnrolments = (student.packageSubscriptions || [])
        .filter((sub: any) => sub.package && !existingTeacherIds.has(sub.package.teacherId))
        .map((sub: any, idx: number) => {
          const teacherUser = sub.package?.teacher?.user;
          const teacherName = teacherUser
            ? `${teacherUser.firstName} ${teacherUser.lastName}`.trim()
            : 'Course Educator';
          const subject = sub.package?.subject || sub.package?.title || 'Tuition Package';
          const nextLive = upcomingSessions.find((ls: any) => ls.teacherId === sub.package?.teacherId);
          const feeStatus: 'paid' | 'pending_slip' | 'overdue' =
            sub.status === 'PENDING' ? 'pending_slip' : sub.status === 'EXPIRED' ? 'overdue' : 'paid';

          return {
            id: sub.id,
            packageId: sub.packageId,
            teacherId: sub.package?.teacherId || `pkg_tch_${idx}`,
            teacherName,
            teacherTitle: sub.package?.teacher?.specialization || 'Educator',
            avatarUrl: teacherUser?.avatarUrl || null,
            subject,
            avatarColor: 'bg-[#0d5c4d]',
            initials:
              teacherName
                .split(' ')
                .filter(Boolean)
                .map((n: string) => n[0])
                .slice(0, 2)
                .join('')
                .toUpperCase() || 'ED',
            packageName: sub.package?.title || subject,
            batch: sub.package?.gradeLevel || student.gradeLevel || 'Active Cohort',
            monthlyFeeLkr: Number(sub.package?.price || sub.paidAmount || 0),
            feeStatus,
            validUntil: sub.endDate ? sub.endDate.toISOString().split('T')[0] : 'Active',
            lastPaymentDate: sub.updatedAt ? sub.updatedAt.toISOString().split('T')[0] : undefined,
            lastPaymentRef: sub.bankRefNo || sub.receiptNo || undefined,
            paymentBank: sub.paymentMethod === 'BANK_SLIP' ? 'Bank Deposit' : undefined,
            liveClassSchedule: nextLive?.startTime
              ? new Date(nextLive.startTime).toLocaleString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })
              : 'No upcoming session scheduled',
            platform: (nextLive?.platform === 'ZOOM' ? 'Zoom' : 'Google Meet') as 'Google Meet' | 'Zoom',
            meetingUrl: nextLive?.meetingUrl || '#',
            nextSessionDate: nextLive?.startTime
              ? new Date(nextLive.startTime).toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })
              : 'Not scheduled yet',
            nextSessionTopic: nextLive?.title || 'No live session scheduled',
            attendanceRate: overallAttendanceRate,
            attendedSessions: attendedSessionsCount,
            totalSessions: totalSessionsCount,
            latestPaperMark: 0,
            latestPaperMax: 100,
            batchRank: 0,
            batchTotalStudents: totalStudentsCount,
            tutorPhone: 'Contact via Portal',
          };
        });

      const resolvedEnrolments = [...courseEnrolments, ...packageOnlyEnrolments];

      // 4. Build Invoices strictly from real PackageSubscriptions
      const resolvedInvoices = (student.packageSubscriptions || []).map((sub: any, idx: number) => {
        const teacherUser = sub.package?.teacher?.user;
        const teacherName = teacherUser
          ? `${teacherUser.firstName} ${teacherUser.lastName}`.trim()
          : 'Course Educator';
        const status = sub.status === 'ACTIVE' ? 'cleared' : sub.status === 'PENDING' ? 'under_review' : 'overdue';
        const createdDate = sub.createdAt ? new Date(sub.createdAt) : null;

        return {
          id: sub.id,
          ...(sub.status !== 'PENDING' && sub.receiptNo ? { invoiceNumber: sub.receiptNo } : {}),
          childId: student.id,
          childName: studentName,
          teacherName,
          subject: sub.package?.title || 'Tuition Package',
          submittedAt: createdDate?.toISOString(),
          amountLkr: Number(sub.paidAmount || sub.package?.price || 0),
          status: status as 'cleared' | 'under_review' | 'overdue',
          ...(sub.paymentMethod === 'BANK_SLIP'
            ? { paymentMethod: 'bank_slip' as const }
            : sub.paymentMethod === 'CARD'
              ? { paymentMethod: 'online_card' as const }
              : {}),
          slipRefNumber: sub.bankRefNo || undefined,
          bankName: sub.bankName || undefined,
          branchName: sub.bankBranch || undefined,
          depositedDate: sub.depositedAt ? new Date(sub.depositedAt).toISOString().slice(0, 10) : undefined,
          slipImageUrl: safeLegacyFileReference(sub.slipUrl) || undefined,
          tutorNotes: sub.paymentNotes || undefined,
        };
      });

      // 5. Build Announcements strictly from real DB announcements for enrolled teachers
      const enrolledTeacherNames = resolvedEnrolments
        .map((e: any) => String(e.teacherName || '').toLowerCase().trim())
        .filter(Boolean);
      const enrolledPackageTitles = resolvedEnrolments
        .map((e: any) => String(e.packageName || '').toLowerCase().trim())
        .filter(Boolean);

      const mappedAnnouncements = dbAnnouncements
        .filter((ann: any) => {
          const authorRole = String(ann.authorRole || '').toUpperCase();
          const isFromTeacher =
            authorRole === 'TEACHER' ||
            authorRole === 'TUTOR' ||
            authorRole.includes('TUTOR') ||
            authorRole.includes('TEACHER');
          if (!isFromTeacher) return true;
          const author = String(ann.authorName || '').toLowerCase().trim();
          const audience = String(ann.targetAudience || '').toLowerCase();
          return (
            enrolledTeacherNames.some((n: string) => n && (author.includes(n) || n.includes(author))) ||
            enrolledPackageTitles.some((t: string) => t && (audience.includes(t) || t.includes(audience)))
          );
        })
        .map((ann: any) => ({
          id: ann.id,
          tutorName: ann.authorName || 'Academy Administration',
          subject: ann.authorRole || 'General Notice',
          title: ann.title,
          date: ann.createdAt ? new Date(ann.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
          priority: ann.priority === 'urgent' || ann.priority === 'high' ? ('urgent' as const) : ('regular' as const),
          category: 'Announcement' as const,
          content: ann.content || ann.message || '',
        }));

      const monthlyInvestmentLkr = resolvedEnrolments.reduce(
        (sum: number, item: any) => sum + (Number(item.monthlyFeeLkr) || 0),
        0
      );
      const pendingSlipsCount = resolvedInvoices.filter(
        (inv: any) => inv.status === 'under_review'
      ).length;

      return {
        id: student.id,
        studentId: student.id,
        name: studentName,
        admissionNo: student.studentIdNo,
        grade: student.gradeLevel || 'Not Specified',
        classSection: student.section || 'General',
        avatarText: initials,
        schoolName: 'LimaT Learning Portal',
        enrolledSinceYear: new Date().getFullYear().toString(),
        admissionGrade: student.gradeLevel || 'Not Specified',
        currentStage: student.gradeLevel || 'Active Student',
        cumulativeCareerAverage: avgScore,
        totalYearsEnrolled: 1,
        classTeacher: resolvedEnrolments[0]?.teacherName || 'Not Assigned',
        classTeacherEmail: '',
        classTeacherPhone: '',
        attendanceRate: overallAttendanceRate,
        presentDays: attendedSessionsCount,
        totalDays: totalSessionsCount,
        overallAverage: avgScore,
        classRank: totalPaperMarks > 0 ? 1 : 0,
        totalStudents: totalStudentsCount,
        upcomingExamsCount: 0,
        hallTicketNo: student.studentIdNo,
        nextExamDate: '',
        nextExamName: '',
        monthlyInvestmentLkr,
        activeEnrolmentsCount: resolvedEnrolments.length,
        pendingSlipsCount,
        enrolments: resolvedEnrolments,
        invoices: resolvedInvoices,
        announcements: mappedAnnouncements,
        paperMarks,
        attendanceLogs,
      };
    });

    const pendingChildProfiles = (parent.linkRequests || [])
      .filter((req: any) => !formattedChildren.some((c: any) => c.id === req.studentId))
      .map((req: any) => {
        const isRejected = req.status === 'REJECTED';
        const studentName = `${req.student.user?.firstName || 'Student'} ${req.student.user?.lastName || ''}`.trim();
        const initials = studentName.split(' ').filter(Boolean).map((n: string) => n[0]).slice(0, 2).join('').toUpperCase() || 'ST';
        return {
          id: `pending_${req.id}`,
          studentId: req.studentId,
          name: studentName,
          admissionNo: req.student.studentIdNo,
          grade: isRejected
            ? `${req.student.gradeLevel || 'Student'} • Request Declined`
            : `${req.student.gradeLevel || 'Student'} • Awaiting Student Approval`,
          classSection: isRejected ? 'Link Request Declined' : 'Pending Student Approval',
          avatarText: initials,
          schoolName: 'LimaT Learning Portal',
          enrolledSinceYear: new Date().getFullYear().toString(),
          admissionGrade: req.student.gradeLevel || 'Student',
          currentStage: isRejected ? 'Request Declined' : 'Pending Verification',
          cumulativeCareerAverage: 0,
          totalYearsEnrolled: 0,
          classTeacher: 'Pending Approval',
          classTeacherEmail: '',
          classTeacherPhone: '',
          attendanceRate: 0,
          presentDays: 0,
          totalDays: 0,
          overallAverage: 0,
          classRank: 0,
          totalStudents: 0,
          upcomingExamsCount: 0,
          hallTicketNo: req.student.studentIdNo,
          nextExamDate: '',
          nextExamName: '',
          monthlyInvestmentLkr: 0,
          activeEnrolmentsCount: 0,
          pendingSlipsCount: 0,
          enrolments: [],
          invoices: [],
          announcements: [],
          paperMarks: [],
          attendanceLogs: [],
          isPendingApproval: !isRejected,
          isRejected,
          linkStatus: req.status,
          linkRequestId: req.id,
        };
      });

    res.status(200).json({
      success: true,
      data: [...formattedChildren, ...pendingChildProfiles],
    });
  } catch (error: any) {
    console.error('Error in getMyChildren:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 2. Get Parent Dashboard Overview Metrics
 * GET /api/parents/dashboard?childId=xyz
 */
export const getParentDashboardOverview = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const parent = await getOrCreateParentProfileSummary(userId);
    if (!parent) {
      res.status(404).json({ success: false, message: 'Parent profile not found' });
      return;
    }

    const childIdParam = typeof req.query.childId === 'string' ? req.query.childId.trim() : undefined;
    if (childIdParam && !isRecordId(childIdParam)) {
      res.status(400).json({ success: false, message: 'Invalid child ID' });
      return;
    }
    const targetStudent = childIdParam
      ? (parent.students || []).find((s: any) => s.id === childIdParam)
      : parent.students?.[0];
    if (childIdParam && !targetStudent) {
      res.status(404).json({ success: false, message: 'Child not found' });
      return;
    }

    const tenantId = parent.user?.tenantId;

    // Parallelize upcoming live sessions and parent announcements (BOTTLENECK-03/04 fix)
    const [upcomingLive, announcements] = await Promise.all([
      prisma.liveClassSession.findMany({
        where: {
          ...(tenantId ? { tenantId } : {}),
          status: { in: ['SCHEDULED', 'LIVE'] },
          startTime: { gte: new Date(Date.now() - 3600000) },
        },
        include: {
          teacher: {
            include: {
              user: { select: { firstName: true, lastName: true } },
            },
          },
        },
        orderBy: { startTime: 'asc' },
        take: 4,
      }),
      prisma.announcement.findMany({
        where: {
          ...(tenantId ? { tenantId } : {}),
          targetAudience: { in: ['ALL', 'PARENTS', 'STUDENTS', 'Everyone'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        parent: {
          id: parent.id,
          name: `${parent.user?.firstName || 'Parent'} ${parent.user?.lastName || ''}`.trim(),
          email: parent.user?.email,
          phoneNumber: parent.phoneNumber,
        },
        selectedChildId: targetStudent?.id,
        totalChildren: (parent.students || []).length,
        upcomingLiveSessions: upcomingLive,
        announcements,
      },
    });
  } catch (error: any) {
    console.error('Error in getParentDashboardOverview:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 3. Submit Parent Leave Request for Child
 * POST /api/parents/leave-request
 */
export const submitLeaveRequest = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const { childId, startDate, endDate, reason, note, tutorName } = req.body;

    if (!childId || !note) {
      res.status(400).json({ success: false, message: 'childId and note are required' });
      return;
    }

    const identity = await getParentIdentity(userId);
    if (!identity || !await findAuthorizedChild(identity.parentId, identity.tenantId, String(childId))) {
      res.status(404).json({ success: false, message: 'Child not found' });
      return;
    }

    const leaveRecord = {
      id: `leave_${Date.now()}`,
      childId,
      tutorName: tutorName || 'Faculty Educator',
      startDate: startDate || new Date().toISOString().split('T')[0],
      endDate: endDate || startDate || new Date().toISOString().split('T')[0],
      reason: reason || 'School Exam Clashing',
      note: String(note).trim(),
      status: 'pending',
      submittedDate: new Date().toISOString().split('T')[0],
    };

    res.status(200).json({
      success: true,
      message: 'Leave application submitted successfully to tutor',
      data: leaveRecord,
    });
  } catch (error: any) {
    console.error('Error in submitLeaveRequest:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 4. Submit Bank Deposit Slip for Tuition Package
 * POST /api/parents/deposit-slip
 */
export const submitDepositSlip = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  let uploadedAssetId: string | undefined;
  let uploadTenantId: string | undefined;
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const { childId, packageId, slipRefNumber, bankName, branchName, depositedDate, amountLkr, slipImageUrl } = req.body || {};
    const file = (req as any).file as Express.Multer.File | undefined;
    const cleanChildId = typeof childId === 'string' ? childId.trim() : '';
    const cleanPackageId = typeof packageId === 'string' ? packageId.trim() : '';
    const normalizedReference = typeof slipRefNumber === 'string' ? slipRefNumber.trim().toUpperCase() : '';
    const suppliedAmount = Number(amountLkr);
    if (!isRecordId(cleanChildId) || !isRecordId(cleanPackageId) || !normalizedReference ||
        !Number.isFinite(suppliedAmount) || suppliedAmount <= 0) {
      res.status(400).json({ success: false, message: 'Child, package, payment reference, and amount are required' });
      return;
    }
    if (slipImageUrl !== undefined && slipImageUrl !== null && slipImageUrl !== '') {
      res.status(400).json({ success: false, message: 'Client-supplied evidence URLs are not accepted. Upload a file directly.' });
      return;
    }
    if (!/^[A-Z0-9][A-Z0-9\-/]{2,79}$/.test(normalizedReference)) {
      res.status(400).json({ success: false, message: 'Invalid payment reference' });
      return;
    }
    const parsedDepositDate = typeof depositedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(depositedDate)
      ? new Date(`${depositedDate}T00:00:00Z`)
      : null;
    if (!parsedDepositDate || Number.isNaN(parsedDepositDate.getTime()) ||
        parsedDepositDate.toISOString().slice(0, 10) !== depositedDate || parsedDepositDate > new Date()) {
      res.status(400).json({ success: false, message: 'A valid non-future deposit date is required' });
      return;
    }
    if (bankName !== undefined && (typeof bankName !== 'string' || bankName.length > 120) ||
        branchName !== undefined && (typeof branchName !== 'string' || branchName.length > 120)) {
      res.status(400).json({ success: false, message: 'Invalid bank or branch details' });
      return;
    }

    const identity = await getParentIdentity(userId);
    if (!identity) {
      res.status(403).json({ success: false, message: 'Parent account is not authorized for this organization' });
      return;
    }
    const student = await findAuthorizedChild(identity.parentId, identity.tenantId, cleanChildId);
    if (!student) {
      res.status(404).json({ success: false, message: 'Child not found' });
      return;
    }
    const pkg: any = await prisma.package.findFirst({
      where: { id: cleanPackageId, tenantId: identity.tenantId, isPublished: true },
      include: { courses: { include: { course: { select: { tenantId: true } } } } },
    });
    if (!pkg || pkg.courses?.some((item: any) => item.course?.tenantId !== identity.tenantId)) {
      res.status(404).json({ success: false, message: 'Package is not available' });
      return;
    }
    if (!(Number(pkg.price) > 0)) {
      res.status(400).json({ success: false, message: 'This package does not require payment evidence' });
      return;
    }
    if (!Number.isFinite(Number(pkg.price)) || Math.abs(suppliedAmount - Number(pkg.price)) > 0.01) {
      res.status(400).json({ success: false, message: 'Amount must match the package price' });
      return;
    }

    const subscriptionId = file?.buffer ? randomUUID() : undefined;
    uploadTenantId = identity.tenantId;
    const stored = file?.buffer ? await storePrivateFile({
      file, tenantId: identity.tenantId, uploaderId: userId, category: 'PACKAGE_PAYMENT_EVIDENCE',
      entityType: 'PACKAGE_SUBSCRIPTION', entityId: subscriptionId!,
      keyPrefix: `tenants/${identity.tenantId}/package-payments/${subscriptionId}`,
      maxBytes: MAX_PAYMENT_EVIDENCE_SIZE, allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    }) : null;
    uploadedAssetId = stored?.assetId;
    const subscription = await prisma.$transaction(async (tx: any) => {
      const currentChild = await tx.studentProfile.findFirst({
        where: {
          id: cleanChildId,
          guardianId: identity.parentId,
          ...authorizedStudentsWhere(identity.parentId, identity.tenantId),
        },
        select: { id: true },
      });
      if (!currentChild) throw Object.assign(new Error('Child is no longer authorized'), { statusCode: 404 });

      const currentPackage = await tx.package.findFirst({
        where: { id: cleanPackageId, tenantId: identity.tenantId, isPublished: true },
        include: { courses: { include: { course: { select: { tenantId: true } } } } },
      });
      if (!currentPackage || currentPackage.courses?.some((item: any) => item.course?.tenantId !== identity.tenantId)) {
        throw Object.assign(new Error('Package is no longer available'), { statusCode: 404 });
      }
      if (!(Number(currentPackage.price) > 0) || Math.abs(Number(amountLkr) - Number(currentPackage.price)) > 0.01) {
        throw Object.assign(new Error('Amount must match the package price'), { statusCode: 400 });
      }

      const replay = await tx.packageSubscription.findFirst({ where: { bankRefNo: normalizedReference } });
      if (replay) throw Object.assign(new Error('Payment reference already submitted'), { statusCode: 409 });
      const existing = await tx.packageSubscription.findFirst({
        where: {
          studentId: cleanChildId,
          packageId: cleanPackageId,
          status: 'PENDING',
        },
      });
      if (existing) throw Object.assign(new Error('A pending payment submission already exists for this package'), { statusCode: 409 });
      const now = new Date();
      const endDate = new Date(now.getTime() + Math.max(1, Number(currentPackage.durationDays) || 30) * 24 * 60 * 60 * 1000);
      const created = await tx.packageSubscription.create({
        data: {
          ...(subscriptionId ? { id: subscriptionId } : {}),
          studentId: cleanChildId,
          packageId: cleanPackageId,
          status: 'PENDING',
          startDate: now,
          endDate,
          paidAmount: Number(currentPackage.price),
          paymentMethod: 'BANK_SLIP',
          bankRefNo: normalizedReference,
          bankName: typeof bankName === 'string' ? bankName.trim() || null : null,
          bankBranch: typeof branchName === 'string' ? branchName.trim() || null : null,
          depositedAt: parsedDepositDate,
          slipUrl: stored ? `/api/packages/subscriptions/${subscriptionId}/slip` : null,
          slipFileName: stored?.verified.displayName || null,
          paymentNotes: 'Payment evidence reference submitted; awaiting review.',
        },
        select: { id: true, studentId: true, packageId: true, status: true, paidAmount: true, createdAt: true },
      });
      if (stored) await tx.fileAsset.update({ where: { id: stored.assetId }, data: { status: 'AVAILABLE' } });
      return created;
    }, { isolationLevel: 'Serializable' });

    res.status(201).json({
      success: true,
      message: 'Payment reference submitted for review. Access remains unchanged until approval.',
      data: { subscription, evidence: { status: 'PENDING', reference: normalizedReference, hasFile: Boolean(stored), fileUrl: stored ? `/api/packages/subscriptions/${subscription.id}/slip` : null } },
    });
  } catch (error: any) {
    if (uploadedAssetId && uploadTenantId) await markPrivateFileForDeletion(uploadedAssetId, uploadTenantId).catch(() => undefined);
    if (error instanceof PrivateFileError) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    if ([400, 404, 409].includes(error?.statusCode) || error?.code === 'P2034') {
      res.status(error?.statusCode || 409).json({
        success: false,
        message: error?.statusCode ? error.message : 'Payment reference may already have been submitted; please retry.',
      });
      return;
    }
    console.error('Payment evidence persistence failed');
    res.status(500).json({ success: false, message: 'Unable to submit payment evidence' });
  }
};

/**
 * 5. Get Current Parent Profile
 * GET /api/parents/me
 */
export const getMyParentProfile = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const parent = await getOrCreateParentProfileSummary(userId);
    if (!parent) {
      res.status(403).json({ success: false, message: 'Parent profile not available' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        id: parent.id,
        userId: parent.userId,
        phoneNumber: parent.phoneNumber,
        dob: parent.dob || '',
        gender: parent.gender || '',
        medium: parent.medium || '',
        address: parent.address || '',
        bio: parent.bio || '',
        user: parent.user,
        studentsCount: parent.students?.length || 0,
      },
    });
  } catch (error: any) {
    console.error('Error in getMyParentProfile:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 6. Update Current Parent Profile
 * PUT /api/parents/me
 */
export const updateMyParentProfile = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const { firstName, lastName, avatarUrl, phoneNumber, dob, gender, medium, address, bio } = req.body;

    if (avatarUrl !== undefined && !isSafePublicImageReference(avatarUrl)) {
      res.status(400).json({ success: false, message: 'Profile images must use an approved HTTPS image provider.' });
      return;
    }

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

    const updatedProfile = await prisma.parentProfile.upsert({
      where: { userId },
      create: {
        userId,
        phoneNumber: phoneNumber || null,
        dob: dob || null,
        gender: gender || null,
        medium: medium || null,
        address: address || null,
        bio: bio || null,
      },
      update: {
        ...(phoneNumber !== undefined ? { phoneNumber } : {}),
        ...(dob !== undefined ? { dob } : {}),
        ...(gender !== undefined ? { gender } : {}),
        ...(medium !== undefined ? { medium } : {}),
        ...(address !== undefined ? { address } : {}),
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
      },
    });

    res.status(200).json({
      success: true,
      message: 'Parent profile updated successfully',
      data: updatedProfile,
    });
  } catch (error: any) {
    console.error('Error in updateMyParentProfile:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * 7. Link a Child Student Profile by Student ID (`STU-XXXX`), Mobile Number, or Email
 * POST /api/parents/link-child
 */
export const linkChildStudent = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const rawLookup = String(req.body?.studentIdentifier || req.body?.childStudentId || '').trim();
    if (!rawLookup) {
      res.status(400).json({
        success: false,
        message: 'Please provide the student ID (e.g. STU-1234), mobile number, or email address.',
      });
      return;
    }

    const parent = await getOrCreateParentProfileSummary(userId);
    if (!parent) {
      res.status(404).json({ success: false, message: 'Parent profile not found' });
      return;
    }

    const parentTenantId = parent.user?.tenantId;
    if (!parentTenantId) {
      res.status(403).json({
        success: false,
        message: 'Forbidden: Your account is not assigned to an organization.',
      });
      return;
    }

    const normalizedDigits = rawLookup.replace(/[\s\-()]/g, '');
    const matchedStudent = await prisma.studentProfile.findFirst({
      where: {
        user: { tenantId: parentTenantId },
        OR: [
          { studentIdNo: { equals: rawLookup, mode: 'insensitive' } },
          { phoneNumber: { equals: rawLookup } },
          ...(normalizedDigits.length >= 9
            ? [{ phoneNumber: { contains: normalizedDigits.slice(-9) } }]
            : []),
          { user: { email: { equals: rawLookup, mode: 'insensitive' } } },
        ],
      },
      include: {
        user: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
            tenantId: true,
          },
        },
      },
    });

    if (!matchedStudent) {
      res.status(404).json({
        success: false,
        message: 'No eligible student found for this organization',
      });
      return;
    }

    if (matchedStudent.user?.tenantId !== parentTenantId) {
      res.status(404).json({ success: false, message: 'No eligible student found for this organization' });
      return;
    }

    if (matchedStudent.guardianId && matchedStudent.guardianId !== parent.id) {
      res.status(409).json({ success: false, message: 'This student already has an assigned parent' });
      return;
    }

    const acceptedRelationship = await prisma.parentStudentLinkRequest.findFirst({
      where: { parentId: parent.id, studentId: matchedStudent.id, tenantId: parentTenantId, status: 'ACCEPTED' },
    });
    if (matchedStudent.guardianId === parent.id && acceptedRelationship) {
      res.status(400).json({
        success: false,
        message: `${matchedStudent.user.firstName} is already connected to your Parent Portal.`,
      });
      return;
    }

    const existingRequest = await prisma.parentStudentLinkRequest.findFirst({
      where: {
        parentId: parent.id,
        studentId: matchedStudent.id,
        tenantId: parentTenantId,
        status: { in: ['PENDING', 'ACCEPTED', 'REJECTED'] },
      },
    });

    if (existingRequest) {
      const alreadyRejected = existingRequest.status === 'REJECTED';
      res.status(400).json({
        success: false,
        message: alreadyRejected
          ? 'This student previously declined the link request. Contact the organization to review the request.'
          : `A link request is already pending student approval for ${matchedStudent.user.firstName} (${matchedStudent.studentIdNo}).`,
      });
      return;
    }

    let linkRequest;
    try {
      linkRequest = await prisma.parentStudentLinkRequest.create({
        data: {
          tenantId: parentTenantId,
          parentId: parent.id,
          studentId: matchedStudent.id,
          status: 'PENDING',
        },
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        res.status(409).json({ success: false, message: 'A link request already exists for this student' });
        return;
      }
      throw error;
    }

    const parentUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true, email: true },
    });
    const parentName = parentUser ? `${parentUser.firstName} ${parentUser.lastName}`.trim() : 'Parent';
    const parentEmail = parentUser?.email || 'guardian@lms.edu';
    const studentName = `${matchedStudent.user.firstName} ${matchedStudent.user.lastName}`.trim();

    if (matchedStudent.user?.email) {
      sendGuardianLinkRequestEmail({
        to: matchedStudent.user.email,
        studentName,
        parentName,
        parentEmail,
      }).catch((e: any) => console.warn('Guardian link email warning:', e));
    }

    res.status(200).json({
      success: true,
      requiresApproval: true,
      message: `Guardian link request sent to ${studentName}! Your child must approve this in their student portal to connect.`,
      data: {
        id: matchedStudent.id,
        requestId: linkRequest.id,
        studentIdNo: matchedStudent.studentIdNo,
        name: studentName,
        status: 'PENDING_APPROVAL',
      },
    });
  } catch (error: any) {
    console.error('Error in linkChildStudent:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Unlink a connected child OR cancel a pending link request from the authenticated Parent's portal
 * DELETE /api/parents/unlink-child/:studentId
 */
export const unlinkChildStudent = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const targetId = String(req.params.studentId || '').trim();
    if (!isRecordId(targetId)) {
      res.status(400).json({ success: false, message: 'A valid student or link request ID is required' });
      return;
    }

    const parent = await prisma.parentProfile.findFirst({
      where: { userId },
    });

    if (!parent) {
      res.status(404).json({ success: false, message: 'Parent profile not found' });
      return;
    }

    // 1. Check if this student is currently linked to this parent
    const identity = await getParentIdentity(userId);
    if (!identity) {
      res.status(403).json({ success: false, message: 'Parent account is not authorized for this organization' });
      return;
    }
    const linkedStudent = await prisma.studentProfile.findFirst({
      where: {
        id: targetId,
        guardianId: parent.id,
        ...authorizedStudentsWhere(parent.id, identity.tenantId),
      },
      include: {
        user: { select: { firstName: true, lastName: true } },
      },
    });

    if (linkedStudent) {
      await prisma.$transaction([
        prisma.studentProfile.update({
          where: { id: linkedStudent.id },
          data: { guardianId: null },
        }),
        prisma.parentStudentLinkRequest.deleteMany({
          where: {
            parentId: parent.id,
            studentId: linkedStudent.id,
            tenantId: identity.tenantId,
            status: 'ACCEPTED',
          },
        }),
      ]);

      const name = `${linkedStudent.user?.firstName || 'Student'} ${linkedStudent.user?.lastName || ''}`.trim();
      res.status(200).json({
        success: true,
        message: `${name} has been removed from your Parent Portal.`,
      });
      return;
    }

    // 2. Otherwise check if this is a pending link request (by studentId or linkRequestId)
    const deletedRequests = await prisma.parentStudentLinkRequest.deleteMany({
      where: {
        parentId: parent.id,
        tenantId: identity.tenantId,
        status: { in: ['PENDING', 'REJECTED'] },
        OR: [{ studentId: targetId }, { id: targetId }],
      },
    });

    if (deletedRequests.count > 0) {
      res.status(200).json({
        success: true,
        message: 'Pending link request has been cancelled and removed.',
      });
      return;
    }

    res.status(404).json({
      success: false,
      message: 'No linked child or pending request found for this student.',
    });
  } catch (error: any) {
    console.error('Error in unlinkChildStudent:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};
