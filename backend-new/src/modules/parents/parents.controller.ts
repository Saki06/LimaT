import { Request, Response, NextFunction } from "express";
import { sendSuccess } from "../../common/responses/envelope";
import { ParentsService } from "./parents.service";

export class ParentsController {
  constructor(private readonly service: ParentsService) {}

  getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const profile = await req.runVerifiedTx!((tx) => this.service.getMyProfile(tx, req.auth!.userId));
      sendSuccess(res, profile, "Parent profile retrieved");
    } catch (err) {
      next(err);
    }
  };

  updateMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.updateMyProfile(tx, req.auth!.userId, req.body)
      );
      sendSuccess(res, updated, "Parent profile updated");
    } catch (err) {
      next(err);
    }
  };

  getChildren = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.service.getMyChildren(tx, req.auth!.userId));
      sendSuccess(res, data, "Linked children retrieved");
    } catch (err) {
      next(err);
    }
  };

  createLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const link = await req.runVerifiedTx!((tx) =>
        this.service.requestChildLink(tx, req.auth!.userId, req.body)
      );
      sendSuccess(res, link, "Guardian link request created", 201);
    } catch (err) {
      next(err);
    }
  };

  revokeLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const link = await req.runVerifiedTx!((tx) =>
        this.service.revokeChildLink(tx, req.auth!.userId, String(req.params.linkId))
      );
      sendSuccess(res, link, "Guardian link revoked");
    } catch (err) {
      next(err);
    }
  };

  getDashboard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const childId = typeof req.query.childId === "string" ? req.query.childId : undefined;
      const data = await req.runVerifiedTx!((tx) => this.service.getDashboard(tx, req.auth!.userId, childId));
      sendSuccess(res, data, "Parent dashboard retrieved");
    } catch (err) {
      next(err);
    }
  };

  getSportsAchievements = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.service.getSportsAchievements(tx, req.auth!.userId));
      sendSuccess(res, data, "Children sports achievements retrieved");
    } catch (err) {
      next(err);
    }
  };
}
