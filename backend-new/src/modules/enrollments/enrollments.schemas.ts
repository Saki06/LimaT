import { z } from "zod";
import { EnrollmentStatus } from "../../../generated/prisma-client";
import { paginationQuerySchema, uuidSchema } from "../../common/validation/schemas";

export const enrollmentIdParamSchema = z.object({ id: uuidSchema }).strict();
export const entitlementCourseParamSchema = z.object({ courseId: uuidSchema }).strict();

export const listEnrollmentsQuerySchema = paginationQuerySchema.extend({
  courseId: uuidSchema.optional(),
  status: z.nativeEnum(EnrollmentStatus).optional(),
});

export const createEnrollmentSchema = z
  .object({
    courseId: uuidSchema,
    studentId: uuidSchema,
    expiresAt: z.coerce.date().nullable().optional(),
  })
  .strict();

export const updateEnrollmentSchema = z
  .object({
    status: z.nativeEnum(EnrollmentStatus).optional(),
    expiresAt: z.coerce.date().nullable().optional(),
  })
  .strict();

export type ListEnrollmentsQuery = z.infer<typeof listEnrollmentsQuerySchema>;
export type CreateEnrollmentInput = z.infer<typeof createEnrollmentSchema>;
export type UpdateEnrollmentInput = z.infer<typeof updateEnrollmentSchema>;
