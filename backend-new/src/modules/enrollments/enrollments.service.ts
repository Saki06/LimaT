import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { EnrollmentsRepository } from "./enrollments.repository";
import { CreateEnrollmentInput, ListEnrollmentsQuery, UpdateEnrollmentInput } from "./enrollments.schemas";

export class EnrollmentsService {
  constructor(private readonly repo: EnrollmentsRepository) {}

  async listEnrollments(tx: PrismaTransactionClient, query: ListEnrollmentsQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listEnrollments(tx, {
      skip: pg.skip,
      take: pg.take,
      courseId: query.courseId,
      status: query.status,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getEnrollmentById(tx: PrismaTransactionClient, id: string) {
    const enrollment = await this.repo.findById(tx, id);
    if (!enrollment) {
      throw AppError.notFound("Enrollment not found", "ENROLLMENT_NOT_FOUND");
    }
    return enrollment;
  }

  async enrollStudent(tx: PrismaTransactionClient, tenantId: string, input: CreateEnrollmentInput) {
    const course = await this.repo.findOwnedCourse(tx, input.courseId, tenantId);
    if (!course) {
      throw AppError.notFound("Course not found in your workspace", "COURSE_NOT_FOUND");
    }
    return this.repo.upsertEnrollmentRenewalSafe(tx, tenantId, input);
  }

  async updateEnrollment(tx: PrismaTransactionClient, id: string, tenantId: string, input: UpdateEnrollmentInput) {
    const owned = await this.repo.findOwnedEnrollment(tx, id, tenantId);
    if (!owned) {
      throw AppError.notFound("Enrollment not found", "ENROLLMENT_NOT_FOUND");
    }
    return this.repo.updateEnrollment(tx, id, input);
  }

  async checkCourseEntitlement(tx: PrismaTransactionClient, courseId: string) {
    const entitled = await this.repo.checkCourseEntitlement(tx, courseId);
    return { courseId, entitled };
  }
}
