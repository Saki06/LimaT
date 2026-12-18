import crypto from "node:crypto";
import { Request, Response, NextFunction } from "express";
import { AuditAction, PrismaClient } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/responses/envelope";
import {
  AUDIT_SUB_ACTIONS,
  AuditLogWriter,
  getTrustedRequestId,
  NoopAuditLogWriter,
  recordPostCommitAuditSafely,
} from "../../infrastructure/audit/audit-log.service";
import { AuthService } from "./auth.service";

export class AuthController {
  constructor(
    private readonly service: AuthService,
    private readonly auditLog: AuditLogWriter = new NoopAuditLogWriter(),
    private readonly adminPrisma?: PrismaClient
  ) {}

  private async verifyStudentIdExists(studentIdNo: string): Promise<void> {
    if (!this.adminPrisma) return;
    const clean = studentIdNo.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);
    const student = await this.adminPrisma.studentProfile.findFirst({
      where: {
        deletedAt: null,
        OR: [
          { studentIdNo: { equals: clean, mode: "insensitive" } },
          ...(isUuid ? [{ id: clean }] : []),
        ],
      },
      select: { id: true },
    });
    if (!student) {
      throw AppError.badRequest(
        "No registered student found with this Student ID. Please check the exact Student ID from your child's Student Portal profile.",
        "INVALID_STUDENT_ID"
      );
    }
  }

  requestRegisterChallenge = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { studentIdNo, ...challengePayload } = req.body as {
        email: string;
        role: "STUDENT" | "PARENT";
        studentIdNo?: string;
      };
      if (challengePayload.role === "PARENT" && studentIdNo) {
        await this.verifyStudentIdExists(studentIdNo);
      }
      const result = await this.service.requestRegistrationChallenge(challengePayload);
      sendSuccess(
        res,
        result,
        "If the email is eligible, a registration verification challenge has been dispatched",
        202
      );
    } catch (err) {
      next(err);
    }
  };

  register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { studentIdNo, referralCode, ...registerPayload } = req.body as {
        studentIdNo?: string;
        referralCode?: string;
        role?: "STUDENT" | "PARENT";
      } & Parameters<AuthService["register"]>[0];
      if (registerPayload.role === "PARENT" && studentIdNo) {
        await this.verifyStudentIdExists(studentIdNo);
      }
      const result = await this.service.register(registerPayload);

      // Persist StudentReferral record when a new student registers via a valid referral link/code
      if (referralCode && result.studentProfileId && this.adminPrisma) {
        try {
          const cleanCode = referralCode.trim();
          const referrer = await this.adminPrisma.studentProfile.findFirst({
            where: {
              referralCode: { equals: cleanCode, mode: "insensitive" },
              deletedAt: null,
            },
            select: { id: true, tenantId: true },
          });
          if (referrer && referrer.id !== result.studentProfileId) {
            await this.adminPrisma.studentReferral.upsert({
              where: { referredStudentId: result.studentProfileId },
              create: {
                tenantId: result.user.tenantId ?? referrer.tenantId,
                referrerStudentId: referrer.id,
                referredStudentId: result.studentProfileId,
                status: result.verificationRequired ? "PENDING" : "VERIFIED",
                verifiedAt: result.verificationRequired ? null : new Date(),
              },
              update: {},
            });
          }
        } catch {
          // Non-fatal: never fail student registration because of referral tracking
        }
      }
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `auth_register:${result.user.id}`,
        tenantId: result.user.tenantId,
        actorUserId: result.user.id,
        actorRole: result.user.role,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "User",
        entityId: result.user.id,
        reason: "User account registration completed",
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.AUTH_REGISTER_COMPLETED },
        requestId,
        ipAddress: req.ip ?? null,
      });
      // Never return raw verification token in HTTP responses (delivered via EmailDeliveryAdapter only)
      sendSuccess(
        res,
        {
          user: result.user,
          studentProfileId: result.studentProfileId,
          parentProfileId: result.parentProfileId,
          verificationRequired: result.verificationRequired,
          emailDelivered: result.emailDelivery.delivered,
        },
        "Account registered; email verification required",
        201
      );
    } catch (err) {
      next(err);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.login(req.body, {
        userAgent: req.header("user-agent"),
        ipAddress: req.ip,
      });
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `auth_login:${result.user.id}:${requestId ?? crypto.randomUUID()}`,
        tenantId: result.user.tenantId,
        actorUserId: result.user.id,
        actorRole: result.user.role,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "User",
        entityId: result.user.id,
        reason: "User login succeeded",
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.AUTH_LOGIN_SUCCEEDED },
        requestId,
        ipAddress: req.ip ?? null,
      });
      sendSuccess(res, result, "Login successful");
    } catch (err) {
      if (err instanceof AppError && (err.code === "INVALID_CREDENTIALS" || err.code === "ACCOUNT_INACTIVE_OR_UNVERIFIED")) {
        const requestId = getTrustedRequestId(res);
        await recordPostCommitAuditSafely(this.auditLog, {
          idempotencyKey: `auth_login_fail:${requestId ?? crypto.randomUUID()}`,
          tenantId: null,
          actorUserId: null,
          actorRole: null,
          action: AuditAction.CONFIG_UPDATE,
          entityType: "AuthSession",
          entityId: null,
          reason: `Login rejected (${err.code})`,
          metadataJson: { subAction: AUDIT_SUB_ACTIONS.AUTH_LOGIN_FAILED, errorCode: err.code },
          requestId,
          ipAddress: req.ip ?? null,
        });
      }
      next(err);
    }
  };

  googleAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.googleAuth(req.body, {
        userAgent: req.header("user-agent"),
        ipAddress: req.ip,
      });
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `auth_google_login:${result.user.id}:${requestId ?? crypto.randomUUID()}`,
        tenantId: result.user.tenantId,
        actorUserId: result.user.id,
        actorRole: result.user.role,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "User",
        entityId: result.user.id,
        reason: "User Google OAuth login succeeded",
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.AUTH_LOGIN_SUCCEEDED, provider: "GOOGLE" },
        requestId,
        ipAddress: req.ip ?? null,
      });
      sendSuccess(res, result, "Google login successful");
    } catch (err) {
      next(err);
    }
  };

  refresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.refresh(req.body, {
        userAgent: req.header("user-agent"),
        ipAddress: req.ip,
      });
      sendSuccess(res, result, "Token refreshed");
    } catch (err) {
      if (err instanceof AppError && err.code === "REFRESH_TOKEN_REPLAY") {
        const requestId = getTrustedRequestId(res);
        await recordPostCommitAuditSafely(this.auditLog, {
          idempotencyKey: `auth_refresh_replay:${requestId ?? crypto.randomUUID()}`,
          tenantId: null,
          actorUserId: null,
          actorRole: null,
          action: AuditAction.CONFIG_UPDATE,
          entityType: "RefreshToken",
          entityId: null,
          reason: "Refresh token replay detected and token family revoked",
          metadataJson: { subAction: AUDIT_SUB_ACTIONS.AUTH_REFRESH_REPLAY_DETECTED },
          requestId,
          ipAddress: req.ip ?? null,
        });
      }
      next(err);
    }
  };

  logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.logout(req.auth!.rawToken, req.auth!.userId, req.body);
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `auth_logout:${req.auth!.userId}:${requestId ?? crypto.randomUUID()}`,
        // WCR-L04: Fall back to req.auth.tenantId since logout route uses authMiddleware (not verifiedActorMiddleware)
        tenantId: req.verifiedTenantId ?? req.auth?.tenantId ?? null,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "AuthSession",
        entityId: req.auth!.userId,
        reason: "User logged out",
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.AUTH_LOGOUT },
        requestId,
        ipAddress: req.ip ?? null,
      });
      sendSuccess(res, { loggedOut: true }, "Logged out successfully");
    } catch (err) {
      next(err);
    }
  };

  verifyEmail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.verifyEmail(req.body);
      const requestId = getTrustedRequestId(res);
      // WCR-L04: Attribute email verification to the verified user
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `auth_verify_email:${result.user.id}:${requestId ?? crypto.randomUUID()}`,
        tenantId: "tenantId" in result.user ? result.user.tenantId ?? null : null,
        actorUserId: result.user.id,
        actorRole: "role" in result.user ? result.user.role : null,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "User",
        entityId: result.user.id,
        reason: "Email verification completed",
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.AUTH_EMAIL_VERIFIED },
        requestId,
        ipAddress: req.ip ?? null,
      });
      sendSuccess(res, result, "Email verified successfully");
    } catch (err) {
      next(err);
    }
  };

  resendVerification = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.resendVerification(req.body);
      sendSuccess(res, result, "If an unverified account exists for this email, a verification link has been sent");
    } catch (err) {
      next(err);
    }
  };

  forgotPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.forgotPassword(req.body);
      sendSuccess(res, result, "If an account exists for this email, a password reset link has been sent");
    } catch (err) {
      next(err);
    }
  };

  resetPassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.resetPassword(req.body);
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `auth_pw_reset:${requestId ?? crypto.randomUUID()}`,
        tenantId: null,
        actorUserId: null,
        actorRole: null,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "User",
        entityId: null,
        reason: "Password reset completed and active sessions revoked",
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.AUTH_PASSWORD_RESET },
        requestId,
        ipAddress: req.ip ?? null,
      });
      sendSuccess(res, result, "Password has been reset successfully");
    } catch (err) {
      next(err);
    }
  };

  changePassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.changePassword(req.auth!.userId, req.body);
      const requestId = getTrustedRequestId(res);
      await recordPostCommitAuditSafely(this.auditLog, {
        idempotencyKey: `auth_pw_change:${req.auth!.userId}:${requestId ?? crypto.randomUUID()}`,
        tenantId: req.verifiedTenantId ?? req.auth?.tenantId ?? null,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: AuditAction.CONFIG_UPDATE,
        entityType: "User",
        entityId: req.auth!.userId,
        reason: "User changed password and revoked active sessions",
        metadataJson: { subAction: AUDIT_SUB_ACTIONS.AUTH_PASSWORD_RESET, flow: "change_password" },
        requestId,
        ipAddress: req.ip ?? null,
      });
      sendSuccess(res, result, "Password changed successfully");
    } catch (err) {
      next(err);
    }
  };
}
