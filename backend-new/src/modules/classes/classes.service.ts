import { LiveClassStatus } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { ClassesRepository } from "./classes.repository";
import { CreateClassInput, ListClassesQuery, UpdateClassInput } from "./classes.schemas";

export const ALLOWED_CLASS_TRANSITIONS: Record<LiveClassStatus, ReadonlySet<LiveClassStatus>> = {
  [LiveClassStatus.SCHEDULED]: new Set([LiveClassStatus.SCHEDULED, LiveClassStatus.LIVE, LiveClassStatus.CANCELLED]),
  [LiveClassStatus.LIVE]: new Set([LiveClassStatus.LIVE, LiveClassStatus.COMPLETED, LiveClassStatus.CANCELLED]),
  [LiveClassStatus.COMPLETED]: new Set([LiveClassStatus.COMPLETED]),
  [LiveClassStatus.CANCELLED]: new Set([LiveClassStatus.CANCELLED]),
};

export class ClassesService {
  constructor(private readonly repo: ClassesRepository) {}

  async listClasses(tx: PrismaTransactionClient, query: ListClassesQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listClasses(tx, {
      skip: pg.skip,
      take: pg.take,
      status: query.status,
      courseId: query.courseId,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getClassById(tx: PrismaTransactionClient, id: string) {
    const session = await this.repo.findById(tx, id);
    if (!session) {
      throw AppError.notFound("Live class session not found", "CLASS_NOT_FOUND");
    }
    return session;
  }

  async createClass(tx: PrismaTransactionClient, userId: string, tenantId: string, input: CreateClassInput) {
    const teacherId = await this.repo.findTeacherProfileId(tx, userId, tenantId);
    if (!teacherId) {
      throw AppError.forbidden("Teacher profile required", "TEACHER_PROFILE_REQUIRED");
    }
    // B1-M01: Verify referenced courseId and packageId belong to actor's tenant and are not soft-deleted
    if (input.courseId) {
      const ownedCourse = await this.repo.findOwnedCourse(tx, input.courseId, tenantId);
      if (!ownedCourse) {
        throw AppError.notFound("Course not found in your workspace", "COURSE_NOT_FOUND");
      }
    }
    if (input.packageId) {
      const ownedPackage = await this.repo.findOwnedPackage(tx, input.packageId, tenantId);
      if (!ownedPackage) {
        throw AppError.notFound("Package not found in your workspace", "PACKAGE_NOT_FOUND");
      }
    }
    return this.repo.createClass(tx, tenantId, teacherId, input);
  }

  async updateClass(
    tx: PrismaTransactionClient,
    id: string,
    tenantId: string,
    input: UpdateClassInput,
    userId?: string
  ) {
    // PAR-LIVE-01: Enforce teacherId ownership to prevent cross-teacher IDOR within a tenant
    let teacherId: string | undefined;
    if (userId) {
      const resolved = await this.repo.findTeacherProfileId(tx, userId, tenantId);
      if (!resolved) {
        throw AppError.forbidden("Teacher profile required", "TEACHER_PROFILE_REQUIRED");
      }
      teacherId = resolved;
    }
    const owned = await this.repo.findOwnedClass(tx, id, tenantId, teacherId);
    if (!owned) {
      throw AppError.notFound("Live class session not found", "CLASS_NOT_FOUND");
    }
    // Step A.3.3 Fix 1: Enforce status transition state machine on both PATCH /:id and PATCH /:id/status AFTER ownership verification
    if (input.status !== undefined && !ALLOWED_CLASS_TRANSITIONS[owned.status].has(input.status)) {
      throw AppError.conflict(
        `Cannot transition live class from ${owned.status} to ${input.status}`,
        "INVALID_STATUS_TRANSITION"
      );
    }
    const nextStart = input.startTime ?? owned.startTime;
    const nextEnd = input.endTime ?? owned.endTime;
    if (nextEnd <= nextStart) {
      throw AppError.badRequest("endTime must be after startTime", "INVALID_TIME_RANGE");
    }
    return this.repo.updateClass(tx, id, input);
  }

  async softDeleteClass(tx: PrismaTransactionClient, id: string, tenantId: string, userId?: string) {
    let teacherId: string | undefined;
    if (userId) {
      const resolved = await this.repo.findTeacherProfileId(tx, userId, tenantId);
      if (!resolved) {
        throw AppError.forbidden("Teacher profile required", "TEACHER_PROFILE_REQUIRED");
      }
      teacherId = resolved;
    }
    const owned = await this.repo.findOwnedClass(tx, id, tenantId, teacherId);
    if (!owned) {
      throw AppError.notFound("Live class session not found", "CLASS_NOT_FOUND");
    }
    return this.repo.softDeleteClass(tx, id);
  }

  async joinClass(tx: PrismaTransactionClient, classId: string, userId: string) {
    const session = await this.repo.findById(tx, classId);
    if (!session) {
      throw AppError.notFound("Live class session not found", "CLASS_NOT_FOUND");
    }
    const studentId = await this.repo.findStudentProfileId(tx, userId);
    if (!studentId) {
      throw AppError.forbidden("Student profile required", "STUDENT_PROFILE_REQUIRED");
    }
    // PAR-LIVE-02: Enforce course or package entitlement before joining a live class
    if (session.courseId) {
      const entitled = await this.repo.hasCourseEntitlement(tx, session.courseId);
      if (!entitled) {
        throw AppError.forbidden("Active course entitlement is required to join this live class", "COURSE_ENTITLEMENT_REQUIRED");
      }
    } else if (session.packageId) {
      const subActive = await this.repo.hasActivePackageSubscription(tx, session.packageId, studentId);
      if (!subActive) {
        throw AppError.forbidden("Active package subscription is required to join this live class", "PACKAGE_ENTITLEMENT_REQUIRED");
      }
    }
    return this.repo.joinAttendance(tx, session.id, session.tenantId, studentId);
  }

  async leaveClass(tx: PrismaTransactionClient, classId: string, userId: string) {
    const studentId = await this.repo.findStudentProfileId(tx, userId);
    if (!studentId) {
      throw AppError.forbidden("Student profile required", "STUDENT_PROFILE_REQUIRED");
    }
    const updated = await this.repo.leaveAttendance(tx, classId, studentId);
    if (!updated) {
      throw AppError.notFound("Attendance record not found", "ATTENDANCE_NOT_FOUND");
    }
    return updated;
  }

  async listAttendance(tx: PrismaTransactionClient, classId: string, userId: string, tenantId: string) {
    const teacherId = await this.repo.findTeacherProfileId(tx, userId, tenantId);
    if (!teacherId) {
      throw AppError.forbidden("Teacher profile required", "TEACHER_PROFILE_REQUIRED");
    }
    const owned = await this.repo.findOwnedClass(tx, classId, tenantId, teacherId);
    if (!owned) {
      throw AppError.notFound("Live class session not found", "CLASS_NOT_FOUND");
    }
    return this.repo.listAttendance(tx, classId, tenantId);
  }
}
