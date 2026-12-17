import { Request, Response, NextFunction } from "express";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/responses/envelope";
import { QuizzesService } from "./quizzes.service";

export class QuizzesController {
  constructor(private readonly service: QuizzesService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listQuizzes(tx, { role: req.auth!.role }, req.query as never)
      );
      sendSuccess(res, items, "Quizzes retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const quiz = await req.runVerifiedTx!((tx) =>
        this.service.getQuizById(
          tx,
          { userId: req.auth!.userId, role: req.auth!.role, verifiedTenantId: req.auth!.tenantId },
          String(req.params.id)
        )
      );
      sendSuccess(res, quiz, "Quiz retrieved");
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await req.runVerifiedTx!((tx) =>
        this.service.createQuiz(tx, req.auth!.userId, req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, created, "Quiz created", 201);
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.updateQuiz(tx, String(req.params.id), req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, updated, "Quiz updated");
    } catch (err) {
      next(err);
    }
  };

  extendDeadline = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { extensionHours, newDueDate } = req.body as { extensionHours?: number; newDueDate?: string };
      if (extensionHours !== undefined && newDueDate !== undefined) {
        throw AppError.badRequest(
          "Provide either extensionHours or newDueDate, not both",
          "AMBIGUOUS_DEADLINE_EXTENSION"
        );
      }
      const updated = await req.runVerifiedTx!(async (tx) => {
        const teacher = await tx.teacherProfile.findFirst({
          where: { userId: req.auth!.userId, tenantId: req.verifiedTenantId!, deletedAt: null },
          select: { id: true },
        });
        if (!teacher) {
          throw AppError.forbidden("Teacher profile not found", "TEACHER_PROFILE_REQUIRED");
        }
        const existing = await tx.quiz.findFirst({
          where: { id, tenantId: req.verifiedTenantId!, teacherId: teacher.id, deletedAt: null },
        });
        if (!existing) {
          throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
        }
        const nowMs = Date.now();
        let targetDueDate: Date;
        if (newDueDate) {
          targetDueDate = new Date(newDueDate);
          if (
            targetDueDate.getTime() <= nowMs ||
            (existing.dueDate && targetDueDate.getTime() <= existing.dueDate.getTime())
          ) {
            throw AppError.badRequest(
              "newDueDate must be in the future and strictly later than the current dueDate",
              "INVALID_DEADLINE_EXTENSION"
            );
          }
        } else {
          const baseMs = Math.max(existing.dueDate ? existing.dueDate.getTime() : nowMs, nowMs);
          targetDueDate = new Date(baseMs + Number(extensionHours) * 3600_000);
        }
        return tx.quiz.update({
          where: { id: existing.id },
          data: { dueDate: targetDueDate },
        });
      });
      sendSuccess(res, updated, `Deadline extended successfully to ${updated.dueDate?.toISOString() ?? ""}`);
    } catch (err) {
      next(err);
    }
  };

  softDelete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await req.runVerifiedTx!((tx) =>
        this.service.softDeleteQuiz(tx, String(req.params.id), req.verifiedTenantId!)
      );
      sendSuccess(res, deleted, "Quiz soft-deleted");
    } catch (err) {
      next(err);
    }
  };

  addQuestion = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await req.runVerifiedTx!((tx) =>
        this.service.addQuestion(tx, String(req.params.id), req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, created, "Quiz question created", 201);
    } catch (err) {
      next(err);
    }
  };

  updateQuestion = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.updateQuestion(
          tx,
          String(req.params.id),
          String(req.params.questionId),
          req.verifiedTenantId!,
          req.body
        )
      );
      sendSuccess(res, updated, "Quiz question updated");
    } catch (err) {
      next(err);
    }
  };

  deleteQuestion = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await req.runVerifiedTx!((tx) =>
        this.service.deleteQuestion(
          tx,
          String(req.params.id),
          String(req.params.questionId),
          req.verifiedTenantId!
        )
      );
      sendSuccess(res, deleted, "Quiz question deleted");
    } catch (err) {
      next(err);
    }
  };

  startAttempt = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const session = await req.runVerifiedTx!((tx) =>
        this.service.startAttempt(tx, req.auth!.userId, req.auth!.tenantId, String(req.params.id))
      );
      sendSuccess(res, session, "Quiz attempt started", 201);
    } catch (err) {
      next(err);
    }
  };

  submitAttempt = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const quizId = String(req.params.id);
      // Phase 1: Verify student identity, entitlement, signed attemptToken & timer inside verified newtoz_user_role tx
      const authorized = await req.runVerifiedTx!((tx) =>
        this.service.authorizeAttemptSubmission(tx, req.auth!.userId, req.auth!.tenantId, quizId, req.body)
      );

      // Phase 2: Grade and persist immutable QuizAttempt via isolated newtoz_worker_role + advisory lock
      const graded = await this.service.submitAndGradeViaWorker({
        quizId,
        studentId: authorized.studentId,
        answers: req.body.answers,
        timeSpentSeconds: authorized.timeSpentSeconds,
        idempotencyKey: authorized.idempotencyKey,
      });

      sendSuccess(
        res,
        graded,
        graded.alreadyGraded ? "Quiz attempt already graded" : "Quiz attempt graded",
        graded.alreadyGraded ? 200 : 201
      );
    } catch (err) {
      next(err);
    }
  };

  listAttempts = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listAttempts(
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
      sendSuccess(res, items, "Quiz attempts retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };
}
