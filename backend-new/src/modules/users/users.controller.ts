import crypto from "node:crypto";
import { Request, Response, NextFunction } from "express";
import { AuditAction } from "../../../generated/prisma-client";
import { sendSuccess } from "../../common/responses/envelope";
import {
  AUDIT_SUB_ACTIONS,
  AuditLogWriter,
  getTrustedRequestId,
  NoopAuditLogWriter,
  recordTransactionalAuditInTx,
} from "../../infrastructure/audit/audit-log.service";
import { UsersService } from "./users.service";

export class UsersController {
  constructor(
    private readonly service: UsersService,
    private readonly auditLog: AuditLogWriter = new NoopAuditLogWriter()
  ) {}

  getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await req.runVerifiedTx!((tx) => this.service.getMyProfile(tx, req.auth!.userId));
      sendSuccess(res, user, "User profile retrieved");
    } catch (err) {
      next(err);
    }
  };

  updateMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const requestId = getTrustedRequestId(res);
      const updated = await req.runVerifiedTx!(async (tx) => {
        const saved = await this.service.updateMyProfile(tx, req.auth!.userId, req.body);
        await recordTransactionalAuditInTx(tx, this.auditLog, {
          idempotencyKey: `user_profile_update:${req.auth!.userId}:${requestId ?? crypto.randomUUID()}`,
          tenantId: req.verifiedTenantId ?? null,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: AuditAction.CONFIG_UPDATE,
          entityType: "User",
          entityId: req.auth!.userId,
          reason: "User profile updated",
          metadataJson: { subAction: AUDIT_SUB_ACTIONS.USER_PROFILE_UPDATED, updatedFields: Object.keys(req.body ?? {}) },
          requestId,
          ipAddress: req.ip ?? null,
        });
        return saved;
      });
      sendSuccess(res, updated, "User profile updated");
    } catch (err) {
      next(err);
    }
  };
}
