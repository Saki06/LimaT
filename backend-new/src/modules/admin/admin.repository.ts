import { PrismaClient, Role, SubscriptionStatus, TenantStatus } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import {
  CreateTenantSubscriptionInput,
  UpdateSuperAdminProfileInput,
  UpdateTenantFeatureConfigInput,
} from "./admin.schemas";

type DbClient = PrismaClient | PrismaTransactionClient;

export class AdminRepository {
  async getPlatformOverview(db: DbClient) {
    const [
      totalUsers,
      totalStudents,
      totalTeachers,
      verifiedTeachers,
      activeTenants,
      pendingPackageSubs,
      pendingTenantSubs,
      totalCourses,
      totalQuizzes,
      activeSportsEvents,
    ] = await Promise.all([
      db.user.count({ where: { deletedAt: null } }),
      db.studentProfile.count({ where: { deletedAt: null } }),
      db.teacherProfile.count({ where: { deletedAt: null } }),
      db.teacherProfile.count({ where: { deletedAt: null, isVerified: true } }),
      db.tenant.count({ where: { deletedAt: null, status: TenantStatus.ACTIVE } }),
      db.packageSubscription.count({ where: { status: SubscriptionStatus.PENDING } }),
      db.tenantSubscription.count({ where: { status: SubscriptionStatus.PENDING } }),
      db.course.count({ where: { deletedAt: null } }),
      db.quiz.count({ where: { deletedAt: null } }),
      db.sportsEvent.count({ where: { deletedAt: null } }),
    ]);

    return {
      totalUsers,
      totalStudents,
      totalTeachers,
      verifiedTeachers,
      activeTenants,
      pendingPackageSubscriptions: pendingPackageSubs,
      pendingTenantSubscriptions: pendingTenantSubs,
      totalCourses,
      totalQuizzes,
      activeSportsEvents,
    };
  }

