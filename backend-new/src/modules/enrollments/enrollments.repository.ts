import { EnrollmentStatus } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import { CreateEnrollmentInput, UpdateEnrollmentInput } from "./enrollments.schemas";

const ENROLLMENT_SELECT = {
  id: true,
  tenantId: true,
  courseId: true,
  studentId: true,
  latestPackageSubscriptionId: true,
  status: true,
  enrolledAt: true,
  expiresAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class EnrollmentsRepository {
  async listEnrollments(
    tx: PrismaTransactionClient,
    params: { skip: number; take: number; courseId?: string; status?: EnrollmentStatus }
  ) {
    const where = {
      ...(params.courseId ? { courseId: params.courseId } : {}),
      ...(params.status ? { status: params.status } : {}),
    };
    const [items, total] = await Promise.all([
      tx.enrollment.findMany({
        where,
        select: ENROLLMENT_SELECT,
        orderBy: { enrolledAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.enrollment.count({ where }),
    ]);
    return { items, total };
  }

  async findById(tx: PrismaTransactionClient, id: string) {
    return tx.enrollment.findFirst({
      where: { id },
      select: ENROLLMENT_SELECT,
    });
  }

  async findOwnedCourse(tx: PrismaTransactionClient, courseId: string, tenantId: string) {
    return tx.course.findFirst({
      where: { id: courseId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true },
    });
  }

  async upsertEnrollmentRenewalSafe(
    tx: PrismaTransactionClient,
    tenantId: string,
    input: CreateEnrollmentInput
  ) {
    const existing = await tx.enrollment.findUnique({
      where: { courseId_studentId: { courseId: input.courseId, studentId: input.studentId } },
    });

    if (existing) {
      // Renewal-safe GREATEST expiry semantics: never shorten an active entitlement window
      let nextExpiry = input.expiresAt ?? existing.expiresAt;
      if (existing.expiresAt && input.expiresAt && existing.expiresAt > input.expiresAt) {
        nextExpiry = existing.expiresAt;
      }
      return tx.enrollment.update({
        where: { id: existing.id },
        data: {
          status: EnrollmentStatus.ACTIVE,
          expiresAt: nextExpiry,
        },
        select: ENROLLMENT_SELECT,
      });
    }

    return tx.enrollment.create({
      data: {
        tenantId,
        courseId: input.courseId,
        studentId: input.studentId,
        status: EnrollmentStatus.ACTIVE,
        expiresAt: input.expiresAt ?? null,
      },
      select: ENROLLMENT_SELECT,
    });
  }

  async findOwnedEnrollment(tx: PrismaTransactionClient, id: string, tenantId: string) {
    return tx.enrollment.findFirst({
      where: { id, tenantId },
      select: { id: true },
    });
  }

  async updateEnrollment(tx: PrismaTransactionClient, id: string, input: UpdateEnrollmentInput) {
    return tx.enrollment.update({
      where: { id },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
      },
      select: ENROLLMENT_SELECT,
    });
  }

  /**
   * Evaluates PostgreSQL's canonical centralized entitlement function:
   * TRUE iff direct ACTIVE non-expired Enrollment OR ACTIVE non-expired PackageSubscription covering courseId.
   */
  async checkCourseEntitlement(tx: PrismaTransactionClient, courseId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ entitled: boolean }>>`
      SELECT security_internal.app_has_course_entitlement(${courseId}::uuid) AS entitled
    `;
    return rows[0]?.entitled === true;
  }
}
