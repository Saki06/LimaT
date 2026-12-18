import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { AssignmentStatus, Role } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { QuizGradingDispatcher } from "./quiz-grading.dispatcher";
import { QuizzesRepository } from "./quizzes.repository";
import {
  CreateQuizInput,
  CreateQuizQuestionInput,
  ListAttemptsQuery,
  ListQuizzesQuery,
  SubmitQuizAttemptInput,
  UpdateQuizInput,
  UpdateQuizQuestionInput,
} from "./quizzes.schemas";

export const QUIZ_ATTEMPT_TOKEN_ISSUER = "newtoz-lms-quiz";
export const QUIZ_ATTEMPT_TOKEN_AUDIENCE = "newtoz-lms-quiz-attempt";
export const QUIZ_ATTEMPT_GRACE_PERIOD_SECONDS = 15;

export interface SignedAttemptSessionPayload {
  quizId: string;
  studentId: string;
  tenantId: string;
  actorTenantId: string | null;
  submissionKey: string;
  startedAtMs: number;
  expiresAtMs: number;
}

export class QuizzesService {
  constructor(
    private readonly repo: QuizzesRepository,
    private readonly gradingDispatcher: QuizGradingDispatcher,
    private readonly attemptSigningSecret: string
  ) {}

  async listQuizzes(tx: PrismaTransactionClient, actor: { role: Role }, query: ListQuizzesQuery) {
    if (actor.role === Role.PARENT) {
      const linked = await this.repo.getTargetStudentIds(tx);
      if (linked.length === 0) {
        throw AppError.forbidden("Parent must have an active linked student", "NO_LINKED_STUDENTS");
      }
    }
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listQuizzes(tx, {
      skip: pg.skip,
      take: pg.take,
      courseId: query.courseId,
      status: query.status,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getQuizById(
    tx: PrismaTransactionClient,
    actor: { userId: string; role: Role; verifiedTenantId: string | null },
    id: string
  ) {
    if (actor.role === Role.TEACHER && actor.verifiedTenantId) {
      const owned = await this.repo.findQuizByIdForTeacher(tx, id, actor.verifiedTenantId);
      if (owned) {
        return owned;
      }
      throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
    }

    if (actor.role === Role.PARENT) {
      const linked = await this.repo.getTargetStudentIds(tx);
      if (linked.length === 0) {
        throw AppError.forbidden("Parent must have an active linked student", "NO_LINKED_STUDENTS");
      }
      const meta = await this.repo.findQuizMetadataById(tx, id);
      if (!meta) {
        throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
      }
      const { _count, ...quizFields } = meta;
      return {
        ...quizFields,
        questionCount: _count.questions,
      };
    }

    // Student: hide questions & options until a valid attempt has been completed (questions are
    // issued exclusively via POST /attempts/start during an active attempt; ZERO answer keys ever).
    const meta = await this.repo.findQuizMetadataById(tx, id);
    if (!meta) {
      throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
    }

    if (actor.role === Role.STUDENT) {
      const studentId = await this.repo.findStudentProfileId(tx, actor.userId);
      if (studentId) {
        const completedAttempts = await this.repo.countStudentAttemptsForQuiz(tx, meta.id, studentId);
        if (completedAttempts > 0) {
          const safeQuiz = await this.repo.findQuizByIdStudentSafe(tx, id);
          if (safeQuiz) {
            return {
              ...safeQuiz,
              questionCount: safeQuiz.questions.length,
            };
          }
        }
      }
    }

    const { _count, ...quizFields } = meta;
    return {
      ...quizFields,
      questionCount: _count.questions,
    };
  }

  async createQuiz(tx: PrismaTransactionClient, userId: string, tenantId: string, input: CreateQuizInput) {
    const teacherId = await this.repo.findTeacherProfileId(tx, userId, tenantId);
    if (!teacherId) {
      throw AppError.forbidden("Teacher profile required to create a quiz", "TEACHER_PROFILE_REQUIRED");
    }
    const ownedCourse = await this.repo.findOwnedCourse(tx, input.courseId, tenantId);
    if (!ownedCourse) {
      throw AppError.notFound("Course not found in your workspace", "COURSE_NOT_FOUND");
    }
    return this.repo.createQuiz(tx, tenantId, teacherId, input);
  }

  async updateQuiz(tx: PrismaTransactionClient, id: string, tenantId: string, input: UpdateQuizInput) {
    const owned = await this.repo.findOwnedQuiz(tx, id, tenantId);
    if (!owned) {
      throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
    }
    return this.repo.updateQuiz(tx, id, input);
  }

  async softDeleteQuiz(tx: PrismaTransactionClient, id: string, tenantId: string) {
    const owned = await this.repo.findOwnedQuiz(tx, id, tenantId);
    if (!owned) {
      throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
    }
    const attempts = await this.repo.countAttemptsForQuiz(tx, id, tenantId);
    if (attempts > 0) {
      throw AppError.conflict("Cannot delete a quiz that has student attempts", "QUIZ_HAS_ATTEMPTS");
    }
    return this.repo.softDeleteQuiz(tx, id);
  }

  async addQuestion(
    tx: PrismaTransactionClient,
    quizId: string,
    tenantId: string,
    input: CreateQuizQuestionInput
  ) {
    const owned = await this.repo.findOwnedQuiz(tx, quizId, tenantId);
    if (!owned) {
      throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
    }
    return this.repo.createQuestionWithAnswer(tx, tenantId, quizId, input);
  }

  async updateQuestion(
    tx: PrismaTransactionClient,
    quizId: string,
    questionId: string,
    tenantId: string,
    input: UpdateQuizQuestionInput
  ) {
    const ownedQuiz = await this.repo.findOwnedQuiz(tx, quizId, tenantId);
    if (!ownedQuiz) {
      throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
    }
    const ownedQ = await this.repo.findOwnedQuestion(tx, questionId, quizId, tenantId);
    if (!ownedQ) {
      throw AppError.notFound("Quiz question not found", "QUIZ_QUESTION_NOT_FOUND");
    }
    return this.repo.updateQuestionWithAnswer(tx, tenantId, questionId, input);
  }

  async deleteQuestion(tx: PrismaTransactionClient, quizId: string, questionId: string, tenantId: string) {
    const ownedQuiz = await this.repo.findOwnedQuiz(tx, quizId, tenantId);
    if (!ownedQuiz) {
      throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
    }
    const ownedQ = await this.repo.findOwnedQuestion(tx, questionId, quizId, tenantId);
    if (!ownedQ) {
      throw AppError.notFound("Quiz question not found", "QUIZ_QUESTION_NOT_FOUND");
    }
    const attempts = await this.repo.countAttemptsForQuiz(tx, quizId, tenantId);
    if (attempts > 0) {
      throw AppError.conflict("Cannot delete questions from a quiz that already has attempts", "QUIZ_HAS_ATTEMPTS");
    }
    return this.repo.deleteQuestion(tx, questionId);
  }

  // ---- Student Attempt Session Start ----

  async startAttempt(
    tx: PrismaTransactionClient,
    userId: string,
    actorTenantId: string | null,
    quizId: string
  ) {
    const quiz = await this.repo.findQuizByIdStudentSafe(tx, quizId);
    if (!quiz || quiz.status !== AssignmentStatus.PUBLISHED) {
      throw AppError.notFound("Published quiz not found or you are not entitled to this course", "QUIZ_NOT_FOUND");
    }

    const entitled = await this.repo.hasCourseEntitlement(tx, quiz.courseId);
    if (!entitled) {
      throw AppError.forbidden("Active course entitlement is required to take this quiz", "COURSE_ENTITLEMENT_REQUIRED");
    }

    if (quiz.dueDate && quiz.dueDate.getTime() < Date.now()) {
      throw AppError.badRequest("Quiz availability deadline has passed", "QUIZ_DEADLINE_PASSED");
    }

    if (quiz.questions.length === 0) {
      throw AppError.badRequest("Quiz has no questions available", "QUIZ_HAS_NO_QUESTIONS");
    }

    const studentId = await this.repo.findStudentProfileId(tx, userId);
    if (!studentId) {
      throw AppError.forbidden("Student profile not found", "STUDENT_PROFILE_REQUIRED");
    }

    let sessionId: string | undefined;
    let attemptNumber: number;
    let submissionKey: string;
    let startedAtMs: number;
    let expiresAtMs: number;
    let resumed = false;

    let dbSession: Awaited<ReturnType<QuizzesRepository["startOrResumeAttemptSession"]>> = null;
    if (typeof this.repo.startOrResumeAttemptSession === "function") {
      try {
        dbSession = await this.repo.startOrResumeAttemptSession(tx, quiz.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("Maximum quiz attempts reached")) {
          throw AppError.conflict(
            `Maximum quiz attempts (${quiz.maxAttempts ?? "limit"}) reached`,
            "MAX_ATTEMPTS_REACHED"
          );
        }
        if (msg.includes("Quiz due date has passed")) {
          throw AppError.badRequest("Quiz availability deadline has passed", "QUIZ_DEADLINE_PASSED");
        }
        throw err;
      }
    }

    if (dbSession) {
      sessionId = dbSession.sessionId;
      attemptNumber = dbSession.attemptNumber;
      submissionKey = dbSession.submissionKey;
      startedAtMs = dbSession.startedAt.getTime();
      expiresAtMs = dbSession.expiresAt.getTime() + QUIZ_ATTEMPT_GRACE_PERIOD_SECONDS * 1000;
      resumed = dbSession.resumed;
    } else {
      const priorAttempts = await this.repo.countStudentAttemptsForQuiz(tx, quiz.id, studentId);
      if (quiz.maxAttempts !== null && priorAttempts >= quiz.maxAttempts) {
        throw AppError.conflict(`Maximum quiz attempts (${quiz.maxAttempts}) reached`, "MAX_ATTEMPTS_REACHED");
      }
      attemptNumber = priorAttempts + 1;
      startedAtMs = Date.now();
      expiresAtMs =
        startedAtMs + quiz.durationMinutes * 60 * 1000 + QUIZ_ATTEMPT_GRACE_PERIOD_SECONDS * 1000;
      submissionKey = crypto.randomUUID();
    }

    const payload: SignedAttemptSessionPayload = {
      quizId: quiz.id,
      studentId,
      tenantId: quiz.tenantId,
      actorTenantId,
      submissionKey,
      startedAtMs,
      expiresAtMs,
    };

    const remainingSeconds = Math.max(60, Math.ceil((expiresAtMs - Date.now()) / 1000) + 45);
    const attemptToken = jwt.sign(payload, this.attemptSigningSecret, {
      algorithm: "HS256",
      issuer: QUIZ_ATTEMPT_TOKEN_ISSUER,
      audience: QUIZ_ATTEMPT_TOKEN_AUDIENCE,
      expiresIn: remainingSeconds,
    });

    return {
      ...(sessionId ? { sessionId, resumed } : {}),
      quizId: quiz.id,
      attemptNumber,
      durationMinutes: quiz.durationMinutes,
      startedAt: new Date(startedAtMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      attemptToken,
      submissionKey,
      questions: quiz.questions,
    };
  }

  // ---- Student Verification (newtoz_user_role) -> Worker Grading (newtoz_worker_role) ----

  async authorizeAttemptSubmission(
    tx: PrismaTransactionClient,
    userId: string,
    actorTenantId: string | null,
    quizId: string,
    input: SubmitQuizAttemptInput
  ): Promise<{ studentId: string; idempotencyKey: string; timeSpentSeconds: number }> {
    const quiz = await this.repo.findQuizByIdStudentSafe(tx, quizId);
    if (!quiz || quiz.status !== AssignmentStatus.PUBLISHED) {
      throw AppError.notFound("Published quiz not found or you are not entitled to this course", "QUIZ_NOT_FOUND");
    }

    const entitled = await this.repo.hasCourseEntitlement(tx, quiz.courseId);
    if (!entitled) {
      throw AppError.forbidden("Active course entitlement is required to submit this quiz", "COURSE_ENTITLEMENT_REQUIRED");
    }

    if (quiz.dueDate && quiz.dueDate.getTime() < Date.now()) {
      throw AppError.badRequest("Quiz submission deadline has passed", "QUIZ_DEADLINE_PASSED");
    }

    const studentId = await this.repo.findStudentProfileId(tx, userId);
    if (!studentId) {
      throw AppError.forbidden("Student profile not found", "STUDENT_PROFILE_REQUIRED");
    }

    if (!input.attemptToken) {
      throw AppError.badRequest("A valid signed attemptToken from /attempts/start is required", "ATTEMPT_TOKEN_REQUIRED");
    }

    let decoded: SignedAttemptSessionPayload;
    try {
      decoded = jwt.verify(input.attemptToken, this.attemptSigningSecret, {
        algorithms: ["HS256"],
        issuer: QUIZ_ATTEMPT_TOKEN_ISSUER,
        audience: QUIZ_ATTEMPT_TOKEN_AUDIENCE,
      }) as SignedAttemptSessionPayload;
    } catch {
      throw AppError.badRequest("Invalid or expired quiz attempt token", "INVALID_ATTEMPT_TOKEN");
    }

    if (
      typeof decoded.quizId !== "string" ||
      typeof decoded.studentId !== "string" ||
      typeof decoded.tenantId !== "string" ||
      typeof decoded.submissionKey !== "string" ||
      decoded.submissionKey.length < 8 ||
      typeof decoded.startedAtMs !== "number" ||
      typeof decoded.expiresAtMs !== "number" ||
      !Number.isFinite(decoded.startedAtMs) ||
      !Number.isFinite(decoded.expiresAtMs)
    ) {
      throw AppError.badRequest("Malformed quiz attempt token claims", "INVALID_ATTEMPT_TOKEN");
    }

    if (
      decoded.quizId !== quiz.id ||
      decoded.studentId !== studentId ||
      decoded.tenantId !== quiz.tenantId ||
      decoded.actorTenantId !== actorTenantId
    ) {
      throw AppError.forbidden("Attempt token does not match this student, quiz, or tenant", "ATTEMPT_TOKEN_MISMATCH");
    }

    const nowMs = Date.now();
    const maxAllowedWindowMs =
      quiz.durationMinutes * 60 * 1000 + QUIZ_ATTEMPT_GRACE_PERIOD_SECONDS * 1000;
    const effectiveExpiresAtMs = Math.min(decoded.expiresAtMs, decoded.startedAtMs + maxAllowedWindowMs);

    if (decoded.startedAtMs > nowMs + 5_000) {
      throw AppError.badRequest("Invalid quiz attempt start timestamp", "INVALID_ATTEMPT_TOKEN");
    }

    if (nowMs > effectiveExpiresAtMs) {
      throw AppError.badRequest("Quiz attempt duration has expired", "QUIZ_DURATION_EXCEEDED");
    }

    // B1-M05: Signed submissionKey is strictly authoritative; reject any client-supplied mismatch
    if (input.idempotencyKey !== undefined && input.idempotencyKey !== decoded.submissionKey) {
      throw AppError.badRequest(
        "Client idempotencyKey does not match signed attempt token submissionKey",
        "IDEMPOTENCY_KEY_MISMATCH"
      );
    }

    const idempotencyKey = decoded.submissionKey;
    // B1-H01: Never trust client-supplied timeSpentSeconds; compute strictly from server-signed startedAtMs
    const timeSpentSeconds = Math.max(0, Math.floor((nowMs - decoded.startedAtMs) / 1000));

    return { studentId, idempotencyKey, timeSpentSeconds };
  }

  async submitAndGradeViaWorker(params: {
    quizId: string;
    studentId: string;
    answers: Record<string, unknown>;
    timeSpentSeconds: number;
    idempotencyKey?: string;
  }) {
    // Delegates strictly to isolated grading dispatcher (BullMQ -> standalone worker process in runtime)
    return this.gradingDispatcher.gradeAndPersistAttempt(params);
  }

  async listAttempts(
    tx: PrismaTransactionClient,
    actor: { userId: string; role: Role; verifiedTenantId: string | null },
    quizId: string,
    query: ListAttemptsQuery
  ) {
    const quiz = await this.repo.findQuizByIdStudentSafe(tx, quizId);
    if (!quiz) {
      throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
    }

    let filterStudentId = query.studentId;

    if (actor.role === Role.STUDENT) {
      const ownStudentId = await this.repo.findStudentProfileId(tx, actor.userId);
      if (!ownStudentId) {
        throw AppError.forbidden("Student profile not found", "STUDENT_PROFILE_REQUIRED");
      }
      if (filterStudentId && filterStudentId !== ownStudentId) {
        throw AppError.forbidden("Students may only view their own quiz attempts", "FORBIDDEN_STUDENT_SCOPE");
      }
      filterStudentId = ownStudentId;
    } else if (actor.role === Role.PARENT) {
      const linkedIds = await this.repo.getTargetStudentIds(tx);
      if (linkedIds.length === 0) {
        throw AppError.forbidden("Parent must have an active linked student", "NO_LINKED_STUDENTS");
      }
      if (filterStudentId && !linkedIds.includes(filterStudentId)) {
        throw AppError.forbidden("Target student is not an active linked child", "FORBIDDEN_STUDENT_SCOPE");
      }
    } else if (actor.role === Role.TEACHER) {
      if (!actor.verifiedTenantId || quiz.tenantId !== actor.verifiedTenantId) {
        throw AppError.notFound("Quiz not found", "QUIZ_NOT_FOUND");
      }
    }

    const pg = buildPagination(query);
    const { items, total } = await this.repo.listAttempts(tx, {
      quizId,
      skip: pg.skip,
      take: pg.take,
      studentId: filterStudentId,
    });
    return {
      items: items.map((a) => ({
        ...a,
        passed: Number(a.percentage) >= 40,
      })),
      meta: buildPaginationMeta(pg.page, pg.limit, total),
    };
  }
}
