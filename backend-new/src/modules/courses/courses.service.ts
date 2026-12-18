import { Role } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { CoursesRepository } from "./courses.repository";
import {
  CourseProgressQuery,
  CreateCourseInput,
  CreateCourseModuleInput,
  CreateLessonInput,
  ListCoursesQuery,
  UpdateCourseInput,
  UpdateCourseModuleInput,
  UpdateLessonInput,
} from "./courses.schemas";

export class CoursesService {
  constructor(private readonly repo: CoursesRepository) {}

  async listCourses(tx: PrismaTransactionClient, query: ListCoursesQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listCourses(tx, {
      skip: pg.skip,
      take: pg.take,
      subject: query.subject,
      gradeLevel: query.gradeLevel,
      medium: query.medium,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getCourseById(tx: PrismaTransactionClient, id: string) {
    const course = await this.repo.findByIdWithSyllabus(tx, id);
    if (!course) {
      throw AppError.notFound("Course not found", "COURSE_NOT_FOUND");
    }
    return course;
  }

  async createCourse(tx: PrismaTransactionClient, userId: string, tenantId: string, input: CreateCourseInput) {
    const teacherId = await this.repo.findTeacherProfileId(tx, userId, tenantId);
    if (!teacherId) {
      throw AppError.forbidden("Teacher profile required to create a course", "TEACHER_PROFILE_REQUIRED");
    }
    return this.repo.createCourse(tx, tenantId, teacherId, input);
  }

  async updateCourse(tx: PrismaTransactionClient, courseId: string, tenantId: string, input: UpdateCourseInput) {
    const owned = await this.repo.findOwnedCourse(tx, courseId, tenantId);
    if (!owned) {
      throw AppError.notFound("Course not found", "COURSE_NOT_FOUND");
    }
    return this.repo.updateCourse(tx, courseId, input);
  }

  async softDeleteCourse(tx: PrismaTransactionClient, courseId: string, tenantId: string) {
    const owned = await this.repo.findOwnedCourse(tx, courseId, tenantId);
    if (!owned) {
      throw AppError.notFound("Course not found", "COURSE_NOT_FOUND");
    }
    return this.repo.softDeleteCourse(tx, courseId);
  }

  // ---- CourseModule Management ----

  async addModule(tx: PrismaTransactionClient, courseId: string, tenantId: string, input: CreateCourseModuleInput) {
    const owned = await this.repo.findOwnedCourse(tx, courseId, tenantId);
    if (!owned) {
      throw AppError.notFound("Course not found", "COURSE_NOT_FOUND");
    }
    return this.repo.createModule(tx, tenantId, courseId, input);
  }

  async updateModule(
    tx: PrismaTransactionClient,
    courseId: string,
    moduleId: string,
    tenantId: string,
    input: UpdateCourseModuleInput
  ) {
    const ownedMod = await this.repo.findOwnedModule(tx, moduleId, courseId, tenantId);
    if (!ownedMod) {
      throw AppError.notFound("Course module not found", "COURSE_MODULE_NOT_FOUND");
    }
    return this.repo.updateModule(tx, moduleId, input);
  }

  async softDeleteModule(tx: PrismaTransactionClient, courseId: string, moduleId: string, tenantId: string) {
    const ownedMod = await this.repo.findOwnedModule(tx, moduleId, courseId, tenantId);
    if (!ownedMod) {
      throw AppError.notFound("Course module not found", "COURSE_MODULE_NOT_FOUND");
    }
    const completionCount = await this.repo.countModuleCompletions(tx, moduleId, tenantId);
    if (completionCount > 0) {
      throw AppError.conflict(
        "Cannot delete a course module that has historical student completion records",
        "MODULE_HAS_HISTORICAL_RECORDS"
      );
    }
    return this.repo.softDeleteModule(tx, moduleId);
  }

  // ---- Lesson Management ----

  async addLesson(
    tx: PrismaTransactionClient,
    courseId: string,
    moduleId: string,
    tenantId: string,
    input: CreateLessonInput
  ) {
    const ownedMod = await this.repo.findOwnedModule(tx, moduleId, courseId, tenantId);
    if (!ownedMod) {
      throw AppError.notFound("Course module not found", "COURSE_MODULE_NOT_FOUND");
    }
    if (input.fileAssetId) {
      const validFile = await this.repo.findValidatedLessonFileAsset(tx, input.fileAssetId, tenantId);
      if (!validFile) {
        throw AppError.badRequest(
          "Lesson fileAssetId must be an AVAILABLE LESSON_MATERIAL asset in your workspace",
          "INVALID_LESSON_FILE_ASSET"
        );
      }
    }
    return this.repo.createLesson(tx, tenantId, courseId, moduleId, input);
  }

  async updateLesson(
    tx: PrismaTransactionClient,
    courseId: string,
    moduleId: string,
    lessonId: string,
    tenantId: string,
    input: UpdateLessonInput
  ) {
    const ownedMod = await this.repo.findOwnedModule(tx, moduleId, courseId, tenantId);
    if (!ownedMod) {
      throw AppError.notFound("Course module not found", "COURSE_MODULE_NOT_FOUND");
    }
    const ownedLesson = await this.repo.findOwnedLesson(tx, lessonId, moduleId, courseId, tenantId);
    if (!ownedLesson) {
      throw AppError.notFound("Lesson not found", "LESSON_NOT_FOUND");
    }
    if (input.fileAssetId) {
      const validFile = await this.repo.findValidatedLessonFileAsset(tx, input.fileAssetId, tenantId);
      if (!validFile) {
        throw AppError.badRequest(
          "Lesson fileAssetId must be an AVAILABLE LESSON_MATERIAL asset in your workspace",
          "INVALID_LESSON_FILE_ASSET"
        );
      }
    }
    return this.repo.updateLesson(tx, lessonId, input);
  }

  async softDeleteLesson(
    tx: PrismaTransactionClient,
    courseId: string,
    moduleId: string,
    lessonId: string,
    tenantId: string
  ) {
    const ownedMod = await this.repo.findOwnedModule(tx, moduleId, courseId, tenantId);
    if (!ownedMod) {
      throw AppError.notFound("Course module not found", "COURSE_MODULE_NOT_FOUND");
    }
    const ownedLesson = await this.repo.findOwnedLesson(tx, lessonId, moduleId, courseId, tenantId);
    if (!ownedLesson) {
      throw AppError.notFound("Lesson not found", "LESSON_NOT_FOUND");
    }
    const completionCount = await this.repo.countLessonCompletions(tx, lessonId, tenantId);
    if (completionCount > 0) {
      throw AppError.conflict(
        "Cannot delete a lesson that has historical student completion records",
        "LESSON_HAS_HISTORICAL_RECORDS"
      );
    }
    return this.repo.softDeleteLesson(tx, lessonId);
  }

  // ---- Lesson Detail (Public + Authenticated) ----

  async getLessonDetailAuthenticated(tx: PrismaTransactionClient, lessonId: string) {
    const lesson = await this.repo.findLessonDetailAuthenticated(tx, lessonId);
    if (!lesson) {
      throw AppError.notFound("Lesson not found", "LESSON_NOT_FOUND");
    }
    return lesson;
  }

  async getLessonDetailPublic(lessonId: string) {
    const lesson = await this.repo.findLessonDetailPublic(lessonId);
    if (!lesson) {
      throw AppError.notFound("Lesson not found", "LESSON_NOT_FOUND");
    }
    return lesson;
  }

  // ---- Student Progress Tracking (StudentLessonCompletion) ----

  async markLessonCompleted(tx: PrismaTransactionClient, userId: string, lessonId: string) {
    const lesson = await this.repo.findPublishedLessonForCompletion(tx, lessonId);
    if (!lesson) {
      throw AppError.notFound("Lesson not found", "LESSON_NOT_FOUND");
    }

    const entitled = await this.repo.hasCourseEntitlement(tx, lesson.courseId);
    if (!entitled) {
      throw AppError.forbidden("Active course entitlement is required to record lesson progress", "COURSE_ENTITLEMENT_REQUIRED");
    }

    const studentId = await this.repo.findStudentProfileId(tx, userId);
    if (!studentId) {
      throw AppError.forbidden("Student profile not found", "STUDENT_PROFILE_REQUIRED");
    }

    const existing = await this.repo.findLessonCompletion(tx, studentId, lesson.courseId, lesson.id);
    if (existing) {
      return { completion: existing, alreadyCompleted: true };
    }

    // WBR-M02: Race-safe INSERT ... ON CONFLICT DO NOTHING avoids PostgreSQL aborted transaction (25P02)
    const insertedCount = await this.repo.createLessonCompletionIfNotExists(tx, {
      tenantId: lesson.tenantId,
      studentId,
      courseId: lesson.courseId,
      lessonId: lesson.id,
    });
    const completion = await this.repo.findLessonCompletion(tx, studentId, lesson.courseId, lesson.id);
    if (!completion) {
      throw AppError.internal("Failed to persist or retrieve lesson completion", "LESSON_COMPLETION_FAILED");
    }
    return { completion, alreadyCompleted: insertedCount === 0 };
  }

  async getCourseProgress(
    tx: PrismaTransactionClient,
    actor: { userId: string; role: Role; verifiedTenantId: string | null },
    courseId: string,
    query: CourseProgressQuery
  ) {
    const course = await this.repo.findCourseBasic(tx, courseId);
    if (!course) {
      throw AppError.notFound("Course not found", "COURSE_NOT_FOUND");
    }

    let targetStudentId: string;

    if (actor.role === Role.STUDENT) {
      const ownStudentId = await this.repo.findStudentProfileId(tx, actor.userId);
      if (!ownStudentId) {
        throw AppError.forbidden("Student profile not found", "STUDENT_PROFILE_REQUIRED");
      }
      if (query.studentId && query.studentId !== ownStudentId) {
        throw AppError.forbidden("Students may only view their own course progress", "FORBIDDEN_STUDENT_SCOPE");
      }
      const entitled = await this.repo.hasCourseEntitlement(tx, courseId);
      if (!entitled) {
        throw AppError.forbidden("Active course entitlement is required to view course progress", "COURSE_ENTITLEMENT_REQUIRED");
      }
      targetStudentId = ownStudentId;
    } else if (actor.role === Role.PARENT) {
      const linkedStudentIds = await this.repo.getTargetStudentIds(tx);
      if (linkedStudentIds.length === 0) {
        throw AppError.forbidden("No active linked students found", "NO_LINKED_STUDENTS");
      }
      if (query.studentId) {
        if (!linkedStudentIds.includes(query.studentId)) {
          throw AppError.forbidden("Student is not an active linked child", "FORBIDDEN_STUDENT_SCOPE");
        }
        targetStudentId = query.studentId;
      } else if (linkedStudentIds.length === 1) {
        targetStudentId = linkedStudentIds[0]!;
      } else {
        throw AppError.badRequest("studentId query parameter is required when multiple children are linked", "STUDENT_ID_REQUIRED");
      }
      const entitled = await this.repo.hasCourseEntitlement(tx, courseId);
      if (!entitled) {
        throw AppError.forbidden("Linked student does not have active entitlement to this course", "COURSE_ENTITLEMENT_REQUIRED");
      }
    } else if (actor.role === Role.TEACHER) {
      if (!actor.verifiedTenantId || course.tenantId !== actor.verifiedTenantId) {
        throw AppError.notFound("Course not found", "COURSE_NOT_FOUND");
      }
      if (!query.studentId) {
        throw AppError.badRequest("studentId query parameter is required for teacher progress lookup", "STUDENT_ID_REQUIRED");
      }
      targetStudentId = query.studentId;
    } else {
      throw AppError.forbidden("Insufficient role permissions", "FORBIDDEN_ROLE");
    }

    const [publishedLessonIds, completions] = await Promise.all([
      this.repo.listPublishedLessonIdsForCourse(tx, courseId),
      this.repo.listCourseCompletions(tx, targetStudentId, courseId),
    ]);

    const publishedSet = new Set(publishedLessonIds);
    const validCompletions = completions.filter((c) => publishedSet.has(c.lessonId));
    const totalLessons = publishedLessonIds.length;
    const completedLessons = validCompletions.length;
    const progressPercentage =
      totalLessons === 0 ? 0 : Math.min(100, Math.round((completedLessons / totalLessons) * 10000) / 100);

    return {
      courseId,
      studentId: targetStudentId,
      totalLessons,
      completedLessons,
      progressPercentage,
      completedLessonIds: validCompletions.map((c) => c.lessonId),
      completions: validCompletions,
    };
  }
}
