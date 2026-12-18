import { z } from "zod";
import { uuidSchema } from "../../common/validation/schemas";

export const updateParentProfileSchema = z
  .object({
    phoneNumber: z.string().trim().max(32).nullable().optional(),
    dob: z.coerce.date().nullable().optional(),
    gender: z.string().trim().max(24).nullable().optional(),
    medium: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(255).nullable().optional(),
    bio: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const createParentLinkSchema = z
  .object({
    studentId: uuidSchema.optional(),
    studentIdNo: z.string().trim().min(3).max(64).optional(),
  })
  .strict() // Never accepts parentId, tenantId, or status (always PENDING)!
  .refine((v) => Boolean(v.studentId || v.studentIdNo), {
    message: "Either studentId or studentIdNo is required",
  });

export const parentLinkIdParamSchema = z
  .object({
    linkId: uuidSchema,
  })
  .strict();

export type UpdateParentProfileInput = z.infer<typeof updateParentProfileSchema>;
export type CreateParentLinkInput = z.infer<typeof createParentLinkSchema>;
