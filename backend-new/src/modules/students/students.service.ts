import { LinkStatus } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { StudentsRepository } from "./students.repository";
import { ListStudentsQuery, RespondGuardianLinkInput, UpdateStudentProfileInput } from "./students.schemas";

export class StudentsService {
  constructor(private readonly repo: StudentsRepository) {}

  async getMyProfile(tx: PrismaTransactionClient, userId: string) {
    const profile = await this.repo.findByUserId(tx, userId);
    if (!profile) {
      throw AppError.notFound("Student profile not found", "STUDENT_NOT_FOUND");
    }
    return profile;
  }

  async updateMyProfile(tx: PrismaTransactionClient, userId: string, input: UpdateStudentProfileInput) {
    const existing = await this.repo.findByUserId(tx, userId);
    if (!existing) {
      throw AppError.notFound("Student profile not found", "STUDENT_NOT_FOUND");
    }
    return this.repo.updateOwnProfile(tx, existing.id, input);
  }

  async listStudents(tx: PrismaTransactionClient, query: ListStudentsQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listAuthorizedStudents(tx, { skip: pg.skip, take: pg.take });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getStudentById(tx: PrismaTransactionClient, id: string) {
    const student = await this.repo.findById(tx, id);
    if (!student) {
      throw AppError.notFound("Student not found", "STUDENT_NOT_FOUND");
    }
    return student;
  }

  async listMyGuardianRequests(tx: PrismaTransactionClient, userId: string) {
    const student = await this.getMyProfile(tx, userId);
    return this.repo.listGuardianLinks(tx, student.id);
  }

  async respondToGuardianRequest(
    tx: PrismaTransactionClient,
    userId: string,
    linkId: string,
    input: RespondGuardianLinkInput
  ) {
    const student = await this.getMyProfile(tx, userId);
    const link = await this.repo.findGuardianLinkById(tx, linkId, student.id);
    if (!link) {
      throw AppError.notFound("Guardian link request not found", "GUARDIAN_LINK_NOT_FOUND");
    }

    const nextStatus =
      input.action === "ACCEPT"
        ? LinkStatus.ACTIVE
        : input.action === "REJECT"
          ? LinkStatus.REJECTED
          : LinkStatus.REVOKED;

    // B1-L08: Validate state transition at service layer (mirrors DB trigger trg_enforce_parent_student_link_transition)
    if (
      (nextStatus === LinkStatus.ACTIVE || nextStatus === LinkStatus.REJECTED) &&
      link.status !== LinkStatus.PENDING
    ) {
      throw AppError.conflict(
        `Cannot transition guardian link from ${link.status} to ${nextStatus}`,
        "INVALID_LINK_TRANSITION"
      );
    }
    if (nextStatus === LinkStatus.REVOKED && link.status !== LinkStatus.ACTIVE) {
      throw AppError.conflict(
        `Cannot revoke guardian link in ${link.status} state`,
        "INVALID_LINK_TRANSITION"
      );
    }

    return this.repo.updateGuardianLinkStatus(tx, link.id, nextStatus, userId);
  }
}
