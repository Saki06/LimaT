import { Request, Response, NextFunction } from "express";
import { SubscriptionStatus } from "../../../generated/prisma-client";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { sendSuccess } from "../../common/responses/envelope";
import {
  appendTransactionalAuditLog,
  getTrustedRequestId,
  hasTransactionalAuditFunction,
} from "../../infrastructure/audit/audit-log.service";
import { CommerceService } from "./commerce.service";

export class CommerceController {
  constructor(private readonly service: CommerceService) {}

  listPackages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = req.runVerifiedTx
        ? await req.runVerifiedTx((tx) => this.service.listPackagesAuthenticated(tx, req.query as never))
        : await this.service.listPackagesPublic(req.query as never);
      sendSuccess(res, items, "Packages retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getMyPackages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pg = buildPagination({
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 20,
      });
      const { items, total } = await req.runVerifiedTx!(async (tx) => {
        const teacher = await tx.teacherProfile.findFirst({
          where: { userId: req.auth!.userId, tenantId: req.verifiedTenantId!, deletedAt: null },
          select: { id: true },
        });
        if (!teacher) return { items: [], total: 0 };
        const where = { tenantId: req.verifiedTenantId!, teacherId: teacher.id, deletedAt: null };
        const [rows, count] = await Promise.all([
          tx.package.findMany({
            where,
            include: {
              packageCourses: {
                include: { course: { select: { id: true, title: true, slug: true } } },
              },
              _count: { select: { subscriptions: { where: { status: SubscriptionStatus.ACTIVE } } } },
            },
            orderBy: { createdAt: "desc" },
            skip: pg.skip,
            take: pg.take,
          }),
          tx.package.count({ where }),
        ]);
        return { items: rows, total: count };
      });
      sendSuccess(res, items, "Teacher packages retrieved", 200, buildPaginationMeta(pg.page, pg.limit, total));
    } catch (err) {
      next(err);
    }
  };

  getPackageById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id);
      const pkg = req.runVerifiedTx
        ? await req.runVerifiedTx((tx) => this.service.getPackageByIdAuthenticated(tx, id))
        : await this.service.getPackageByIdPublic(id);
      sendSuccess(res, pkg, "Package retrieved");
    } catch (err) {
      next(err);
    }
  };

  createPackage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await req.runVerifiedTx!((tx) =>
        this.service.createPackage(tx, req.auth!.userId, req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, created, "Package created", 201);
    } catch (err) {
      next(err);
    }
  };

  updatePackage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.updatePackage(tx, String(req.params.id), req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, updated, "Package updated");
    } catch (err) {
      next(err);
    }
  };

  softDeletePackage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await req.runVerifiedTx!((tx) =>
        this.service.softDeletePackage(tx, String(req.params.id), req.verifiedTenantId!)
      );
      sendSuccess(res, deleted, "Package soft-deleted");
    } catch (err) {
      next(err);
    }
  };

  linkCourse = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const linked = await req.runVerifiedTx!((tx) =>
        this.service.linkCourseToPackage(tx, String(req.params.id), req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, linked, "Course linked to package", 201);
    } catch (err) {
      next(err);
    }
  };

  unlinkCourse = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const removed = await req.runVerifiedTx!((tx) =>
        this.service.unlinkCourseFromPackage(tx, String(req.params.id), String(req.params.courseId), req.verifiedTenantId!)
      );
      sendSuccess(res, removed, "Course unlinked from package");
    } catch (err) {
      next(err);
    }
  };

  requestSubscription = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.requestSubscription(tx, { userId: req.auth!.userId, role: req.auth!.role }, req.body)
      );
      sendSuccess(res, result, "Package subscription submitted for review", 201);
    } catch (err) {
      next(err);
    }
  };

  listSubscriptions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listSubscriptions(tx, req.query as never)
      );
      sendSuccess(res, items, "Subscriptions retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getSubscriptionById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sub = await req.runVerifiedTx!((tx) =>
        this.service.getSubscriptionById(tx, String(req.params.id))
      );
      sendSuccess(res, sub, "Subscription retrieved");
    } catch (err) {
      next(err);
    }
  };

  reviewSubscription = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const requestId = getTrustedRequestId(res);
      const ipAddress = req.ip ?? null;
      let persistedInTx = false;

      const result = await req.runVerifiedTx!(async (tx) => {
        const reviewed = await this.service.reviewSubscription(
          tx,
          String(req.params.id),
          { userId: req.auth!.userId, verifiedTenantId: req.verifiedTenantId! },
          req.body
        );
        const evt = (
          reviewed as typeof reviewed & {
            postCommitAuditEvent?: Parameters<CommerceService["dispatchPostCommitAudit"]>[0];
          }
        ).postCommitAuditEvent;
        // Gate B B7.4 (000011): Persist audit atomically inside the verified business transaction when 000011 is applied
        if (evt && (await hasTransactionalAuditFunction(tx))) {
          await appendTransactionalAuditLog(tx, {
            ...evt,
            requestId: requestId ?? evt.requestId ?? null,
            ipAddress: ipAddress ?? evt.ipAddress ?? null,
          });
          persistedInTx = true;
        }
        return reviewed;
      });
      const { postCommitAuditEvent, ...responsePayload } = result as typeof result & {
        postCommitAuditEvent?: Parameters<CommerceService["dispatchPostCommitAudit"]>[0];
      };
      if (postCommitAuditEvent && !persistedInTx) {
        await this.service.dispatchPostCommitAudit(postCommitAuditEvent, {
          requestId,
          ipAddress,
        });
      }
      sendSuccess(
        res,
        responsePayload,
        result.alreadyProcessed ? "Subscription already processed" : "Subscription reviewed"
      );
    } catch (err) {
      next(err);
    }
  };
}
