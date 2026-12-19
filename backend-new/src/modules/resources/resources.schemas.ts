import { z } from "zod";
import { ResourceType, ResourceVisibility } from "../../../generated/prisma-client";
import { paginationQuerySchema, uuidSchema } from "../../common/validation/schemas";

export const resourceIdParamSchema = z.object({ id: uuidSchema }).strict();

export const listResourcesQuerySchema = paginationQuerySchema.extend({
  resourceType: z.nativeEnum(ResourceType).optional(),
  visibility: z.nativeEnum(ResourceVisibility).optional(),
  packageId: uuidSchema.optional(),
  search: z.string().trim().max(120).optional(),
});

const safeCoverImageSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (val) => {
      if (!val) return true;
      if (val.startsWith("/") && !val.startsWith("//")) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch {
        return false;
      }
    },
    { message: "coverImage must be a valid http(s) URL or relative path" }
  );

export const resourceMetadataSchema = z
  .object({
    status: z.enum(["draft", "published", "unpublished"]).nullable().optional(),
    subject: z.string().trim().max(120).nullable().optional(),
    topic: z.string().trim().max(160).nullable().optional(),
    allowDownload: z.boolean().nullable().optional(),
    coverImage: safeCoverImageSchema.nullable().optional(),
    year: z.number().int().min(1950).max(2100).nullable().optional(),
    medium: z.string().trim().max(60).nullable().optional(),
    examType: z.string().trim().max(100).nullable().optional(),
    paperPart: z.string().trim().max(60).nullable().optional(),
    markingSchemeNotes: z.string().trim().max(4000).nullable().optional(),
    timeAllowedMinutes: z.number().int().min(1).max(600).nullable().optional(),
  })
  .strict();

export const createResourceSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    description: z.string().trim().max(4000).nullable().optional(),
    resourceType: z.nativeEnum(ResourceType),
    visibility: z.nativeEnum(ResourceVisibility).default(ResourceVisibility.SUBSCRIBERS_ONLY),
    packageId: uuidSchema.nullable().optional(),
    fileAssetId: uuidSchema.nullable().optional(),
    metadataJson: resourceMetadataSchema.nullable().optional(),
  })
  .strict();

export const updateResourceSchema = createResourceSchema.partial().strict();

export type ListResourcesQuery = z.infer<typeof listResourcesQuerySchema>;
export type ResourceMetadataInput = z.infer<typeof resourceMetadataSchema>;
export type CreateResourceInput = z.infer<typeof createResourceSchema>;
export type UpdateResourceInput = z.infer<typeof updateResourceSchema>;
