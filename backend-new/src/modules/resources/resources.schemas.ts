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

export const createResourceSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    description: z.string().trim().max(4000).nullable().optional(),
    resourceType: z.nativeEnum(ResourceType),
    visibility: z.nativeEnum(ResourceVisibility).default(ResourceVisibility.SUBSCRIBERS_ONLY),
    packageId: uuidSchema.nullable().optional(),
    fileAssetId: uuidSchema.nullable().optional(),
  })
  .strict();

export const updateResourceSchema = createResourceSchema.partial().strict();

export type ListResourcesQuery = z.infer<typeof listResourcesQuerySchema>;
export type CreateResourceInput = z.infer<typeof createResourceSchema>;
export type UpdateResourceInput = z.infer<typeof updateResourceSchema>;
