import { LinkStatus } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import { UpdateParentProfileInput } from "./parents.schemas";

const PARENT_SELECT = {
  id: true,
  tenantId: true,
  userId: true,
  phoneNumber: true,
  dob: true,
  gender: true,
  medium: true,
  address: true,
  bio: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class ParentsRepository {
  async findByUserId(tx: PrismaTransactionClient, userId: string) {
    return tx.parentProfile.findFirst({
      where: { userId, deletedAt: null },
      select: PARENT_SELECT,
    });
  }

  async updateOwnProfile(tx: PrismaTransactionClient, parentId: string, input: UpdateParentProfileInput) {
    return tx.parentProfile.update({
      where: { id: parentId },
      data: {
        ...(input.phoneNumber !== undefined ? { phoneNumber: input.phoneNumber } : {}),
        ...(input.dob !== undefined ? { dob: input.dob } : {}),
        ...(input.gender !== undefined ? { gender: input.gender } : {}),
        ...(input.medium !== undefined ? { medium: input.medium } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
      },
      select: PARENT_SELECT,
    });
  }

  async listLinks(tx: PrismaTransactionClient, parentId: string) {
    return tx.parentStudentLink.findMany({
      where: { parentId },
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

  async listActiveLinkedChildren(tx: PrismaTransactionClient) {
    // PostgreSQL RLS on StudentProfile restricts PARENT SELECT strictly to students with ACTIVE ParentStudentLink
    return tx.studentProfile.findMany({
      where: { deletedAt: null },
      take: 100,
      select: {
        id: true,
        studentIdNo: true,
        gradeLevel: true,
        medium: true,
        district: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async createPendingLink(tx: PrismaTransactionClient, params: { tenantId: string; parentId: string; studentId: string }) {
    return tx.parentStudentLink.create({
      data: {
        tenantId: params.tenantId,
        parentId: params.parentId,
        studentId: params.studentId,
        status: LinkStatus.PENDING,
      },
      select: {
        id: true,
        parentId: true,
        studentId: true,
        status: true,
        requestedAt: true,
      },
    });
  }

  async findOwnLink(tx: PrismaTransactionClient, linkId: string, parentId: string) {
    return tx.parentStudentLink.findFirst({
      where: { id: linkId, parentId },
    });
  }

  async revokeLink(tx: PrismaTransactionClient, linkId: string, revokedByUserId: string) {
    return tx.parentStudentLink.update({
      where: { id: linkId },
      data: {
        status: LinkStatus.REVOKED,
        revokedAt: new Date(),
        revokedByUserId,
      },
      select: {
        id: true,
        parentId: true,
        studentId: true,
        status: true,
        revokedAt: true,
      },
    });
  }
}
