import { LiveClassStatus, SubmissionStatus, SubscriptionStatus } from "../../../generated/prisma-client";
import { SECURITY_CONSTANTS } from "../../common/constants/security";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { AuthChallengeDispatcher } from "../../infrastructure/queues/auth-challenge.dispatcher";
import { AuthServiceClient } from "../../services/auth-service/ipc.client";
import { generateSecureToken, hashPassword, sha256Hex } from "../../utils/crypto";
import { TeachersRepository } from "./teachers.repository";
import { ListTeachersQuery, OnboardChallengeInput, OnboardTeacherInput, UpdateTeacherProfileInput } from "./teachers.schemas";

export class TeachersService {
  constructor(
    private readonly repo: TeachersRepository,
    private readonly authServiceClient?: AuthServiceClient,
    private readonly authChallengeDispatcher?: AuthChallengeDispatcher
  ) {}

  async requestOnboardChallenge(input: OnboardChallengeInput): Promise<{ accepted: true }> {
    if (!this.authChallengeDispatcher) {
      throw AppError.serviceUnavailable(
        "Solo Tutor onboarding challenge delivery service is not configured",
        "AUTH_CHALLENGE_UNAVAILABLE"
      );
    }
    await this.authChallengeDispatcher.enqueueRegistrationChallenge({
      email: input.email,
      intent: "SOLO_TUTOR",
    });
    return { accepted: true };
  }

