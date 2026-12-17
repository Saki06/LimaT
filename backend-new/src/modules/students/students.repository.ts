import { LinkStatus } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import { UpdateStudentProfileInput } from "./students.schemas";

const STUDENT_SELECT = {
  id: true,
  tenantId: true,
  userId: true,
  studentIdNo: true,
  referralCode: true,
  phoneNumber: true,
  gradeLevel: true,
  section: true,
  medium: true,
  district: true,
  dob: true,
  gender: true,
  address: true,
  bio: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class StudentsRepository {
  async findByUserId(tx: PrismaTransactionClient, userId: string) {
    return tx.studentProfile.findFirst({
      where: { userId, deletedAt: null },
      select: STUDENT_SELECT,
    });
  }

  async findById(tx: PrismaTransactionClient, id: string) {
    return tx.studentProfile.findFirst({
      where: { id, deletedAt: null },
      select: STUDENT_SELECT,
    });
  }

  async updateOwnProfile(tx: PrismaTransactionClient, studentId: string, input: UpdateStudentProfileInput) {
    return tx.studentProfile.update({
      where: { id: studentId },
      data: {
        ...(input.phoneNumber !== undefined ? { phoneNumber: input.phoneNumber } : {}),
        ...(input.gradeLevel !== undefined ? { gradeLevel: input.gradeLevel } : {}),
        ...(input.section !== undefined ? { section: input.section } : {}),
        ...(input.medium !== undefined ? { medium: input.medium } : {}),
        ...(input.district !== undefined ? { district: input.district } : {}),
        ...(input.dob !== undefined ? { dob: input.dob } : {}),
        ...(input.gender !== undefined ? { gender: input.gender } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
      },
      select: STUDENT_SELECT,
    });
  }

  async listAuthorizedStudents(tx: PrismaTransactionClient, params: { skip: number; take: number }) {
    // PostgreSQL RLS automatically scopes results to:
    //   TEACHER -> students enrolled/subscribed in teacher's verified tenant
    //   PARENT  -> students linked via ACTIVE ParentStudentLink
    //   STUDENT -> self only
    const where = { deletedAt: null };
    const [items, total] = await Promise.all([
      tx.studentProfile.findMany({
        where,
        select: STUDENT_SELECT,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.studentProfile.count({ where }),
    ]);
    return { items, total };
  }

  async listGuardianLinks(tx: PrismaTransactionClient, studentId: string) {
    return tx.parentStudentLink.findMany({
      where: { studentId },
      orderBy: { requestedAt: "desc" },
      take: 100,
      select: {
        id: true,
        parentId: true,
        studentId: true,
        status: true,
        requestedAt: true,
        respondedAt: true,
        revokedAt: true,
      },
    });
  }

  async findGuardianLinkById(tx: PrismaTransactionClient, linkId: string, studentId: string) {
    return tx.parentStudentLink.findFirst({
      where: { id: linkId, studentId },
    });
  }

  async updateGuardianLinkStatus(
    tx: PrismaTransactionClient,
    linkId: string,
    status: LinkStatus,
    actorUserId: string
  ) {
    const now = new Date();
    return tx.parentStudentLink.update({
      where: { id: linkId },
      data: {
        status,
        ...(status === LinkStatus.ACTIVE || status === LinkStatus.REJECTED ? { respondedAt: now } : {}),
        ...(status === LinkStatus.REVOKED ? { revokedAt: now, revokedByUserId: actorUserId } : {}),
      },
      select: {
        id: true,
        parentId: true,
        studentId: true,
        status: true,
        requestedAt: true,
        respondedAt: true,
        revokedAt: true,
      },
    });
  }
}
