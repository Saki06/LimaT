import { z } from "zod";
import { AssignmentStatus, QuizQuestionType } from "../../../generated/prisma-client";
import { paginationQuerySchema, uuidSchema } from "../../common/validation/schemas";

export const quizIdParamSchema = z.object({ id: uuidSchema }).strict();
export const quizQuestionParamSchema = z.object({ id: uuidSchema, questionId: uuidSchema }).strict();

export const listQuizzesQuerySchema = paginationQuerySchema.extend({
  courseId: uuidSchema.optional(),
  status: z.nativeEnum(AssignmentStatus).optional(),
});

export const listAttemptsQuerySchema = paginationQuerySchema.extend({
  studentId: uuidSchema.optional(),
});

export const createQuizSchema = z
  .object({
    courseId: uuidSchema,
    title: z.string().trim().min(2).max(200),
    description: z.string().trim().max(10000).nullable().optional(),
    topicName: z.string().trim().max(120).nullable().optional(),
    durationMinutes: z.number().int().min(1).max(360).default(30),
    maxAttempts: z.number().int().min(1).max(50).nullable().default(1),
    maxMarks: z.number().int().min(1).max(10000).default(100),
    dueDate: z.string().datetime().nullable().optional(),
    status: z.nativeEnum(AssignmentStatus).default(AssignmentStatus.DRAFT),
  })
  .strict();

export const updateQuizSchema = createQuizSchema.omit({ courseId: true }).partial().strict();

const jsonValueSchema: z.ZodType<unknown> = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.union([z.string(), z.number(), z.boolean()])),
  z.record(z.unknown()),
]);

export const createQuizQuestionSchema = z
  .object({
    orderIndex: z.number().int().min(1),
    questionType: z.nativeEnum(QuizQuestionType),
    prompt: z.string().trim().min(2).max(5000),
    optionsJson: z.array(z.string().trim().min(1).max(500)).min(2).max(10).nullable().optional(),
    marks: z.number().int().min(1).max(1000).default(10),
    correctAnswerJson: jsonValueSchema,
    explanation: z.string().trim().max(3000).nullable().optional(),
  })
  .strict()
  .refine(
    (data) => {
      if (data.questionType === QuizQuestionType.MCQ || data.questionType === QuizQuestionType.MULTI_SELECT) {
        return Array.isArray(data.optionsJson) && data.optionsJson.length >= 2;
      }
      return true;
    },
    {
      message: "MCQ and MULTI_SELECT questions require at least 2 options in optionsJson",
      path: ["optionsJson"],
    }
  );

export const updateQuizQuestionSchema = z
  .object({
    orderIndex: z.number().int().min(1).optional(),
    questionType: z.nativeEnum(QuizQuestionType).optional(),
    prompt: z.string().trim().min(2).max(5000).optional(),
    optionsJson: z.array(z.string().trim().min(1).max(500)).min(2).max(10).nullable().optional(),
    marks: z.number().int().min(1).max(1000).optional(),
    correctAnswerJson: jsonValueSchema.optional(),
    explanation: z.string().trim().max(3000).nullable().optional(),
  })
  .strict();

export const submitQuizAttemptSchema = z
  .object({
    attemptToken: z.string().min(16).max(2048),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    timeSpentSeconds: z.number().int().min(0).max(86400).optional(),
    answers: z.record(uuidSchema, jsonValueSchema),
  })
  .strict();

export type ListQuizzesQuery = z.infer<typeof listQuizzesQuerySchema>;
export type ListAttemptsQuery = z.infer<typeof listAttemptsQuerySchema>;
export type CreateQuizInput = z.infer<typeof createQuizSchema>;
export type UpdateQuizInput = z.infer<typeof updateQuizSchema>;
export type CreateQuizQuestionInput = z.infer<typeof createQuizQuestionSchema>;
export type UpdateQuizQuestionInput = z.infer<typeof updateQuizQuestionSchema>;
export type SubmitQuizAttemptInput = z.infer<typeof submitQuizAttemptSchema>;