  async onboardSoloTutor(input: OnboardTeacherInput) {
    if (this.authServiceClient) {
      if (!input.challengeToken) {
        throw AppError.badRequest(
          "A valid challengeToken from POST /api/v1/teachers/onboard/challenge is required",
          "CHALLENGE_TOKEN_REQUIRED"
        );
      }
      const completed = await this.authServiceClient.completeSoloTutorOnboarding({
        challengeToken: input.challengeToken,
        password: input.password,
        firstName: input.firstName,
        lastName: input.lastName,
        studioName: input.studioName,
        slug: input.slug,
        specialization: input.specialization ?? null,
        district: input.district ?? null,
        bio: input.bio ?? null,
        mediums: input.mediums,
        contactPhone: input.contactPhone ?? null,
      });
      return {
        tenant: {
          id: completed.tenantId,
          name: input.studioName,
          slug: completed.tenantSlug,
          type: "SOLO_TUTOR",
          status: "ACTIVE",
        },
        user: {
          id: completed.userId,
          tenantId: completed.tenantId,
          firstName: input.firstName,
          lastName: input.lastName,
          role: "TEACHER",
          emailVerified: true,
        },
        teacherProfile: {
          id: completed.teacherProfileId,
          publicSlug: completed.tenantSlug,
          isVerified: false,
        },
        verificationRequired: false,
      };
    }

    if (!input.email) {
      throw AppError.badRequest("Email is required", "VALIDATION_ERROR");
    }
    const passwordHash = await hashPassword(input.password);
    const rawToken = generateSecureToken(32);
    const tokenHash = sha256Hex(rawToken);
    const tokenExpiresAt = new Date(Date.now() + SECURITY_CONSTANTS.EMAIL_TOKEN_TTL_MINUTES * 60 * 1000);

    const { tenant, user, teacherProfile } = await this.repo.onboardSoloTutor({
      email: input.email,
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
      studioName: input.studioName,
      slug: input.slug,
      specialization: input.specialization,
      district: input.district,
      bio: input.bio,
      mediums: input.mediums,
      contactPhone: input.contactPhone,
      tokenHash,
      tokenExpiresAt,
    });

    return {
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, type: tenant.type, status: tenant.status },
      user,
      teacherProfile: {
        id: teacherProfile.id,
        publicSlug: teacherProfile.publicSlug,
        isVerified: teacherProfile.isVerified,
      },
      verificationRequired: true,
    };
  }

  async listPublicDirectory(query: ListTeachersQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listPublicVerified({
      skip: pg.skip,
      take: pg.take,
      district: query.district,
      specialization: query.specialization,
      search: query.search,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getPublicTeacher(id: string) {
    const teacher = await this.repo.findPublicById(id);
    if (!teacher) {
      throw AppError.notFound("Teacher profile not found", "TEACHER_NOT_FOUND");
    }
    return teacher;
  }

  async getPublicTeacherBySlug(slug: string) {
    const teacher = await this.repo.findPublicBySlug(slug);
    if (!teacher) {
      throw AppError.notFound("Teacher profile not found", "TEACHER_NOT_FOUND");
    }
    return teacher;
  }

  async getMyTeacherProfile(tx: PrismaTransactionClient, userId: string, verifiedTenantId: string) {
    const profile = await this.repo.findOwnProfile(tx, userId, verifiedTenantId);
    if (!profile) {
      throw AppError.notFound("Teacher profile not found", "TEACHER_NOT_FOUND");
    }
    return profile;
  }

  async updateMyTeacherProfile(
    tx: PrismaTransactionClient,
    userId: string,
    verifiedTenantId: string,
    input: UpdateTeacherProfileInput
  ) {
    const existing = await this.repo.findOwnProfile(tx, userId, verifiedTenantId);
    if (!existing) {
      throw AppError.notFound("Teacher profile not found", "TEACHER_NOT_FOUND");
    }
    return this.repo.updateOwnProfileAndStudio(tx, existing.id, verifiedTenantId, input);
  }

  async getMyTeacherDashboard(tx: PrismaTransactionClient, userId: string, verifiedTenantId: string) {
    const teacher = await this.repo.findOwnProfile(tx, userId, verifiedTenantId);
    if (!teacher) {
      throw AppError.notFound("Teacher profile not found", "TEACHER_NOT_FOUND");
    }

    const now = new Date();
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
    const endOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));

    const [
      activeSubRows,
      activeEnrollRows,
      coursesCount,
      packagesCount,
      pendingReviewsCount,
      todaySchedule,
      recentSubmissions,
    ] = await Promise.all([
      tx.packageSubscription.findMany({
        where: {
          tenantId: verifiedTenantId,
          status: SubscriptionStatus.ACTIVE,
          endDate: { gte: now },
          package: { teacherId: teacher.id, deletedAt: null },
        },
        select: { studentId: true },
      }),
      tx.enrollment.findMany({
        where: {
          tenantId: verifiedTenantId,
          status: "ACTIVE",
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          course: { teacherId: teacher.id, deletedAt: null },
        },
        select: { studentId: true },
      }),
      tx.course.count({
        where: {
          tenantId: verifiedTenantId,
          teacherId: teacher.id,
          deletedAt: null,
        },
      }),
      tx.package.count({
        where: {
          tenantId: verifiedTenantId,
          teacherId: teacher.id,
          deletedAt: null,
        },
      }),
      tx.assignmentSubmission.count({
        where: {
          tenantId: verifiedTenantId,
          status: SubmissionStatus.SUBMITTED,
          assignment: { teacherId: teacher.id, deletedAt: null },
        },
      }),
      tx.liveClassSession.findMany({
        where: {
          tenantId: verifiedTenantId,
          teacherId: teacher.id,
          deletedAt: null,
          status: { in: [LiveClassStatus.SCHEDULED, LiveClassStatus.LIVE] },
          startTime: { gte: startOfToday, lte: endOfToday },
        },
        include: {
          course: { select: { id: true, title: true } },
        },
        orderBy: { startTime: "asc" },
      }),
      tx.assignmentSubmission.findMany({
        where: {
          tenantId: verifiedTenantId,
          assignment: { teacherId: teacher.id, deletedAt: null },
        },
        include: {
          assignment: { select: { id: true, title: true, subjectName: true, maxMarks: true } },
          student: { select: { id: true, studentIdNo: true } },
        },
        orderBy: { submittedAt: "desc" },
        take: 6,
      }),
    ]);

    // Distinct student count across active subscriptions and active non-expired enrollments
    const distinctStudentIds = new Set<string>();
    for (const s of activeSubRows) distinctStudentIds.add(s.studentId);
    for (const e of activeEnrollRows) distinctStudentIds.add(e.studentId);

    return {
      teacher: {
        id: teacher.id,
        publicSlug: teacher.publicSlug,
        specialization: teacher.specialization,
        district: teacher.district,
        isVerified: teacher.isVerified,
      },
      kpis: {
        totalEnrolledStudents: distinctStudentIds.size,
        activeSubscribersCount: activeSubRows.length,
        activeBatchesCount: coursesCount,
        coursesCount,
        packagesCount,
        pendingReviewsCount,
        liveSessionsTodayCount: todaySchedule.length,
      },
      todaySchedule,
      recentSubmissions,
    };
  }
}
