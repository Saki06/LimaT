import { z } from "zod";
import { httpUrlSchema } from "../../common/validation/schemas";

const safeRasterAvatarDataUrlSchema = z
  .string()
  .trim()
  .max(350_000, "Avatar image is too large (max ~250KB encoded)")
  .regex(/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i, "Only JPEG, PNG, or WEBP images are supported");

const avatarUrlSchema = z.union([httpUrlSchema, safeRasterAvatarDataUrlSchema]);

export const updateUserProfileSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    avatarUrl: avatarUrlSchema.nullable().optional(),
  })
  .strict(); // Physically rejects role, tenantId, email, isActive, tokenVersion, deletedAt

export type UpdateUserProfileInput = z.infer<typeof updateUserProfileSchema>;
