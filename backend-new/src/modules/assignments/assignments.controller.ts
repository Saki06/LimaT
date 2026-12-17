import { Request, Response, NextFunction } from "express";
import { SubmissionStatus } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { sendSuccess } from "../../common/responses/envelope";
import { AssignmentsService } from "./assignments.service";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AssignmentsController {
  constructor(private readonly service: AssignmentsService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listAssignments(tx, { role: req.auth!.role }, req.query as never)
      );
      sendSuccess(res, items, "Assignments retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const assignment = await req.runVerifiedTx!((tx) =>
        this.service.getAssignmentById(tx, { role: req.auth!.role }, String(req.params.id))
      );
      sendSuccess(res, assignment, "Assignment retrieved");
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await req.runVerifiedTx!((tx) =>
        this.service.createAssignment(tx, req.auth!.userId, req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, created, "Assignment created", 201);
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.updateAssignment(tx, String(req.params.id), req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, updated, "Assignment updated");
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
        const existing = await tx.assignment.findFirst({
          where: { id, tenantId: req.verifiedTenantId!, teacherId: teacher.id, deletedAt: null },
        });
        if (!existing) {
          throw AppError.notFound("Assignment not found", "ASSIGNMENT_NOT_FOUND");
        }
        const nowMs = Date.now();
        let targetDueDate: Date;
        if (newDueDate) {
          targetDueDate = new Date(newDueDate);
          if (targetDueDate.getTime() <= nowMs || targetDueDate.getTime() <= existing.dueDate.getTime()) {
            throw AppError.badRequest(
              "newDueDate must be in the future and strictly later than the current dueDate",
              "INVALID_DEADLINE_EXTENSION"
            );
          }
        } else {
          const baseMs = Math.max(existing.dueDate.getTime(), nowMs);
          targetDueDate = new Date(baseMs + Number(extensionHours) * 3600_000);
        }
        return tx.assignment.update({
          where: { id: existing.id },
          data: { dueDate: targetDueDate },
        });
      });
      sendSuccess(res, updated, `Deadline extended successfully to ${updated.dueDate.toISOString()}`);
    } catch (err) {
      next(err);
    }
  };

  listTeacherSubmissions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawStatus = typeof req.query.status === "string" ? req.query.status.toUpperCase() : undefined;
      const rawAssignmentId = typeof req.query.assignmentId === "string" ? req.query.assignmentId.trim() : undefined;
      const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : undefined;

      let assignmentId: string | undefined;
      if (rawAssignmentId && rawAssignmentId.toLowerCase() !== "all") {
        if (!UUID_RE.test(rawAssignmentId)) {
          throw AppError.badRequest("Invalid assignmentId UUID", "INVALID_ASSIGNMENT_ID");
        }
        assignmentId = rawAssignmentId;
      }

      const pg = buildPagination({
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 50,
      });

      const { items, total } = await req.runVerifiedTx!(async (tx) => {
        const teacher = await tx.teacherProfile.findFirst({
          where: { userId: req.auth!.userId, tenantId: req.verifiedTenantId!, deletedAt: null },
          select: { id: true },
        });
        if (!teacher) return { items: [], total: 0 };

        let statusFilter: SubmissionStatus[] | undefined;
        if (rawStatus === "PENDING" || rawStatus === "SUBMITTED") {
          statusFilter = [SubmissionStatus.SUBMITTED];
        } else if (rawStatus === "GRADED" || rawStatus === "MARKED") {
          statusFilter = [SubmissionStatus.MARKED, SubmissionStatus.RESULT_RELEASED];
        }

        const where = {
          tenantId: req.verifiedTenantId!,
          assignment: { teacherId: teacher.id, deletedAt: null },
          ...(assignmentId ? { assignmentId } : {}),
          ...(statusFilter ? { status: { in: statusFilter } } : {}),
          ...(search
            ? {
                OR: [
                  { assignment: { title: { contains: search, mode: "insensitive" as const } } },
                  { student: { studentIdNo: { contains: search, mode: "insensitive" as const } } },
                ],
              }
            : {}),
        };

        const [submissions, count] = await Promise.all([
          tx.assignmentSubmission.findMany({
            where,
            include: {
              assignment: { select: { id: true, title: true, subjectName: true, maxMarks: true } },
              student: { select: { id: true, studentIdNo: true } },
              submissionFileAsset: { select: { id: true, originalFileName: true } },
            },
            orderBy: { submittedAt: "desc" },
            skip: pg.skip,
            take: pg.take,
          }),
          tx.assignmentSubmission.count({ where }),
        ]);

        const formatted = submissions.map((s) => ({
          id: s.id,
          assignmentId: s.assignmentId,
          assignmentTitle: s.assignment.title,
          subjectName: s.assignment.subjectName,
          studentId: s.studentId,
          studentIdNo: s.student.studentIdNo,
          submittedAt: s.submittedAt,
          status: s.status.toLowerCase(),
          rawStatus: s.status,
          textContent: s.textContent,
          submissionFileAssetId: s.submissionFileAssetId,
          fileAttachmentName: s.submissionFileAsset?.originalFileName ?? null,
          marksObtained: s.marksObtained !== null ? Number(s.marksObtained) : null,
          maxMarks: s.assignment.maxMarks,
          teacherFeedback: s.teacherFeedback,
          markedAt: s.markedAt,
        }));

        return { items: formatted, total: count };
      });
      sendSuccess(res, items, "Teacher assignment submissions retrieved", 200, buildPaginationMeta(pg.page, pg.limit, total));
    } catch (err) {
      next(err);
    }
  };

  softDelete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await req.runVerifiedTx!((tx) =>
        this.service.softDeleteAssignment(tx, String(req.params.id), req.verifiedTenantId!)
      );
      sendSuccess(res, deleted, "Assignment soft-deleted");
    } catch (err) {
      next(err);
    }
  };

  submit = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.submitAssignment(tx, { userId: req.auth!.userId }, String(req.params.id), req.body)
      );
      sendSuccess(
        res,
        result,
        result.resubmitted ? "Assignment resubmitted" : "Assignment submitted",
        result.resubmitted ? 200 : 201
      );
    } catch (err) {
      next(err);
    }
  };

  listSubmissions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listSubmissions(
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
      sendSuccess(res, items, "Assignment submissions retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  gradeSubmission = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const graded = await req.runVerifiedTx!((tx) =>
        this.service.gradeSubmission(
          tx,
          String(req.params.id),
          String(req.params.submissionId),
          req.verifiedTenantId!,
          req.body
        )
      );
      sendSuccess(res, graded, "Assignment submission graded");
    } catch (err) {
      next(err);
    }
  };
}