  async listUsers(
    db: DbClient,
    params: { skip: number; take: number; role?: Role; isActive?: boolean; search?: string }
  ) {
    const where = {
      deletedAt: null,
      ...(params.role ? { role: params.role } : {}),
      ...(params.isActive !== undefined ? { isActive: params.isActive } : {}),
      ...(params.search
        ? {
            OR: [
              { email: { contains: params.search, mode: "insensitive" as const } },
              { firstName: { contains: params.search, mode: "insensitive" as const } },
              { lastName: { contains: params.search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      db.user.findMany({
        where,
        select: {
          id: true,
          tenantId: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          isActive: true,
          emailVerified: true,
          lastLoginAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      db.user.count({ where }),
    ]);
    return { items, total };
  }

  async findUserById(db: DbClient, id: string) {
    return db.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        tenantId: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        isActive: true,
        emailVerified: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async updateUserActiveStatus(db: DbClient, id: string, isActive: boolean) {
    // BUG-ADMIN-E2E-002: newtoz_admin_role has column-level UPDATE grants on (is_active, deleted_at, ...)
    // and intentionally NOT on token_version. Updating isActive preserves least-privilege DB boundaries.
    return db.user.update({
      where: { id },
      data: { isActive },
      select: { id: true, email: true, role: true, isActive: true, updatedAt: true },
    });
  }

  async softDeleteUser(db: DbClient, id: string) {
    // BUG-ADMIN-E2E-002: Respect newtoz_admin_role column-level UPDATE grants (omit token_version).
    return db.user.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
      select: { id: true, deletedAt: true },
    });
  }

  async listTeachers(db: DbClient, params: { skip: number; take: number }) {
    const where = { deletedAt: null };
    const [items, total] = await Promise.all([
      db.teacherProfile.findMany({
        where,
        select: {
          id: true,
          tenantId: true,
          userId: true,
          publicSlug: true,
          specialization: true,
          district: true,
          isVerified: true,
          rating: true,
          createdAt: true,
          user: { select: { firstName: true, lastName: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      db.teacherProfile.count({ where }),
    ]);
    return { items, total };
  }

  async verifyTeacher(db: DbClient, teacherProfileId: string, isVerified: boolean) {
    return db.teacherProfile.update({
      where: { id: teacherProfileId },
      data: { isVerified },
      select: { id: true, tenantId: true, userId: true, publicSlug: true, isVerified: true, updatedAt: true },
    });
  }

  async listTenants(db: DbClient, params: { skip: number; take: number; status?: TenantStatus; search?: string }) {
    const where = {
      deletedAt: null,
      ...(params.status ? { status: params.status } : {}),
      ...(params.search
        ? {
            OR: [
              { name: { contains: params.search, mode: "insensitive" as const } },
              { slug: { contains: params.search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      db.tenant.findMany({
        where,
        select: {
          id: true,
          type: true,
          slug: true,
          name: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          featureConfig: true,
        },
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      db.tenant.count({ where }),
    ]);
    return { items, total };
  }

  async findTenantById(db: DbClient, id: string) {
    return db.tenant.findFirst({
      where: { id, deletedAt: null },
      include: { featureConfig: true },
    });
  }

  async updateTenantStatus(db: DbClient, id: string, status: TenantStatus) {
    return db.tenant.update({
      where: { id },
      data: { status },
      select: { id: true, slug: true, name: true, status: true, updatedAt: true },
    });
  }

  async upsertTenantFeatureConfig(
    db: DbClient,
    tenantId: string,
    updatedByUserId: string,
    input: UpdateTenantFeatureConfigInput
  ) {
    return db.tenantFeatureConfig.upsert({
      where: { tenantId },
      create: {
        tenantId,
        updatedByUserId,
        ...(input.enableBankSlip !== undefined ? { enableBankSlip: input.enableBankSlip } : {}),
        ...(input.enableCardPayment !== undefined ? { enableCardPayment: input.enableCardPayment } : {}),
        ...(input.enableSports !== undefined ? { enableSports: input.enableSports } : {}),
        ...(input.enableLiveClasses !== undefined ? { enableLiveClasses: input.enableLiveClasses } : {}),
        ...(input.enableChat !== undefined ? { enableChat: input.enableChat } : {}),
        ...(input.maxStudents !== undefined ? { maxStudents: input.maxStudents } : {}),
        ...(input.maxStorageMb !== undefined ? { maxStorageMb: input.maxStorageMb } : {}),
      },
      update: {
        updatedByUserId,
        ...(input.enableBankSlip !== undefined ? { enableBankSlip: input.enableBankSlip } : {}),
        ...(input.enableCardPayment !== undefined ? { enableCardPayment: input.enableCardPayment } : {}),
        ...(input.enableSports !== undefined ? { enableSports: input.enableSports } : {}),
        ...(input.enableLiveClasses !== undefined ? { enableLiveClasses: input.enableLiveClasses } : {}),
        ...(input.enableChat !== undefined ? { enableChat: input.enableChat } : {}),
        ...(input.maxStudents !== undefined ? { maxStudents: input.maxStudents } : {}),
        ...(input.maxStorageMb !== undefined ? { maxStorageMb: input.maxStorageMb } : {}),
      },
    });
  }

  async getSuperAdminProfile(db: DbClient, userId: string) {
    return db.superAdminProfile.findFirst({
      where: { userId, deletedAt: null },
      select: {
        id: true,
        userId: true,
        title: true,
        avatarFileAssetId: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
          },
        },
      },
    });
  }

  async findOwnedAvatarFileAsset(db: DbClient, fileAssetId: string, userId: string) {
    return db.fileAsset.findFirst({
      where: {
        id: fileAssetId,
        uploaderId: userId,
        category: "PROFILE_AVATAR",
        status: "AVAILABLE",
        deletedAt: null,
      },
      select: { id: true },
    });
  }

  async attachSubscriptionSlip(
    db: DbClient,
    subscriptionId: string,
    tenantId: string,
    slipFileAssetId: string
  ) {
    const sub = await db.tenantSubscription.findFirst({
      where: { id: subscriptionId, tenantId, status: "PENDING" },
      select: { id: true },
    });
    if (!sub) return null;
    const asset = await db.fileAsset.findFirst({
      where: {
        id: slipFileAssetId,
        tenantId,
        category: "SAAS_PAYMENT_EVIDENCE",
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!asset) return null;
    return db.tenantSubscription.update({
      where: { id: subscriptionId },
      data: { slipFileAssetId },
      select: {
        id: true,
        tenantId: true,
        planCode: true,
        billingCycle: true,
        status: true,
        amountLkr: true,
        slipFileAssetId: true,
        bankRefNo: true,
        startDate: true,
        endDate: true,
        createdAt: true,
      },
    });
  }

  async getPlatformBankDetails(db: DbClient) {
    const rootTenant = await db.tenant.findFirst({
      where: { deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, brandingJson: true },
    });
    const branding = (rootTenant?.brandingJson as Record<string, unknown> | null) ?? null;
    const bank = (branding?.platformBankDetails as Record<string, unknown> | undefined) ?? null;
    return {
      bankName: typeof bank?.bankName === "string" ? bank.bankName : "",
      accountName: typeof bank?.accountName === "string" ? bank.accountName : "",
      accountNumber: typeof bank?.accountNumber === "string" ? bank.accountNumber : "",
      branch: typeof bank?.branch === "string" ? bank.branch : "",
      branchCode: typeof bank?.branchCode === "string" ? bank.branchCode : "",
    };
  }

  async updatePlatformBankDetails(
    db: DbClient,
    input: {
      bankName: string;
      accountName: string;
      accountNumber: string;
      branch: string;
      branchCode?: string;
    }
  ) {
    const rootTenant = await db.tenant.findFirst({
      where: { deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, brandingJson: true },
    });
    if (!rootTenant) return null;
    const currentBranding =
      rootTenant.brandingJson && typeof rootTenant.brandingJson === "object" && !Array.isArray(rootTenant.brandingJson)
        ? (rootTenant.brandingJson as Record<string, unknown>)
        : {};
    const nextBank = {
      bankName: input.bankName,
      accountName: input.accountName,
      accountNumber: input.accountNumber,
      branch: input.branch,
      branchCode: input.branchCode ?? "",
    };
    await db.tenant.update({
      where: { id: rootTenant.id },
      data: {
        brandingJson: {
          ...currentBranding,
          platformBankDetails: nextBank,
        },
      },
    });
    return nextBank;
  }

  async upsertSuperAdminProfile(db: DbClient, userId: string, input: UpdateSuperAdminProfileInput) {
    if (input.firstName !== undefined || input.lastName !== undefined) {
      await db.user.update({
        where: { id: userId },
        data: {
          ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
          ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
        },
      });
    }
    return db.superAdminProfile.upsert({
      where: { userId },
      create: {
        userId,
        title: input.title ?? null,
        avatarFileAssetId: input.avatarFileAssetId ?? null,
      },
      update: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.avatarFileAssetId !== undefined ? { avatarFileAssetId: input.avatarFileAssetId } : {}),
      },
      select: {
        id: true,
        userId: true,
        title: true,
        avatarFileAssetId: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
          },
        },
      },
    });
  }

  async listAuditLogs(
    db: DbClient,
    params: { skip: number; take: number; tenantId?: string; entityType?: string }
  ) {
    const where = {
      ...(params.tenantId ? { tenantId: params.tenantId } : {}),
      ...(params.entityType ? { entityType: params.entityType } : {}),
    };
    const [items, total] = await Promise.all([
      db.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      db.auditLog.count({ where }),
    ]);
    return { items, total };
  }

  // ---- Tenant SaaS Subscriptions (PAR-SUB-01) ----

  async createTenantSubscription(
    tx: PrismaTransactionClient,
    tenantId: string,
    input: CreateTenantSubscriptionInput,
    startDate: Date,
    endDate: Date
  ) {
    return tx.tenantSubscription.create({
      data: {
        tenantId,
        planCode: input.planCode,
        billingCycle: input.billingCycle,
        status: SubscriptionStatus.PENDING,
        amountLkr: input.amountLkr,
        paymentMethod: input.paymentMethod,
        bankRefNo: input.bankRefNo ?? null,
        bankName: input.bankName ?? null,
        bankBranch: input.bankBranch ?? null,
        depositedAt: input.depositedAt ? new Date(input.depositedAt) : null,
        slipFileAssetId: input.slipFileAssetId ?? null,
        startDate,
        endDate,
      },
    });
  }

  async listTenantSubscriptions(
    db: DbClient,
    params: { skip: number; take: number; status?: SubscriptionStatus; tenantId?: string }
  ) {
    const where = {
      ...(params.status ? { status: params.status } : {}),
      ...(params.tenantId ? { tenantId: params.tenantId } : {}),
    };
    const [items, total] = await Promise.all([
      db.tenantSubscription.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      db.tenantSubscription.count({ where }),
    ]);
    return { items, total };
  }

  async findTenantSubscriptionById(db: DbClient, id: string) {
    return db.tenantSubscription.findUnique({ where: { id } });
  }

  async reviewTenantSubscription(
    db: DbClient,
    id: string,
    status: SubscriptionStatus,
    reviewedByUserId: string,
    reviewNotes?: string
  ) {
    return db.tenantSubscription.update({
      where: { id },
      data: {
        status,
        reviewedByUserId,
        reviewedAt: new Date(),
        reviewNotes: reviewNotes ?? null,
      },
    });
  }
}
