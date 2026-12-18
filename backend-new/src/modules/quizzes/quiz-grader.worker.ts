import { AssignmentStatus, Prisma, PrismaClient, QuizQuestionType } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { mapDatabaseError } from "../../database/errors";

export interface GradeQuizAttemptCommand {
  quizId: string;
  studentId: string;
  answers: Record<string, unknown>;
  timeSpentSeconds: number;
  idempotencyKey?: string;
}

export interface GradedQuizAttemptResult {
  attempt: {
    id: string;
    tenantId: string;
    quizId: string;
    studentId: string;
    attemptNumber: number;
    score: Prisma.Decimal;
    maxScore: Prisma.Decimal;
    percentage: Prisma.Decimal;
    grade: string;
    timeSpentSeconds: number;
    submittedAt: Date;
  };
  passed: boolean;
  alreadyGraded: boolean;
}

const PASS_PERCENTAGE = 40;

function computeGradeLetter(percentage: number): string {
  if (percentage >= 75) return "A";
  if (percentage >= 65) return "B";
  if (percentage >= 55) return "C";
  if (percentage >= PASS_PERCENTAGE) return "S";
  return "F";
}

export function isAnswerCorrect(questionType: QuizQuestionType, expected: unknown, submitted: unknown): boolean {
  if (submitted === undefined || submitted === null) {
    return false;
  }

  switch (questionType) {
    case QuizQuestionType.MCQ:
    case QuizQuestionType.SHORT_ANSWER: {
      return String(submitted).trim().toLowerCase() === String(expected).trim().toLowerCase();
    }
    case QuizQuestionType.TRUE_FALSE: {
      // WBR-L09: Strictly accept only boolean or explicit "true"/"false" strings; reject ambiguous input
      const parseStrictBool = (v: unknown): boolean | null => {
        if (typeof v === "boolean") return v;
        if (typeof v === "string") {
          const lower = v.trim().toLowerCase();
          if (lower === "true") return true;
          if (lower === "false") return false;
        }
        return null;
      };
      const sub = parseStrictBool(submitted);
      const exp = parseStrictBool(expected);
      return sub !== null && exp !== null && sub === exp;
    }
    case QuizQuestionType.NUMERICAL: {
      const a = Number(submitted);
      const b = Number(expected);
      return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-6;
    }
    case QuizQuestionType.MULTI_SELECT: {
      if (!Array.isArray(expected) || !Array.isArray(submitted)) {
        return false;
      }
      const normSet = (arr: unknown[]) =>
        Array.from(new Set(arr.map((x) => String(x).trim().toLowerCase()))).sort();
      const exp = normSet(expected);
      const sub = normSet(submitted);
      return exp.length === sub.length && exp.every((v, idx) => v === sub[idx]);
    }
    default:
      return false;
  }
}

/**
 * Isolated Worker-Only Quiz Grader.
 *
 * Operates strictly on `workerPrisma` (`newtoz_worker_role`), which is the ONLY runtime role
 * permitted by `rls_quiz_attempt_insert` to INSERT into `public."QuizAttempt"` and authorized
 * by `rls_quiz_answer_select` to read `public."QuizQuestionAnswer"`.
 *
 * Uses `pg_advisory_xact_lock(hashtext('quiz_attempt:' || studentId || ':' || quizId))`
 * inside a PostgreSQL transaction to guarantee concurrency-safe maxAttempts enforcement
 * and duplicate-grading prevention.
 */
export class QuizGraderWorker {
  constructor(private readonly workerPrisma: PrismaClient) {}

