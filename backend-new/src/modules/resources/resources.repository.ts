import { Prisma, ResourceType, ResourceVisibility, Role } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import { CreateResourceInput, UpdateResourceInput } from "./resources.schemas";
import { isDraftOrUnpublishedResource, shouldExcludeDraftResources } from "./resources.visibility";

const RESOURCE_SELECT = {
  id: true,
  tenantId: true,
  teacherId: true,
  packageId: true,
  title: true,
  description: true,
  resourceType: true,
  visibility: true,
  fileAssetId: true,
  metadataJson: true,
  viewCount: true,
  downloadCount: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class ResourcesRepository {
  async findTeacherProfileId(tx: PrismaTransactionClient, userId: string, tenantId: string): Promise<string | null> {
    const profile = await tx.teacherProfile.findFirst({
      where: { userId, tenantId, deletedAt: null },
      select: { id: true },
    });
    return profile?.id ?? null;
  }

  async listResources(
    tx: PrismaTransactionClient,
    params: {
      skip: number;
      take: number;
      resourceType?: ResourceType;
      visibility?: ResourceVisibility;
      packageId?: string;
      search?: string;
      actorRole?: Role;
    }
  ) {
    const excludeDrafts = shouldExcludeDraftResources(params.actorRole);
    const where = {
      deletedAt: null,
      ...(params.resourceType ? { resourceType: params.resourceType } : {}),
      ...(params.visibility ? { visibility: params.visibility } : {}),
      ...(params.packageId ? { packageId: params.packageId } : {}),
      ...(params.search
        ? {
            OR: [
              { title: { contains: params.search, mode: "insensitive" as const } },
              { description: { contains: params.search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    if (excludeDrafts) {
      const allMatching = await tx.libraryResource.findMany({
        where,
        select: RESOURCE_SELECT,
        orderBy: { createdAt: "desc" },
      });
      const publishedOnly = allMatching.filter((item) => !isDraftOrUnpublishedResource(item.metadataJson));
      const paged = publishedOnly.slice(params.skip, params.skip + params.take);
      return { items: paged, total: publishedOnly.length };
    }

    const [items, total] = await Promise.all([
      tx.libraryResource.findMany({
        where,
        select: RESOURCE_SELECT,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.libraryResource.count({ where }),
    ]);
    return { items, total };
  }

  async findById(tx: PrismaTransactionClient, id: string, actorRole?: Role) {
    const resource = await tx.libraryResource.findFirst({
      where: { id, deletedAt: null },
      select: RESOURCE_SELECT,
    });
    if (!resource) return null;
    if (shouldExcludeDraftResources(actorRole) && isDraftOrUnpublishedResource(resource.metadataJson)) {
      return null;
    }
    return resource;
  }

  async findOwnedByTeacher(tx: PrismaTransactionClient, id: string, tenantId: string, teacherId: string) {
    return tx.libraryResource.findFirst({
      where: { id, tenantId, teacherId, deletedAt: null },
      select: { id: true, tenantId: true, teacherId: true, metadataJson: true },
    });
  }

  async createResource(tx: PrismaTransactionClient, tenantId: string, teacherId: string, input: CreateResourceInput) {
    return tx.libraryResource.create({
      data: {
        tenantId,
        teacherId,
        packageId: input.packageId ?? null,
        title: input.title,
        description: input.description ?? null,
        resourceType: input.resourceType,
        visibility: input.visibility,
        fileAssetId: input.fileAssetId ?? null,
        ...(input.metadataJson !== undefined
          ? {
              metadataJson:
                input.metadataJson === null
                  ? Prisma.JsonNull
                  : (input.metadataJson as Prisma.InputJsonValue),
            }
          : {}),
      },
      select: RESOURCE_SELECT,
    });
  }

  async updateResource(
    tx: PrismaTransactionClient,
    id: string,
    input: UpdateResourceInput,
    existingMetadataJson?: Prisma.JsonValue | null
  ) {
    let nextMetadata: Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined;
    if (input.metadataJson === null) {
      nextMetadata = Prisma.JsonNull;
    } else if (input.metadataJson !== undefined) {
      const base =
        existingMetadataJson && typeof existingMetadataJson === "object" && !Array.isArray(existingMetadataJson)
          ? (existingMetadataJson as Record<string, unknown>)
          : {};
      nextMetadata = { ...base, ...input.metadataJson } as Prisma.InputJsonValue;
    }

    return tx.libraryResource.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.resourceType !== undefined ? { resourceType: input.resourceType } : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
        ...(input.packageId !== undefined ? { packageId: input.packageId } : {}),
        ...(input.fileAssetId !== undefined ? { fileAssetId: input.fileAssetId } : {}),
        ...(nextMetadata !== undefined ? { metadataJson: nextMetadata } : {}),
      },
      select: RESOURCE_SELECT,
    });
  }

  async softDeleteResource(tx: PrismaTransactionClient, id: string) {
    return tx.libraryResource.update({
      where: { id },
      data: { deletedAt: new Date() },
      select: { id: true, deletedAt: true },
    });
  }

  async bookmarkResource(tx: PrismaTransactionClient, tenantId: string, userId: string, resourceId: string) {
    return tx.savedLibraryResource.upsert({
      where: { userId_resourceId: { userId, resourceId } },
      create: { tenantId, userId, resourceId },
      update: {},
      select: { id: true, resourceId: true, createdAt: true },
    });
  }

  async removeBookmark(tx: PrismaTransactionClient, userId: string, resourceId: string) {
    return tx.savedLibraryResource.deleteMany({
      where: { userId, resourceId },
    });
  }

  async listSavedResources(
    tx: PrismaTransactionClient,
    userId: string,
    skip: number,
    take: number,
    actorRole?: Role
  ) {
    const where = { userId, resource: { deletedAt: null } };
    if (shouldExcludeDraftResources(actorRole)) {
      const allSaved = await tx.savedLibraryResource.findMany({
        where,
        select: {
          id: true,
          createdAt: true,
          resource: { select: RESOURCE_SELECT },
        },
        orderBy: { createdAt: "desc" },
      });
      const publishedSaved = allSaved.filter(
        (entry) => !isDraftOrUnpublishedResource(entry.resource?.metadataJson)
      );
      return {
        items: publishedSaved.slice(skip, skip + take),
        total: publishedSaved.length,
      };
    }

    const [items, total] = await Promise.all([
      tx.savedLibraryResource.findMany({
        where,
        select: {
          id: true,
          createdAt: true,
          resource: { select: RESOURCE_SELECT },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take,
      }),
      tx.savedLibraryResource.count({ where }),
    ]);
    return { items, total };
  }
}
