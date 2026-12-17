import { Request, Response, NextFunction } from "express";
import { LiveClassStatus } from "../../../generated/prisma-client";
import { sendSuccess } from "../../common/responses/envelope";
import { ClassesService } from "./classes.service";

export class ClassesController {
  constructor(private readonly service: ClassesService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listClasses(tx, req.query as never)
      );
      sendSuccess(res, items, "Live classes retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const session = await req.runVerifiedTx!((tx) =>
        this.service.getClassById(tx, String(req.params.id))
      );
      sendSuccess(res, session, "Live class retrieved");
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await req.runVerifiedTx!((tx) =>
        this.service.createClass(tx, req.auth!.userId, req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, created, "Live class scheduled", 201);
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.updateClass(tx, String(req.params.id), req.verifiedTenantId!, req.body, req.auth!.userId)
      );
      sendSuccess(res, updated, "Live class updated");
    } catch (err) {
      next(err);
    }
  };

  updateStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { status: nextStatus } = req.body as { status: LiveClassStatus };
      const id = String(req.params.id);
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.updateClass(tx, id, req.verifiedTenantId!, { status: nextStatus }, req.auth!.userId)
      );
      sendSuccess(res, updated, `Live class status updated to ${updated.status}`);
    } catch (err) {
      next(err);
    }
  };

  softDelete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await req.runVerifiedTx!((tx) =>
        this.service.softDeleteClass(tx, String(req.params.id), req.verifiedTenantId!, req.auth!.userId)
      );
      sendSuccess(res, deleted, "Live class cancelled and soft-deleted");
    } catch (err) {
      next(err);
    }
  };

  join = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const attendance = await req.runVerifiedTx!((tx) =>
        this.service.joinClass(tx, String(req.params.id), req.auth!.userId)
      );
      sendSuccess(res, attendance, "Joined live class", 201);
    } catch (err) {
      next(err);
    }
  };

  leave = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const attendance = await req.runVerifiedTx!((tx) =>
        this.service.leaveClass(tx, String(req.params.id), req.auth!.userId)
      );
      sendSuccess(res, attendance, "Left live class");
    } catch (err) {
      next(err);
    }
  };

  listAttendance = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rows = await req.runVerifiedTx!((tx) =>
        this.service.listAttendance(tx, String(req.params.id), req.auth!.userId, req.verifiedTenantId!)
      );
      sendSuccess(res, rows, "Live class attendance roster retrieved");
    } catch (err) {
      next(err);
    }
  };
}
