import crypto from "node:crypto";
import { Request, Response, NextFunction } from "express";
import { AuditAction, PrismaClient, Role, TenantType } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { sendSuccess } from "../../common/responses/envelope";
import {
  AUDIT_SUB_ACTIONS,
  AuditLogWriter,
  getTrustedRequestId,
  NoopAuditLogWriter,
  recordPostCommitAuditSafely,
  recordTransactionalAuditInTx,
} from "../../infrastructure/audit/audit-log.service";
import { TenantService } from "./tenant.service";

export class TenantController {
  constructor(
    private readonly service: TenantService,
    private readonly auditLog: AuditLogWriter = new NoopAuditLogWriter(),
    private readonly adminPrisma?: PrismaClient,
    private readonly superAdminPrisma?: PrismaClient
  ) {}

  private requireSuperAdminDb(): PrismaClient {
    if (!this.superAdminPrisma) {
      throw AppError.serviceUnavailable(
        "Super Admin database pool is not configured",
        "SUPERADMIN_DB_UNAVAILABLE"
      );
    }
    return this.superAdminPrisma;
  }

  getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenant = await req.runVerifiedTx!((tx) =>
        this.service.getVerifiedTenant(tx, req.verifiedTenantId!)
      );
      sendSuccess(res, tenant, "Tenant retrieved");
    } catch (err) {
      next(err);
    }
  };

  updateMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const requestId = getTrustedRequestId(res);
      const updated = await req.runVerifiedTx!(async (tx) => {
        const saved = await this.service.updateVerifiedTenantProfile(tx, req.verifiedTenantId!, req.body);
        await recordTransactionalAuditInTx(tx, this.auditLog, {
          idempotencyKey: `tenant_update:${req.verifiedTenantId}:${requestId ?? crypto.randomUUID()}`,
          tenantId: req.verifiedTenantId!,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: AuditAction.CONFIG_UPDATE,
          entityType: "Tenant",
          entityId: req.verifiedTenantId!,
          reason: "Tenant profile settings updated",
          afterJson: { name: saved.name },
          metadataJson: { subAction: AUDIT_SUB_ACTIONS.TENANT_SETTINGS_UPDATED, updatedFields: Object.keys(req.body ?? {}) },
          requestId,
          ipAddress: req.ip ?? null,
        });
        return saved;
      });
      sendSuccess(res, updated, "Tenant profile updated");
    } catch (err) {
      next(err);
    }
  };

  getMyFeatures = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // HIGH-4 FIX: Derive verified tenant from PG session GUC; NEVER fall back to superAdminPrisma for STUDENT/PARENT
      let tenantId: string | null = req.auth?.tenantId ?? null;
      let config = null;

      if (req.auth!.role === Role.TEACHER) {
        const resTx = await req.runVerifiedTx!(async (tx) => {
          const guc = await tx.$queryRaw<Array<{ tid: string | null }>>`
            SELECT NULLIF(pg_catalog.current_setting('app.verified_tenant_id', TRUE), '') AS tid
          `;
          const tid = guc[0]?.tid ?? null;
          const cfg = tid ? await tx.tenantFeatureConfig.findUnique({ where: { tenantId: tid } }) : null;
          return { tid, cfg };
        });
        tenantId = resTx.tid;
        config = resTx.cfg;
      } else if (req.auth!.role === Role.ADMIN && this.adminPrisma && tenantId) {
        config = await this.adminPrisma.tenantFeatureConfig.findUnique({ where: { tenantId } });
      } else if (req.auth!.role === Role.SUPER_ADMIN && this.superAdminPrisma && tenantId) {
        config = await this.superAdminPrisma.tenantFeatureConfig.findUnique({ where: { tenantId } });
      } else {
        // STUDENT/PARENT: verify tenant via PG session GUC under newtoz_user_role; return safe platform defaults
        // without touching adminPrisma or superAdminPrisma (rls_tenant_feature_cfg_select restricts newtoz_user_role to TEACHER)
        const guc = await req.runVerifiedTx!((tx) =>
          tx.$queryRaw<Array<{ tid: string | null }>>`
            SELECT NULLIF(pg_catalog.current_setting('app.verified_tenant_id', TRUE), '') AS tid
          `
        );
        tenantId = guc[0]?.tid ?? tenantId;
      }

      if (!tenantId) {
        sendSuccess(res, { tenantId: null, enabledFeatures: {} }, "Tenant features retrieved");
        return;
      }

      const enabledFeatures = config
        ? {
            enableBankSlip: config.enableBankSlip,
            enableCardPayment: config.enableCardPayment,
            enableSports: config.enableSports,
            enableLiveClasses: config.enableLiveClasses,
            enableChat: config.enableChat,
          }
        : {
            enableBankSlip: true,
            enableCardPayment: false,
            enableSports: true,
            enableLiveClasses: true,
            enableChat: true,
          };

      const limits = config
        ? { maxStudents: config.maxStudents, maxStorageMb: config.maxStorageMb }
        : { maxStudents: 100, maxStorageMb: 1024 };

      sendSuccess(res, { tenantId, enabledFeatures, limits }, "Tenant features retrieved");
    } catch (err) {
      next(err);
    }
  };

  listArchived = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireSuperAdminDb();
      const pg = buildPagination({
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 20,
      });
      const where = { deletedAt: { not: null } };
      const [archived, total] = await Promise.all([
        db.tenant.findMany({
          where,
          include: {
            _count: {
              select: {
                users: { where: { deletedAt: null } },
                courses: { where: { deletedAt: null } },
              },
            },
          },
          orderBy: { deletedAt: "desc" },
          skip: pg.skip,
          take: pg.take,
        }),
        db.tenant.count({ where }),
      ]);
      sendSuccess(res, archived, "Archived tenants retrieved", 200, buildPaginationMeta(pg.page, pg.limit, total));
    } catch (err) {
      next(err);
    }
  };

  archiveTenant = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireSuperAdminDb();
      const id = String(req.params.id);
      const existing = await db.tenant.findUnique({ where: { id } });
      if (!existing) {
        throw AppError.notFound("Tenant not found", "TENANT_NOT_FOUND");
      }
      if (existing.type === TenantType.PLATFORM_COMMON) {
        throw AppError.badRequest("Platform common tenant cannot be archived", "CANNOT_ARCHIVE_PLATFORM_TENANT");
      }
      if (existing.deletedAt !== null) {
        throw AppError.conflict("Tenant is already archived", "TENANT_ALREADY_ARCHIVED");
      }
      const archivedAt = new Date();
      const updated = await db.tenant.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt: archivedAt },
      });
      if (updated.count === 0) {
        throw AppError.conflict("Tenant is already archived", "TENANT_ALREADY_ARCHIVED");
      }
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `tenant_archive:${id}:${requestId ?? crypto.randomUUID()}`,
        tenantId: id,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "Tenant",
        entityId: id,
        reason: "Tenant archived by Super Admin",
        afterJson: { deletedAt: archivedAt.toISOString() },
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.TENANT_SETTINGS_UPDATED, lifecycleAction: "ARCHIVE" },
        requestId,
        ipAddress: req.ip ?? null,
      });
      sendSuccess(res, { id, archived: true }, "Tenant archived successfully");
    } catch (err) {
      next(err);
    }
  };

  restoreTenant = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireSuperAdminDb();
      const id = String(req.params.id);
      const existing = await db.tenant.findUnique({ where: { id } });
      if (!existing) {
        throw AppError.notFound("Tenant not found", "TENANT_NOT_FOUND");
      }
      if (existing.deletedAt === null) {
        throw AppError.conflict("Tenant is not archived", "TENANT_NOT_ARCHIVED");
      }
      const updated = await db.tenant.updateMany({
        where: { id, deletedAt: { not: null } },
        data: { deletedAt: null },
      });
      if (updated.count === 0) {
        throw AppError.conflict("Tenant is not archived", "TENANT_NOT_ARCHIVED");
      }
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `tenant_restore:${id}:${requestId ?? crypto.randomUUID()}`,
        tenantId: id,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "Tenant",
        entityId: id,
        reason: "Tenant restored by Super Admin",
        afterJson: { deletedAt: null },
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.TENANT_SETTINGS_UPDATED, lifecycleAction: "RESTORE" },
        requestId,
        ipAddress: req.ip ?? null,
      });
      sendSuccess(res, { id, restored: true }, "Tenant restored successfully");
    } catch (err) {
      next(err);
    }
  };
}
