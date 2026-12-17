import { z } from "zod";
import { httpUrlSchema } from "../../common/validation/schemas";

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a 6-digit hex code (e.g. #1A2B3C)");

/**
 * WBR-L11: Strict, bounded schema for tenant brandingJson with URL-scheme validation (http/https only).
 */
export const brandingJsonSchema = z
  .object({
    logoUrl: httpUrlSchema.optional(),
    faviconUrl: httpUrlSchema.optional(),
    bannerUrl: httpUrlSchema.optional(),
    websiteUrl: httpUrlSchema.optional(),
    primaryColor: hexColorSchema.optional(),
    secondaryColor: hexColorSchema.optional(),
    accentColor: hexColorSchema.optional(),
    tagline: z.string().trim().max(160).optional(),
    theme: z.enum(["light", "dark", "system"]).optional(),
  })
  .strict()
  .refine((obj) => JSON.stringify(obj).length <= 4096, {
    message: "brandingJson serialized payload must not exceed 4096 bytes",
  });

export const updateTenantProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    contactPhone: z.string().trim().max(32).nullable().optional(),
    address: z.string().trim().max(255).nullable().optional(),
    brandingJson: brandingJsonSchema.nullable().optional(),
  })
  .strict(); // Physically rejects plan, status, type, slug, tenantId in request body!

export type UpdateTenantProfileInput = z.infer<typeof updateTenantProfileSchema>;
