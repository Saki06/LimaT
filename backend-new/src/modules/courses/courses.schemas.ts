import { z } from "zod";
import { LessonContentType } from "../../../generated/prisma-client";
import { httpUrlSchema, paginationQuerySchema, uuidSchema } from "../../common/validation/schemas";

export const listCoursesQuerySchema = paginationQuerySchema.extend({
  subject: z.string().trim().max(80).optional(),
  gradeLevel: z.string().trim().max(40).optional(),
  medium: z.string().trim().max(40).optional(),
});

export const courseIdParamSchema = z.object({ id: uuidSchema }).strict();
export const courseModuleParamSchema = z.object({ id: uuidSchema, moduleId: uuidSchema }).strict();
export const courseLessonParamSchema = z
  .object({ id: uuidSchema, moduleId: uuidSchema, lessonId: uuidSchema })
  .strict();
export const lessonIdParamSchema = z.object({ lessonId: uuidSchema }).strict();

export const courseProgressQuerySchema = z
  .object({
    studentId: uuidSchema.optional(),
  })
  .strict();

export const createCourseSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{2,80}[a-z0-9]$/, "Invalid course slug"),
    description: z.string().trim().max(4000).nullable().optional(),
    subject: z.string().trim().max(80).nullable().optional(),
    gradeLevel: z.string().trim().max(40).nullable().optional(),
    medium: z.string().trim().max(40).nullable().optional(),
    isPublished: z.boolean().default(false),
  })
  .strict();

export const updateCourseSchema = createCourseSchema.partial().strict();

export const createCourseModuleSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(20000).nullable().optional(),
    orderIndex: z.number().int().min(1),
    isPublished: z.boolean().default(false),
  })
  .strict();

export const updateCourseModuleSchema = createCourseModuleSchema.partial().strict();

export const createLessonSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    contentType: z.nativeEnum(LessonContentType),
    contentBody: z.string().max(20000).nullable().optional(),
    videoUrl: httpUrlSchema.nullable().optional(),
    fileAssetId: uuidSchema.nullable().optional(),
    durationMinutes: z.number().int().min(1).max(600).nullable().optional(),
    orderIndex: z.number().int().min(1),
    isFreePreview: z.boolean().default(false),
    isPublished: z.boolean().default(false),
  })
  .strict();

export const updateLessonSchema = createLessonSchema.partial().strict();

export type ListCoursesQuery = z.infer<typeof listCoursesQuerySchema>;
export type CreateCourseInput = z.infer<typeof createCourseSchema>;
export type UpdateCourseInput = z.infer<typeof updateCourseSchema>;
export type CreateCourseModuleInput = z.infer<typeof createCourseModuleSchema>;
export type UpdateCourseModuleInput = z.infer<typeof updateCourseModuleSchema>;
export type CreateLessonInput = z.infer<typeof createLessonSchema>;
export type UpdateLessonInput = z.infer<typeof updateLessonSchema>;
export type CourseProgressQuery = z.infer<typeof courseProgressQuerySchema>;
