import {
  AssignmentStatus,
  EnrollmentStatus,
  LinkStatus,
  LiveClassStatus,
  Prisma,
  PrismaClient,
  ResourceType,
  SubscriptionStatus,
} from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import {
  extractResourceMetadataFields,
  isDraftOrUnpublishedResource,
} from "../resources/resources.visibility";

const VALID_RESOURCE_TYPES = new Set<string>(Object.values(ResourceType));

export interface StudentResourceFilterInput {
  resourceType?: string;
  search?: string;
}

function computeSriLankanGrade(percentage: number): { grade: string; designation: string } {
  if (percentage >= 75) return { grade: "A", designation: "Distinction" };
  if (percentage >= 65) return { grade: "B", designation: "Very Good Pass" };
  if (percentage >= 55) return { grade: "C", designation: "Credit Pass" };
  if (percentage >= 35) return { grade: "S", designation: "Ordinary Pass" };
  return { grade: "F", designation: "Fail" };
}

function formatTimeHHMM(d: Date): string {
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/**
 * Step A: Dedicated Student Dashboard & "My" Views service.
 * Every query executes strictly inside `req.runVerifiedTx` (`newtoz_user_role` + PG17 FORCE RLS).
 */
export class StudentsViewsService {
  constructor(private readonly adminPrisma?: PrismaClient) {}

  private async requireStudentProfile(tx: Prisma.TransactionClient, userId: string) {
    const profile = await tx.studentProfile.findFirst({
      where: { userId, deletedAt: null },
      select: {
        id: true,
        tenantId: true,
        userId: true,
        studentIdNo: true,
        gradeLevel: true,
        medium: true,
        district: true,
        referralCode: true,
      },
    });
    if (!profile) {
      throw AppError.notFound("Student profile not found", "STUDENT_PROFILE_NOT_FOUND");
    }
    return profile;
  }

  private async getAccessibleCourseAndPackageIds(tx: Prisma.TransactionClient, studentId: string) {
    const now = new Date();
    const [enrollments, activeSubscriptions] = await Promise.all([
      tx.enrollment.findMany({
        where: {
          studentId,
          status: EnrollmentStatus.ACTIVE,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        select: { courseId: true, enrolledAt: true, course: { select: { id: true, deletedAt: true } } },
      }),
      tx.packageSubscription.findMany({
        where: {
          studentId,
          status: SubscriptionStatus.ACTIVE,
          endDate: { gte: now },
        },
        select: {
          id: true,
          packageId: true,
          startDate: true,
          endDate: true,
          package: {
            select: {
              id: true,
              title: true,
              packageCourses: { select: { courseId: true } },
            },
          },
        },
      }),
    ]);

    const courseIdSet = new Set<string>();
    for (const e of enrollments) {
      if (e.course && e.course.deletedAt === null) {
        courseIdSet.add(e.courseId);
      }
    }
    const packageIdSet = new Set<string>();
    for (const s of activeSubscriptions) {
      packageIdSet.add(s.packageId);
      for (const pc of s.package.packageCourses) {
        courseIdSet.add(pc.courseId);
      }
    }

    return {
      courseIds: Array.from(courseIdSet),
      packageIds: Array.from(packageIdSet),
      enrollments,
      activeSubscriptions,
    };
  }

  async getDashboard(tx: Prisma.TransactionClient, userId: string) {
    const student = await this.requireStudentProfile(tx, userId);
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const [
      enrollments,
      activeSubscriptions,
      recentSubmissions,
      gradedSubmissions,
      submittedAssignmentsCount,
      pendingGuardianRequests,
    ] = await Promise.all([
      tx.enrollment.findMany({
        where: {
          studentId: student.id,
          status: EnrollmentStatus.ACTIVE,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          course: { deletedAt: null },
        },
        include: {
          course: {
            select: { id: true, title: true, slug: true, subject: true, gradeLevel: true, medium: true },
          },
        },
        orderBy: { enrolledAt: "desc" },
      }),
      tx.packageSubscription.findMany({
        where: {
          studentId: student.id,
          status: SubscriptionStatus.ACTIVE,
          endDate: { gte: now },
        },
        include: {
          package: {
            select: {
              id: true,
              title: true,
              priceLkr: true,
              packageCourses: {
                where: { course: { deletedAt: null } },
                select: { courseId: true },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      tx.assignmentSubmission.findMany({
        where: { studentId: student.id, assignment: { deletedAt: null } },
        include: {
          assignment: {
            select: { id: true, title: true, subjectName: true, maxMarks: true, dueDate: true },
          },
        },
        orderBy: { submittedAt: "desc" },
        take: 5,
      }),
      tx.assignmentSubmission.findMany({
        where: { studentId: student.id, marksObtained: { not: null }, assignment: { deletedAt: null } },
        select: { marksObtained: true, assignment: { select: { maxMarks: true } } },
      }),
      tx.assignmentSubmission.count({
        where: { studentId: student.id, assignment: { deletedAt: null } },
      }),
      tx.parentStudentLink.findMany({
        where: { studentId: student.id, status: LinkStatus.PENDING },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const courseIdSet = new Set<string>(enrollments.map((e) => e.courseId));
    const packageIds: string[] = [];
    for (const s of activeSubscriptions) {
      packageIds.push(s.packageId);
      for (const pc of s.package.packageCourses) {
        courseIdSet.add(pc.courseId);
      }
    }
    const courseIds = Array.from(courseIdSet);

    const upcomingWhere: Prisma.LiveClassSessionWhereInput = {
      deletedAt: null,
      status: { in: [LiveClassStatus.SCHEDULED, LiveClassStatus.LIVE] },
      startTime: { gte: oneHourAgo },
      OR: [
        ...(courseIds.length > 0 ? [{ courseId: { in: courseIds } }] : []),
        ...(packageIds.length > 0 ? [{ packageId: { in: packageIds } }] : []),
      ],
    };
    const pendingAssignmentsWhere: Prisma.AssignmentWhereInput = {
      deletedAt: null,
      status: AssignmentStatus.PUBLISHED,
      courseId: { in: courseIds },
      submissions: { none: { studentId: student.id } },
    };
    const heldSessionsWhere: Prisma.LiveClassSessionWhereInput = {
      deletedAt: null,
      status: { not: LiveClassStatus.CANCELLED },
      OR: [
        { status: { in: [LiveClassStatus.LIVE, LiveClassStatus.COMPLETED] } },
        { startTime: { lte: now } },
      ],
      AND: [
        {
          OR: [
            ...(courseIds.length > 0 ? [{ courseId: { in: courseIds } }] : []),
            ...(packageIds.length > 0 ? [{ packageId: { in: packageIds } }] : []),
          ],
        },
      ],
    };

    const [
      upcomingLiveClasses,
      upcomingLiveClassesCount,
      pendingAssignments,
      pendingAssignmentsCount,
      heldSessions,
    ] = await Promise.all([
      courseIds.length > 0 || packageIds.length > 0
        ? tx.liveClassSession.findMany({ where: upcomingWhere, orderBy: { startTime: "asc" }, take: 6 })
        : Promise.resolve([]),
      courseIds.length > 0 || packageIds.length > 0
        ? tx.liveClassSession.count({ where: upcomingWhere })
        : Promise.resolve(0),
      courseIds.length > 0
        ? tx.assignment.findMany({ where: pendingAssignmentsWhere, orderBy: { dueDate: "asc" }, take: 5 })
        : Promise.resolve([]),
      courseIds.length > 0
        ? tx.assignment.count({ where: pendingAssignmentsWhere })
        : Promise.resolve(0),
      courseIds.length > 0 || packageIds.length > 0
        ? tx.liveClassSession.findMany({ where: heldSessionsWhere, select: { id: true } })
        : Promise.resolve([]),
    ]);

    const heldSessionIds = heldSessions.map((s) => s.id);
    const attendanceSessionsCount =
      heldSessionIds.length > 0
        ? await tx.liveClassAttendance.count({
            where: { studentId: student.id, sessionId: { in: heldSessionIds } },
          })
        : 0;

    // True percentage average across graded submissions (normalizing differing maxMarks)
    let averageScore: number | null = null;
    if (gradedSubmissions.length > 0) {
      const pctSum = gradedSubmissions.reduce((acc, s) => {
        const max = s.assignment.maxMarks > 0 ? s.assignment.maxMarks : 100;
        return acc + (Number(s.marksObtained ?? 0) / max) * 100;
      }, 0);
      averageScore = Math.round((pctSum / gradedSubmissions.length) * 100) / 100;
    }

    const attendanceRate =
      heldSessionIds.length > 0
        ? Math.min(100, Math.round((attendanceSessionsCount / heldSessionIds.length) * 100))
        : 0;

    const parentInfoById = new Map<string, { name: string; email: string }>();
    if (pendingGuardianRequests.length > 0 && this.adminPrisma) {
      const parentIds = Array.from(new Set(pendingGuardianRequests.map((r) => r.parentId)));
      const parentRows = await this.adminPrisma.parentProfile.findMany({
        where: { id: { in: parentIds }, deletedAt: null },
        select: {
          id: true,
          user: { select: { firstName: true, lastName: true, email: true } },
        },
      });
      for (const p of parentRows) {
        const fullName = `${p.user.firstName || ""} ${p.user.lastName || ""}`.trim() || "Parent / Guardian";
        parentInfoById.set(p.id, { name: fullName, email: p.user.email });
      }
    }

    const enrichedPendingGuardianRequests = pendingGuardianRequests.map((r) => {
      const info = parentInfoById.get(r.parentId);
      return {
        ...r,
        parentName: info?.name ?? "Parent / Guardian",
        parentEmail: info?.email ?? "",
      };
    });

    return {
      student,
      metrics: {
        enrolledCoursesCount: courseIds.length,
        activePackagesCount: activeSubscriptions.length,
        upcomingLiveClassesCount,
        pendingAssignmentsCount,
        submittedAssignmentsCount,
        attendanceSessionsCount,
        averageScore,
        attendanceRate,
        pendingGuardianRequestsCount: enrichedPendingGuardianRequests.length,
      },
      enrollments,
      activeSubscriptions,
      upcomingLiveClasses,
      pendingAssignments,
      recentSubmissions,
      pendingGuardianRequests: enrichedPendingGuardianRequests,
    };
  }

  /**
   * STEP-C1-BE-001: Loads RLS-visible TeacherProfile summaries in a separate query
   * under the caller's verified transaction so Prisma never throws P2025 when
   * rls_teacher_profile_select legitimately hides an unverified tutor profile.
   */
  private async loadVisibleTeachersById(
    tx: Prisma.TransactionClient,
    teacherIds: string[]
  ): Promise<
    Map<
      string,
      {
        id: string;
        publicSlug: string;
        specialization: string | null;
        district: string | null;
        rating: unknown;
        isVerified: boolean;
        name: string | null;
        avatarUrl: string | null;
      }
    >
  > {
    const uniqueIds = Array.from(new Set(teacherIds.filter(Boolean)));
    if (uniqueIds.length === 0) return new Map();
    const rows = await tx.teacherProfile.findMany({
      where: { id: { in: uniqueIds }, deletedAt: null },
      select: {
        id: true,
        publicSlug: true,
        specialization: true,
        district: true,
        rating: true,
        isVerified: true,
        tenant: {
          select: {
            name: true,
            brandingJson: true,
          },
        },
      },
    });
    return new Map(
      rows.map((r) => {
        const branding =
          r.tenant?.brandingJson && typeof r.tenant.brandingJson === "object" && !Array.isArray(r.tenant.brandingJson)
            ? (r.tenant.brandingJson as Record<string, unknown>)
            : null;
        const rawDisplayName =
          typeof branding?.displayName === "string" && branding.displayName.trim() ? branding.displayName.trim() : null;
        const tenantFallbackName = r.tenant?.name ? r.tenant.name.replace(/\s+Studio$/i, "").trim() || r.tenant.name : null;
        const rawAvatar = typeof branding?.avatarUrl === "string" ? branding.avatarUrl.trim() : "";
        const avatarUrl =
          rawAvatar &&
          (/^https?:\/\/[^\s"'<>]+$/i.test(rawAvatar) ||
            (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(rawAvatar) && rawAvatar.length <= 350000))
            ? rawAvatar
            : null;
        return [
          r.id,
          {
            id: r.id,
            publicSlug: r.publicSlug,
            specialization: r.specialization,
            district: r.district,
            rating: r.rating,
            isVerified: r.isVerified,
            name: rawDisplayName || tenantFallbackName,
            avatarUrl,
          },
        ];
      })
    );
  }

  async getMyCourses(tx: Prisma.TransactionClient, userId: string) {
    const student = await this.requireStudentProfile(tx, userId);
    const now = new Date();

    const directEnrollments = await tx.enrollment.findMany({
      where: {
        studentId: student.id,
        status: EnrollmentStatus.ACTIVE,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      include: {
        course: {
          include: {
            modules: {
              where: { deletedAt: null },
              orderBy: { orderIndex: "asc" },
              include: {
                lessons: {
                  where: { deletedAt: null },
                  orderBy: { orderIndex: "asc" },
                },
              },
            },
            assignments: {
              where: { deletedAt: null, status: AssignmentStatus.PUBLISHED },
              select: { id: true, title: true, dueDate: true, maxMarks: true },
              orderBy: { dueDate: "asc" },
            },
            liveClassSessions: {
              where: { deletedAt: null, status: { in: [LiveClassStatus.SCHEDULED, LiveClassStatus.LIVE] }, endTime: { gte: now } },
              select: { id: true, title: true, subject: true, startTime: true, endTime: true, status: true },
              orderBy: { startTime: "asc" },
              take: 3,
            },
          },
        },
      },
      orderBy: { enrolledAt: "desc" },
    });

    const activeSubscriptions = await tx.packageSubscription.findMany({
      where: {
        studentId: student.id,
        status: SubscriptionStatus.ACTIVE,
        endDate: { gte: now },
      },
      include: {
        package: {
          include: {
            packageCourses: {
              include: {
                course: {
                  include: {
                    modules: {
                      where: { deletedAt: null },
                      orderBy: { orderIndex: "asc" },
                      include: {
                        lessons: {
                          where: { deletedAt: null },
                          orderBy: { orderIndex: "asc" },
                        },
                      },
                    },
                    assignments: {
                      where: { deletedAt: null, status: AssignmentStatus.PUBLISHED },
                      select: { id: true, title: true, dueDate: true, maxMarks: true },
                      orderBy: { dueDate: "asc" },
                    },
                    liveClassSessions: {
                      where: { deletedAt: null, status: { in: [LiveClassStatus.SCHEDULED, LiveClassStatus.LIVE] }, endTime: { gte: now } },
                      select: { id: true, title: true, subject: true, startTime: true, endTime: true, status: true },
                      orderBy: { startTime: "asc" },
                      take: 3,
                    },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const teacherIds: string[] = [];
    for (const e of directEnrollments) {
      if (e.course?.teacherId) teacherIds.push(e.course.teacherId);
    }
    for (const sub of activeSubscriptions) {
      for (const pc of sub.package.packageCourses) {
        if (pc.course?.teacherId) teacherIds.push(pc.course.teacherId);
      }
    }
    const teachersById = await this.loadVisibleTeachersById(tx, teacherIds);

    const byCourseId = new Map<string, Record<string, unknown>>();
    for (const e of directEnrollments) {
      if (!e.course || e.course.deletedAt !== null) continue;
      const t = teachersById.get(e.course.teacherId) ?? null;
      byCourseId.set(e.course.id, {
        ...e.course,
        teacher: t
          ? {
              id: t.id,
              name: t.name,
              avatarUrl: t.avatarUrl,
              publicSlug: t.publicSlug,
              specialization: t.specialization,
              district: t.district,
              isVerified: t.isVerified,
            }
          : null,
        liveClasses: e.course.liveClassSessions,
        enrolledAt: e.enrolledAt,
        enrollmentType: "DIRECT",
        packageId: null,
        packageName: null,
      });
    }
    for (const sub of activeSubscriptions) {
      for (const pc of sub.package.packageCourses) {
        if (!pc.course || pc.course.deletedAt !== null || byCourseId.has(pc.course.id)) continue;
        const t = teachersById.get(pc.course.teacherId) ?? null;
        byCourseId.set(pc.course.id, {
          ...pc.course,
          teacher: t
            ? {
                id: t.id,
                name: t.name,
                avatarUrl: t.avatarUrl,
                publicSlug: t.publicSlug,
                specialization: t.specialization,
                district: t.district,
                isVerified: t.isVerified,
              }
            : null,
          liveClasses: pc.course.liveClassSessions,
          enrolledAt: sub.startDate ?? sub.createdAt,
          enrollmentType: "PACKAGE",
          packageId: sub.packageId,
          packageName: sub.package.title,
        });
      }
    }

    return Array.from(byCourseId.values());
  }

  async getMyPackages(tx: Prisma.TransactionClient, userId: string) {
    const student = await this.requireStudentProfile(tx, userId);
    const subs = await tx.packageSubscription.findMany({
      where: { studentId: student.id },
      include: {
        package: {
          include: {
            packageCourses: {
              include: {
                course: { select: { id: true, title: true, slug: true, subject: true, gradeLevel: true } },
              },
            },
          },
        },
        slipFileAsset: { select: { id: true, originalFileName: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const teachersById = await this.loadVisibleTeachersById(
      tx,
      subs.map((s) => s.package.teacherId)
    );

    return subs.map((sub) => ({
      ...sub,
      package: {
        ...sub.package,
        teacher: teachersById.get(sub.package.teacherId) ?? null,
      },
      hasSlip: Boolean(sub.slipFileAssetId),
      slipFileName: sub.slipFileAsset?.originalFileName ?? null,
    }));
  }

  async getMyPurchases(tx: Prisma.TransactionClient, userId: string) {
    const student = await this.requireStudentProfile(tx, userId);
    const now = new Date();
    const subs = await tx.packageSubscription.findMany({
      where: { studentId: student.id },
      include: {
        package: true,
        slipFileAsset: { select: { id: true, originalFileName: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const teachersById = await this.loadVisibleTeachersById(
      tx,
      subs.map((s) => s.package.teacherId)
    );

    return subs.map((sub) => {
      const t = teachersById.get(sub.package.teacherId) ?? null;
      let uiStatus: "pending_slip" | "active" | "expired" | "rejected" = "pending_slip";
      if (sub.status === SubscriptionStatus.ACTIVE) {
        uiStatus = sub.endDate >= now ? "active" : "expired";
      } else if (sub.status === SubscriptionStatus.EXPIRED || sub.status === SubscriptionStatus.CANCELLED) {
        uiStatus = "expired";
      } else if (sub.status === SubscriptionStatus.REJECTED) {
        uiStatus = "rejected";
      }
      const resolvedTeacherName = t?.name || "Tutor";
      const teacherInitials = resolvedTeacherName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
        .toUpperCase() || "TU";
      return {
        id: sub.id,
        packageId: sub.packageId,
        packageName: sub.package.title,
        teacherId: sub.package.teacherId,
        teacherName: resolvedTeacherName,
        teacherAvatarUrl: t?.avatarUrl ?? null,
        teacherInitials,
        teacherColor: "bg-[#0d5c4d]",
        teacherSlug: t?.publicSlug ?? null,
        subject: sub.package.subject || t?.specialization || "General",
        amount: Number(sub.paidAmountLkr),
        currency: "LKR",
        date: sub.createdAt,
        validUntil: sub.endDate,
        status: uiStatus,
        rawStatus: sub.status,
        paymentMethod: sub.paymentMethod,
        bankRefNo: sub.bankRefNo,
        receiptNo: sub.bankRefNo || `INV-${sub.id.slice(0, 8).toUpperCase()}`,
        hasSlip: Boolean(sub.slipFileAssetId),
        slipFileAssetId: sub.slipFileAssetId,
        slipFileName: sub.slipFileAsset?.originalFileName ?? null,
      };
    });
  }

  async getMyAssignments(tx: Prisma.TransactionClient, userId: string) {
    const student = await this.requireStudentProfile(tx, userId);
    const { courseIds } = await this.getAccessibleCourseAndPackageIds(tx, student.id);
    if (courseIds.length === 0) return [];

    const now = new Date();
    const assignments = await tx.assignment.findMany({
      where: {
        deletedAt: null,
        courseId: { in: courseIds },
        status: { in: [AssignmentStatus.PUBLISHED, AssignmentStatus.ARCHIVED] },
      },
      include: {
        attachmentFileAsset: { select: { id: true, originalFileName: true } },
        submissions: {
          where: { studentId: student.id },
          include: { submissionFileAsset: { select: { id: true, originalFileName: true } } },
          take: 1,
        },
      },
      orderBy: { dueDate: "asc" },
    });

    const teachersById = await this.loadVisibleTeachersById(
      tx,
      assignments.map((a) => a.teacherId)
    );

    return assignments.map((a) => {
      const submission = a.submissions[0] ?? null;
      const teacher = teachersById.get(a.teacherId) ?? null;
      const computedStatus = submission
        ? submission.status
        : a.dueDate < now
          ? "OVERDUE"
          : "NOT_SUBMITTED";
      return {
        id: a.id,
        courseId: a.courseId,
        subjectName: a.subjectName,
        topicName: a.topicName,
        teacherName: teacher?.name ?? null,
        title: a.title,
        description: a.description,
        dueDate: a.dueDate,
        maxMarks: a.maxMarks,
        attachmentFileAssetId: a.attachmentFileAssetId,
        attachmentName: a.attachmentFileAsset?.originalFileName ?? null,
        status: computedStatus,
        submission,
      };
    });
  }

  async getMyResults(tx: Prisma.TransactionClient, userId: string) {
    const student = await this.requireStudentProfile(tx, userId);
    const graded = await tx.assignmentSubmission.findMany({
      where: {
        studentId: student.id,
        marksObtained: { not: null },
        assignment: { deletedAt: null },
      },
      include: {
        assignment: {
          select: { id: true, title: true, subjectName: true, maxMarks: true, courseId: true },
        },
      },
      orderBy: { markedAt: "desc" },
    });

    let totalPct = 0;
    let distinctionsCount = 0;
    const results = graded.map((sub) => {
      const marks = Number(sub.marksObtained ?? 0);
      const maxMarks = sub.assignment.maxMarks || 100;
      const percentage = Math.round((marks / maxMarks) * 10000) / 100;
      totalPct += percentage;
      const { grade, designation } = computeSriLankanGrade(percentage);
      if (grade === "A") distinctionsCount += 1;
      return {
        id: sub.id,
        assignmentId: sub.assignmentId,
        title: sub.assignment.title,
        subjectName: sub.assignment.subjectName,
        courseId: sub.assignment.courseId,
        marksObtained: marks,
        maxMarks,
        percentage,
        grade,
        designation,
        teacherFeedback: sub.teacherFeedback,
        markedAt: sub.markedAt,
      };
    });

    return {
      results,
      summary: {
        totalEvaluated: results.length,
        averageScore: results.length > 0 ? Math.round((totalPct / results.length) * 100) / 100 : 0,
        distinctionsCount,
      },
    };
  }

  async getMyLiveClasses(tx: Prisma.TransactionClient, userId: string) {
    const student = await this.requireStudentProfile(tx, userId);
    const { courseIds, packageIds } = await this.getAccessibleCourseAndPackageIds(tx, student.id);
    if (courseIds.length === 0 && packageIds.length === 0) return [];

    const now = new Date();
    const sessions = await tx.liveClassSession.findMany({
      where: {
        deletedAt: null,
        OR: [
          ...(courseIds.length > 0 ? [{ courseId: { in: courseIds } }] : []),
          ...(packageIds.length > 0 ? [{ packageId: { in: packageIds } }] : []),
        ],
      },
      include: {
        attendances: {
          where: { studentId: student.id },
          select: { joinedAt: true },
          take: 1,
        },
      },
      orderBy: { startTime: "desc" },
    });

    return sessions.map((sess) => {
      const attendance = sess.attendances[0] ?? null;
      const durationMinutes = Math.max(1, Math.round((sess.endTime.getTime() - sess.startTime.getTime()) / 60000));
      let computedStatus: string = sess.status;
      if (sess.status === LiveClassStatus.SCHEDULED) {
        if (now >= sess.startTime && now <= sess.endTime) computedStatus = "LIVE";
        else if (now > sess.endTime) computedStatus = "COMPLETED";
      }
      return {
        id: sess.id,
        title: sess.title,
        subject: sess.subject,
        courseId: sess.courseId,
        packageId: sess.packageId,
        startTime: sess.startTime,
        endTime: sess.endTime,
        durationMinutes,
        status: computedStatus,
        platform: sess.platform,
        meetingUrl: sess.meetingUrl,
        meetingId: sess.meetingId,
        passcode: sess.passcode,
        recordingUrl: sess.recordingUrl,
        hasAttended: Boolean(attendance),
        joinedAt: attendance?.joinedAt ?? null,
      };
    });
  }

  async getMyTimetable(tx: Prisma.TransactionClient, userId: string) {
    const student = await this.requireStudentProfile(tx, userId);
    const { courseIds, packageIds } = await this.getAccessibleCourseAndPackageIds(tx, student.id);
    if (courseIds.length === 0 && packageIds.length === 0) return [];

    const now = new Date();
    const sessions = await tx.liveClassSession.findMany({
      where: {
        deletedAt: null,
        status: { in: [LiveClassStatus.SCHEDULED, LiveClassStatus.LIVE] },
        endTime: { gte: now },
        OR: [
          ...(courseIds.length > 0 ? [{ courseId: { in: courseIds } }] : []),
          ...(packageIds.length > 0 ? [{ packageId: { in: packageIds } }] : []),
        ],
      },
      include: {
        course: { select: { id: true, title: true, slug: true, subject: true } },
      },
      orderBy: { startTime: "asc" },
    });

    return sessions.map((sess) => ({
      id: sess.id,
      day: WEEKDAYS[sess.startTime.getUTCDay()],
      classId: sess.courseId,
      className: sess.course?.title ?? sess.title,
      subjectName: sess.subject ?? sess.course?.subject ?? sess.title,
      subjectCode: sess.course?.slug ?? null,
      teacherId: sess.teacherId,
      startTime: formatTimeHHMM(sess.startTime),
      endTime: formatTimeHHMM(sess.endTime),
      startDateTime: sess.startTime,
      endDateTime: sess.endTime,
      periodType: "MASTERCLASS",
      platform: sess.platform,
      meetingUrl: sess.meetingUrl,
      isLiveNow: sess.status === LiveClassStatus.LIVE || (now >= sess.startTime && now <= sess.endTime),
    }));
  }

  async getMyResources(tx: Prisma.TransactionClient, userId: string, filters: StudentResourceFilterInput) {
    await this.requireStudentProfile(tx, userId);

    let normalizedType: ResourceType | undefined;
    if (filters.resourceType !== undefined && filters.resourceType.trim() !== "") {
      const upper = filters.resourceType.trim().toUpperCase();
      if (upper !== "ALL") {
        if (!VALID_RESOURCE_TYPES.has(upper)) {
          throw AppError.badRequest(
            `Invalid resourceType '${filters.resourceType}'. Expected one of: ALL, ${Array.from(VALID_RESOURCE_TYPES).join(", ")}`,
            "INVALID_RESOURCE_TYPE"
          );
        }
        normalizedType = upper as ResourceType;
      }
    }

    const cleanSearch = filters.search?.trim();
    if (cleanSearch && cleanSearch.length > 200) {
      throw AppError.badRequest("Search query cannot exceed 200 characters", "INVALID_SEARCH_QUERY");
    }

    const where: Prisma.LibraryResourceWhereInput = {
      deletedAt: null,
      ...(normalizedType ? { resourceType: normalizedType } : {}),
      ...(cleanSearch
        ? {
            OR: [
              { title: { contains: cleanSearch, mode: "insensitive" } },
              { description: { contains: cleanSearch, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    // PG17 rls_library_res_select automatically enforces PUBLIC or active SUBSCRIBERS_ONLY package entitlement;
    // exclude draft/unpublished resources so students never see unpublished teacher drafts (CRIT-17).
    const allResources = await tx.libraryResource.findMany({
      where,
      include: {
        fileAsset: { select: { id: true, originalFileName: true, mimeType: true, sizeBytes: true } },
        package: { select: { id: true, title: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    const resources = allResources.filter((r) => !isDraftOrUnpublishedResource(r.metadataJson));

    const teachersById = await this.loadVisibleTeachersById(
      tx,
      resources.map((r) => r.teacherId)
    );

    return resources.map((r) => {
      const teacher = teachersById.get(r.teacherId) ?? null;
      const metaFields = extractResourceMetadataFields(r.metadataJson);
      return {
        id: r.id,
        tenantId: r.tenantId,
        teacherId: r.teacherId,
        author: teacher?.name ?? null,
        teacherName: teacher?.name ?? null,
        packageId: r.packageId,
        packageName: r.package?.title ?? null,
        title: r.title,
        description: r.description,
        resourceType: r.resourceType,
        visibility: r.visibility,
        fileAssetId: r.fileAssetId,
        fileName: r.fileAsset?.originalFileName ?? null,
        fileType: r.fileAsset?.mimeType ?? null,
        fileSize: r.fileAsset?.sizeBytes !== undefined ? Number(r.fileAsset.sizeBytes) : null,
        viewsCount: r.viewCount,
        downloadsCount: r.downloadCount,
        isLocked: false,
        metadataJson: r.metadataJson ?? null,
        ...metaFields,
        createdAt: r.createdAt,
      };
    });
  }

  async getCompletedLessons(tx: Prisma.TransactionClient, userId: string): Promise<string[]> {
    const student = await this.requireStudentProfile(tx, userId);
    const completions = await tx.studentLessonCompletion.findMany({
      where: { studentId: student.id },
      select: { lessonId: true },
      orderBy: { completedAt: "asc" },
    });
    return completions.map((c) => c.lessonId);
  }
}
