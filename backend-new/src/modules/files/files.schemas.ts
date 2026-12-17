import { z } from "zod";
import { FileAssetCategory, FileAssetEntityType } from "../../../generated/prisma-client";
import { SECURITY_CONSTANTS } from "../../common/constants/security";
import { uuidSchema } from "../../common/validation/schemas";

export const ALLOWED_CATEGORY_ENTITY_PAIRS: Record<FileAssetCategory, FileAssetEntityType> = {
  PACKAGE_PAYMENT_EVIDENCE: FileAssetEntityType.PACKAGE_SUBSCRIPTION,
  SAAS_PAYMENT_EVIDENCE: FileAssetEntityType.TENANT_SUBSCRIPTION,
  SPORTS_PAYMENT_EVIDENCE: FileAssetEntityType.SPORTS_PAYMENT,
  ASSIGNMENT_ATTACHMENT: FileAssetEntityType.ASSIGNMENT,
  ASSIGNMENT_SUBMISSION: FileAssetEntityType.ASSIGNMENT_SUBMISSION,
  LIBRARY_RESOURCE: FileAssetEntityType.LIBRARY_RESOURCE,
  LESSON_MATERIAL: FileAssetEntityType.LESSON,
  PROFILE_AVATAR: FileAssetEntityType.USER,
};

export const presignUploadSchema = z
  .object({
    category: z.nativeEnum(FileAssetCategory),
    entityType: z.nativeEnum(FileAssetEntityType),
    entityId: uuidSchema,
    originalFileName: z.string().trim().min(1).max(200),
    mimeType: z.enum(SECURITY_CONSTANTS.ALLOWED_MIME_TYPES),
    sizeBytes: z.number().int().min(1).max(SECURITY_CONSTANTS.MAX_UPLOAD_SIZE_BYTES),
  })
  .strict() // Rejects caller-provided storageKey, tenantId, uploaderId, or status!
  .refine((data) => ALLOWED_CATEGORY_ENTITY_PAIRS[data.category] === data.entityType, {
    message: "File category does not match entityType",
    path: ["entityType"],
  });

export const fileIdParamSchema = z
  .object({
    fileId: uuidSchema,
  })
  .strict();

export type PresignUploadInput = z.infer<typeof presignUploadSchema>;
