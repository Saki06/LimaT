import { Request, Response, NextFunction } from "express";
import { EnrollmentStatus } from "../../../generated/prisma-client";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { sendSuccess } from "../../common/responses/envelope";
import { CoursesService } from "./courses.service";

export class CoursesController {
  constructor(private readonly service: CoursesService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listCourses(tx, req.query as never)
      );
      sendSuccess(res, items, "Courses retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getMyCourses = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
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
          tx.course.findMany({
            where,
            include: { _count: { select: { enrollments: { where: { status: EnrollmentStatus.ACTIVE } } } } },
            orderBy: { createdAt: "desc" },
            skip: pg.skip,
            take: pg.take,
          }),
          tx.course.count({ where }),
        ]);
        return { items: rows, total: count };
      });
      sendSuccess(res, items, "Teacher courses retrieved", 200, buildPaginationMeta(pg.page, pg.limit, total));
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const course = await req.runVerifiedTx!((tx) =>
        this.service.getCourseById(tx, String(req.params.id))
      );
      sendSuccess(res, course, "Course retrieved");
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await req.runVerifiedTx!((tx) =>
        this.service.createCourse(tx, req.auth!.userId, req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, created, "Course created", 201);
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.updateCourse(tx, String(req.params.id), req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, updated, "Course updated");
    } catch (err) {
      next(err);
    }
  };

  softDelete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await req.runVerifiedTx!((tx) =>
        this.service.softDeleteCourse(tx, String(req.params.id), req.verifiedTenantId!)
      );
      sendSuccess(res, deleted, "Course soft-deleted");
    } catch (err) {
      next(err);
    }
  };

  createModule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const mod = await req.runVerifiedTx!((tx) =>
        this.service.addModule(tx, String(req.params.id), req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, mod, "Course module created", 201);
    } catch (err) {
      next(err);
    }
  };

  updateModule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const mod = await req.runVerifiedTx!((tx) =>
        this.service.updateModule(
          tx,
          String(req.params.id),
          String(req.params.moduleId),
          req.verifiedTenantId!,
          req.body
        )
      );
      sendSuccess(res, mod, "Course module updated");
    } catch (err) {
      next(err);
    }
  };

  softDeleteModule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await req.runVerifiedTx!((tx) =>
        this.service.softDeleteModule(
          tx,
          String(req.params.id),
          String(req.params.moduleId),
          req.verifiedTenantId!
        )
      );
      sendSuccess(res, deleted, "Course module soft-deleted");
    } catch (err) {
      next(err);
    }
  };

  createLesson = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const lesson = await req.runVerifiedTx!((tx) =>
        this.service.addLesson(tx, String(req.params.id), String(req.params.moduleId), req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, lesson, "Lesson created", 201);
    } catch (err) {
      next(err);
    }
  };

  updateLesson = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const lesson = await req.runVerifiedTx!((tx) =>
        this.service.updateLesson(
          tx,
          String(req.params.id),
          String(req.params.moduleId),
          String(req.params.lessonId),
          req.verifiedTenantId!,
          req.body
        )
      );
      sendSuccess(res, lesson, "Lesson updated");
    } catch (err) {
      next(err);
    }
  };

  softDeleteLesson = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await req.runVerifiedTx!((tx) =>
        this.service.softDeleteLesson(
          tx,
          String(req.params.id),
          String(req.params.moduleId),
          String(req.params.lessonId),
          req.verifiedTenantId!
        )
      );
      sendSuccess(res, deleted, "Lesson soft-deleted");
    } catch (err) {
      next(err);
    }
  };

  getLessonDetail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const lessonId = String(req.params.lessonId);
      const lesson = req.runVerifiedTx
        ? await req.runVerifiedTx((tx) => this.service.getLessonDetailAuthenticated(tx, lessonId))
        : await this.service.getLessonDetailPublic(lessonId);
      sendSuccess(res, lesson, "Lesson retrieved");
    } catch (err) {
      next(err);
    }
  };

  completeLesson = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.markLessonCompleted(tx, req.auth!.userId, String(req.params.lessonId))
      );
      sendSuccess(
        res,
        result,
        result.alreadyCompleted ? "Lesson already marked as completed" : "Lesson marked as completed",
        result.alreadyCompleted ? 200 : 201
      );
    } catch (err) {
      next(err);
    }
  };

  getCourseProgress = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const progress = await req.runVerifiedTx!((tx) =>
        this.service.getCourseProgress(
          tx,
          {
            userId: req.auth!.userId,
            role: req.auth!.role,
            verifiedTenantId: req.auth!.tenantId,
          },
          String(req.params.id),
          req.query as never
        )
      );
      sendSuccess(res, progress, "Course progress retrieved");
    } catch (err) {
      next(err);
    }
  };
}
