import { Request, Response, NextFunction } from "express";
import { BillingCycle, Prisma, PrismaClient, Role, SubscriptionStatus, TenantStatus, TenantType } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/responses/envelope";
import { getTrustedRequestId } from "../../infrastructure/audit/audit-log.service";
import { AdminService } from "./admin.service";

export class AdminController {
  constructor(
    private readonly service: AdminService,
    private readonly adminPrisma?: PrismaClient,
    private readonly superAdminPrisma?: PrismaClient
  ) {}

  private requireAdminDb(): PrismaClient {
    if (!this.adminPrisma) {
      throw new AppError(
        503,
        "Dedicated admin database role is not configured on this API instance",
        "ADMIN_ROLE_NOT_CONFIGURED"
      );
    }
    return this.adminPrisma;
  }

  private requireSuperAdminDb(): PrismaClient {
    if (!this.superAdminPrisma) {
      throw new AppError(
        503,
        "Dedicated super-admin database role is not configured on this API instance",
        "SUPERADMIN_ROLE_NOT_CONFIGURED"
      );
    }
    return this.superAdminPrisma;
  }

  getOverview = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const overview = await this.service.getOverview(this.requireAdminDb());
      sendSuccess(res, overview, "Platform overview retrieved");
    } catch (err) {
      next(err);
    }
  };

  listUsers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await this.service.listUsers(this.requireAdminDb(), req.query as never);
      sendSuccess(res, items, "Users retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getUserById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await this.service.getUserById(this.requireAdminDb(), String(req.params.id));
      sendSuccess(res, user, "User retrieved");
    } catch (err) {
      next(err);
    }
  };

  updateUserStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await this.service.updateUserStatus(
        this.requireAdminDb(),
        { userId: req.auth!.userId, role: req.auth!.role },
        String(req.params.id),
        req.body,
        getTrustedRequestId(res),
        req.ip ?? null
      );
      sendSuccess(res, updated, "User status updated");
    } catch (err) {
      next(err);
    }
  };

  softDeleteUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await this.service.softDeleteUser(
        this.requireAdminDb(),
        { userId: req.auth!.userId, role: req.auth!.role },
        String(req.params.id),
        getTrustedRequestId(res),
        req.ip ?? null
      );
      sendSuccess(res, deleted, "User soft-deleted");
    } catch (err) {
      next(err);
    }
  };

  listTeachers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await this.service.listTeachers(this.requireAdminDb(), req.query as never);
      sendSuccess(res, items, "Teachers retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  verifyTeacher = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await this.service.verifyTeacher(
        this.requireAdminDb(),
        { userId: req.auth!.userId, role: req.auth!.role },
        String(req.params.id),
        req.body,
        getTrustedRequestId(res),
        req.ip ?? null
      );
      sendSuccess(res, updated, "Teacher verification status updated");
    } catch (err) {
      next(err);
    }
  };

  listAuditLogs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await this.service.listAuditLogs(this.requireAdminDb(), req.query as never);
      sendSuccess(res, items, "Audit logs retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  // ---- Super Admin ----

  listTenants = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await this.service.listTenants(this.requireSuperAdminDb(), req.query as never);
      sendSuccess(res, items, "Tenants retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getTenantById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenant = await this.service.getTenantById(this.requireSuperAdminDb(), String(req.params.id));
      sendSuccess(res, tenant, "Tenant retrieved");
    } catch (err) {
      next(err);
    }
  };

  updateTenantStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await this.service.updateTenantStatus(
        this.requireSuperAdminDb(),
        { userId: req.auth!.userId, role: req.auth!.role },
        String(req.params.id),
        req.body,
        getTrustedRequestId(res),
        req.ip ?? null
      );
      sendSuccess(res, updated, "Tenant status updated");
    } catch (err) {
      next(err);
    }
  };

  updateTenantFeatureConfig = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await this.service.updateTenantFeatureConfig(
        this.requireSuperAdminDb(),
        { userId: req.auth!.userId, role: req.auth!.role },
        String(req.params.id),
        req.body,
        getTrustedRequestId(res),
        req.ip ?? null
      );
      sendSuccess(res, updated, "Tenant feature config updated");
    } catch (err) {
      next(err);
    }
  };

  getSuperAdminProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const profile = await this.service.getSuperAdminProfile(this.requireSuperAdminDb(), req.auth!.userId);
      sendSuccess(res, profile, "Super Admin profile retrieved");
    } catch (err) {
      next(err);
    }
  };

  updateSuperAdminProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const profile = await this.service.updateSuperAdminProfile(
        this.requireSuperAdminDb(),
        req.auth!.userId,
        req.body
      );
      sendSuccess(res, profile, "Super Admin profile updated");
    } catch (err) {
      next(err);
    }
  };

  // ---- SaaS Subscriptions ----

  getSaasPlans = (_req: Request, res: Response): void => {
    sendSuccess(res, this.service.getSaasPlans(), "SaaS plans retrieved");
  };

  submitTenantSubscription = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await req.runVerifiedTx!((tx) =>
        this.service.submitTenantSubscription(tx, req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, created, "SaaS subscription submitted for review", 201);
    } catch (err) {
      next(err);
    }
  };

  listMyTenantSubscriptions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listMyTenantSubscriptions(tx, req.verifiedTenantId!, req.query as never)
      );
      sendSuccess(res, items, "Tenant subscriptions retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  attachSubscriptionSlip = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.attachSubscriptionSlip(tx, String(req.params.id), req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, updated, "Payment slip attached to subscription");
    } catch (err) {
      next(err);
    }
  };

  getPlatformBankDetails = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const bankDetails = await this.service.getPlatformBankDetails(this.requireSuperAdminDb());
      sendSuccess(res, bankDetails, "Platform bank details retrieved");
    } catch (err) {
      next(err);
    }
  };

  updatePlatformBankDetails = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await this.service.updatePlatformBankDetails(
        this.requireSuperAdminDb(),
        { userId: req.auth!.userId, role: req.auth!.role },
        req.body,
        getTrustedRequestId(res),
        req.ip ?? null
      );
      sendSuccess(res, updated, "Platform bank details updated");
    } catch (err) {
      next(err);
    }
  };

  listAllTenantSubscriptions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await this.service.listAllTenantSubscriptions(
        this.requireSuperAdminDb(),
        req.query as never
      );
      sendSuccess(res, items, "All tenant subscriptions retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  reviewTenantSubscription = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reviewed = await this.service.reviewTenantSubscription(
        this.requireSuperAdminDb(),
        { userId: req.auth!.userId, role: req.auth!.role },
        String(req.params.id),
        req.body,
        getTrustedRequestId(res),
        req.ip ?? null
      );
      sendSuccess(res, reviewed, "Tenant subscription reviewed");
    } catch (err) {
      next(err);
    }
  };

  // ---- Step A: Super Admin Platform Statistics (newtoz_superadmin_role) ----

  getTenantStatistics = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireSuperAdminDb();
      const grouped = await db.tenant.groupBy({
        by: ["status"],
        where: { deletedAt: null, type: { not: TenantType.PLATFORM_COMMON } },
        _count: { _all: true },
      });
      const counts = new Map<TenantStatus, number>(grouped.map((g) => [g.status, g._count._all]));
      const activeTenants = counts.get(TenantStatus.ACTIVE) ?? 0;
      const suspendedTenants = counts.get(TenantStatus.SUSPENDED) ?? 0;
      const inactiveTenants = counts.get(TenantStatus.INACTIVE) ?? 0;
      const trialTenants = counts.get(TenantStatus.TRIAL) ?? 0;
      const totalTenants = activeTenants + suspendedTenants + inactiveTenants + trialTenants;
      sendSuccess(
        res,
        { totalTenants, activeTenants, suspendedTenants, inactiveTenants, trialTenants },
        "Tenant statistics retrieved"
      );
    } catch (err) {
      next(err);
    }
  };

  getMrrStatistics = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireSuperAdminDb();
      const now = new Date();
      const subs = await db.tenantSubscription.findMany({
        where: {
          status: SubscriptionStatus.ACTIVE,
          startDate: { lte: now },
          endDate: { gt: now },
          billingCycle: { in: [BillingCycle.MONTHLY, BillingCycle.QUARTERLY, BillingCycle.YEARLY] },
          tenant: { deletedAt: null, status: TenantStatus.ACTIVE, type: { not: TenantType.PLATFORM_COMMON } },
        },
        select: { id: true, tenantId: true, billingCycle: true, amountLkr: true, startDate: true },
        orderBy: { startDate: "desc" },
      });

      // Deduplicate by latest active subscription per tenant using Prisma.Decimal arithmetic
      const seenTenants = new Set<string>();
      let monthlyMrr = new Prisma.Decimal(0);
      let activeSubscriptions = 0;

      for (const s of subs) {
        if (seenTenants.has(s.tenantId)) {
          continue;
        }
        seenTenants.add(s.tenantId);
        activeSubscriptions += 1;
        const amount = new Prisma.Decimal(s.amountLkr);
        if (s.billingCycle === BillingCycle.MONTHLY) {
          monthlyMrr = monthlyMrr.plus(amount);
        } else if (s.billingCycle === BillingCycle.QUARTERLY) {
          monthlyMrr = monthlyMrr.plus(amount.dividedBy(3));
        } else if (s.billingCycle === BillingCycle.YEARLY) {
          monthlyMrr = monthlyMrr.plus(amount.dividedBy(12));
        }
      }

      sendSuccess(
        res,
        {
          monthlyMrr: Number(monthlyMrr.toDecimalPlaces(2).toFixed(2)),
          currency: "LKR",
          activeSubscriptions,
          calculatedAt: now.toISOString(),
        },
        "Monthly SaaS MRR statistics retrieved"
      );
    } catch (err) {
      next(err);
    }
  };

  getStudentStatistics = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireSuperAdminDb();
      const totalStudents = await db.user.count({
        where: {
          role: Role.STUDENT,
          isActive: true,
          deletedAt: null,
          tenantId: { not: null },
          tenant: { deletedAt: null },
        },
      });
      sendSuccess(res, { totalStudents }, "Student statistics retrieved");
    } catch (err) {
      next(err);
    }
  };
}
