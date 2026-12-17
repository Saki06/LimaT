import crypto from "node:crypto";
import { Request, Response, NextFunction } from "express";
import { AuditAction } from "../../../generated/prisma-client";
import { sendSuccess } from "../../common/responses/envelope";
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
    private readonly auditLog: AuditLogWriter = new NoopAuditLogWriter()
  ) {}

  presignUpload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.requestPresignedUpload(
          tx,
          {
            userId: req.auth!.userId,
            role: req.auth!.role,
            verifiedTenantId: req.verifiedTenantId!,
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
      // C.1: Orchestrate short Tx1 -> S3 headObject OUTSIDE tx -> conditional short Tx2
      const result = await this.service.confirmUploadWithRunner(
        req.runVerifiedTx!,
        {
          userId: req.auth!.userId,
          role: req.auth!.role,
          verifiedTenantId: req.verifiedTenantId!,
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
      const result = await req.runVerifiedTx!((tx) =>
        this.service.requestPresignedDownload(
          tx,
          {
            userId: req.auth!.userId,
            role: req.auth!.role,
            verifiedTenantId: req.verifiedTenantId!,
          },
          String(req.params.fileId)
        )
      );
      const { tenantId: assetTenantId, ...publicDownload } = result;
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `file_download:${String(req.params.fileId)}:${requestId ?? crypto.randomUUID()}`,
        tenantId: assetTenantId ?? req.verifiedTenantId ?? null,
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
