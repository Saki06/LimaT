import { EnrollmentStatus, LiveClassStatus, SubscriptionStatus } from "../../../generated/prisma-client";
import { PrismaClient } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { PrismaTransactionClient } from "../../database/prisma";
import { ParentsRepository } from "./parents.repository";
import { CreateParentLinkInput, UpdateParentProfileInput } from "./parents.schemas";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ParentsService {
  constructor(
    private readonly repo: ParentsRepository,
    private readonly adminPrisma?: PrismaClient
  ) {}

  async getMyProfile(tx: PrismaTransactionClient, userId: string) {
    const profile = await this.repo.findByUserId(tx, userId);
    if (!profile) {
      throw AppError.notFound("Parent profile not found", "PARENT_NOT_FOUND");
    }
    return profile;
  }

  async updateMyProfile(tx: PrismaTransactionClient, userId: string, input: UpdateParentProfileInput) {
    const existing = await this.getMyProfile(tx, userId);
    return this.repo.updateOwnProfile(tx, existing.id, input);
  }

  async getMyChildren(tx: PrismaTransactionClient, userId: string) {
    const parent = await this.getMyProfile(tx, userId);
    const [links, activeChildren] = await Promise.all([
      this.repo.listLinks(tx, parent.id),
      this.repo.listActiveLinkedChildren(tx),
    ]);

    if (activeChildren.length === 0) {
      return { links, activeChildren: [] };
    }

    const childIds = activeChildren.map((c) => c.id);
    const now = new Date();

    // Load student user names strictly for RLS-verified ACTIVE linked children
    const studentNameById = new Map<string, string>();
    if (this.adminPrisma) {
      const profiles = await this.adminPrisma.studentProfile.findMany({
        where: { id: { in: childIds }, deletedAt: null },
        select: {
          id: true,
          user: { select: { firstName: true, lastName: true } },
        },
      });
      for (const p of profiles) {
        const fn = (p.user.firstName || "").trim();
        const ln = (p.user.lastName || "").trim();
        const full = fn && ln && fn.toLowerCase() !== ln.toLowerCase() ? `${fn} ${ln}` : fn || ln || "Student";
        studentNameById.set(p.id, full);
      }
    }

    // All learning, subscription, submission, quiz, and announcement reads run inside caller's PG17 FORCE RLS tx
    const [allSubs, allSubmissions, allQuizAttempts, allAttendances] = await Promise.all([
      tx.packageSubscription.findMany({
        where: { studentId: { in: childIds } },
        include: {
          package: {
            select: {
              id: true,
              title: true,
              subject: true,
              gradeLevel: true,
              priceLkr: true,
              billingCycle: true,
              teacherId: true,
              tenantId: true,
              packageCourses: { select: { courseId: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      tx.assignmentSubmission.findMany({
        where: { studentId: { in: childIds }, marksObtained: { not: null } },
        include: {
          assignment: {
            select: { id: true, title: true, subjectName: true, maxMarks: true, teacherId: true },
          },
        },
        orderBy: { markedAt: "desc" },
        take: 100,
      }),
      tx.quizAttempt.findMany({
        where: { studentId: { in: childIds } },
        include: {
          quiz: {
            select: { id: true, title: true, maxMarks: true, teacherId: true, course: { select: { title: true, subject: true } } },
          },
        },
        orderBy: { submittedAt: "desc" },
        take: 100,
      }),
      tx.liveClassAttendance.findMany({
        where: { studentId: { in: childIds } },
        select: { studentId: true, sessionId: true },
      }),
    ]);

    const teacherIds = Array.from(
      new Set([
        ...allSubs.map((s) => s.package.teacherId),
        ...allSubmissions.map((s) => s.assignment.teacherId),
        ...allQuizAttempts.map((q) => q.quiz.teacherId),
      ].filter(Boolean))
    );

    const teacherMap = new Map<string, { name: string; avatarUrl: string | null; phone: string }>();
    if (teacherIds.length > 0) {
      const teachers = await tx.teacherProfile.findMany({
        where: { id: { in: teacherIds }, deletedAt: null },
        select: {
          id: true,
          tenant: { select: { name: true, brandingJson: true } },
        },
      });
      for (const t of teachers) {
        const branding =
          t.tenant?.brandingJson && typeof t.tenant.brandingJson === "object" && !Array.isArray(t.tenant.brandingJson)
            ? (t.tenant.brandingJson as Record<string, unknown>)
            : null;
        const displayName =
          typeof branding?.displayName === "string" && branding.displayName.trim()
            ? branding.displayName.trim()
            : t.tenant?.name?.replace(/\s+Studio$/i, "").trim() || "Assigned Tutor";
        const avatarUrl =
          typeof branding?.avatarUrl === "string" && branding.avatarUrl.trim() ? branding.avatarUrl.trim() : null;
        teacherMap.set(t.id, { name: displayName, avatarUrl, phone: "" });
      }
    }

    const tenantIds = Array.from(new Set(allSubs.map((s) => s.tenantId).filter(Boolean)));
    const allPackageIds = Array.from(new Set(allSubs.map((s) => s.packageId).filter(Boolean)));
    const allCourseIds = Array.from(
      new Set(allSubs.flatMap((s) => s.package.packageCourses.map((pc) => pc.courseId)).filter(Boolean))
    );
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const [parentAnnouncements, upcomingLiveClasses] = await Promise.all([
      tx.announcement.findMany({
        where: {
          deletedAt: null,
          targetAudience: { in: ["ALL", "PARENTS", "Everyone"] },
          OR: [
            { tenant: { type: "PLATFORM_COMMON" } },
            ...(tenantIds.length > 0 ? [{ tenantId: { in: tenantIds } }] : []),
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      allPackageIds.length > 0 || allCourseIds.length > 0
        ? tx.liveClassSession.findMany({
            where: {
              deletedAt: null,
              status: { in: [LiveClassStatus.SCHEDULED, LiveClassStatus.LIVE] },
              endTime: { gte: oneHourAgo },
              OR: [
                ...(allPackageIds.length > 0 ? [{ packageId: { in: allPackageIds } }] : []),
                ...(allCourseIds.length > 0 ? [{ courseId: { in: allCourseIds } }] : []),
              ],
            },
            orderBy: { startTime: "asc" },
            take: 50,
          })
        : Promise.resolve([]),
    ]);

    const detectPlatform = (url?: string | null): "Google Meet" | "Zoom" | "Microsoft Teams" => {
      const lower = (url || "").toLowerCase();
      if (lower.includes("zoom.us")) return "Zoom";
      if (lower.includes("teams.microsoft.com")) return "Microsoft Teams";
      return "Google Meet";
    };

    const formatLiveDateTime = (d: Date): string =>
      d.toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });

    const computeGrade = (pct: number): string => {
      if (pct >= 75) return "A";
      if (pct >= 65) return "B";
      if (pct >= 55) return "C";
      if (pct >= 35) return "S";
      return "F";
    };

    const enrichedChildren = activeChildren.map((child) => {
      const childName = studentNameById.get(child.id) || child.studentIdNo || "Linked Student";
      const childSubs = allSubs.filter((s) => s.studentId === child.id);
      const childSubmissions = allSubmissions.filter((s) => s.studentId === child.id);
      const childQuizzes = allQuizAttempts.filter((q) => q.studentId === child.id);
      const childAttCount = allAttendances.filter((a) => a.studentId === child.id).length;

      const enrolments = childSubs
        .filter((s) => s.status === SubscriptionStatus.ACTIVE || s.status === SubscriptionStatus.PENDING)
        .map((s) => {
          const tutor = teacherMap.get(s.package.teacherId);
          const tutorName = tutor?.name || "Assigned Tutor";
          const feeStatus =
            s.status === SubscriptionStatus.ACTIVE
              ? s.endDate < now
                ? ("overdue" as const)
                : ("paid" as const)
              : ("pending_slip" as const);
          const pkgCourseIds = new Set(s.package.packageCourses.map((pc) => pc.courseId));
          const nextSession =
            upcomingLiveClasses.find(
              (lc) => lc.packageId === s.packageId || (lc.courseId ? pkgCourseIds.has(lc.courseId) : false)
            ) ?? null;
          return {
            id: s.id,
            packageId: s.packageId,
            teacherId: s.package.teacherId,
            teacherName: tutorName,
            teacherTitle: "Solo Tutor",
            avatarUrl: tutor?.avatarUrl ?? null,
            subject: s.package.subject || s.package.title,
            avatarColor: "#0d5c4d",
            initials: tutorName.slice(0, 2).toUpperCase(),
            packageName: s.package.title,
            batch: s.package.gradeLevel || child.gradeLevel || "Active Batch",
            monthlyFeeLkr: Number(s.package.priceLkr ?? s.paidAmountLkr ?? 0),
            feeStatus,
            validUntil: s.endDate ? s.endDate.toISOString().split("T")[0] : "",
            lastPaymentDate: (s.approvedAt || s.createdAt).toISOString().split("T")[0],
            lastPaymentRef: s.bankRefNo || "",
            paymentBank: s.bankName || "Bank Deposit",
            liveClassSchedule: nextSession ? formatLiveDateTime(nextSession.startTime) : "No upcoming class scheduled",
            platform: detectPlatform(nextSession?.meetingUrl),
            meetingUrl: nextSession?.meetingUrl || "",
            nextSessionDate: nextSession ? formatLiveDateTime(nextSession.startTime) : "No upcoming session",
            nextSessionTopic: nextSession ? nextSession.title : `${s.package.title} — Live Masterclass`,
            attendanceRate: childAttCount > 0 ? 100 : 0,
            attendedSessions: childAttCount,
            totalSessions: childAttCount,
            latestPaperMark: 0,
            latestPaperMax: 100,
            batchRank: 0,
            batchTotalStudents: 0,
            tutorPhone: tutor?.phone || "",
          };
        });

      const invoices = childSubs.map((s) => {
        const tutor = teacherMap.get(s.package.teacherId);
        const status =
          s.status === SubscriptionStatus.ACTIVE
            ? ("cleared" as const)
            : s.status === SubscriptionStatus.PENDING
              ? ("under_review" as const)
              : ("overdue" as const);
        return {
          id: s.id,
          invoiceNumber: s.bankRefNo || `INV-${s.id.slice(0, 8).toUpperCase()}`,
          childId: child.id,
          childName,
          teacherName: tutor?.name || "Assigned Tutor",
          subject: s.package.subject || s.package.title,
          month: s.createdAt.toLocaleString("en-US", { month: "short", year: "numeric" }),
          amountLkr: Number(s.paidAmountLkr ?? s.package.priceLkr ?? 0),
          status,
          paymentMethod: "bank_slip" as const,
          slipRefNumber: s.bankRefNo || undefined,
          bankName: s.bankName || undefined,
          depositedDate: s.createdAt.toISOString().split("T")[0],
          submittedAt: s.createdAt.toISOString(),
          approvalDate: s.approvedAt ? s.approvedAt.toISOString().split("T")[0] : undefined,
        };
      });

      const assignmentMarks = childSubmissions.map((sub) => {
        const tutor = teacherMap.get(sub.assignment.teacherId);
        const score = Number(sub.marksObtained ?? 0);
        const maxScore = Number(sub.assignment.maxMarks ?? 100) || 100;
        const pct = Math.round((score / maxScore) * 100);
        return {
          id: sub.id,
          childId: child.id,
          paperCode: `ASG-${sub.assignment.id.slice(0, 6).toUpperCase()}`,
          title: sub.assignment.title,
          tutorName: tutor?.name || "Assigned Tutor",
          subject: sub.assignment.subjectName || "Coursework",
          date: (sub.markedAt || sub.submittedAt || sub.createdAt).toISOString().split("T")[0],
          score,
          maxScore,
          batchAverage: pct,
          highestScore: maxScore,
          rank: 0,
          batchTotal: 0,
          grade: computeGrade(pct),
          tutorFeedback: sub.teacherFeedback || "Graded by tutor.",
        };
      });

      const quizMarks = childQuizzes.map((qa) => {
        const tutor = teacherMap.get(qa.quiz.teacherId);
        const score = Number(qa.score ?? 0);
        const maxScore = Number(qa.maxScore ?? qa.quiz.maxMarks ?? 100) || 100;
        const pct = Math.round((score / maxScore) * 100);
        return {
          id: qa.id,
          childId: child.id,
          paperCode: `QZ-${qa.quiz.id.slice(0, 6).toUpperCase()}`,
          title: qa.quiz.title,
          tutorName: tutor?.name || "Assigned Tutor",
          subject: qa.quiz.course?.subject || qa.quiz.course?.title || "Online Quiz",
          date: (qa.submittedAt || qa.createdAt).toISOString().split("T")[0],
          score,
          maxScore,
          batchAverage: pct,
          highestScore: maxScore,
          rank: 0,
          batchTotal: 0,
          grade: qa.grade || computeGrade(pct),
          tutorFeedback: `Quiz attempt #${qa.attemptNumber} (${pct}%)`,
        };
      });

      const paperMarks = [...assignmentMarks, ...quizMarks];
      const overallAverage =
        paperMarks.length > 0
          ? Math.round(
              paperMarks.reduce((acc, m) => acc + (m.maxScore > 0 ? (m.score / m.maxScore) * 100 : 0), 0) /
                paperMarks.length
            )
          : 0;

      const childTenantSet = new Set(childSubs.map((s) => s.tenantId));
      const announcements = parentAnnouncements
        .filter((a) => childTenantSet.has(a.tenantId))
        .map((a) => ({
          id: a.id,
          tutorName: "Tutor Notice",
          subject: "General",
          title: a.title,
          date: a.createdAt.toISOString().split("T")[0],
          priority: a.priority === "URGENT" || a.priority === "HIGH" ? ("urgent" as const) : ("regular" as const),
          category: "Paper Class Notice" as const,
          content: a.content,
        }));

      const monthlyInvestmentLkr = enrolments
        .filter((e) => e.feeStatus === "paid")
        .reduce((acc, e) => acc + e.monthlyFeeLkr, 0);
      const pendingSlipsCount = invoices.filter((inv) => inv.status === "under_review").length;

      return {
        ...child,
        name: childName,
        admissionNo: child.studentIdNo,
        grade: child.gradeLevel || "Active Student",
        avatarText: childName.slice(0, 2).toUpperCase(),
        overallAverage,
        attendanceRate: childAttCount > 0 ? 100 : 0,
        presentDays: childAttCount,
        totalDays: childAttCount,
        enrolments,
        invoices,
        paperMarks,
        announcements,
        monthlyInvestmentLkr,
        pendingSlipsCount,
      };
    });

    return { links, activeChildren: enrichedChildren };
  }

  async requestChildLink(tx: PrismaTransactionClient, userId: string, input: CreateParentLinkInput) {
    const parent = await this.getMyProfile(tx, userId);
    let targetStudentId = input.studentId;
    if (!targetStudentId && input.studentIdNo) {
      const normalizedCode = input.studentIdNo.trim();
      const lookupClient = this.adminPrisma ?? tx;
      const found = await lookupClient.studentProfile.findFirst({
        where: {
          studentIdNo: { equals: normalizedCode, mode: "insensitive" },
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!found) {
        throw AppError.notFound(
          `No student found with Student ID "${normalizedCode}". Please check the exact Student ID in the student's profile.`,
          "STUDENT_NOT_FOUND"
        );
      }
      targetStudentId = found.id;
    }
    if (!targetStudentId) {
      throw AppError.badRequest("Student ID is required", "STUDENT_ID_REQUIRED");
    }
    const existingLinks = await this.repo.listLinks(tx, parent.id);
    const existing = existingLinks.find(
      (l) => l.studentId === targetStudentId && (l.status === "PENDING" || l.status === "ACTIVE")
    );
    if (existing) {
      return existing;
    }
    return this.repo.createPendingLink(tx, {
      tenantId: parent.tenantId,
      parentId: parent.id,
      studentId: targetStudentId,
    });
  }

  async revokeChildLink(tx: PrismaTransactionClient, userId: string, linkId: string) {
    const parent = await this.getMyProfile(tx, userId);
    const link = await this.repo.findOwnLink(tx, linkId, parent.id);
    if (!link) {
      throw AppError.notFound("Parent-student link not found", "PARENT_LINK_NOT_FOUND");
    }
    if (link.status !== "PENDING" && link.status !== "ACTIVE") {
      throw AppError.conflict(`Cannot revoke guardian link in ${link.status} state`, "INVALID_LINK_TRANSITION");
    }
    return this.repo.revokeLink(tx, link.id, userId);
  }

  async getDashboard(tx: PrismaTransactionClient, userId: string, childId?: string) {
    const parent = await this.getMyProfile(tx, userId);
    const activeChildren = await this.repo.listActiveLinkedChildren(tx);

    let selectedChildId: string | null = activeChildren[0]?.id ?? null;
    if (childId) {
      if (!UUID_RE.test(childId)) {
        throw AppError.badRequest("Invalid childId UUID", "INVALID_CHILD_ID");
      }
      const match = activeChildren.find((c) => c.id === childId);
      if (!match) {
        throw AppError.notFound("Linked child not found", "CHILD_NOT_FOUND");
      }
      selectedChildId = match.id;
    }

    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    // HIGH-3 FIX: Scope both upcomingLiveSessions & announcements strictly to selectedChildId
    if (!selectedChildId) {
      const platformAnnouncements = await tx.announcement.findMany({
        where: {
          deletedAt: null,
          targetAudience: { in: ["ALL", "PARENTS", "Everyone"] },
          tenant: { type: "PLATFORM_COMMON" },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      });
      return {
        parent: { id: parent.id, phoneNumber: parent.phoneNumber },
        selectedChildId: null,
        totalChildren: 0,
        upcomingLiveSessions: [],
        announcements: platformAnnouncements,
      };
    }

    const [childEnrollments, childSubscriptions] = await Promise.all([
      tx.enrollment.findMany({
        where: {
          studentId: selectedChildId,
          status: EnrollmentStatus.ACTIVE,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          course: { deletedAt: null },
        },
        select: { courseId: true, tenantId: true },
      }),
      tx.packageSubscription.findMany({
        where: {
          studentId: selectedChildId,
          status: SubscriptionStatus.ACTIVE,
          endDate: { gte: now },
        },
        select: {
          packageId: true,
          tenantId: true,
          package: {
            select: {
              packageCourses: { where: { course: { deletedAt: null } }, select: { courseId: true } },
            },
          },
        },
      }),
    ]);

    const childCourseIds = new Set<string>();
    const childPackageIds = new Set<string>();
    const childTenantIds = new Set<string>();

    for (const e of childEnrollments) {
      childCourseIds.add(e.courseId);
      childTenantIds.add(e.tenantId);
    }
    for (const s of childSubscriptions) {
      childPackageIds.add(s.packageId);
      childTenantIds.add(s.tenantId);
      for (const pc of s.package.packageCourses) {
        childCourseIds.add(pc.courseId);
      }
    }

    const courseIdArr = Array.from(childCourseIds);
    const packageIdArr = Array.from(childPackageIds);
    const tenantIdArr = Array.from(childTenantIds);

    const [upcomingLiveSessions, announcements] = await Promise.all([
      courseIdArr.length > 0 || packageIdArr.length > 0
        ? tx.liveClassSession.findMany({
            where: {
              deletedAt: null,
              status: { in: [LiveClassStatus.SCHEDULED, LiveClassStatus.LIVE] },
              startTime: { gte: oneHourAgo },
              OR: [
                ...(courseIdArr.length > 0 ? [{ courseId: { in: courseIdArr } }] : []),
                ...(packageIdArr.length > 0 ? [{ packageId: { in: packageIdArr } }] : []),
              ],
            },
            orderBy: { startTime: "asc" },
            take: 4,
          })
        : Promise.resolve([]),
      tx.announcement.findMany({
        where: {
          deletedAt: null,
          targetAudience: { in: ["ALL", "PARENTS", "Everyone"] },
          OR: [
            { tenant: { type: "PLATFORM_COMMON" } },
            ...(tenantIdArr.length > 0 ? [{ tenantId: { in: tenantIdArr } }] : []),
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
    ]);

    return {
      parent: {
        id: parent.id,
        phoneNumber: parent.phoneNumber,
      },
      selectedChildId,
      totalChildren: activeChildren.length,
      upcomingLiveSessions,
      announcements,
    };
  }

  async getSportsAchievements(tx: PrismaTransactionClient, userId: string) {
    await this.getMyProfile(tx, userId);
    const activeChildren = await this.repo.listActiveLinkedChildren(tx);
    if (activeChildren.length === 0) return [];

    const childIds = activeChildren.map((c) => c.id);
    const profiles = await tx.studentProfile.findMany({
      where: { id: { in: childIds }, deletedAt: null },
      select: { id: true, userId: true, studentIdNo: true, gradeLevel: true },
    });
    const childUserIds = profiles.map((c) => c.userId);
    // PG17 rls_athlete_profile_select permits PARENT to read AthleteProfile for active linked children
    const athleteProfiles = await tx.athleteProfile.findMany({
      where: { userId: { in: childUserIds } },
    });
    const byUserId = new Map(athleteProfiles.map((a) => [a.userId, a]));

    return profiles.map((child) => {
      const athlete = byUserId.get(child.userId);
      return {
        childId: child.id,
        studentIdNo: child.studentIdNo,
        gradeLevel: child.gradeLevel,
        achievements: athlete?.achievements ?? [],
        participationHistory: athlete?.participationHistory ?? [],
        sportsInterests: athlete?.sportsInterests ?? [],
      };
    });
  }
}
