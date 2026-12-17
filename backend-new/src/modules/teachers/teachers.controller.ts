import crypto from "node:crypto";
import { Request, Response, NextFunction } from "express";
import { AuditAction, Role } from "../../../generated/prisma-client";
import { sendSuccess } from "../../common/responses/envelope";
import {
  AUDIT_SUB_ACTIONS,
  AuditLogWriter,
  getTrustedRequestId,
  NoopAuditLogWriter,
  recordPostCommitAuditSafely,
  recordTransactionalAuditInTx,
} from "../../infrastructure/audit/audit-log.service";
import { TeachersService } from "./teachers.service";

export class TeachersController {
  constructor(
    private readonly service: TeachersService,
    private readonly auditLog: AuditLogWriter = new NoopAuditLogWriter()
  ) {}

  requestOnboardChallenge = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.requestOnboardChallenge(req.body);
      sendSuccess(
        res,
        result,
        "If the email is eligible, a Solo Tutor onboarding verification challenge has been dispatched",
        202
      );
    } catch (err) {
      next(err);
    }
  };

  onboard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.onboardSoloTutor(req.body);
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `teacher_onboard:${result.user.id}`,
        tenantId: result.tenant.id,
        actorUserId: result.user.id,
        actorRole: Role.TEACHER,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "TeacherProfile",
        entityId: result.teacherProfile.id,
        reason: "Solo Tutor onboarded and studio tenant provisioned",
        afterJson: { tenantSlug: result.tenant.slug, publicSlug: result.teacherProfile.publicSlug },
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.TEACHER_ONBOARDED },
        requestId,
        ipAddress: req.ip ?? null,
      });
      sendSuccess(res, result, "Solo Tutor onboarded successfully", 201);
    } catch (err) {
      next(err);
    }
  };

  listPublic = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await this.service.listPublicDirectory(req.query as never);
      sendSuccess(res, items, "Verified teachers retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getPublicById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const teacher = await this.service.getPublicTeacher(String(req.params.id));
      sendSuccess(res, teacher, "Teacher profile retrieved");
    } catch (err) {
      next(err);
    }
  };

  getPublicBySlug = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const teacher = await this.service.getPublicTeacherBySlug(String(req.params.slug));
      sendSuccess(res, teacher, "Teacher public studio retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const profile = await req.runVerifiedTx!((tx) =>
        this.service.getMyTeacherProfile(tx, req.auth!.userId, req.verifiedTenantId!)
      );
      sendSuccess(res, profile, "Teacher profile retrieved");
    } catch (err) {
      next(err);
    }
  };

  updateMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const requestId = getTrustedRequestId(res);
      const updated = await req.runVerifiedTx!(async (tx) => {
        const saved = await this.service.updateMyTeacherProfile(
          tx,
          req.auth!.userId,
          req.verifiedTenantId!,
          req.body
        );
        await recordTransactionalAuditInTx(tx, this.auditLog, {
          idempotencyKey: `teacher_profile_update:${req.auth!.userId}:${requestId ?? crypto.randomUUID()}`,
          tenantId: req.verifiedTenantId!,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: AuditAction.CONFIG_UPDATE,
          entityType: "TeacherProfile",
          entityId: saved.id,
          reason: "Teacher profile and studio metadata updated",
          metadataJson: { subAction: AUDIT_SUB_ACTIONS.TEACHER_PROFILE_UPDATED, updatedFields: Object.keys(req.body ?? {}) },
          requestId,
          ipAddress: req.ip ?? null,
        });
        return saved;
      });
      sendSuccess(res, updated, "Teacher profile updated");
    } catch (err) {
      next(err);
    }
  };

  getMyDashboard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) =>
        this.service.getMyTeacherDashboard(tx, req.auth!.userId, req.verifiedTenantId!)
      );
      sendSuccess(res, data, "Teacher dashboard retrieved");
    } catch (err) {
      next(err);
    }
  };
}
