import { PrismaClient, ReferralAssignmentStatus, ReferralStatus } from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import {
  AssignReferralOfferInput,
  CreateReferralOfferInput,
  UpdateReferralOfferInput,
  UpsertReferralSettingsInput,
} from "./referrals.schemas";

type DbClient = PrismaClient | PrismaTransactionClient;

export class ReferralsRepository {
  async findStudentProfileByUserId(tx: PrismaTransactionClient, userId: string) {
    return tx.studentProfile.findFirst({
      where: { userId, deletedAt: null },
      select: { id: true, tenantId: true, referralCode: true },
    });
  }

  async listStudentReferrals(tx: PrismaTransactionClient, referrerStudentId: string) {
    return tx.studentReferral.findMany({
      where: { referrerStudentId },
      select: {
        id: true,
        referredStudentId: true,
        status: true,
        verifiedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async listStudentOfferAssignments(tx: PrismaTransactionClient, studentId: string) {
    return tx.referralOfferAssignment.findMany({
      where: { studentId },
      include: {
        offer: {
          select: { id: true, title: true, description: true, status: true, validUntil: true },
        },
      },
      orderBy: { assignedAt: "desc" },
    });
  }

  async getSettings(db: DbClient, tenantId?: string) {
    if (tenantId) {
      return db.referralSettings.findUnique({ where: { tenantId } });
    }
    return db.referralSettings.findFirst();
  }

  async upsertSettings(db: DbClient, input: UpsertReferralSettingsInput) {
    return db.referralSettings.upsert({
      where: { tenantId: input.tenantId },
      create: {
        tenantId: input.tenantId,
        referralProgramEnabled: input.referralProgramEnabled,
        rewardThreshold: input.rewardThreshold,
      },
      update: {
        referralProgramEnabled: input.referralProgramEnabled,
        rewardThreshold: input.rewardThreshold,
      },
    });
  }

  async getAnalytics(db: DbClient) {
    const [total, pending, verified, activeOffers, redeemedAssignments] = await Promise.all([
      db.studentReferral.count(),
      db.studentReferral.count({ where: { status: ReferralStatus.PENDING } }),
      db.studentReferral.count({ where: { status: ReferralStatus.VERIFIED } }),
      db.referralOffer.count({ where: { status: "ACTIVE" } }),
      db.referralOfferAssignment.count({ where: { status: ReferralAssignmentStatus.REDEEMED } }),
    ]);
    return { total, pending, verified, activeOffers, redeemedAssignments };
  }

  async listOffers(db: DbClient) {
    return db.referralOffer.findMany({
      orderBy: { createdAt: "desc" },
    });
  }

  async createOffer(db: DbClient, input: CreateReferralOfferInput) {
    return db.referralOffer.create({
      data: {
        tenantId: input.tenantId,
        title: input.title,
        description: input.description ?? null,
        status: input.status,
        validUntil: input.validUntil ? new Date(input.validUntil) : null,
      },
    });
  }

  async updateOffer(db: DbClient, id: string, input: UpdateReferralOfferInput) {
    return db.referralOffer.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.validUntil !== undefined ? { validUntil: input.validUntil ? new Date(input.validUntil) : null } : {}),
      },
    });
  }

  async assignOffer(db: DbClient, input: AssignReferralOfferInput) {
    return db.referralOfferAssignment.create({
      data: {
        tenantId: input.tenantId,
        studentId: input.studentId,
        offerId: input.offerId,
        status: ReferralAssignmentStatus.ASSIGNED,
      },
    });
  }

  async redeemAssignment(db: DbClient, id: string) {
    return db.referralOfferAssignment.update({
      where: { id },
      data: {
        status: ReferralAssignmentStatus.REDEEMED,
        redeemedAt: new Date(),
      },
    });
  }
}
