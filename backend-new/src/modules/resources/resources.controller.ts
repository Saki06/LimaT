import { Request, Response, NextFunction } from "express";
import { PrismaClient, Role } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/responses/envelope";
import { ResourcesService } from "./resources.service";

export class ResourcesController {
  constructor(
    private readonly service: ResourcesService,
    private readonly adminPrisma?: PrismaClient
  ) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listResources(tx, req.query as never, req.auth!.role)
      );
      sendSuccess(res, items, "Library resources retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  listSaved = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listSavedResources(tx, req.auth!.userId, req.query as never, req.auth!.role)
      );
      sendSuccess(res, items, "Saved library resources retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const resource = await req.runVerifiedTx!((tx) =>
        this.service.getResourceById(tx, String(req.params.id), req.auth!.role)
      );
      sendSuccess(res, resource, "Library resource retrieved");
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await req.runVerifiedTx!((tx) =>
        this.service.createResource(tx, req.auth!.userId, req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, created, "Library resource created", 201);
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.updateResource(tx, String(req.params.id), req.auth!.userId, req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, updated, "Library resource updated");
    } catch (err) {
      next(err);
    }
  };

  softDelete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await req.runVerifiedTx!((tx) =>
        this.service.softDeleteResource(tx, String(req.params.id), req.auth!.userId, req.verifiedTenantId!)
      );
      sendSuccess(res, deleted, "Library resource deleted");
    } catch (err) {
      next(err);
    }
  };

  bookmark = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const saved = await req.runVerifiedTx!((tx) =>
        this.service.bookmarkResource(tx, req.auth!.userId, String(req.params.id), req.auth!.role)
      );
      sendSuccess(res, saved, "Library resource bookmarked", 201);
    } catch (err) {
      next(err);
    }
  };

  removeBookmark = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.removeBookmark(tx, req.auth!.userId, String(req.params.id))
      );
      sendSuccess(res, result, "Bookmark removed");
    } catch (err) {
      next(err);
    }
  };

  recordView = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.incrementResourceCounter(req, String(req.params.id), "viewCount");
      sendSuccess(res, { recorded: true }, "Resource view recorded");
    } catch (err) {
      next(err);
    }
  };

  recordDownload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.incrementResourceCounter(req, String(req.params.id), "downloadCount");
      sendSuccess(res, { recorded: true }, "Resource download recorded");
    } catch (err) {
      next(err);
    }
  };

  /**
   * Verifies resource access strictly under PG17 FORCE RLS (`req.runVerifiedTx`),
   * then increments `viewCount` or `downloadCount` (using `adminPrisma` for STUDENT/PARENT
   * because `rls_library_res_update` restricts `newtoz_user_role` UPDATE to TEACHER).
   */
  private async incrementResourceCounter(
    req: Request,
    resourceId: string,
    field: "viewCount" | "downloadCount"
  ): Promise<void> {
    // 1. Fail-closed visibility & entitlement check via PG17 rls_library_res_select,
    //    reading app.verified_tenant_id directly from PG session GUC (fixes missing tenantContextMiddleware on TEACHER)
    const { visible, verifiedTenantId, incrementedInUserTx } = await req.runVerifiedTx!(async (tx) => {
      const resource = await this.service.getResourceById(tx, resourceId, req.auth!.role);
      const gucRows = await tx.$queryRaw<Array<{ tid: string | null }>>`
        SELECT NULLIF(pg_catalog.current_setting('app.verified_tenant_id', TRUE), '') AS tid
      `;
      const tid = gucRows[0]?.tid ?? null;

      if (req.auth!.role === Role.TEACHER && tid && resource.tenantId === tid) {
        await tx.libraryResource.update({
          where: { id: resource.id },
          data: { [field]: { increment: 1 } },
        });
        return { visible: resource, verifiedTenantId: tid, incrementedInUserTx: true };
      }
      return { visible: resource, verifiedTenantId: tid, incrementedInUserTx: false };
    });

    if (incrementedInUserTx) {
      return;
    }

    // For STUDENT/PARENT (rls_library_res_update restricts newtoz_user_role UPDATE to TEACHER),
    // update strictly the verified resource ID via adminPrisma
    if (!this.adminPrisma) {
      throw AppError.serviceUnavailable(
        "Admin database pool is required to record student/parent resource counter updates under RLS",
        "ADMIN_DB_UNAVAILABLE"
      );
    }
    void verifiedTenantId;
    await this.adminPrisma.libraryResource.updateMany({
      where: { id: visible.id, tenantId: visible.tenantId, deletedAt: null },
      data: { [field]: { increment: 1 } },
    });
  }
}
