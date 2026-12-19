import crypto from "node:crypto";
import {
  EventStatus,
  LocationType,
  PaymentStatus,
  Prisma,
  PrismaClient,
  RegistrationStatus,
} from "../../../generated/prisma-client";
import { PrismaTransactionClient } from "../../database/prisma";
import {
  AddTeamMemberInput,
  CreateBracketInput,
  CreateBracketMatchInput,
  CreateDisciplineInput,
  CreateFixtureInput,
  CreateLiveMatchUpdateInput,
  CreateSportsEventInput,
  CreateSportsRegistrationInput,
  CreateSportsTeamInput,
  CreateTournamentInput,
  SubmitSportsPaymentInput,
  UpdateFixtureInput,
  UpdateFixtureResultInput,
  UpdateSportsEventInput,
  UpsertAthleteProfileInput,
} from "./sports.schemas";

type DbClient = PrismaClient | PrismaTransactionClient;

export class SportsRepository {
  async listLocations(db: DbClient, params: { type?: LocationType; parentLocationId?: string }) {
    return db.sportsLocation.findMany({
      where: {
        isActive: true,
        ...(params.type ? { type: params.type } : {}),
        ...(params.parentLocationId ? { parentLocationId: params.parentLocationId } : {}),
      },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    });
  }

  async listDisciplines(db: DbClient) {
    return db.sportsDiscipline.findMany({ orderBy: { name: "asc" } });
  }

  async createDiscipline(db: DbClient, input: CreateDisciplineInput) {
    return db.sportsDiscipline.create({ data: input });
  }

  async listEvents(db: DbClient, params: { skip: number; take: number; status?: EventStatus; sportType?: string }) {
    const where = {
      deletedAt: null,
      ...(params.status ? { status: params.status } : {}),
      ...(params.sportType ? { sportType: params.sportType } : {}),
    };
    const [items, total] = await Promise.all([
      db.sportsEvent.findMany({
        where,
        include: { discipline: true },
        orderBy: { startDate: "asc" },
        skip: params.skip,
        take: params.take,
      }),
      db.sportsEvent.count({ where }),
    ]);
    return { items, total };
  }

  async findEventById(db: DbClient, id: string) {
    return db.sportsEvent.findFirst({
      where: { id, deletedAt: null },
      include: { discipline: true },
    });
  }

  async createEvent(db: DbClient, input: CreateSportsEventInput) {
    return db.sportsEvent.create({
      data: {
        tenantId: input.tenantId,
        disciplineId: input.disciplineId ?? null,
        title: input.title,
        sportType: input.sportType,
        ageCategory: input.ageCategory ?? null,
        gender: input.gender ?? null,
        feeLkr: input.feeLkr,
        maxParticipants: input.maxParticipants ?? null,
        description: input.description ?? null,
        isTeamSport: input.isTeamSport,
        venue: input.venue,
        startDate: new Date(input.startDate),
        endDate: input.endDate ? new Date(input.endDate) : null,
        status: input.status,
        registrationOpenDate: input.registrationOpenDate ? new Date(input.registrationOpenDate) : null,
        registrationCloseDate: input.registrationCloseDate ? new Date(input.registrationCloseDate) : null,
      },
    });
  }

  async updateEvent(db: DbClient, id: string, input: UpdateSportsEventInput) {
    return db.sportsEvent.update({
      where: { id },
      data: {
        ...(input.disciplineId !== undefined ? { disciplineId: input.disciplineId } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.sportType !== undefined ? { sportType: input.sportType } : {}),
        ...(input.ageCategory !== undefined ? { ageCategory: input.ageCategory } : {}),
        ...(input.gender !== undefined ? { gender: input.gender } : {}),
        ...(input.feeLkr !== undefined ? { feeLkr: input.feeLkr } : {}),
        ...(input.maxParticipants !== undefined ? { maxParticipants: input.maxParticipants } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.isTeamSport !== undefined ? { isTeamSport: input.isTeamSport } : {}),
        ...(input.venue !== undefined ? { venue: input.venue } : {}),
        ...(input.startDate !== undefined ? { startDate: new Date(input.startDate) } : {}),
        ...(input.endDate !== undefined ? { endDate: input.endDate ? new Date(input.endDate) : null } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.registrationOpenDate !== undefined
          ? { registrationOpenDate: input.registrationOpenDate ? new Date(input.registrationOpenDate) : null }
          : {}),
        ...(input.registrationCloseDate !== undefined
          ? { registrationCloseDate: input.registrationCloseDate ? new Date(input.registrationCloseDate) : null }
          : {}),
      },
    });
  }

