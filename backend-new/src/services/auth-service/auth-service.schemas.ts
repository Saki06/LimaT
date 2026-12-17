import { z } from "zod";

export const internalCompleteRegistrationSchema = z
  .object({
    challengeToken: z
      .string()
      .trim()
      .refine((v) => /^\d{6}$/.test(v) || (v.length >= 32 && v.length <= 512), "Challenge token is invalid"),
    password: z.string().min(8, "Password must be at least 8 characters").max(128),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
  })
  .strict();

export const internalCompleteSoloTutorSchema = z
  .object({
    challengeToken: z
      .string()
      .trim()
      .refine((v) => /^\d{6}$/.test(v) || (v.length >= 32 && v.length <= 512), "Challenge token is invalid"),
    password: z.string().min(8, "Password must be at least 8 characters").max(128),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    studioName: z.string().trim().min(2).max(120),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{2,48}[a-z0-9]$/, "Slug must be 4-50 lowercase alphanumeric/hyphen characters"),
    specialization: z.string().trim().max(120).nullable().optional(),
    district: z.string().trim().max(80).nullable().optional(),
    bio: z.string().trim().max(2000).nullable().optional(),
    mediums: z.array(z.string().trim().min(1).max(40)).max(5).default([]),
    contactPhone: z.string().trim().max(32).nullable().optional(),
  })
  .strict();

export const internalLoginSchema = z
  .object({
    email: z.string().trim().email("Valid email is required").max(255),
    password: z.string().min(1, "Password is required").max(128),
    userAgent: z.string().max(512).nullable().optional(),
    ipAddress: z.string().max(128).nullable().optional(),
  })
  .strict();

export const internalGoogleLoginSchema = z
  .object({
    credential: z.string().trim().min(20, "Google ID token is required").max(8192),
    userAgent: z.string().max(512).nullable().optional(),
    ipAddress: z.string().max(128).nullable().optional(),
  })
  .strict();

export const internalRefreshSchema = z
  .object({
    refreshToken: z.string().min(32, "Refresh token is too short").max(512, "Refresh token is too long"),
    userAgent: z.string().max(512).nullable().optional(),
    ipAddress: z.string().max(128).nullable().optional(),
  })
  .strict();

export const internalLogoutSchema = z
  .object({
    accessToken: z.string().min(10, "Access token is required").max(4096),
    refreshToken: z.string().min(32).max(512).nullable().optional(),
  })
  .strict();

export const internalVerifyEmailSchema = z
  .object({
    token: z.string().min(32, "Verification token is invalid").max(512),
  })
  .strict();

export const internalResetPasswordSchema = z
  .object({
    token: z.string().min(32, "Reset token is invalid").max(512),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password must not exceed 128 characters"),
  })
  .strict();

export const internalChangePasswordSchema = z
  .object({
    userId: z.string().uuid("Valid userId is required"),
    currentPassword: z.string().min(1, "Current password is required").max(128),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password must not exceed 128 characters"),
  })
  .strict();

export type InternalCompleteRegistrationInput = z.infer<typeof internalCompleteRegistrationSchema>;
export type InternalCompleteSoloTutorInput = z.infer<typeof internalCompleteSoloTutorSchema>;
export type InternalLoginInput = z.infer<typeof internalLoginSchema>;
export type InternalGoogleLoginInput = z.infer<typeof internalGoogleLoginSchema>;
export type InternalRefreshInput = z.infer<typeof internalRefreshSchema>;
export type InternalLogoutInput = z.infer<typeof internalLogoutSchema>;
export type InternalVerifyEmailInput = z.infer<typeof internalVerifyEmailSchema>;
export type InternalResetPasswordInput = z.infer<typeof internalResetPasswordSchema>;
export type InternalChangePasswordInput = z.infer<typeof internalChangePasswordSchema>;
