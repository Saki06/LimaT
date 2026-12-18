import crypto from "node:crypto";
import { Request, Response, NextFunction } from "express";
import { AuditAction, PrismaClient, Role } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/responses/envelope";
import { PrismaTransactionClient } from "../../database/prisma";
import {
  AUDIT_SUB_ACTIONS,
  AuditLogWriter,
  getTrustedRequestId,
  NoopAuditLogWriter,
  recordPostCommitAuditSafely,
} from "../../infrastructure/audit/audit-log.service";
import { FilesService } from "./files.service";

export class FilesController {
  constructor(
    private readonly service: FilesService,
    private readonly auditLog: AuditLogWriter = new NoopAuditLogWriter(),
    private readonly adminPrisma?: PrismaClient,
    private readonly superAdminPrisma?: PrismaClient
  ) {}

  private resolvePrivilegedDb(role: Role): PrismaClient {
    if (role === Role.SUPER_ADMIN) {
      if (!this.superAdminPrisma) {
        throw new AppError(
          503,
          "Dedicated super-admin database role is not configured on this API instance",
          "SUPERADMIN_ROLE_NOT_CONFIGURED"
        );
      }
      return this.superAdminPrisma;
    }
    if (!this.adminPrisma) {
      throw new AppError(
        503,
        "Dedicated admin database role is not configured on this API instance",
        "ADMIN_ROLE_NOT_CONFIGURED"
      );
    }
    return this.adminPrisma;
  }

  private async resolveActorAndRunner(req: Request): Promise<{
    runTx: <T>(fn: (tx: PrismaTransactionClient) => Promise<T>) => Promise<T>;
    verifiedTenantId: string;
  }> {
    const role = req.auth!.role;
    if (role === Role.ADMIN || role === Role.SUPER_ADMIN) {
      const db = this.resolvePrivilegedDb(role);
      let tenantId = req.auth!.tenantId ?? null;
      if (!tenantId) {
        const commonTenant = await db.tenant.findFirst({
          where: { type: "PLATFORM_COMMON", deletedAt: null },
          select: { id: true },
        });
        tenantId = commonTenant?.id ?? null;
      }
      if (!tenantId) {
        throw AppError.badRequest("Platform tenant context could not be resolved", "TENANT_CONTEXT_MISSING");
      }
      return {
        runTx: <T>(fn: (tx: PrismaTransactionClient) => Promise<T>) =>
          db.$transaction((tx) => fn(tx as unknown as PrismaTransactionClient)),
        verifiedTenantId: tenantId,
      };
    }
    return {
      runTx: req.runVerifiedTx!,
      verifiedTenantId: req.verifiedTenantId!,
    };
  }

  presignUpload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { runTx, verifiedTenantId } = await this.resolveActorAndRunner(req);
      const result = await runTx((tx) =>
        this.service.requestPresignedUpload(
          tx,
          {
            userId: req.auth!.userId,
            role: req.auth!.role,
            verifiedTenantId,
          },
          req.body
        )
      );
      sendSuccess(res, result, "Presigned upload URL generated", 201);
    } catch (err) {
      next(err);
    }
  };

  confirmUpload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { runTx, verifiedTenantId } = await this.resolveActorAndRunner(req);
      // C.1: Orchestrate short Tx1 -> S3 headObject OUTSIDE tx -> conditional short Tx2
      const result = await this.service.confirmUploadWithRunner(
        runTx,
        {
          userId: req.auth!.userId,
          role: req.auth!.role,
          verifiedTenantId,
        },
        String(req.params.fileId)
      );
      if (!result.alreadyConfirmed) {
        const requestId = getTrustedRequestId(res);
        await recordPostCommitAuditSafely(this.auditLog, {
          idempotencyKey: `file_confirm:${result.fileAsset.id}`,
          tenantId: result.fileAsset.tenantId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: AuditAction.CONFIG_UPDATE,
          entityType: "FileAsset",
          entityId: result.fileAsset.id,
          reason: "File upload confirmed AVAILABLE",
          afterJson: { category: result.fileAsset.category, status: result.fileAsset.status },
          metadataJson: { subAction: AUDIT_SUB_ACTIONS.FILE_UPLOAD_CONFIRMED },
          requestId,
          ipAddress: req.ip ?? null,
        });
      }
      sendSuccess(res, result, result.alreadyConfirmed ? "File upload already confirmed" : "File upload confirmed");
    } catch (err) {
      next(err);
    }
  };

  presignDownload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { runTx, verifiedTenantId } = await this.resolveActorAndRunner(req);
      const result = await runTx((tx) =>
        this.service.requestPresignedDownload(
          tx,
          {
            userId: req.auth!.userId,
            role: req.auth!.role,
            verifiedTenantId,
          },
          String(req.params.fileId)
        )
      );
      const { tenantId: assetTenantId, ...publicDownload } = result;
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `file_download:${String(req.params.fileId)}:${requestId ?? crypto.randomUUID()}`,
        tenantId: assetTenantId ?? verifiedTenantId ?? null,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "FileAsset",
        entityId: String(req.params.fileId),
        reason: "Presigned download URL generated",
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.FILE_DOWNLOAD_ACCESSED },
        requestId,
        ipAddress: req.ip ?? null,
      });
      sendSuccess(res, publicDownload, "Presigned download URL generated");
    } catch (err) {
      next(err);
    }
  };
}