  async softDeleteEvent(db: DbClient, id: string) {
    return db.sportsEvent.update({
      where: { id },
      data: { deletedAt: new Date(), status: EventStatus.CANCELLED },
      select: { id: true, deletedAt: true, status: true },
    });
  }

  // ---- Registrations & Payments ----

  async createRegistration(
    tx: PrismaTransactionClient,
    tenantId: string,
    userId: string,
    eventFeeLkr: Prisma.Decimal,
    input: CreateSportsRegistrationInput
  ) {
    const regNo = `SPR-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    return tx.sportsRegistration.create({
      data: {
        tenantId,
        eventId: input.eventId,
        userId,
        jerseyNumber: input.jerseyNumber ?? null,
        roleInTeam: input.roleInTeam ?? null,
        notes: input.notes ?? null,
        registrationNumber: regNo,
        athleteDetails: input.athleteDetails ? (input.athleteDetails as Prisma.InputJsonValue) : Prisma.JsonNull,
        eventFeeLkr,
        totalAmountLkr: eventFeeLkr,
        status: RegistrationStatus.PENDING,
        paymentStatus: Number(eventFeeLkr) === 0 ? PaymentStatus.APPROVED : PaymentStatus.PENDING,
      },
    });
  }

  async listRegistrations(db: DbClient, userId?: string) {
    return db.sportsRegistration.findMany({
      where: userId ? { userId } : {},
      include: { event: { select: { id: true, title: true, sportType: true, startDate: true } }, payments: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async findRegistrationById(db: DbClient, id: string) {
    return db.sportsRegistration.findUnique({ where: { id } });
  }

  async updateRegistrationStatus(db: DbClient, id: string, status: RegistrationStatus, notes?: string) {
    return db.sportsRegistration.update({
      where: { id },
      data: { status, ...(notes !== undefined ? { notes } : {}) },
    });
  }

  async createPayment(tx: PrismaTransactionClient, tenantId: string, input: SubmitSportsPaymentInput) {
    return tx.sportsRegistrationPayment.create({
      data: {
        tenantId,
        registrationId: input.registrationId,
        amount: input.amount,
        paymentMethod: input.paymentMethod,
        status: input.slipFileAssetId ? PaymentStatus.SUBMITTED : PaymentStatus.PENDING,
        slipFileAssetId: input.slipFileAssetId ?? null,
        bankRefNo: input.bankRefNo ?? null,
        notes: input.notes ?? null,
        submittedAt: input.slipFileAssetId ? new Date() : null,
      },
    });
  }

  async listPaymentsForRegistration(db: DbClient, registrationId: string) {
    return db.sportsRegistrationPayment.findMany({
      where: { registrationId },
      orderBy: { createdAt: "desc" },
    });
  }

  async attachPaymentSlip(
    tx: PrismaTransactionClient,
    paymentId: string,
    userId: string,
    slipFileAssetId: string,
    bankRefNo?: string | null
  ) {
    const payment = await tx.sportsRegistrationPayment.findUnique({
      where: { id: paymentId },
      include: { registration: { select: { userId: true, tenantId: true } } },
    });
    if (!payment || payment.registration.userId !== userId) {
      return null;
    }
    const asset = await tx.fileAsset.findFirst({
      where: {
        id: slipFileAssetId,
        tenantId: payment.tenantId,
        category: "SPORTS_PAYMENT_EVIDENCE",
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!asset) {
      return null;
    }
    return tx.sportsRegistrationPayment.update({
      where: { id: paymentId },
      data: {
        slipFileAssetId,
        ...(bankRefNo !== undefined ? { bankRefNo } : {}),
        status: PaymentStatus.SUBMITTED,
        submittedAt: new Date(),
      },
    });
  }

  async listAdminPayments(
    db: DbClient,
    params: { status?: PaymentStatus; skip: number; take: number }
  ) {
    const where = params.status ? { status: params.status } : {};
    const [items, total] = await Promise.all([
      db.sportsRegistrationPayment.findMany({
        where,
        include: {
          registration: {
            select: {
              id: true,
              eventId: true,
              userId: true,
              status: true,
              event: { select: { id: true, title: true, sportType: true } },
              user: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      db.sportsRegistrationPayment.count({ where }),
    ]);
    return { items, total };
  }

  async reviewPayment(
    db: DbClient,
    id: string,
    decision: "APPROVE" | "REJECT",
    reviewerUserId: string,
    receiptNumber?: string,
    rejectedReason?: string
  ) {
    const now = new Date();
    const payment = await db.sportsRegistrationPayment.update({
      where: { id },
      data:
        decision === "APPROVE"
          ? {
              status: PaymentStatus.APPROVED,
              approvedAt: now,
              approvedBy: reviewerUserId,
              receiptNumber: receiptNumber ?? `RCP-${Date.now().toString(36).toUpperCase()}`,
            }
          : {
              status: PaymentStatus.REJECTED,
              rejectedAt: now,
              rejectedReason: rejectedReason ?? "Rejected by admin",
            },
    });
    await db.sportsRegistration.update({
      where: { id: payment.registrationId },
      data: {
        paymentStatus: decision === "APPROVE" ? PaymentStatus.APPROVED : PaymentStatus.REJECTED,
        ...(decision === "APPROVE" ? { status: RegistrationStatus.CONFIRMED } : {}),
      },
    });
    return payment;
  }

  // ---- Teams, Members, Invitations & Athlete Profile ----

  async listTeams(db: DbClient) {
    return db.sportsTeam.findMany({
      where: { deletedAt: null },
      include: { members: { where: { isActive: true } } },
      orderBy: { createdAt: "desc" },
    });
  }

  async findTeamById(db: DbClient, id: string) {
    return db.sportsTeam.findFirst({ where: { id, deletedAt: null } });
  }

  async createTeam(db: DbClient, input: CreateSportsTeamInput) {
    return db.sportsTeam.create({
      data: {
        tenantId: input.tenantId,
        sportName: input.sportName,
        name: input.name,
        coachName: input.coachName,
        coachId: input.coachId ?? null,
        trainingSchedule: input.trainingSchedule,
      },
    });
  }

  async addTeamMember(db: DbClient, tenantId: string, teamId: string, input: AddTeamMemberInput) {
    return db.sportsTeamMember.upsert({
      where: { teamId_userId: { teamId, userId: input.userId } },
      create: {
        tenantId,
        teamId,
        userId: input.userId,
        role: input.role,
        jerseyNumber: input.jerseyNumber ?? null,
        isActive: true,
      },
      update: {
        role: input.role,
        jerseyNumber: input.jerseyNumber ?? null,
        isActive: true,
        leftAt: null,
      },
    });
  }

  async createTeamInvitation(db: DbClient, tenantId: string, teamId: string, userId: string, expiresAt: Date) {
    const inviteCode = crypto.randomBytes(6).toString("hex").toUpperCase();
    return db.sportsTeamInvitation.create({
      data: {
        tenantId,
        teamId,
        userId,
        inviteCode,
        status: "PENDING",
        expiresAt,
      },
    });
  }

  async respondToInvitation(
    tx: PrismaTransactionClient,
    id: string,
    userId: string,
    decision: "ACCEPTED" | "REJECTED" | "DECLINED"
  ): Promise<
    | { status: "OK"; invitation: Awaited<ReturnType<PrismaTransactionClient["sportsTeamInvitation"]["findUniqueOrThrow"]>> }
    | { status: "NOT_FOUND" }
    | { status: "TEAM_DELETED" }
    | { status: "ALREADY_RESPONDED" }
    | { status: "EXPIRED" }
  > {
    const now = new Date();
    const persistedStatus = decision === "DECLINED" ? "REJECTED" : decision;
    const invite = await tx.sportsTeamInvitation.findFirst({
      where: { id, userId },
    });
    if (!invite) {
      return { status: "NOT_FOUND" };
    }
    const activeTeam = await tx.sportsTeam.findFirst({
      where: { id: invite.teamId, deletedAt: null },
      select: { id: true },
    });
    if (!activeTeam) {
      return { status: "TEAM_DELETED" };
    }
    if (invite.status !== "PENDING") {
      return { status: "ALREADY_RESPONDED" };
    }
    if (invite.expiresAt <= now) {
      return { status: "EXPIRED" };
    }
    // Atomic conditional update prevents concurrent duplicate or post-expiry responses
    const updated = await tx.sportsTeamInvitation.updateMany({
      where: {
        id: invite.id,
        userId,
        status: "PENDING",
        expiresAt: { gt: now },
      },
      data: { status: persistedStatus, respondedAt: now },
    });
    if (updated.count !== 1) {
      return { status: "ALREADY_RESPONDED" };
    }
    const invitation = await tx.sportsTeamInvitation.findUniqueOrThrow({ where: { id: invite.id } });
    return { status: "OK", invitation };
  }

  async getAthleteProfile(tx: PrismaTransactionClient, userId: string) {
    return tx.athleteProfile.findFirst({
      where: { userId, deletedAt: null },
    });
  }

  async upsertAthleteProfile(
    tx: PrismaTransactionClient,
    tenantId: string,
    userId: string,
    input: UpsertAthleteProfileInput
  ) {
    return tx.athleteProfile.upsert({
      where: { userId },
      create: {
        tenantId,
        userId,
        dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : null,
        gender: input.gender ?? null,
        schoolName: input.schoolName ?? null,
        province: input.province ?? null,
        district: input.district ?? null,
        heightCm: input.heightCm ?? null,
        weightKg: input.weightKg ?? null,
        bloodType: input.bloodType ?? null,
        emergencyContact: input.emergencyContact ?? null,
        sportsInterests: input.sportsInterests ?? [],
        isTeamInterested: input.isTeamInterested ?? false,
        bio: input.bio ?? null,
      },
      update: {
        ...(input.dateOfBirth !== undefined
          ? { dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : null }
          : {}),
        ...(input.gender !== undefined ? { gender: input.gender } : {}),
        ...(input.schoolName !== undefined ? { schoolName: input.schoolName } : {}),
        ...(input.province !== undefined ? { province: input.province } : {}),
        ...(input.district !== undefined ? { district: input.district } : {}),
        ...(input.heightCm !== undefined ? { heightCm: input.heightCm } : {}),
        ...(input.weightKg !== undefined ? { weightKg: input.weightKg } : {}),
        ...(input.bloodType !== undefined ? { bloodType: input.bloodType } : {}),
        ...(input.emergencyContact !== undefined ? { emergencyContact: input.emergencyContact } : {}),
        ...(input.sportsInterests !== undefined ? { sportsInterests: input.sportsInterests } : {}),
        ...(input.isTeamInterested !== undefined ? { isTeamInterested: input.isTeamInterested } : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
      },
    });
  }

  // ---- Tournaments, Brackets, Fixtures & Live Match Updates ----

  async listTournaments(db: DbClient) {
    return db.sportsTournament.findMany({
      include: { brackets: { include: { matches: true } } },
      orderBy: { startDate: "desc" },
    });
  }

  async findTournamentById(db: DbClient, id: string) {
    return db.sportsTournament.findUnique({ where: { id } });
  }

  async createTournament(db: DbClient, input: CreateTournamentInput) {
    return db.sportsTournament.create({
      data: {
        tenantId: input.tenantId,
        name: input.name,
        sportName: input.sportName,
        category: input.category,
        format: input.format,
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
        venue: input.venue,
        organizer: input.organizer,
        trophyTitle: input.trophyTitle,
        description: input.description,
        rules: input.rules ?? null,
      },
    });
  }

  async createBracket(db: DbClient, tenantId: string, tournamentId: string, input: CreateBracketInput) {
    return db.tournamentBracket.create({
      data: {
        tenantId,
        tournamentId,
        type: input.type,
        stage: input.stage,
        stageName: input.stageName,
      },
    });
  }

  async findBracketById(db: DbClient, id: string) {
    return db.tournamentBracket.findUnique({ where: { id } });
  }

  async createBracketMatch(db: DbClient, tenantId: string, bracketId: string, input: CreateBracketMatchInput) {
    return db.bracketMatch.create({
      data: {
        tenantId,
        bracketId,
        matchNumber: input.matchNumber,
        fixtureId: input.fixtureId ?? null,
        team1Id: input.team1Id ?? null,
        team1Name: input.team1Name ?? null,
        team2Id: input.team2Id ?? null,
        team2Name: input.team2Name ?? null,
        position: input.position,
        scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
        venue: input.venue ?? null,
      },
    });
  }

  async listFixtures(db: DbClient) {
    return db.sportsFixture.findMany({
      include: { liveUpdates: { orderBy: { updateTime: "desc" }, take: 5 } },
      orderBy: { startTime: "asc" },
    });
  }

  async findFixtureById(db: DbClient, id: string) {
    return db.sportsFixture.findUnique({ where: { id } });
  }

  async createFixture(db: DbClient, input: CreateFixtureInput) {
    return db.sportsFixture.create({
      data: {
        tenantId: input.tenantId,
        tournamentId: input.tournamentId ?? null,
        sportName: input.sportName,
        homeTeam: input.homeTeam,
        awayTeam: input.awayTeam,
        homeTeamId: input.homeTeamId ?? null,
        awayTeamId: input.awayTeamId ?? null,
        homeDistrict: input.homeDistrict ?? null,
        awayDistrict: input.awayDistrict ?? null,
        competitionName: input.competitionName,
        roundName: input.roundName ?? null,
        startTime: new Date(input.startTime),
        venue: input.venue,
      },
    });
  }

  async updateFixture(db: DbClient, id: string, input: UpdateFixtureInput) {
    return db.sportsFixture.update({
      where: { id },
      data: {
        ...(input.tournamentId !== undefined ? { tournamentId: input.tournamentId } : {}),
        ...(input.sportName !== undefined ? { sportName: input.sportName } : {}),
        ...(input.homeTeam !== undefined ? { homeTeam: input.homeTeam } : {}),
        ...(input.awayTeam !== undefined ? { awayTeam: input.awayTeam } : {}),
        ...(input.homeTeamId !== undefined ? { homeTeamId: input.homeTeamId } : {}),
        ...(input.awayTeamId !== undefined ? { awayTeamId: input.awayTeamId } : {}),
        ...(input.homeDistrict !== undefined ? { homeDistrict: input.homeDistrict } : {}),
        ...(input.awayDistrict !== undefined ? { awayDistrict: input.awayDistrict } : {}),
        ...(input.competitionName !== undefined ? { competitionName: input.competitionName } : {}),
        ...(input.roundName !== undefined ? { roundName: input.roundName } : {}),
        ...(input.startTime !== undefined ? { startTime: new Date(input.startTime) } : {}),
        ...(input.venue !== undefined ? { venue: input.venue } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });
  }

  async updateFixtureResult(db: DbClient, id: string, input: UpdateFixtureResultInput) {
    return db.sportsFixture.update({
      where: { id },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.homeScore !== undefined ? { homeScore: input.homeScore } : {}),
        ...(input.awayScore !== undefined ? { awayScore: input.awayScore } : {}),
        ...(input.outcome !== undefined ? { outcome: input.outcome } : {}),
        recordedAt: new Date(),
      },
    });
  }

  async createLiveMatchUpdate(
    db: DbClient,
    tenantId: string,
    fixtureId: string,
    updatedBy: string,
    input: CreateLiveMatchUpdateInput
  ) {
    const update = await db.liveMatchUpdate.create({
      data: {
        tenantId,
        fixtureId,
        homeScore: input.homeScore,
        awayScore: input.awayScore,
        period: input.period,
        periodTime: input.periodTime ?? null,
        event: input.event ?? null,
        playerName: input.playerName ?? null,
        teamId: input.teamId ?? null,
        updatedBy,
      },
    });
    await db.sportsFixture.update({
      where: { id: fixtureId },
      data: {
        homeScore: String(input.homeScore),
        awayScore: String(input.awayScore),
      },
    });
    return update;
  }
}
