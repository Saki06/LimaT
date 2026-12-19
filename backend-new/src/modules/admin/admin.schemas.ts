import { z } from "zod";
import { BillingCycle, PaymentMethod, Role, SubscriptionStatus, TenantStatus } from "../../../generated/prisma-client";
import { paginationQuerySchema, uuidSchema } from "../../common/validation/schemas";

export const idParamSchema = z.object({ id: uuidSchema }).strict();

export const listAdminUsersQuerySchema = paginationQuerySchema.extend({
  role: z.nativeEnum(Role).optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  search: z.string().trim().max(120).optional(),
});

export const updateUserStatusSchema = z
  .object({
    isActive: z.boolean(),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export const verifyTeacherSchema = z
  .object({
    isVerified: z.boolean(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const listTenantsQuerySchema = paginationQuerySchema.extend({
  status: z.nativeEnum(TenantStatus).optional(),
  search: z.string().trim().max(120).optional(),
});

export const updateTenantStatusSchema = z
  .object({
    status: z.nativeEnum(TenantStatus),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export const updateTenantFeatureConfigSchema = z
  .object({
    enableBankSlip: z.boolean().optional(),
    enableCardPayment: z.boolean().optional(),
    enableSports: z.boolean().optional(),
    enableLiveClasses: z.boolean().optional(),
    enableChat: z.boolean().optional(),
    maxStudents: z.number().int().min(1).max(1_000_000).nullable().optional(),
    maxStorageMb: z.number().int().min(10).max(1_000_000).nullable().optional(),
  })
  .strict();

export const updateSuperAdminProfileSchema = z
  .object({
    title: z.string().trim().max(120).nullable().optional(),
    avatarFileAssetId: uuidSchema.nullable().optional(),
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export const listAuditLogsQuerySchema = paginationQuerySchema.extend({
  tenantId: uuidSchema.optional(),
  entityType: z.string().trim().max(80).optional(),
});

export const createTenantSubscriptionSchema = z
  .object({
    planCode: z.enum(["SOLO_STARTER", "SOLO_PRO", "SOLO_STUDIO"]),
    billingCycle: z.nativeEnum(BillingCycle).default(BillingCycle.MONTHLY),
    amountLkr: z.number().nonnegative().max(10_000_000),
    paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.BANK_SLIP),
    bankRefNo: z.string().trim().min(3).max(120).optional(),
    bankName: z.string().trim().max(120).optional(),
    bankBranch: z.string().trim().max(120).optional(),
    depositedAt: z.string().datetime().optional(),
    slipFileAssetId: uuidSchema.optional(),
  })
  .strict();

export const listTenantSubscriptionsQuerySchema = paginationQuerySchema.extend({
  status: z.nativeEnum(SubscriptionStatus).optional(),
  tenantId: uuidSchema.optional(),
});

export const reviewTenantSubscriptionSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    reviewNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const attachSubscriptionSlipSchema = z
  .object({
    slipFileAssetId: uuidSchema,
  })
  .strict();

export const updatePlatformBankDetailsSchema = z
  .object({
    bankName: z.string().trim().min(1).max(120),
    accountName: z.string().trim().min(1).max(160),
    accountNumber: z.string().trim().min(1).max(60),
    branch: z.string().trim().min(1).max(120),
    branchCode: z.string().trim().max(32).optional(),
  })
  .strict();

export type ListAdminUsersQuery = z.infer<typeof listAdminUsersQuerySchema>;
export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;
export type VerifyTeacherInput = z.infer<typeof verifyTeacherSchema>;
export type ListTenantsQuery = z.infer<typeof listTenantsQuerySchema>;
export type UpdateTenantStatusInput = z.infer<typeof updateTenantStatusSchema>;
export type UpdateTenantFeatureConfigInput = z.infer<typeof updateTenantFeatureConfigSchema>;
export type UpdateSuperAdminProfileInput = z.infer<typeof updateSuperAdminProfileSchema>;
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
export type CreateTenantSubscriptionInput = z.infer<typeof createTenantSubscriptionSchema>;
export type ListTenantSubscriptionsQuery = z.infer<typeof listTenantSubscriptionsQuerySchema>;
export type ReviewTenantSubscriptionInput = z.infer<typeof reviewTenantSubscriptionSchema>;
export type AttachSubscriptionSlipInput = z.infer<typeof attachSubscriptionSlipSchema>;
export type UpdatePlatformBankDetailsInput = z.infer<typeof updatePlatformBankDetailsSchema>;
