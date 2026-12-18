import { PrismaClient, ReferralStatus } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { PrismaTransactionClient } from "../../database/prisma";
import { ReferralsRepository } from "./referrals.repository";
import {
  AssignReferralOfferInput,
  CreateReferralOfferInput,
  UpdateReferralOfferInput,
  UpsertReferralSettingsInput,
} from "./referrals.schemas";

export class ReferralsService {
  constructor(private readonly repo: ReferralsRepository) {}

  async getMyReferralSummary(tx: PrismaTransactionClient, userId: string) {
    const student = await this.repo.findStudentProfileByUserId(tx, userId);
    if (!student) {
      throw AppError.forbidden("Student profile required", "STUDENT_PROFILE_REQUIRED");
    }
    const [referrals, assignments, settings] = await Promise.all([
      this.repo.listStudentReferrals(tx, student.id),
      this.repo.listStudentOfferAssignments(tx, student.id),
      this.repo.getSettings(tx, student.tenantId),
    ]);
    const verifiedCount = referrals.filter((r) => r.status === ReferralStatus.VERIFIED).length;
    const pendingCount = referrals.filter((r) => r.status === ReferralStatus.PENDING).length;
    return {
      referralCode: student.referralCode,
      programEnabled: settings?.referralProgramEnabled ?? true,
      rewardThreshold: settings?.rewardThreshold ?? 10,
      stats: {
        total: referrals.length,
        verified: verifiedCount,
        pending: pendingCount,
      },
      referrals,
      offerAssignments: assignments,
    };
  }

  async getAdminSettings(db: PrismaClient, tenantId?: string) {
    return this.repo.getSettings(db, tenantId);
  }

  async upsertAdminSettings(db: PrismaClient, input: UpsertReferralSettingsInput) {
    return this.repo.upsertSettings(db, input);
  }

  async getAnalytics(db: PrismaClient, filters?: { search?: string; status?: string }) {
    return this.repo.getAnalytics(db, filters);
  }

  async listOffers(db: PrismaClient) {
    return this.repo.listOffers(db);
  }

  async createOffer(db: PrismaClient, input: CreateReferralOfferInput) {
    return this.repo.createOffer(db, input);
  }

  async updateOffer(db: PrismaClient, id: string, input: UpdateReferralOfferInput) {
    return this.repo.updateOffer(db, id, input);
  }

  async assignOffer(db: PrismaClient, input: AssignReferralOfferInput) {
    return this.repo.assignOffer(db, input);
  }

  async redeemAssignment(db: PrismaClient, id: string) {
    return this.repo.redeemAssignment(db, id);
  }
}
