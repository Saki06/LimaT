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

  async getAnalytics(db: DbClient, filters?: { search?: string; status?: string }) {
    const [total, pending, verified, rejected, activeOffers, redeemedAssignments, allReferrals] =
      await Promise.all([
        db.studentReferral.count(),
        db.studentReferral.count({ where: { status: ReferralStatus.PENDING } }),
        db.studentReferral.count({ where: { status: ReferralStatus.VERIFIED } }),
        db.studentReferral.count({ where: { status: ReferralStatus.REJECTED } }),
        db.referralOffer.count({ where: { status: "ACTIVE" } }),
        db.referralOfferAssignment.count({ where: { status: ReferralAssignmentStatus.REDEEMED } }),
        db.studentReferral.findMany({
          include: {
            referrer: {
              select: {
                id: true,
                referralCode: true,
                user: { select: { firstName: true, lastName: true, email: true } },
              },
            },
            referred: {
              select: {
                id: true,
                referralCode: true,
                user: { select: { firstName: true, lastName: true, email: true } },
              },
            },
          },
          orderBy: { createdAt: "desc" },
        }),
      ]);

    const statusFilter = filters?.status?.trim().toUpperCase();
    const searchFilter = filters?.search?.trim().toLowerCase();

    const filteredReferrals = allReferrals
      .filter((r) => {
        if (statusFilter && r.status !== statusFilter) return false;
        if (searchFilter) {
          const haystack = [
            r.referrer?.referralCode,
            r.referrer?.user?.firstName,
            r.referrer?.user?.lastName,
            r.referrer?.user?.email,
            r.referred?.user?.firstName,
            r.referred?.user?.lastName,
            r.referred?.user?.email,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(searchFilter)) return false;
        }
        return true;
      })
      .map((r) => ({
        id: r.id,
        referrer: r.referrer,
        referred: r.referred,
        referralCode: r.referrer?.referralCode ?? "",
        status: r.status,
        verifiedAt: r.verifiedAt,
        createdAt: r.createdAt,
      }));

    // Build Top Referrers leaderboard from verified referrals
    const leaderboardMap = new Map<
      string,
      {
        student: { id: string; referralCode: string; user: { firstName: string; lastName: string } };
        verifiedReferrals: number;
      }
    >();
    for (const r of allReferrals) {
      if (r.status !== ReferralStatus.VERIFIED || !r.referrer) continue;
      const existing = leaderboardMap.get(r.referrer.id);
      if (existing) {
        existing.verifiedReferrals += 1;
      } else {
        leaderboardMap.set(r.referrer.id, {
          student: {
            id: r.referrer.id,
            referralCode: r.referrer.referralCode,
            user: {
              firstName: r.referrer.user.firstName,
              lastName: r.referrer.user.lastName,
            },
          },
          verifiedReferrals: 1,
        });
      }
    }
    const leaderboard = Array.from(leaderboardMap.values())
      .sort((a, b) => b.verifiedReferrals - a.verifiedReferrals)
      .slice(0, 10);

    return {
      total,
      pending,
      verified,
      rejected,
      activeOffers,
      redeemedAssignments,
      analytics: {
        totalReferrals: total,
        pendingCount: pending,
        verifiedCount: verified,
        rejectedCount: rejected,
      },
      referrals: filteredReferrals,
      leaderboard,
    };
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
