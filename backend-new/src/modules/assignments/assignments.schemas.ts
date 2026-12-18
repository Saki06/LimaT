import { z } from "zod";
import { AssignmentStatus, SubmissionStatus } from "../../../generated/prisma-client";
import { paginationQuerySchema, strictPositiveIntQuery, uuidSchema } from "../../common/validation/schemas";

export const assignmentIdParamSchema = z.object({ id: uuidSchema }).strict();
export const assignmentSubmissionParamSchema = z
  .object({ id: uuidSchema, submissionId: uuidSchema })
  .strict();

export const listAssignmentsQuerySchema = paginationQuerySchema.extend({
  courseId: uuidSchema.optional(),
  status: z.nativeEnum(AssignmentStatus).optional(),
});

export const listSubmissionsQuerySchema = paginationQuerySchema.extend({
  studentId: uuidSchema.optional(),
  status: z.nativeEnum(SubmissionStatus).optional(),
});

export const createAssignmentSchema = z
  .object({
    courseId: uuidSchema,
    title: z.string().trim().min(2).max(200),
    description: z.string().trim().max(10000).nullable().optional(),
    topicName: z.string().trim().max(120).nullable().optional(),
    subjectName: z.string().trim().max(120).nullable().optional(),
    maxMarks: z.number().int().min(1).max(10000).default(100),
    dueDate: z.string().datetime(),
    status: z.nativeEnum(AssignmentStatus).default(AssignmentStatus.DRAFT),
    attachmentFileAssetId: uuidSchema.nullable().optional(),
  })
  .strict();

export const updateAssignmentSchema = createAssignmentSchema
  .omit({ courseId: true })
  .partial()
  .strict();

export const submitAssignmentSchema = z
  .object({
    textContent: z.string().trim().min(1).max(20000).nullable().optional(),
    submissionFileAssetId: uuidSchema.nullable().optional(),
  })
  .strict()
  .refine((data) => Boolean(data.textContent) || Boolean(data.submissionFileAssetId), {
    message: "Either textContent or submissionFileAssetId is required",
    path: ["textContent"],
  });

export const gradeSubmissionSchema = z
  .object({
    marksObtained: z.number().min(0).max(10000),
    teacherFeedback: z.string().trim().max(5000).nullable().optional(),
    status: z
      .enum([SubmissionStatus.MARKED, SubmissionStatus.RESULT_RELEASED])
      .default(SubmissionStatus.MARKED),
  })
  .strict();

export const extendDeadlineSchema = z
  .object({
    extensionHours: z.number().finite().positive().max(8760).optional(),
    newDueDate: z.string().datetime().optional(),
  })
  .strict()
  .refine((d) => d.extensionHours !== undefined || d.newDueDate !== undefined, {
    message: "Either extensionHours (>0) or newDueDate (ISO datetime) is required",
  });

export const teacherSubmissionsQuerySchema = z
  .object({
    status: z.string().trim().max(40).optional(),
    assignmentId: z.string().trim().max(64).optional(),
    search: z.string().trim().max(200).optional(),
    page: strictPositiveIntQuery(1, 10_000),
    limit: strictPositiveIntQuery(50, 100),
  })
  .strict();

export type ListAssignmentsQuery = z.infer<typeof listAssignmentsQuerySchema>;
export type ListSubmissionsQuery = z.infer<typeof listSubmissionsQuerySchema>;
export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;
export type UpdateAssignmentInput = z.infer<typeof updateAssignmentSchema>;
export type SubmitAssignmentInput = z.infer<typeof submitAssignmentSchema>;
export type GradeSubmissionInput = z.infer<typeof gradeSubmissionSchema>;
export type ExtendDeadlineInput = z.infer<typeof extendDeadlineSchema>;
