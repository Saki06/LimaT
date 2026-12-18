import { Request, Response, NextFunction } from "express";
import { PrismaClient } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/responses/envelope";
import { ReferralsService } from "./referrals.service";

export class ReferralsController {
  constructor(
    private readonly service: ReferralsService,
    private readonly adminPrisma?: PrismaClient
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

  getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const summary = await req.runVerifiedTx!((tx) =>
        this.service.getMyReferralSummary(tx, req.auth!.userId)
      );
      sendSuccess(res, summary, "Referral summary retrieved");
    } catch (err) {
      next(err);
    }
  };

  getSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : undefined;
      const settings = await this.service.getAdminSettings(this.requireAdminDb(), tenantId);
      sendSuccess(res, settings, "Referral settings retrieved");
    } catch (err) {
      next(err);
    }
  };

  upsertSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const settings = await this.service.upsertAdminSettings(this.requireAdminDb(), req.body);
      sendSuccess(res, settings, "Referral settings saved");
    } catch (err) {
      next(err);
    }
  };

  getAnalytics = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const search = typeof req.query.search === "string" ? req.query.search : undefined;
      const status = typeof req.query.status === "string" ? req.query.status : undefined;
      const analytics = await this.service.getAnalytics(this.requireAdminDb(), { search, status });
      sendSuccess(res, analytics, "Referral analytics retrieved");
    } catch (err) {
      next(err);
    }
  };

  listOffers = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const offers = await this.service.listOffers(this.requireAdminDb());
      sendSuccess(res, offers, "Referral offers retrieved");
    } catch (err) {
      next(err);
    }
  };

  createOffer = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const offer = await this.service.createOffer(this.requireAdminDb(), req.body);
      sendSuccess(res, offer, "Referral offer created", 201);
    } catch (err) {
      next(err);
    }
  };

  updateOffer = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const offer = await this.service.updateOffer(this.requireAdminDb(), String(req.params.id), req.body);
      sendSuccess(res, offer, "Referral offer updated");
    } catch (err) {
      next(err);
    }
  };

  assignOffer = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const assignment = await this.service.assignOffer(this.requireAdminDb(), req.body);
      sendSuccess(res, assignment, "Referral offer assigned", 201);
    } catch (err) {
      next(err);
    }
  };

  redeemAssignment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const redeemed = await this.service.redeemAssignment(this.requireAdminDb(), String(req.params.id));
      sendSuccess(res, redeemed, "Referral offer redeemed");
    } catch (err) {
      next(err);
    }
  };
}
