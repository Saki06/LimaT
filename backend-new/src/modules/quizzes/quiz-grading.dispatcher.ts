import crypto from "node:crypto";
import { Prisma } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { QueueManager } from "../../infrastructure/queues/queue.manager";
import {
  buildIdempotentJobId,
  QUEUE_NAMES,
  QuizGradingJobOutcome,
} from "../../infrastructure/queues/queue.types";
import {
  GradeQuizAttemptCommand,
  GradedQuizAttemptResult,
  QuizGraderWorker,
} from "./quiz-grader.worker";

/**
 * Abstraction for dispatching quiz grading out of api-user.
 * Production & isolated deployments use BullMQQuizGradingDispatcher so api-user
 * NEVER holds newtoz_worker_role credentials or executes QuizGraderWorker directly.
 */
export interface QuizGradingDispatcher {
  gradeAndPersistAttempt(cmd: GradeQuizAttemptCommand): Promise<GradedQuizAttemptResult>;
}

/**
 * Dispatches quiz grading jobs through BullMQ to the standalone isolated Worker process
 * and awaits the graded result via BullMQ QueueEvents.
 */
export class BullMQQuizGradingDispatcher implements QuizGradingDispatcher {
  constructor(
    private readonly queueManager: QueueManager,
    private readonly timeoutMs = 15_000
  ) {}

  async gradeAndPersistAttempt(cmd: GradeQuizAttemptCommand): Promise<GradedQuizAttemptResult> {
    const dedupKey = cmd.idempotencyKey ?? crypto.randomUUID();
    const jobId = buildIdempotentJobId("quiz_grade", cmd.quizId, cmd.studentId, dedupKey);

    const existingJob = await this.queueManager.getQueue(QUEUE_NAMES.QUIZ_GRADING).getJob(jobId);
    const wasAlreadyCompleted = existingJob ? await existingJob.isCompleted() : false;

    let outcome: QuizGradingJobOutcome;
    try {
      outcome = await this.queueManager.enqueueAndWait<typeof QUEUE_NAMES.QUIZ_GRADING, QuizGradingJobOutcome>(
        QUEUE_NAMES.QUIZ_GRADING,
        "grade-quiz-attempt",
        {
          quizId: cmd.quizId,
          studentId: cmd.studentId,
          answers: cmd.answers,
          timeSpentSeconds: cmd.timeSpentSeconds,
          idempotencyKey: dedupKey,
        },
        {
          jobId,
          attempts: 3,
          backoff: { type: "exponential", delay: 300 },
        },
        this.timeoutMs
      );
    } catch (err) {
      throw AppError.serviceUnavailable(
        "Quiz grading worker is temporarily unavailable; please retry",
        "QUIZ_GRADING_UNAVAILABLE"
      );
    }

    if (!outcome.ok) {
      throw new AppError(outcome.statusCode, outcome.message, outcome.code);
    }

    return {
      attempt: {
        ...outcome.attempt,
        score: new Prisma.Decimal(outcome.attempt.score),
        maxScore: new Prisma.Decimal(outcome.attempt.maxScore),
        percentage: new Prisma.Decimal(outcome.attempt.percentage),
        submittedAt: new Date(outcome.attempt.submittedAt),
      },
      passed: outcome.passed,
      alreadyGraded: wasAlreadyCompleted || outcome.alreadyGraded,
    };
  }
}

/**
 * Direct in-process dispatcher preserved strictly for legacy Wave 3 unit/integration tests
 * that do not run Redis/BullMQ. NEVER used by standalone api-user runtime.
 */
export class DirectQuizGradingDispatcher implements QuizGradingDispatcher {
  constructor(private readonly grader: QuizGraderWorker) {}

  async gradeAndPersistAttempt(cmd: GradeQuizAttemptCommand): Promise<GradedQuizAttemptResult> {
    return this.grader.gradeAndPersistAttempt(cmd);
  }
}
