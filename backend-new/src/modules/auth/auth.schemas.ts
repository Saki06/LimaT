import { z } from "zod";
import { emailSchema, passwordSchema } from "../../common/validation/schemas";

export const registerChallengeSchema = z
  .object({
    email: emailSchema,
    role: z.enum(["STUDENT", "PARENT"]).default("STUDENT"),
    studentIdNo: z.string().trim().min(1).max(64).optional(),
    referralCode: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

// Ordinary self-registration is strictly limited to STUDENT and PARENT.
// Solo Tutors must onboard via POST /api/v1/teachers/onboard.
export const registerSchema = z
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
    role: z.enum(["STUDENT", "PARENT"]).default("STUDENT"),
    studentIdNo: z.string().trim().min(1).max(64).optional(),
    referralCode: z.string().trim().min(1).max(64).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.challengeToken || data.email), {
    message: "Either challengeToken or email is required",
  });

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1).max(128),
  })
  .strict();

export const googleAuthSchema = z
  .object({
    credential: z.string().trim().min(20).max(8192),
    requestedRole: z.string().trim().max(40).optional(),
    tenantId: z.string().trim().max(120).optional(),
  })
  .strict();

export const refreshSchema = z
  .object({
    refreshToken: z.string().min(32).max(512),
  })
  .strict();

export const logoutSchema = z
  .object({
    refreshToken: z.string().min(32).max(512).optional(),
  })
  .strict();

export const verifyEmailSchema = z
  .object({
    token: z.string().min(32).max(512),
  })
  .strict();

export const resendVerificationSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    token: z.string().min(32).max(512),
    newPassword: passwordSchema,
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required").max(128),
    newPassword: passwordSchema,
  })
  .strict();

export type RegisterChallengeInput = z.infer<typeof registerChallengeSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type GoogleAuthInput = z.infer<typeof googleAuthSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
