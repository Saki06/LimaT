import { AuditAction, BillingCycle, PrismaClient, Role, SubscriptionStatus } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { AuditLogWriter, NoopAuditLogWriter, recordPostCommitAuditSafely } from "../../infrastructure/audit/audit-log.service";
import { AdminRepository } from "./admin.repository";
import {
  AttachSubscriptionSlipInput,
  CreateTenantSubscriptionInput,
  ListAdminUsersQuery,
  ListAuditLogsQuery,
  ListTenantsQuery,
  ListTenantSubscriptionsQuery,
  ReviewTenantSubscriptionInput,
  UpdatePlatformBankDetailsInput,
  UpdateSuperAdminProfileInput,
  UpdateTenantFeatureConfigInput,
  UpdateTenantStatusInput,
  UpdateUserStatusInput,
  VerifyTeacherInput,
} from "./admin.schemas";

export const SAAS_PLANS = [
  {
    planCode: "SOLO_STARTER",
    name: "Solo Starter",
    monthlyLkr: 2500,
    annualLkr: 25000,
    maxStudents: 100,
    maxStorageMb: 2048,
    features: ["Courses", "Quizzes", "Assignments", "Bank Slip Billing"],
  },
  {
    planCode: "SOLO_PRO",
    name: "Solo Pro",
    monthlyLkr: 5500,
    annualLkr: 55000,
    maxStudents: 500,
    maxStorageMb: 10240,
    features: ["Courses", "Live Classes", "Resource Library", "Chat", "Notifications"],
  },
  {
    planCode: "SOLO_STUDIO",
    name: "Solo Studio",
    monthlyLkr: 12000,
    annualLkr: 120000,
    maxStudents: 2500,
    maxStorageMb: 51200,
    features: ["Unlimited Courses", "Priority Support", "Custom Branding", "All Features"],
  },
] as const;

export class AdminService {
  constructor(
    private readonly repo: AdminRepository,
    private readonly auditLog: AuditLogWriter = new NoopAuditLogWriter()
  ) {}

  getSaasPlans() {
    return SAAS_PLANS;
  }

  async getOverview(db: PrismaClient) {
    return this.repo.getPlatformOverview(db);
  }