  async gradeAndPersistAttempt(cmd: GradeQuizAttemptCommand): Promise<GradedQuizAttemptResult> {
    try {
      const outcome = await this.workerPrisma.$transaction(
        async (tx): Promise<
          | { kind: "GRADED"; result: GradedQuizAttemptResult }
          | { kind: "EXPIRED" }
        > => {
          // 1. Concurrency-safe 64-bit transaction-scoped PostgreSQL advisory lock per (studentId, quizId)
          // Exact match with security_internal.start_or_resume_quiz_attempt_session (000010).
          await tx.$executeRaw`
            SELECT pg_catalog.pg_advisory_xact_lock(
              pg_catalog.hashtextextended(${`quiz_session:${cmd.studentId}:${cmd.quizId}`}, 0)
            )
          `;

          // 2. Load quiz + questions + isolated answer keys as newtoz_worker_role
          const quiz = await tx.quiz.findFirst({
            where: {
              id: cmd.quizId,
              status: AssignmentStatus.PUBLISHED,
              deletedAt: null,
            },
            select: {
              id: true,
              tenantId: true,
              durationMinutes: true,
              maxAttempts: true,
              dueDate: true,
              questions: {
                orderBy: { orderIndex: "asc" },
                select: {
                  id: true,
                  questionType: true,
                  marks: true,
                  answer: {
                    select: {
                      correctAnswerJson: true,
                    },
                  },
                },
              },
            },
          });

          if (!quiz) {
            throw AppError.notFound("Published quiz not found", "QUIZ_NOT_FOUND");
          }

          if (quiz.dueDate && quiz.dueDate.getTime() < Date.now()) {
            throw AppError.badRequest("Quiz submission deadline has passed", "QUIZ_DEADLINE_PASSED");
          }

          const maxDurationSeconds = quiz.durationMinutes * 60 + 15; // 15s network grace
          if (cmd.timeSpentSeconds > maxDurationSeconds) {
            throw AppError.badRequest("Quiz duration limit exceeded", "QUIZ_DURATION_EXCEEDED");
          }

          if (quiz.questions.length === 0) {
            throw AppError.badRequest("Quiz has no questions configured for grading", "QUIZ_HAS_NO_QUESTIONS");
          }

          // 2b. B7.3: Load & lock authoritative QuizAttemptSession if present
          let session:
            | {
                id: string;
                attempt_number: number;
                status: string;
                started_at: Date;
                expires_at: Date;
              }
            | undefined;

          if (cmd.idempotencyKey && typeof tx.$queryRaw === "function") {
            const tableCheck = await tx.$queryRaw<Array<{ exists: boolean }>>`
              SELECT pg_catalog.to_regclass('public."QuizAttemptSession"') IS NOT NULL AS exists
            `;
            if (tableCheck[0]?.exists) {
              const sessionRows = await tx.$queryRaw<
                Array<{
                  id: string;
                  attempt_number: number;
                  status: string;
                  started_at: Date;
                  expires_at: Date;
                }>
              >`
                SELECT id, attempt_number, status::text AS status, started_at, expires_at
                FROM public."QuizAttemptSession"
                WHERE submission_key = ${cmd.idempotencyKey}
                  AND quiz_id = ${quiz.id}::uuid
                  AND student_id = ${cmd.studentId}::uuid
                FOR UPDATE
              `;
              session = sessionRows[0];
            }
          }

          const now = new Date();

          if (session) {
            if (session.status === "EXPIRED") {
              throw AppError.badRequest("Quiz attempt session has expired", "QUIZ_ATTEMPT_EXPIRED");
            }
            if (session.status === "IN_PROGRESS") {
              const deadlineWithGraceMs = new Date(session.expires_at).getTime() + 15_000;
              if (now.getTime() > deadlineWithGraceMs) {
                // Persist EXPIRED in its own committed transaction before throwing rejection (R2-B73-04)
                await tx.$executeRaw`
                  UPDATE public."QuizAttemptSession"
                  SET status = 'EXPIRED'::public."QuizAttemptSessionStatus",
                      submitted_at = NULL,
                      updated_at = ${now}
                  WHERE id = ${session.id}::uuid
                    AND status = 'IN_PROGRESS'::public."QuizAttemptSessionStatus"
                `;
                return { kind: "EXPIRED" };
              }
            }
          }

          // 3. Fetch existing attempts under advisory lock (duplicate-grading + maxAttempts protection)
          const existingAttempts = await tx.quizAttempt.findMany({
            where: {
              quizId: quiz.id,
              studentId: cmd.studentId,
            },
            orderBy: { attemptNumber: "asc" },
            select: {
              id: true,
              tenantId: true,
              quizId: true,
              studentId: true,
              attemptNumber: true,
              answersJson: true,
              score: true,
              maxScore: true,
              percentage: true,
              grade: true,
              timeSpentSeconds: true,
              submittedAt: true,
            },
          });

          // Idempotent retry when session is already SUBMITTED (no UPDATE issued -> avoids 42501)
          if (session?.status === "SUBMITTED") {
            const matched =
              existingAttempts.find((a) => a.attemptNumber === Number(session.attempt_number)) ??
              existingAttempts.find((a) => {
                const json = a.answersJson as Record<string, unknown> | null;
                const meta = json?._meta as Record<string, unknown> | undefined;
                return meta?.idempotencyKey === cmd.idempotencyKey;
              });
            if (matched) {
              const { answersJson: _omit, ...safeAttempt } = matched;
              return {
                kind: "GRADED",
                result: {
                  attempt: safeAttempt,
                  passed: Number(safeAttempt.percentage) >= PASS_PERCENTAGE,
                  alreadyGraded: true,
                },
              };
            }
          }

          if (cmd.idempotencyKey) {
            const duplicate = existingAttempts.find((a) => {
              const json = a.answersJson as Record<string, unknown> | null;
              const meta = json?._meta as Record<string, unknown> | undefined;
              return meta?.idempotencyKey === cmd.idempotencyKey;
            });
            if (duplicate) {
              const { answersJson: _omit, ...safeAttempt } = duplicate;
              return {
                kind: "GRADED",
                result: {
                  attempt: safeAttempt,
                  passed: Number(safeAttempt.percentage) >= PASS_PERCENTAGE,
                  alreadyGraded: true,
                },
              };
            }
          }

          const attemptNumber = session ? Number(session.attempt_number) : existingAttempts.length + 1;

          if (!session && quiz.maxAttempts !== null && existingAttempts.length >= quiz.maxAttempts) {
            throw AppError.conflict(
              `Maximum quiz attempts (${quiz.maxAttempts}) reached`,
              "MAX_ATTEMPTS_REACHED"
            );
          }

          // 4. Server-side grading using isolated QuizQuestionAnswer rows (never exposed to student)
          let earnedMarks = 0;
          let totalMarks = 0;

          for (const q of quiz.questions) {
            totalMarks += q.marks;
            const expected = q.answer?.correctAnswerJson;
            const submitted = cmd.answers[q.id];
            if (expected !== undefined && isAnswerCorrect(q.questionType, expected, submitted)) {
              earnedMarks += q.marks;
            }
          }

          if (totalMarks <= 0) {
            throw AppError.badRequest("Quiz total marks must be positive", "INVALID_QUIZ_MARKS");
          }

          const percentage = Math.min(100, Math.round((earnedMarks / totalMarks) * 10000) / 100);
          const grade = computeGradeLetter(percentage);

          const storedAnswersPayload: Prisma.InputJsonObject = {
            responses: cmd.answers as Prisma.InputJsonObject,
            ...(cmd.idempotencyKey ? { _meta: { idempotencyKey: cmd.idempotencyKey } } : {}),
          };

          // 5. Persist immutable QuizAttempt strictly as newtoz_worker_role
          const created = await tx.quizAttempt.create({
            data: {
              tenantId: quiz.tenantId,
              quizId: quiz.id,
              studentId: cmd.studentId,
              attemptNumber,
              answersJson: storedAnswersPayload,
              score: earnedMarks,
              maxScore: totalMarks,
              percentage,
              grade,
              timeSpentSeconds: cmd.timeSpentSeconds,
              submittedAt: now,
            },
            select: {
              id: true,
              tenantId: true,
              quizId: true,
              studentId: true,
              attemptNumber: true,
              score: true,
              maxScore: true,
              percentage: true,
              grade: true,
              timeSpentSeconds: true,
              submittedAt: true,
            },
          });

          // 6. Atomically transition QuizAttemptSession IN_PROGRESS -> SUBMITTED (B12-G01 WITH CHECK)
          if (session) {
            await tx.$executeRaw`
              UPDATE public."QuizAttemptSession"
              SET status = 'SUBMITTED'::public."QuizAttemptSessionStatus",
                  submitted_at = ${now},
                  updated_at = ${now}
              WHERE id = ${session.id}::uuid
                AND status = 'IN_PROGRESS'::public."QuizAttemptSessionStatus"
            `;
          }

          return {
            kind: "GRADED",
            result: {
              attempt: created,
              passed: percentage >= PASS_PERCENTAGE,
              alreadyGraded: false,
            },
          };
        },
        { timeout: 10_000 }
      );

      if (outcome.kind === "EXPIRED") {
        throw AppError.badRequest("Quiz attempt session has expired", "QUIZ_ATTEMPT_EXPIRED");
      }
      return outcome.result;
    } catch (err) {
      throw mapDatabaseError(err);
    }
  }
}
