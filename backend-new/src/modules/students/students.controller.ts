import { PrismaClient } from "../../../generated/prisma-client";
import { Request, Response, NextFunction } from "express";
import { sendSuccess } from "../../common/responses/envelope";
import { StudentsViewsService } from "./students-views.service";
import { StudentsService } from "./students.service";

export class StudentsController {
  private readonly viewsService: StudentsViewsService;

  constructor(private readonly service: StudentsService, adminPrisma?: PrismaClient) {
    this.viewsService = new StudentsViewsService(adminPrisma);
  }

  getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const profile = await req.runVerifiedTx!((tx) => this.service.getMyProfile(tx, req.auth!.userId));
      sendSuccess(res, profile, "Student profile retrieved");
    } catch (err) {
      next(err);
    }
  };

  updateMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.updateMyProfile(tx, req.auth!.userId, req.body)
      );
      sendSuccess(res, updated, "Student profile updated");
    } catch (err) {
      next(err);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listStudents(tx, req.query as never)
      );
      sendSuccess(res, items, "Students retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const student = await req.runVerifiedTx!((tx) =>
        this.service.getStudentById(tx, String(req.params.id))
      );
      sendSuccess(res, student, "Student retrieved");
    } catch (err) {
      next(err);
    }
  };

  listGuardianRequests = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const links = await req.runVerifiedTx!((tx) =>
        this.service.listMyGuardianRequests(tx, req.auth!.userId)
      );
      sendSuccess(res, links, "Guardian link requests retrieved");
    } catch (err) {
      next(err);
    }
  };

  respondGuardianRequest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.respondToGuardianRequest(tx, req.auth!.userId, String(req.params.linkId), req.body)
      );
      sendSuccess(res, updated, "Guardian link request updated");
    } catch (err) {
      next(err);
    }
  };

  getDashboard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.viewsService.getDashboard(tx, req.auth!.userId));
      sendSuccess(res, data, "Student dashboard retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMyCourses = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.viewsService.getMyCourses(tx, req.auth!.userId));
      sendSuccess(res, data, "Student courses retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMyPackages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.viewsService.getMyPackages(tx, req.auth!.userId));
      sendSuccess(res, data, "Student packages retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMyPurchases = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.viewsService.getMyPurchases(tx, req.auth!.userId));
      sendSuccess(res, data, "Student purchases retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMyAssignments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.viewsService.getMyAssignments(tx, req.auth!.userId));
      sendSuccess(res, data, "Student assignments retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMyResults = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.viewsService.getMyResults(tx, req.auth!.userId));
      sendSuccess(res, data, "Student results retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMyLiveClasses = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.viewsService.getMyLiveClasses(tx, req.auth!.userId));
      sendSuccess(res, data, "Student live classes retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMyTimetable = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.viewsService.getMyTimetable(tx, req.auth!.userId));
      sendSuccess(res, data, "Student timetable retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMyResources = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const resourceType = typeof req.query.resourceType === "string" ? req.query.resourceType : undefined;
      const search = typeof req.query.search === "string" ? req.query.search : undefined;
      const data = await req.runVerifiedTx!((tx) =>
        this.viewsService.getMyResources(tx, req.auth!.userId, { resourceType, search })
      );
      sendSuccess(res, data, "Student library resources retrieved");
    } catch (err) {
      next(err);
    }
  };

  getCompletedLessons = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await req.runVerifiedTx!((tx) => this.viewsService.getCompletedLessons(tx, req.auth!.userId));
      sendSuccess(res, data, "Completed lessons retrieved");
    } catch (err) {
      next(err);
    }
  };
}
