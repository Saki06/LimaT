import { AssignmentStatus, Prisma } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import {
  CreateQuizInput,
  CreateQuizQuestionInput,
  UpdateQuizInput,
  UpdateQuizQuestionInput,
} from "./quizzes.schemas";

const QUIZ_SELECT = {
  id: true,
  tenantId: true,
  courseId: true,
  teacherId: true,
  title: true,
  description: true,
  topicName: true,
  durationMinutes: true,
  maxAttempts: true,
  maxMarks: true,
  dueDate: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

const STUDENT_SAFE_QUESTION_SELECT = {
  id: true,
  quizId: true,
  orderIndex: true,
  questionType: true,
  prompt: true,
  optionsJson: true,
  marks: true,
} as const;

const ATTEMPT_SELECT = {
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
  createdAt: true,
} as const;

export class QuizzesRepository {
  async findTeacherProfileId(tx: PrismaTransactionClient, userId: string, tenantId: string): Promise<string | null> {
    const profile = await tx.teacherProfile.findFirst({
      where: { userId, tenantId, deletedAt: null },
      select: { id: true },
    });
    return profile?.id ?? null;
  }

  async findStudentProfileId(tx: PrismaTransactionClient, userId: string): Promise<string | null> {
    const profile = await tx.studentProfile.findFirst({
      where: { userId, deletedAt: null },
      select: { id: true },
    });
    return profile?.id ?? null;
  }

  async getTargetStudentIds(tx: PrismaTransactionClient): Promise<string[]> {
    const rows = await tx.$queryRaw<Array<{ ids: string[] }>>`
      SELECT security_internal.app_target_student_ids()::text[] AS ids
    `;
    return rows[0]?.ids ?? [];
  }

  async hasCourseEntitlement(tx: PrismaTransactionClient, courseId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ entitled: boolean }>>`
      SELECT security_internal.app_has_course_entitlement(${courseId}::uuid) AS entitled
    `;
    return rows[0]?.entitled === true;
  }

  async findOwnedCourse(tx: PrismaTransactionClient, courseId: string, tenantId: string) {
    return tx.course.findFirst({
      where: { id: courseId, tenantId, deletedAt: null },
      select: { id: true, tenantId: true },
    });
  }

  async listQuizzes(
    tx: PrismaTransactionClient,
    params: { skip: number; take: number; courseId?: string; status?: AssignmentStatus }
  ) {
    const where = {
      deletedAt: null,
      ...(params.courseId ? { courseId: params.courseId } : {}),
      ...(params.status ? { status: params.status } : {}),
    };
    const [items, total] = await Promise.all([
      tx.quiz.findMany({
        where,
        select: QUIZ_SELECT,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.quiz.count({ where }),
    ]);
    return { items, total };
  }

  async findQuizMetadataById(tx: PrismaTransactionClient, id: string) {
    // Returns safe quiz metadata WITHOUT questions or answer keys (pre-attempt student view)
    return tx.quiz.findFirst({
      where: { id, deletedAt: null },
      select: {
        ...QUIZ_SELECT,
        _count: {
          select: {
            questions: true,
          },
        },
      },
    });
  }

  async findQuizByIdStudentSafe(tx: PrismaTransactionClient, id: string) {
    // Strictly NEVER selects QuizQuestionAnswer (defense-in-depth alongside rls_quiz_answer_select)
    return tx.quiz.findFirst({
      where: { id, deletedAt: null },
      select: {
        ...QUIZ_SELECT,
        questions: {
          orderBy: { orderIndex: "asc" },
          select: STUDENT_SAFE_QUESTION_SELECT,
        },
      },
    });
  }

  async findQuizByIdForTeacher(tx: PrismaTransactionClient, id: string, tenantId: string) {
    return tx.quiz.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: {
        ...QUIZ_SELECT,
        questions: {
          orderBy: { orderIndex: "asc" },
          select: {
            ...STUDENT_SAFE_QUESTION_SELECT,
            answer: {
              select: {
                id: true,
                correctAnswerJson: true,
                explanation: true,
              },
            },
          },
        },
      },
    });
  }

  async findOwnedQuiz(tx: PrismaTransactionClient, id: string, tenantId: string) {
    return tx.quiz.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: { id: true, tenantId: true, courseId: true, status: true },
    });
  }

  async createQuiz(tx: PrismaTransactionClient, tenantId: string, teacherId: string, input: CreateQuizInput) {
    return tx.quiz.create({
      data: {
        tenantId,
        courseId: input.courseId,
        teacherId,
        title: input.title,
        description: input.description ?? null,
        topicName: input.topicName ?? null,
        durationMinutes: input.durationMinutes,
        maxAttempts: input.maxAttempts,
        maxMarks: input.maxMarks,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        status: input.status,
      },
      select: QUIZ_SELECT,
    });
  }

  async updateQuiz(tx: PrismaTransactionClient, id: string, input: UpdateQuizInput) {
    return tx.quiz.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.topicName !== undefined ? { topicName: input.topicName } : {}),
        ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
        ...(input.maxAttempts !== undefined ? { maxAttempts: input.maxAttempts } : {}),
        ...(input.maxMarks !== undefined ? { maxMarks: input.maxMarks } : {}),
        ...(input.dueDate !== undefined ? { dueDate: input.dueDate ? new Date(input.dueDate) : null } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      select: QUIZ_SELECT,
    });
  }

  async countAttemptsForQuiz(tx: PrismaTransactionClient, quizId: string, tenantId: string) {
    return tx.quizAttempt.count({ where: { quizId, tenantId } });
  }

  async countStudentAttemptsForQuiz(tx: PrismaTransactionClient, quizId: string, studentId: string) {
    return tx.quizAttempt.count({ where: { quizId, studentId } });
  }

  /**
   * B7.3: Authoritative server-side QuizAttemptSession start/resume via SECURITY DEFINER.
   * Returns null only on pre-000010 databases so rolling deploys / pre-Gate-B test suites remain compatible.
   */
  async startOrResumeAttemptSession(
    tx: PrismaTransactionClient,
    quizId: string
  ): Promise<{
    sessionId: string;
    attemptNumber: number;
    submissionKey: string;
    startedAt: Date;
    expiresAt: Date;
    resumed: boolean;
  } | null> {
    const readyRows = await tx.$queryRaw<Array<{ ready: boolean }>>`
      SELECT pg_catalog.to_regprocedure('security_internal.start_or_resume_quiz_attempt_session(uuid)') IS NOT NULL AS ready
    `;
    if (!readyRows[0]?.ready) {
      return null;
    }
    const rows = await tx.$queryRaw<
      Array<{
        session_id: string;
        attempt_number: number;
        submission_key: string;
        started_at: Date;
        expires_at: Date;
        resumed: boolean;
      }>
    >`
      SELECT session_id, attempt_number, submission_key, started_at, expires_at, resumed
      FROM security_internal.start_or_resume_quiz_attempt_session(${quizId}::uuid)
    `;
    const row = rows[0];
    if (!row) {
      throw new Error("start_or_resume_quiz_attempt_session returned no rows");
    }
    return {
      sessionId: row.session_id,
      attemptNumber: Number(row.attempt_number),
      submissionKey: row.submission_key,
      startedAt: new Date(row.started_at),
      expiresAt: new Date(row.expires_at),
      resumed: Boolean(row.resumed),
    };
  }

  async softDeleteQuiz(tx: PrismaTransactionClient, id: string) {
    return tx.quiz.update({
      where: { id },
      data: { deletedAt: new Date(), status: AssignmentStatus.ARCHIVED },
      select: { id: true, deletedAt: true, status: true },
    });
  }

  // ---- Questions + Isolated Answer Keys ----

  async createQuestionWithAnswer(
    tx: PrismaTransactionClient,
    tenantId: string,
    quizId: string,
    input: CreateQuizQuestionInput
  ) {
    const question = await tx.quizQuestion.create({
      data: {
        tenantId,
        quizId,
        orderIndex: input.orderIndex,
        questionType: input.questionType,
        prompt: input.prompt,
        optionsJson: input.optionsJson !== undefined ? (input.optionsJson as Prisma.InputJsonValue) : Prisma.JsonNull,
        marks: input.marks,
      },
      select: STUDENT_SAFE_QUESTION_SELECT,
    });

    const answer = await tx.quizQuestionAnswer.create({
      data: {
        tenantId,
        questionId: question.id,
        correctAnswerJson: input.correctAnswerJson as Prisma.InputJsonValue,
        explanation: input.explanation ?? null,
      },
      select: { id: true, correctAnswerJson: true, explanation: true },
    });

    return { ...question, answer };
  }

  async findOwnedQuestion(tx: PrismaTransactionClient, questionId: string, quizId: string, tenantId: string) {
    return tx.quizQuestion.findFirst({
      where: { id: questionId, quizId, tenantId },
      select: { id: true, quizId: true, tenantId: true },
    });
  }

  async updateQuestionWithAnswer(
    tx: PrismaTransactionClient,
    tenantId: string,
    questionId: string,
    input: UpdateQuizQuestionInput
  ) {
    const question = await tx.quizQuestion.update({
      where: { id: questionId },
      data: {
        ...(input.orderIndex !== undefined ? { orderIndex: input.orderIndex } : {}),
        ...(input.questionType !== undefined ? { questionType: input.questionType } : {}),
        ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
        ...(input.optionsJson !== undefined
          ? { optionsJson: input.optionsJson === null ? Prisma.JsonNull : (input.optionsJson as Prisma.InputJsonValue) }
          : {}),
        ...(input.marks !== undefined ? { marks: input.marks } : {}),
      },
      select: STUDENT_SAFE_QUESTION_SELECT,
    });

    let answer = await tx.quizQuestionAnswer.findUnique({
      where: { questionId },
      select: { id: true, correctAnswerJson: true, explanation: true },
    });

    if (input.correctAnswerJson !== undefined || input.explanation !== undefined) {
      answer = answer
        ? await tx.quizQuestionAnswer.update({
            where: { questionId },
            data: {
              ...(input.correctAnswerJson !== undefined
                ? { correctAnswerJson: input.correctAnswerJson as Prisma.InputJsonValue }
                : {}),
              ...(input.explanation !== undefined ? { explanation: input.explanation } : {}),
            },
            select: { id: true, correctAnswerJson: true, explanation: true },
          })
        : await tx.quizQuestionAnswer.create({
            data: {
              tenantId,
              questionId,
              correctAnswerJson: input.correctAnswerJson as Prisma.InputJsonValue,
              explanation: input.explanation ?? null,
            },
            select: { id: true, correctAnswerJson: true, explanation: true },
          });
    }

    return { ...question, answer };
  }

  async deleteQuestion(tx: PrismaTransactionClient, questionId: string) {
    await tx.quizQuestion.delete({ where: { id: questionId } });
    return { id: questionId, deleted: true };
  }

  async listAttempts(
    tx: PrismaTransactionClient,
    params: { quizId: string; skip: number; take: number; studentId?: string }
  ) {
    const where = {
      quizId: params.quizId,
      ...(params.studentId ? { studentId: params.studentId } : {}),
    };
    const [items, total] = await Promise.all([
      tx.quizAttempt.findMany({
        where,
        select: ATTEMPT_SELECT,
        orderBy: { attemptNumber: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.quizAttempt.count({ where }),
    ]);
    return { items, total };
  }
}
