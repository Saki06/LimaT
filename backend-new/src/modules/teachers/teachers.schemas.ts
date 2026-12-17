import { z } from "zod";
import { emailSchema, httpUrlSchema, paginationQuerySchema, passwordSchema, uuidSchema } from "../../common/validation/schemas";

export const onboardChallengeSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const onboardTeacherSchema = z
  .object({
    challengeToken: z
      .string()
      .trim()
      .refine((v) => /^\d{6}$/.test(v) || (v.length >= 32 && v.length <= 512), "Invalid verification code")
      .optional(),
    email: emailSchema.optional(),
    password: passwordSchema,
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    studioName: z.string().trim().min(2).max(120),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{2,48}[a-z0-9]$/, "Slug must be 4-50 lowercase alphanumeric/hyphen characters"),
    specialization: z.string().trim().max(120).optional(),
    district: z.string().trim().max(80).optional(),
    bio: z.string().trim().max(2000).optional(),
    mediums: z.array(z.string().trim().min(1).max(40)).max(5).default([]),
    contactPhone: z.string().trim().max(32).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.challengeToken || data.email), {
    message: "Either challengeToken or email is required",
  });

export const listTeachersQuerySchema = paginationQuerySchema.extend({
  district: z.string().trim().max(80).optional(),
  specialization: z.string().trim().max(120).optional(),
  search: z.string().trim().max(120).optional(),
});

export const teacherIdParamSchema = z
  .object({
    id: uuidSchema,
  })
  .strict();

export const teacherSlugParamSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{2,60}[a-z0-9]$/, "Invalid tutor slug"),
  })
  .strict();

const teacherBankAccountSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    bankName: z.string().trim().min(2).max(120),
    bankAccountName: z.string().trim().min(2).max(120),
    bankAccountNumber: z.string().trim().min(4).max(60),
    bankBranch: z.string().trim().max(120).optional().default(""),
    bankBranchCode: z.string().trim().max(40).optional().default(""),
    isPrimary: z.boolean().optional().default(false),
  })
  .strict();

const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
const teacherAvatarUrlSchema = z
  .union([
    httpUrlSchema,
    z.string().trim().max(350_000).regex(SAFE_AVATAR_DATA_URL_RE, "Only JPEG, PNG, or WebP image data URLs are allowed"),
  ])
  .nullable()
  .optional();

export const updateTeacherProfileSchema = z
  .object({
    specialization: z.string().trim().max(120).nullable().optional(),
    bio: z.string().trim().max(2000).nullable().optional(),
    district: z.string().trim().max(80).nullable().optional(),
    mediums: z.array(z.string().trim().min(1).max(40)).max(5).optional(),
    experienceYears: z.number().int().min(0).max(70).optional(),
    studioName: z.string().trim().min(2).max(120).optional(),
    displayName: z.string().trim().min(1).max(120).nullable().optional(),
    avatarUrl: teacherAvatarUrlSchema,
    contactPhone: z.string().trim().max(32).nullable().optional(),
    address: z.string().trim().max(255).nullable().optional(),
    bankName: z.string().trim().max(120).nullable().optional(),
    bankAccountName: z.string().trim().max(120).nullable().optional(),
    bankAccountNumber: z.string().trim().max(60).nullable().optional(),
    bankBranch: z.string().trim().max(120).nullable().optional(),
    bankBranchCode: z.string().trim().max(40).nullable().optional(),
    bankAccounts: z.array(teacherBankAccountSchema).max(10).optional(),
  })
  .strict(); // Rejects isVerified, rating, tenantId, plan, status, deletedAt!

export type OnboardChallengeInput = z.infer<typeof onboardChallengeSchema>;
export type OnboardTeacherInput = z.infer<typeof onboardTeacherSchema>;
export type ListTeachersQuery = z.infer<typeof listTeachersQuerySchema>;
export type UpdateTeacherProfileInput = z.infer<typeof updateTeacherProfileSchema>;
