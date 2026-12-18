import { z } from "zod";
import { paginationQuerySchema, uuidSchema } from "../../common/validation/schemas";

export const updateStudentProfileSchema = z
  .object({
    phoneNumber: z.string().trim().max(32).nullable().optional(),
    gradeLevel: z.string().trim().max(40).nullable().optional(),
    section: z.string().trim().max(40).nullable().optional(),
    medium: z.string().trim().max(40).nullable().optional(),
    district: z.string().trim().max(80).nullable().optional(),
    dob: z.coerce.date().nullable().optional(),
    gender: z.string().trim().max(24).nullable().optional(),
    address: z.string().trim().max(255).nullable().optional(),
    bio: z.string().trim().max(1000).nullable().optional(),
  })
  .strict(); // Rejects studentIdNo, referralCode, userId, tenantId, deletedAt!

export const respondGuardianLinkSchema = z
  .object({
    action: z.enum(["ACCEPT", "REJECT", "REVOKE"]),
  })
  .strict();

export const studentIdParamSchema = z.object({ id: uuidSchema }).strict();
export const linkIdParamSchema = z.object({ linkId: uuidSchema }).strict();
export const listStudentsQuerySchema = paginationQuerySchema;

export type UpdateStudentProfileInput = z.infer<typeof updateStudentProfileSchema>;
export type RespondGuardianLinkInput = z.infer<typeof respondGuardianLinkSchema>;
export type ListStudentsQuery = z.infer<typeof listStudentsQuerySchema>;
