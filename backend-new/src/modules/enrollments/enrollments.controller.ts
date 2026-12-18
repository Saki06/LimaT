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
import { EnrollmentsService } from "./enrollments.service";

export class EnrollmentsController {
  constructor(
    private readonly service: EnrollmentsService,
    private readonly auditLog: AuditLogWriter = new NoopAuditLogWriter()
  ) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listEnrollments(tx, req.query as never)
      );
      sendSuccess(res, items, "Enrollments retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const enrollment = await req.runVerifiedTx!((tx) =>
        this.service.getEnrollmentById(tx, String(req.params.id))
      );
      sendSuccess(res, enrollment, "Enrollment retrieved");
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const requestId = getTrustedRequestId(res);
      const enrollment = await req.runVerifiedTx!(async (tx) => {
        const created = await this.service.enrollStudent(tx, req.verifiedTenantId!, req.body);
        await recordTransactionalAuditInTx(tx, this.auditLog, {
          idempotencyKey: `enrollment_create:${created.id}:${requestId ?? crypto.randomUUID()}`,
          tenantId: req.verifiedTenantId!,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: AuditAction.CONFIG_UPDATE,
          entityType: "Enrollment",
          entityId: created.id,
          reason: "Student enrolled in course",
          afterJson: { studentId: created.studentId, courseId: created.courseId, status: created.status },
          metadataJson: { subAction: AUDIT_SUB_ACTIONS.ENROLLMENT_CREATED },
          requestId,
          ipAddress: req.ip ?? null,
        });
        return created;
      });
      sendSuccess(res, enrollment, "Enrollment saved", 201);
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const requestId = getTrustedRequestId(res);
      const updated = await req.runVerifiedTx!(async (tx) => {
        const saved = await this.service.updateEnrollment(tx, String(req.params.id), req.verifiedTenantId!, req.body);
        await recordTransactionalAuditInTx(tx, this.auditLog, {
          idempotencyKey: `enrollment_update:${saved.id}:${requestId ?? crypto.randomUUID()}`,
          tenantId: req.verifiedTenantId!,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: AuditAction.CONFIG_UPDATE,
          entityType: "Enrollment",
          entityId: saved.id,
          reason: "Enrollment status or expiry updated",
          afterJson: { status: saved.status },
          metadataJson: { subAction: AUDIT_SUB_ACTIONS.ENROLLMENT_UPDATED },
          requestId,
          ipAddress: req.ip ?? null,
        });
        return saved;
      });
      sendSuccess(res, updated, "Enrollment updated");
    } catch (err) {
      next(err);
    }
  };

  checkEntitlement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.checkCourseEntitlement(tx, String(req.params.courseId))
      );
      sendSuccess(res, result, "Course entitlement evaluated");
    } catch (err) {
      next(err);
    }
  };
}
