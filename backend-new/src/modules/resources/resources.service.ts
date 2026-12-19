import { Role } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { ResourcesRepository } from "./resources.repository";
import { CreateResourceInput, ListResourcesQuery, UpdateResourceInput } from "./resources.schemas";

export class ResourcesService {
  constructor(private readonly repo: ResourcesRepository) {}

  async listResources(tx: PrismaTransactionClient, query: ListResourcesQuery, actorRole?: Role) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listResources(tx, {
      skip: pg.skip,
      take: pg.take,
      resourceType: query.resourceType,
      visibility: query.visibility,
      packageId: query.packageId,
      search: query.search,
      actorRole,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getResourceById(tx: PrismaTransactionClient, id: string, actorRole?: Role) {
    const resource = await this.repo.findById(tx, id, actorRole);
    if (!resource) {
      throw AppError.notFound("Library resource not found", "RESOURCE_NOT_FOUND");
    }
    return resource;
  }

  async createResource(tx: PrismaTransactionClient, userId: string, tenantId: string, input: CreateResourceInput) {
    const teacherId = await this.repo.findTeacherProfileId(tx, userId, tenantId);
    if (!teacherId) {
      throw AppError.forbidden("Teacher profile required", "TEACHER_PROFILE_REQUIRED");
    }
    return this.repo.createResource(tx, tenantId, teacherId, input);
  }

  async updateResource(
    tx: PrismaTransactionClient,
    id: string,
    userId: string,
    tenantId: string,
    input: UpdateResourceInput
  ) {
    const teacherId = await this.repo.findTeacherProfileId(tx, userId, tenantId);
    if (!teacherId) {
      throw AppError.forbidden("Teacher profile required", "TEACHER_PROFILE_REQUIRED");
    }
    const owned = await this.repo.findOwnedByTeacher(tx, id, tenantId, teacherId);
    if (!owned) {
      throw AppError.notFound("Library resource not found", "RESOURCE_NOT_FOUND");
    }
    return this.repo.updateResource(tx, id, input, owned.metadataJson);
  }

  async softDeleteResource(tx: PrismaTransactionClient, id: string, userId: string, tenantId: string) {
    const teacherId = await this.repo.findTeacherProfileId(tx, userId, tenantId);
    if (!teacherId) {
      throw AppError.forbidden("Teacher profile required", "TEACHER_PROFILE_REQUIRED");
    }
    const owned = await this.repo.findOwnedByTeacher(tx, id, tenantId, teacherId);
    if (!owned) {
      throw AppError.notFound("Library resource not found", "RESOURCE_NOT_FOUND");
    }
    return this.repo.softDeleteResource(tx, id);
  }

  async bookmarkResource(tx: PrismaTransactionClient, userId: string, resourceId: string, actorRole?: Role) {
    const resource = await this.repo.findById(tx, resourceId, actorRole);
    if (!resource) {
      throw AppError.notFound("Library resource not found", "RESOURCE_NOT_FOUND");
    }
    return this.repo.bookmarkResource(tx, resource.tenantId, userId, resource.id);
  }

  async removeBookmark(tx: PrismaTransactionClient, userId: string, resourceId: string) {
    await this.repo.removeBookmark(tx, userId, resourceId);
    return { resourceId, bookmarked: false };
  }

  async listSavedResources(
    tx: PrismaTransactionClient,
    userId: string,
    query: { page?: number; limit?: number },
    actorRole?: Role
  ) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listSavedResources(tx, userId, pg.skip, pg.take, actorRole);
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }
}
