import { AssignmentStatus, Role, SubmissionStatus } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { AssignmentsRepository } from "./assignments.repository";
import {
  CreateAssignmentInput,
  GradeSubmissionInput,
  ListAssignmentsQuery,
  ListSubmissionsQuery,
  SubmitAssignmentInput,
  UpdateAssignmentInput,
} from "./assignments.schemas";

export class AssignmentsService {
  constructor(private readonly repo: AssignmentsRepository) {}

  async listAssignments(
    tx: PrismaTransactionClient,
    actor: { role: Role },
    query: ListAssignmentsQuery
  ) {
    if (actor.role === Role.PARENT) {
      const linked = await this.repo.getTargetStudentIds(tx);
      if (linked.length === 0) {
        throw AppError.forbidden("Parent must have an active linked student", "NO_LINKED_STUDENTS");
      }
    }
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listAssignments(tx, {
      skip: pg.skip,
      take: pg.take,
      courseId: query.courseId,
      status: query.status,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getAssignmentById(tx: PrismaTransactionClient, actor: { role: Role }, id: string) {
    if (actor.role === Role.PARENT) {
      const linked = await this.repo.getTargetStudentIds(tx);
      if (linked.length === 0) {
        throw AppError.forbidden("Parent must have an active linked student", "NO_LINKED_STUDENTS");
      }
    }
    const assignment = await this.repo.findAssignmentById(tx, id);
    if (!assignment) {
      throw AppError.notFound("Assignment not found", "ASSIGNMENT_NOT_FOUND");
    }
    return assignment;
  }

  async createAssignment(
    tx: PrismaTransactionClient,
    userId: string,
    tenantId: string,
    input: CreateAssignmentInput
  ) {
    const teacherId = await this.repo.findTeacherProfileId(tx, userId, tenantId);
    if (!teacherId) {
      throw AppError.forbidden("Teacher profile required to create an assignment", "TEACHER_PROFILE_REQUIRED");
    }
    const ownedCourse = await this.repo.findOwnedCourse(tx, input.courseId, tenantId);
    if (!ownedCourse) {
      throw AppError.notFound("Course not found in your workspace", "COURSE_NOT_FOUND");
    }
    if (input.attachmentFileAssetId) {
      const file = await this.repo.findValidatedAttachmentFile(tx, input.attachmentFileAssetId, tenantId);
      if (!file) {
        throw AppError.badRequest(
          "Attachment FileAsset must be confirmed AVAILABLE and belong to your workspace",
          "INVALID_ATTACHMENT_FILE"
        );
      }
    }
    return this.repo.createAssignment(tx, tenantId, teacherId, input);
  }

  async updateAssignment(
    tx: PrismaTransactionClient,
    id: string,
    tenantId: string,
    input: UpdateAssignmentInput
  ) {
    const owned = await this.repo.findOwnedAssignment(tx, id, tenantId);
    if (!owned) {
      throw AppError.notFound("Assignment not found", "ASSIGNMENT_NOT_FOUND");
    }
    if (input.attachmentFileAssetId) {
      const file = await this.repo.findValidatedAttachmentFile(tx, input.attachmentFileAssetId, tenantId);
      if (!file) {
        throw AppError.badRequest(
          "Attachment FileAsset must be confirmed AVAILABLE and belong to your workspace",
          "INVALID_ATTACHMENT_FILE"
        );
      }
    }
    return this.repo.updateAssignment(tx, id, input);
  }

  async softDeleteAssignment(tx: PrismaTransactionClient, id: string, tenantId: string) {
    const owned = await this.repo.findOwnedAssignment(tx, id, tenantId);
    if (!owned) {
      throw AppError.notFound("Assignment not found", "ASSIGNMENT_NOT_FOUND");
    }
    const submissionCount = await this.repo.countSubmissionsForAssignment(tx, id, tenantId);
    if (submissionCount > 0) {
      throw AppError.conflict(
        "Cannot delete an assignment that has student submissions",
        "ASSIGNMENT_HAS_SUBMISSIONS"
      );
    }
    return this.repo.softDeleteAssignment(tx, id);
  }

  // ---- Student Submission & Resubmission ----

  async submitAssignment(
    tx: PrismaTransactionClient,
    actor: { userId: string },
    assignmentId: string,
    input: SubmitAssignmentInput
  ) {
    // RLS on Assignment enforces PUBLISHED, deleted_at IS NULL, and app_has_course_entitlement(course_id)
    const assignment = await this.repo.findAssignmentById(tx, assignmentId);
    if (!assignment || assignment.status !== AssignmentStatus.PUBLISHED) {
      throw AppError.notFound("Published assignment not found or you are not entitled to this course", "ASSIGNMENT_NOT_FOUND");
    }

    const entitled = await this.repo.hasCourseEntitlement(tx, assignment.courseId);
    if (!entitled) {
      throw AppError.forbidden("Active course entitlement is required to submit this assignment", "COURSE_ENTITLEMENT_REQUIRED");
    }

    // Enforce assignment deadline
    if (assignment.dueDate.getTime() < Date.now()) {
      throw AppError.badRequest("Assignment submission deadline has passed", "ASSIGNMENT_DEADLINE_PASSED");
    }

    // Validate confirmed submission FileAsset scoped to assignment.tenantId
    if (input.submissionFileAssetId) {
      const file = await this.repo.findValidatedSubmissionFile(
        tx,
        input.submissionFileAssetId,
        actor.userId,
        assignment.tenantId
      );
      if (!file) {
        throw AppError.badRequest(
          "Submission FileAsset must be uploaded, confirmed AVAILABLE, and scoped to the assignment tenant",
          "INVALID_SUBMISSION_FILE"
        );
      }
    }

    const studentId = await this.repo.findStudentProfileId(tx, actor.userId);
    if (!studentId) {
      throw AppError.forbidden("Student profile not found", "STUDENT_PROFILE_REQUIRED");
    }

    // Serialize concurrent submissions/resubmissions for (studentId, assignmentId)
    await this.repo.acquireSubmissionAdvisoryLock(tx, studentId, assignment.id);

    const existing = await this.repo.findStudentSubmission(tx, assignment.id, studentId);
    if (existing) {
      if (
        existing.status !== SubmissionStatus.NOT_SUBMITTED &&
        existing.status !== SubmissionStatus.SUBMITTED
      ) {
        throw AppError.conflict(
          "Cannot resubmit an assignment that has already been graded",
          "SUBMISSION_ALREADY_GRADED"
        );
      }
      const updated = await this.repo.updateStudentSubmission(tx, existing.id, {
        textContent: input.textContent ?? existing.textContent,
        submissionFileAssetId:
          input.submissionFileAssetId !== undefined ? input.submissionFileAssetId : existing.submissionFileAssetId,
      });
      return { submission: updated, resubmitted: true };
    }

    const created = await this.repo.createSubmission(tx, {
      tenantId: assignment.tenantId,
      assignmentId: assignment.id,
      studentId,
      textContent: input.textContent ?? null,
      submissionFileAssetId: input.submissionFileAssetId ?? null,
    });
    return { submission: created, resubmitted: false };
  }

  async listSubmissions(
    tx: PrismaTransactionClient,
    actor: { userId: string; role: Role; verifiedTenantId: string | null },
    assignmentId: string,
    query: ListSubmissionsQuery
  ) {
    const assignment = await this.repo.findAssignmentById(tx, assignmentId);
    if (!assignment) {
      throw AppError.notFound("Assignment not found", "ASSIGNMENT_NOT_FOUND");
    }

    let filterStudentId = query.studentId;

    if (actor.role === Role.STUDENT) {
      const ownStudentId = await this.repo.findStudentProfileId(tx, actor.userId);
      if (!ownStudentId) {
        throw AppError.forbidden("Student profile not found", "STUDENT_PROFILE_REQUIRED");
      }
      if (filterStudentId && filterStudentId !== ownStudentId) {
        throw AppError.forbidden("Students may only view their own submissions", "FORBIDDEN_STUDENT_SCOPE");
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
      if (!actor.verifiedTenantId || assignment.tenantId !== actor.verifiedTenantId) {
        throw AppError.notFound("Assignment not found", "ASSIGNMENT_NOT_FOUND");
      }
    }

    const pg = buildPagination(query);
    const { items, total } = await this.repo.listSubmissions(tx, {
      assignmentId,
      skip: pg.skip,
      take: pg.take,
      studentId: filterStudentId,
      status: query.status,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  // ---- Teacher Grading ----

  async gradeSubmission(
    tx: PrismaTransactionClient,
    assignmentId: string,
    submissionId: string,
    tenantId: string,
    input: GradeSubmissionInput
  ) {
    const ownedAssignment = await this.repo.findOwnedAssignment(tx, assignmentId, tenantId);
    if (!ownedAssignment) {
      throw AppError.notFound("Assignment not found in your workspace", "ASSIGNMENT_NOT_FOUND");
    }

    if (input.marksObtained > ownedAssignment.maxMarks) {
      throw AppError.badRequest(
        `marksObtained (${input.marksObtained}) cannot exceed assignment maxMarks (${ownedAssignment.maxMarks})`,
        "MARKS_EXCEED_MAX"
      );
    }

    const locked = await this.repo.lockOwnedSubmissionForGrading(tx, submissionId, assignmentId, tenantId);
    if (!locked) {
      throw AppError.notFound("Assignment submission not found in your workspace", "SUBMISSION_NOT_FOUND");
    }

    return this.repo.gradeSubmission(tx, submissionId, {
      marksObtained: input.marksObtained,
      teacherFeedback: input.teacherFeedback ?? null,
      status: input.status,
    });
  }
}
