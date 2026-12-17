import {
  AssignmentStatus,
  FileAssetCategory,
  FileAssetStatus,
  SubmissionStatus,
} from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import { CreateAssignmentInput, UpdateAssignmentInput } from "./assignments.schemas";

const ASSIGNMENT_SELECT = {
  id: true,
  tenantId: true,
  courseId: true,
  teacherId: true,
  title: true,
  description: true,
  topicName: true,
  subjectName: true,
  maxMarks: true,
  dueDate: true,
  status: true,
  attachmentFileAssetId: true,
  createdAt: true,
  updatedAt: true,
} as const;

const SUBMISSION_SELECT = {
  id: true,
  tenantId: true,
  assignmentId: true,
  studentId: true,
  textContent: true,
  submissionFileAssetId: true,
  status: true,
  marksObtained: true,
  teacherFeedback: true,
  submittedAt: true,
  markedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class AssignmentsRepository {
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

  async findValidatedAttachmentFile(tx: PrismaTransactionClient, fileAssetId: string, tenantId: string) {
    return tx.fileAsset.findFirst({
      where: {
        id: fileAssetId,
        tenantId,
        category: FileAssetCategory.ASSIGNMENT_ATTACHMENT,
        status: FileAssetStatus.AVAILABLE,
        deletedAt: null,
      },
      select: { id: true, tenantId: true },
    });
  }

  async findValidatedSubmissionFile(
    tx: PrismaTransactionClient,
    fileAssetId: string,
    uploaderId: string,
    expectedTenantId: string
  ) {
    return tx.fileAsset.findFirst({
      where: {
        id: fileAssetId,
        uploaderId,
        tenantId: expectedTenantId,
        category: FileAssetCategory.ASSIGNMENT_SUBMISSION,
        status: FileAssetStatus.AVAILABLE,
        deletedAt: null,
      },
      select: { id: true, tenantId: true },
    });
  }

  async listAssignments(
    tx: PrismaTransactionClient,
    params: { skip: number; take: number; courseId?: string; status?: AssignmentStatus }
  ) {
    const where = {
      deletedAt: null,
      ...(params.courseId ? { courseId: params.courseId } : {}),
      ...(params.status ? { status: params.status } : {}),
    };
    const [items, total] = await Promise.all([
      tx.assignment.findMany({
        where,
        select: ASSIGNMENT_SELECT,
        orderBy: { dueDate: "asc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.assignment.count({ where }),
    ]);
    return { items, total };
  }

  async findAssignmentById(tx: PrismaTransactionClient, id: string) {
    return tx.assignment.findFirst({
      where: { id, deletedAt: null },
      select: ASSIGNMENT_SELECT,
    });
  }

  async findOwnedAssignment(tx: PrismaTransactionClient, id: string, tenantId: string) {
    return tx.assignment.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: { id: true, tenantId: true, courseId: true, maxMarks: true, dueDate: true, status: true },
    });
  }

  async createAssignment(
    tx: PrismaTransactionClient,
    tenantId: string,
    teacherId: string,
    input: CreateAssignmentInput
  ) {
    return tx.assignment.create({
      data: {
        tenantId,
        courseId: input.courseId,
        teacherId,
        title: input.title,
        description: input.description ?? null,
        topicName: input.topicName ?? null,
        subjectName: input.subjectName ?? null,
        maxMarks: input.maxMarks,
        dueDate: new Date(input.dueDate),
        status: input.status,
        attachmentFileAssetId: input.attachmentFileAssetId ?? null,
      },
      select: ASSIGNMENT_SELECT,
    });
  }

  async updateAssignment(tx: PrismaTransactionClient, id: string, input: UpdateAssignmentInput) {
    return tx.assignment.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.topicName !== undefined ? { topicName: input.topicName } : {}),
        ...(input.subjectName !== undefined ? { subjectName: input.subjectName } : {}),
        ...(input.maxMarks !== undefined ? { maxMarks: input.maxMarks } : {}),
        ...(input.dueDate !== undefined ? { dueDate: new Date(input.dueDate) } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.attachmentFileAssetId !== undefined ? { attachmentFileAssetId: input.attachmentFileAssetId } : {}),
      },
      select: ASSIGNMENT_SELECT,
    });
  }

  async countSubmissionsForAssignment(tx: PrismaTransactionClient, assignmentId: string, tenantId: string) {
    return tx.assignmentSubmission.count({
      where: { assignmentId, tenantId },
    });
  }

  async softDeleteAssignment(tx: PrismaTransactionClient, id: string) {
    return tx.assignment.update({
      where: { id },
      data: { deletedAt: new Date(), status: AssignmentStatus.ARCHIVED },
      select: { id: true, deletedAt: true, status: true },
    });
  }

  // ---- Submissions (Concurrency-safe via pg_advisory_xact_lock & FOR UPDATE) ----

  async acquireSubmissionAdvisoryLock(tx: PrismaTransactionClient, studentId: string, assignmentId: string) {
    await tx.$executeRaw`
      SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(${`assignment_sub:${studentId}:${assignmentId}`}))
    `;
  }

  async findStudentSubmission(tx: PrismaTransactionClient, assignmentId: string, studentId: string) {
    return tx.assignmentSubmission.findFirst({
      where: { assignmentId, studentId },
      select: SUBMISSION_SELECT,
    });
  }

  async createSubmission(
    tx: PrismaTransactionClient,
    params: {
      tenantId: string;
      assignmentId: string;
      studentId: string;
      textContent: string | null;
      submissionFileAssetId: string | null;
    }
  ) {
    return tx.assignmentSubmission.create({
      data: {
        tenantId: params.tenantId,
        assignmentId: params.assignmentId,
        studentId: params.studentId,
        textContent: params.textContent,
        submissionFileAssetId: params.submissionFileAssetId,
        status: SubmissionStatus.SUBMITTED,
        submittedAt: new Date(),
      },
      select: SUBMISSION_SELECT,
    });
  }

  async updateStudentSubmission(
    tx: PrismaTransactionClient,
    submissionId: string,
    params: { textContent: string | null; submissionFileAssetId: string | null }
  ) {
    // Only updates student-writable columns permitted by trg_enforce_assignment_submission_update
    return tx.assignmentSubmission.update({
      where: { id: submissionId },
      data: {
        textContent: params.textContent,
        submissionFileAssetId: params.submissionFileAssetId,
        status: SubmissionStatus.SUBMITTED,
        submittedAt: new Date(),
      },
      select: SUBMISSION_SELECT,
    });
  }

  async listSubmissions(
    tx: PrismaTransactionClient,
    params: {
      assignmentId: string;
      skip: number;
      take: number;
      studentId?: string;
      status?: SubmissionStatus;
    }
  ) {
    const where = {
      assignmentId: params.assignmentId,
      ...(params.studentId ? { studentId: params.studentId } : {}),
      ...(params.status ? { status: params.status } : {}),
    };
    const [items, total] = await Promise.all([
      tx.assignmentSubmission.findMany({
        where,
        select: SUBMISSION_SELECT,
        orderBy: { submittedAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.assignmentSubmission.count({ where }),
    ]);
    return { items, total };
  }

  async lockOwnedSubmissionForGrading(
    tx: PrismaTransactionClient,
    submissionId: string,
    assignmentId: string,
    tenantId: string
  ) {
    const rows = await tx.$queryRaw<Array<{ id: string; status: SubmissionStatus }>>`
      SELECT id::text, status
        FROM public."AssignmentSubmission"
       WHERE id = ${submissionId}::uuid
         AND assignment_id = ${assignmentId}::uuid
         AND tenant_id = ${tenantId}::uuid
       FOR UPDATE
    `;
    return rows[0] ?? null;
  }

  async gradeSubmission(
    tx: PrismaTransactionClient,
    submissionId: string,
    params: { marksObtained: number; teacherFeedback: string | null; status: SubmissionStatus }
  ) {
    // Only updates grading columns permitted by trg_enforce_assignment_submission_update
    return tx.assignmentSubmission.update({
      where: { id: submissionId },
      data: {
        marksObtained: params.marksObtained,
        teacherFeedback: params.teacherFeedback,
        status: params.status,
        markedAt: new Date(),
      },
      select: SUBMISSION_SELECT,
    });
  }
}