  async listUsers(db: PrismaClient, query: ListAdminUsersQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listUsers(db, {
      skip: pg.skip,
      take: pg.take,
      role: query.role,
      isActive: query.isActive,
      search: query.search,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getUserById(db: PrismaClient, id: string) {
    const user = await this.repo.findUserById(db, id);
    if (!user) {
      throw AppError.notFound("User not found", "USER_NOT_FOUND");
    }
    return user;
  }

  async updateUserStatus(
    db: PrismaClient,
    actor: { userId: string; role: Role },
    targetUserId: string,
    input: UpdateUserStatusInput,
    requestId?: string | null,
    ipAddress?: string | null
  ) {
    const existing = await this.repo.findUserById(db, targetUserId);
    if (!existing) {
      throw AppError.notFound("User not found", "USER_NOT_FOUND");
    }
    if (existing.role === Role.SUPER_ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw AppError.forbidden("Only SUPER_ADMIN may modify a SUPER_ADMIN account", "FORBIDDEN");
    }
    const updated = await this.repo.updateUserActiveStatus(db, targetUserId, input.isActive);
    await recordPostCommitAuditSafely(this.auditLog, {
      idempotencyKey: `admin_user_status:${targetUserId}:${requestId ?? Date.now()}`,
      tenantId: existing.tenantId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: input.isActive ? AuditAction.CONFIG_UPDATE : AuditAction.USER_DEACTIVATE,
      entityType: "User",
      entityId: targetUserId,
      reason: input.reason ?? (input.isActive ? "User reactivated by admin" : "User deactivated by admin"),
      beforeJson: { isActive: existing.isActive },
      afterJson: { isActive: updated.isActive },
      requestId: requestId ?? null,
      ipAddress: ipAddress ?? null,
    });
    return updated;
  }

  async softDeleteUser(
    db: PrismaClient,
    actor: { userId: string; role: Role },
    targetUserId: string,
    requestId?: string | null,
    ipAddress?: string | null
  ) {
    const existing = await this.repo.findUserById(db, targetUserId);
    if (!existing) {
      throw AppError.notFound("User not found", "USER_NOT_FOUND");
    }
    if (existing.role === Role.SUPER_ADMIN) {
      throw AppError.forbidden("Cannot soft-delete a SUPER_ADMIN account", "FORBIDDEN");
    }
    const deleted = await this.repo.softDeleteUser(db, targetUserId);
    await recordPostCommitAuditSafely(this.auditLog, {
      idempotencyKey: `admin_user_delete:${targetUserId}:${requestId ?? Date.now()}`,
      tenantId: existing.tenantId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: AuditAction.USER_DEACTIVATE,
      entityType: "User",
      entityId: targetUserId,
      reason: "User soft-deleted by admin",
      requestId: requestId ?? null,
      ipAddress: ipAddress ?? null,
    });
    return deleted;
  }

  async listTeachers(db: PrismaClient, query: { page?: number; limit?: number }) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listTeachers(db, { skip: pg.skip, take: pg.take });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async verifyTeacher(
    db: PrismaClient,
    actor: { userId: string; role: Role },
    teacherProfileId: string,
    input: VerifyTeacherInput,
    requestId?: string | null,
    ipAddress?: string | null
  ) {
    const updated = await this.repo.verifyTeacher(db, teacherProfileId, input.isVerified);
    await recordPostCommitAuditSafely(this.auditLog, {
      idempotencyKey: `admin_verify_teacher:${teacherProfileId}:${requestId ?? Date.now()}`,
      tenantId: updated.tenantId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: AuditAction.CONFIG_UPDATE,
      entityType: "TeacherProfile",
      entityId: teacherProfileId,
      reason: input.reason ?? (input.isVerified ? "Teacher verified for marketplace" : "Teacher verification revoked"),
      afterJson: { isVerified: updated.isVerified },
      requestId: requestId ?? null,
      ipAddress: ipAddress ?? null,
    });
    return updated;
  }

  // ---- Super Admin Tenant & Feature Config ----

  async listTenants(db: PrismaClient, query: ListTenantsQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listTenants(db, {
      skip: pg.skip,
      take: pg.take,
      status: query.status,
      search: query.search,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getTenantById(db: PrismaClient, id: string) {
    const tenant = await this.repo.findTenantById(db, id);
    if (!tenant) {
      throw AppError.notFound("Tenant not found", "TENANT_NOT_FOUND");
    }
    return tenant;
  }

  async updateTenantStatus(
    db: PrismaClient,
    actor: { userId: string; role: Role },
    tenantId: string,
    input: UpdateTenantStatusInput,
    requestId?: string | null,
    ipAddress?: string | null
  ) {
    const existing = await this.repo.findTenantById(db, tenantId);
    if (!existing) {
      throw AppError.notFound("Tenant not found", "TENANT_NOT_FOUND");
    }
    const updated = await this.repo.updateTenantStatus(db, tenantId, input.status);
    await recordPostCommitAuditSafely(this.auditLog, {
      idempotencyKey: `sadmin_tenant_status:${tenantId}:${requestId ?? Date.now()}`,
      tenantId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: input.status === "SUSPENDED" ? AuditAction.TENANT_SUSPEND : AuditAction.CONFIG_UPDATE,
      entityType: "Tenant",
      entityId: tenantId,
      reason: input.reason ?? `Tenant status updated to ${input.status}`,
      beforeJson: { status: existing.status },
      afterJson: { status: updated.status },
      requestId: requestId ?? null,
      ipAddress: ipAddress ?? null,
    });
    return updated;
  }

  async updateTenantFeatureConfig(
    db: PrismaClient,
    actor: { userId: string; role: Role },
    tenantId: string,
    input: UpdateTenantFeatureConfigInput,
    requestId?: string | null,
    ipAddress?: string | null
  ) {
    const existing = await this.repo.findTenantById(db, tenantId);
    if (!existing) {
      throw AppError.notFound("Tenant not found", "TENANT_NOT_FOUND");
    }
    const updated = await this.repo.upsertTenantFeatureConfig(db, tenantId, actor.userId, input);
    await recordPostCommitAuditSafely(this.auditLog, {
      idempotencyKey: `sadmin_tenant_features:${tenantId}:${requestId ?? Date.now()}`,
      tenantId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: AuditAction.CONFIG_UPDATE,
      entityType: "TenantFeatureConfig",
      entityId: updated.id,
      reason: "Tenant feature flags updated by Super Admin",
      afterJson: input as Record<string, unknown>,
      requestId: requestId ?? null,
      ipAddress: ipAddress ?? null,
    });
    return updated;
  }

  async getSuperAdminProfile(db: PrismaClient, userId: string) {
    return this.repo.getSuperAdminProfile(db, userId);
  }

  async updateSuperAdminProfile(db: PrismaClient, userId: string, input: UpdateSuperAdminProfileInput) {
    if (input.avatarFileAssetId) {
      const ownedAvatar = await this.repo.findOwnedAvatarFileAsset(db, input.avatarFileAssetId, userId);
      if (!ownedAvatar) {
        throw AppError.forbidden(
          "Avatar file asset not found, not available, or not owned by this Super Admin",
          "AVATAR_FILE_UNAUTHORIZED"
        );
      }
    }
    return this.repo.upsertSuperAdminProfile(db, userId, input);
  }

  async listAuditLogs(db: PrismaClient, query: ListAuditLogsQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listAuditLogs(db, {
      skip: pg.skip,
      take: pg.take,
      tenantId: query.tenantId,
      entityType: query.entityType,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  // ---- Tenant SaaS Subscriptions (PAR-SUB-01) ----

  async submitTenantSubscription(
    tx: PrismaTransactionClient,
    tenantId: string,
    input: CreateTenantSubscriptionInput
  ) {
    const startDate = new Date();
    const durationDays =
      input.billingCycle === BillingCycle.YEARLY
        ? 365
        : input.billingCycle === BillingCycle.QUARTERLY
          ? 90
          : 30;
    const endDate = new Date(startDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
    return this.repo.createTenantSubscription(tx, tenantId, input, startDate, endDate);
  }

  async listMyTenantSubscriptions(
    tx: PrismaTransactionClient,
    tenantId: string,
    query: ListTenantSubscriptionsQuery
  ) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listTenantSubscriptions(tx, {
      skip: pg.skip,
      take: pg.take,
      status: query.status,
      tenantId,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async attachSubscriptionSlip(
    tx: PrismaTransactionClient,
    subscriptionId: string,
    tenantId: string,
    input: AttachSubscriptionSlipInput
  ) {
    const updated = await this.repo.attachSubscriptionSlip(
      tx,
      subscriptionId,
      tenantId,
      input.slipFileAssetId
    );
    if (!updated) {
      throw AppError.notFound(
        "Pending tenant subscription or uploaded payment slip was not found in your workspace",
        "SAAS_SLIP_ATTACH_FAILED"
      );
    }
    return updated;
  }

  async getPlatformBankDetails(db: PrismaClient) {
    return this.repo.getPlatformBankDetails(db);
  }

  async updatePlatformBankDetails(
    db: PrismaClient,
    actor: { userId: string; role: Role },
    input: UpdatePlatformBankDetailsInput,
    requestId: string | null,
    ipAddress: string | null
  ) {
    const updated = await this.repo.updatePlatformBankDetails(db, input);
    if (!updated) {
      throw AppError.notFound("Platform root tenant not found", "TENANT_NOT_FOUND");
    }
    await recordPostCommitAuditSafely(this.auditLog, {
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: AuditAction.CONFIG_UPDATE,
      entityType: "PLATFORM_BILLING_CONFIG",
      entityId: "platform-bank-details",
      afterJson: {
        bankName: updated.bankName,
        accountName: updated.accountName,
        branch: updated.branch,
      },
      requestId,
      ipAddress,
    });
    return updated;
  }

  async listAllTenantSubscriptions(db: PrismaClient, query: ListTenantSubscriptionsQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listTenantSubscriptions(db, {
      skip: pg.skip,
      take: pg.take,
      status: query.status,
      tenantId: query.tenantId,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async reviewTenantSubscription(
    db: PrismaClient,
    actor: { userId: string; role: Role },
    subscriptionId: string,
    input: ReviewTenantSubscriptionInput,
    requestId?: string | null,
    ipAddress?: string | null
  ) {
    const existing = await this.repo.findTenantSubscriptionById(db, subscriptionId);
    if (!existing) {
      throw AppError.notFound("Tenant subscription not found", "TENANT_SUBSCRIPTION_NOT_FOUND");
    }
    if (existing.status !== SubscriptionStatus.PENDING) {
      throw AppError.conflict("Tenant subscription has already been reviewed", "ALREADY_REVIEWED");
    }
    const nextStatus = input.decision === "APPROVE" ? SubscriptionStatus.ACTIVE : SubscriptionStatus.REJECTED;
    const updated = await this.repo.reviewTenantSubscription(
      db,
      subscriptionId,
      nextStatus,
      actor.userId,
      input.reviewNotes
    );
    await recordPostCommitAuditSafely(this.auditLog, {
      idempotencyKey: `sadmin_review_tenant_sub:${subscriptionId}:${requestId ?? Date.now()}`,
      tenantId: existing.tenantId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: input.decision === "APPROVE" ? AuditAction.PAYMENT_APPROVE : AuditAction.PAYMENT_REJECT,
      entityType: "TenantSubscription",
      entityId: subscriptionId,
      reason: input.reviewNotes ?? `Tenant SaaS subscription ${nextStatus}`,
      beforeJson: { status: existing.status },
      afterJson: { status: updated.status },
      requestId: requestId ?? null,
      ipAddress: ipAddress ?? null,
    });
    return updated;
  }
}
