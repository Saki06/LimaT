import { z } from "zod";
import { ReferralOfferStatus } from "../../../generated/prisma-client";
import { uuidSchema } from "../../common/validation/schemas";

export const referralIdParamSchema = z.object({ id: uuidSchema }).strict();

export const upsertReferralSettingsSchema = z
  .object({
    tenantId: uuidSchema,
    referralProgramEnabled: z.boolean(),
    rewardThreshold: z.number().int().min(1).max(1000),
  })
  .strict();

export const createReferralOfferSchema = z
  .object({
    tenantId: uuidSchema,
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(2000).nullable().optional(),
    status: z.nativeEnum(ReferralOfferStatus).default(ReferralOfferStatus.ACTIVE),
    validUntil: z.string().datetime().nullable().optional(),
  })
  .strict();

export const updateReferralOfferSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    status: z.nativeEnum(ReferralOfferStatus).optional(),
    validUntil: z.string().datetime().nullable().optional(),
  })
  .strict();

export const assignReferralOfferSchema = z
  .object({
    tenantId: uuidSchema,
    studentId: uuidSchema,
    offerId: uuidSchema,
  })
  .strict();

export type UpsertReferralSettingsInput = z.infer<typeof upsertReferralSettingsSchema>;
export type CreateReferralOfferInput = z.infer<typeof createReferralOfferSchema>;
export type UpdateReferralOfferInput = z.infer<typeof updateReferralOfferSchema>;
export type AssignReferralOfferInput = z.infer<typeof assignReferralOfferSchema>;
