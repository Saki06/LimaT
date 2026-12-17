import { PrismaClient } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import {
  CreateCourseInput,
  CreateCourseModuleInput,
  CreateLessonInput,
  UpdateCourseInput,
  UpdateCourseModuleInput,
  UpdateLessonInput,
} from "./courses.schemas";

const COURSE_SELECT = {
  id: true,
  tenantId: true,
  teacherId: true,
  title: true,
  slug: true,
  description: true,
  subject: true,
  gradeLevel: true,
  medium: true,
  isPublished: true,
  createdAt: true,
  updatedAt: true,
} as const;

const MODULE_SELECT = {
  id: true,
  tenantId: true,
  courseId: true,
  title: true,
  description: true,
  orderIndex: true,
  isPublished: true,
  createdAt: true,
  updatedAt: true,
} as const;

const LESSON_DETAIL_SELECT = {
  id: true,
  tenantId: true,
  courseId: true,
  moduleId: true,
  title: true,
  contentType: true,
  contentBody: true,
  videoUrl: true,
  fileAssetId: true,
  durationMinutes: true,
  orderIndex: true,
  isFreePreview: true,
  isPublished: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class CoursesRepository {
  constructor(private readonly userPrisma: PrismaClient) {}

  async findTeacherProfileId(tx: PrismaTransactionClient, userId: string, tenantId: string): Promise<string | null> {
    const profile = await tx.teacherProfile.findFirst({
      where: { userId, tenantId, deletedAt: null },
      select: { id: true },
    });
    return profile?.id ?? null;
  }

  async findStudentProfileId(tx: PrismaTransactionClient, userId: string): Promise<string | null> {
    const profile = await tx.studentProfile.findFirst({
      where: { userId, deletedAt: null },
      select: { id: true },
    });
    return profile?.id ?? null;
  }

  async getTargetStudentIds(tx: PrismaTransactionClient): Promise<string[]> {
    const rows = await tx.$queryRaw<Array<{ ids: string[] }>>`
      SELECT security_internal.app_target_student_ids()::text[] AS ids
    `;
    return rows[0]?.ids ?? [];
  }

  async hasCourseEntitlement(tx: PrismaTransactionClient, courseId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ entitled: boolean }>>`
      SELECT security_internal.app_has_course_entitlement(${courseId}::uuid) AS entitled
    `;
    return rows[0]?.entitled === true;
  }

  async listCourses(
    tx: PrismaTransactionClient,
    params: { skip: number; take: number; subject?: string; gradeLevel?: string; medium?: string }
  ) {
    const where = {
      deletedAt: null,
      ...(params.subject ? { subject: { equals: params.subject, mode: "insensitive" as const } } : {}),
      ...(params.gradeLevel ? { gradeLevel: { equals: params.gradeLevel, mode: "insensitive" as const } } : {}),
      ...(params.medium ? { medium: { equals: params.medium, mode: "insensitive" as const } } : {}),
    };
    const [items, total] = await Promise.all([
      tx.course.findMany({
        where,
        select: COURSE_SELECT,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.course.count({ where }),
    ]);
    return { items, total };
  }

  async findByIdWithSyllabus(tx: PrismaTransactionClient, id: string) {
    return tx.course.findFirst({
      where: { id, deletedAt: null },
      select: {
        ...COURSE_SELECT,
        modules: {
          where: { deletedAt: null },
          orderBy: { orderIndex: "asc" },
          select: {
            id: true,
            title: true,
            description: true,
            orderIndex: true,
            isPublished: true,
            lessons: {
              where: { deletedAt: null },
              orderBy: { orderIndex: "asc" },
              select: {
                id: true,
                title: true,
                contentType: true,
                durationMinutes: true,
                orderIndex: true,
                isFreePreview: true,
                isPublished: true,
              },
            },
          },
        },
      },
    });
  }

  async findCourseBasic(tx: PrismaTransactionClient, courseId: string) {
    return tx.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: { id: true, tenantId: true, isPublished: true },
    });
  }

  async createCourse(tx: PrismaTransactionClient, tenantId: string, teacherId: string, input: CreateCourseInput) {
    return tx.course.create({
      data: {
        tenantId,
        teacherId,
        title: input.title,
        slug: input.slug,
        description: input.description ?? null,
        subject: input.subject ?? null,
        gradeLevel: input.gradeLevel ?? null,
        medium: input.medium ?? null,
        isPublished: input.isPublished,
      },
      select: COURSE_SELECT,
    });
  }

  async findOwnedCourse(tx: PrismaTransactionClient, courseId: string, tenantId: string) {
    return tx.course.findFirst({
      where: { id: courseId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true },
    });
  }

  async updateCourse(tx: PrismaTransactionClient, courseId: string, input: UpdateCourseInput) {
    return tx.course.update({
      where: { id: courseId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.slug !== undefined ? { slug: input.slug } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.subject !== undefined ? { subject: input.subject } : {}),
        ...(input.gradeLevel !== undefined ? { gradeLevel: input.gradeLevel } : {}),
        ...(input.medium !== undefined ? { medium: input.medium } : {}),
        ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
      },
      select: COURSE_SELECT,
    });
  }

  async softDeleteCourse(tx: PrismaTransactionClient, courseId: string) {
    return tx.course.update({
      where: { id: courseId },
      data: { deletedAt: new Date(), isPublished: false },
      select: { id: true, deletedAt: true },
    });
  }

  async createModule(tx: PrismaTransactionClient, tenantId: string, courseId: string, input: CreateCourseModuleInput) {
    return tx.courseModule.create({
      data: {
        tenantId,
        courseId,
        title: input.title,
        description: input.description ?? null,
        orderIndex: input.orderIndex,
        isPublished: input.isPublished,
      },
      select: MODULE_SELECT,
    });
  }

  async findOwnedModule(tx: PrismaTransactionClient, moduleId: string, courseId: string, tenantId: string) {
    return tx.courseModule.findFirst({
      where: { id: moduleId, courseId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true, courseId: true },
    });
  }

  async updateModule(tx: PrismaTransactionClient, moduleId: string, input: UpdateCourseModuleInput) {
    return tx.courseModule.update({
      where: { id: moduleId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.orderIndex !== undefined ? { orderIndex: input.orderIndex } : {}),
        ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
      },
      select: MODULE_SELECT,
    });
  }

  async countModuleCompletions(tx: PrismaTransactionClient, moduleId: string, tenantId: string): Promise<number> {
    return tx.studentLessonCompletion.count({
      where: {
        tenantId,
        lesson: { moduleId },
      },
    });
  }

  async softDeleteModule(tx: PrismaTransactionClient, moduleId: string) {
    return tx.courseModule.update({
      where: { id: moduleId },
      data: { deletedAt: new Date(), isPublished: false },
      select: { id: true, deletedAt: true },
    });
  }

  async findValidatedLessonFileAsset(tx: PrismaTransactionClient, fileAssetId: string, tenantId: string) {
    return tx.fileAsset.findFirst({
      where: {
        id: fileAssetId,
        tenantId,
        category: "LESSON_MATERIAL",
        status: "AVAILABLE",
        deletedAt: null,
      },
      select: { id: true, tenantId: true },
    });
  }

  async createLesson(
    tx: PrismaTransactionClient,
    tenantId: string,
    courseId: string,
    moduleId: string,
    input: CreateLessonInput
  ) {
    return tx.lesson.create({
      data: {
        tenantId,
        courseId,
        moduleId,
        title: input.title,
        contentType: input.contentType,
        contentBody: input.contentBody ?? null,
        videoUrl: input.videoUrl ?? null,
        fileAssetId: input.fileAssetId ?? null,
        durationMinutes: input.durationMinutes ?? null,
        orderIndex: input.orderIndex,
        isFreePreview: input.isFreePreview,
        isPublished: input.isPublished,
      },
      select: LESSON_DETAIL_SELECT,
    });
  }

  async findOwnedLesson(
    tx: PrismaTransactionClient,
    lessonId: string,
    moduleId: string,
    courseId: string,
    tenantId: string
  ) {
    return tx.lesson.findFirst({
      where: { id: lessonId, moduleId, courseId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true, courseId: true, moduleId: true },
    });
  }

  async updateLesson(tx: PrismaTransactionClient, lessonId: string, input: UpdateLessonInput) {
    return tx.lesson.update({
      where: { id: lessonId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.contentType !== undefined ? { contentType: input.contentType } : {}),
        ...(input.contentBody !== undefined ? { contentBody: input.contentBody } : {}),
        ...(input.videoUrl !== undefined ? { videoUrl: input.videoUrl } : {}),
        ...(input.fileAssetId !== undefined ? { fileAssetId: input.fileAssetId } : {}),
        ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
        ...(input.orderIndex !== undefined ? { orderIndex: input.orderIndex } : {}),
        ...(input.isFreePreview !== undefined ? { isFreePreview: input.isFreePreview } : {}),
        ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
      },
      select: LESSON_DETAIL_SELECT,
    });
  }

  async countLessonCompletions(tx: PrismaTransactionClient, lessonId: string, tenantId: string): Promise<number> {
    return tx.studentLessonCompletion.count({
      where: { tenantId, lessonId },
    });
  }

  async softDeleteLesson(tx: PrismaTransactionClient, lessonId: string) {
    return tx.lesson.update({
      where: { id: lessonId },
      data: { deletedAt: new Date(), isPublished: false },
      select: { id: true, deletedAt: true },
    });
  }

  // ---- Lesson Detail (Authenticated via verified tx OR Public via userPrisma) ----

  async findLessonDetailAuthenticated(tx: PrismaTransactionClient, lessonId: string) {
    return tx.lesson.findFirst({
      where: { id: lessonId, deletedAt: null },
      select: LESSON_DETAIL_SELECT,
    });
  }

  async findLessonDetailPublic(lessonId: string) {
    // Runs on newtoz_user_role without verified actor context -> PostgreSQL rls_lesson_select
    // enforces is_free_preview=TRUE, is_published=TRUE, deleted_at IS NULL, published Course & CourseModule, ACTIVE Tenant.
    return this.userPrisma.lesson.findFirst({
      where: {
        id: lessonId,
        isFreePreview: true,
        isPublished: true,
        deletedAt: null,
      },
      select: LESSON_DETAIL_SELECT,
    });
  }

  // ---- StudentLessonCompletion & Course Progress ----

  async findPublishedLessonForCompletion(tx: PrismaTransactionClient, lessonId: string) {
    return tx.lesson.findFirst({
      where: {
        id: lessonId,
        isPublished: true,
        deletedAt: null,
        module: { isPublished: true, deletedAt: null },
        course: { isPublished: true, deletedAt: null },
      },
      select: { id: true, tenantId: true, courseId: true, moduleId: true },
    });
  }

  async findLessonCompletion(tx: PrismaTransactionClient, studentId: string, courseId: string, lessonId: string) {
    return tx.studentLessonCompletion.findFirst({
      where: { studentId, courseId, lessonId },
      select: {
        id: true,
        tenantId: true,
        studentId: true,
        courseId: true,
        lessonId: true,
        completedAt: true,
      },
    });
  }

  async createLessonCompletionIfNotExists(
    tx: PrismaTransactionClient,
    params: { tenantId: string; studentId: string; courseId: string; lessonId: string }
  ): Promise<number> {
    // WBR-M02: Uses INSERT ... ON CONFLICT DO NOTHING so concurrent completions never abort the PG transaction (25P02)
    const res = await tx.studentLessonCompletion.createMany({
      data: [params],
      skipDuplicates: true,
    });
    return res.count;
  }

  async createLessonCompletion(
    tx: PrismaTransactionClient,
    params: { tenantId: string; studentId: string; courseId: string; lessonId: string }
  ) {
    return tx.studentLessonCompletion.create({
      data: params,
      select: {
        id: true,
        tenantId: true,
        studentId: true,
        courseId: true,
        lessonId: true,
        completedAt: true,
      },
    });
  }

  async listPublishedLessonIdsForCourse(tx: PrismaTransactionClient, courseId: string): Promise<string[]> {
    const lessons = await tx.lesson.findMany({
      where: {
        courseId,
        isPublished: true,
        deletedAt: null,
        module: { isPublished: true, deletedAt: null },
      },
      select: { id: true },
      orderBy: [{ module: { orderIndex: "asc" } }, { orderIndex: "asc" }],
    });
    return lessons.map((l) => l.id);
  }

  async listCourseCompletions(tx: PrismaTransactionClient, studentId: string, courseId: string) {
    return tx.studentLessonCompletion.findMany({
      where: { studentId, courseId },
      select: {
        id: true,
        lessonId: true,
        completedAt: true,
      },
      orderBy: { completedAt: "asc" },
    });
  }
}
