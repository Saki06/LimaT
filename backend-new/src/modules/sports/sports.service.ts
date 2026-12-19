import { LocationType, PrismaClient } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { SportsRepository } from "./sports.repository";
import {
  AddTeamMemberInput,
  AttachSportsPaymentSlipInput,
  CreateBracketInput,
  CreateBracketMatchInput,
  CreateDisciplineInput,
  CreateFixtureInput,
  CreateLiveMatchUpdateInput,
  CreateSportsEventInput,
  CreateSportsRegistrationInput,
  CreateSportsTeamInput,
  CreateTournamentInput,
  ListAdminPaymentsQuery,
  ListEventsQuery,
  ReviewSportsPaymentInput,
  SubmitSportsPaymentInput,
  UpdateFixtureInput,
  UpdateFixtureResultInput,
  UpdateRegistrationStatusInput,
  UpdateSportsEventInput,
  UpsertAthleteProfileInput,
} from "./sports.schemas";

export class SportsService {
  constructor(private readonly repo: SportsRepository) {}

  async listLocations(db: PrismaClient, query: { type?: LocationType; parentLocationId?: string }) {
    return this.repo.listLocations(db, query);
  }

  async listDisciplines(db: PrismaClient) {
    return this.repo.listDisciplines(db);
  }

  async createDiscipline(db: PrismaClient, input: CreateDisciplineInput) {
    return this.repo.createDiscipline(db, input);
  }

  async listEvents(db: PrismaClient, query: ListEventsQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listEvents(db, {
      skip: pg.skip,
      take: pg.take,
      status: query.status,
      sportType: query.sportType,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getEventById(db: PrismaClient, id: string) {
    const ev = await this.repo.findEventById(db, id);
    if (!ev) {
      throw AppError.notFound("Sports event not found", "SPORTS_EVENT_NOT_FOUND");
    }
    return ev;
  }

  async createEvent(db: PrismaClient, input: CreateSportsEventInput) {
    return this.repo.createEvent(db, input);
  }

  async updateEvent(db: PrismaClient, id: string, input: UpdateSportsEventInput) {
    const existing = await this.repo.findEventById(db, id);
    if (!existing) {
      throw AppError.notFound("Sports event not found", "SPORTS_EVENT_NOT_FOUND");
    }
    return this.repo.updateEvent(db, id, input);
  }

  async softDeleteEvent(db: PrismaClient, id: string) {
    const existing = await this.repo.findEventById(db, id);
    if (!existing) {
      throw AppError.notFound("Sports event not found", "SPORTS_EVENT_NOT_FOUND");
    }
    return this.repo.softDeleteEvent(db, id);
  }

  async registerForEvent(tx: PrismaTransactionClient, userId: string, input: CreateSportsRegistrationInput) {
    const ev = await this.repo.findEventById(tx, input.eventId);
    if (!ev) {
      throw AppError.notFound("Sports event not found", "SPORTS_EVENT_NOT_FOUND");
    }
    return this.repo.createRegistration(tx, ev.tenantId, userId, ev.feeLkr, input);
  }

  async listMyRegistrations(tx: PrismaTransactionClient, userId: string) {
    return this.repo.listRegistrations(tx, userId);
  }

  async listAllRegistrations(db: PrismaClient) {
    return this.repo.listRegistrations(db);
  }

  async updateRegistrationStatus(db: PrismaClient, id: string, input: UpdateRegistrationStatusInput) {
    const reg = await this.repo.findRegistrationById(db, id);
    if (!reg) {
      throw AppError.notFound("Sports registration not found", "SPORTS_REGISTRATION_NOT_FOUND");
    }
    return this.repo.updateRegistrationStatus(db, id, input.status, input.notes);
  }

  async submitPayment(tx: PrismaTransactionClient, userId: string, input: SubmitSportsPaymentInput) {
    const reg = await this.repo.findRegistrationById(tx, input.registrationId);
    if (!reg || reg.userId !== userId) {
      throw AppError.notFound("Sports registration not found", "SPORTS_REGISTRATION_NOT_FOUND");
    }
    return this.repo.createPayment(tx, reg.tenantId, input);
  }

  async listPaymentsForStudentRegistration(tx: PrismaTransactionClient, userId: string, registrationId: string) {
    const reg = await this.repo.findRegistrationById(tx, registrationId);
    if (!reg || reg.userId !== userId) {
      throw AppError.notFound("Sports registration not found", "SPORTS_REGISTRATION_NOT_FOUND");
    }
    return this.repo.listPaymentsForRegistration(tx, registrationId);
  }

  async attachPaymentSlip(
    tx: PrismaTransactionClient,
    userId: string,
    paymentId: string,
    input: AttachSportsPaymentSlipInput
  ) {
    const updated = await this.repo.attachPaymentSlip(
      tx,
      paymentId,
      userId,
      input.slipFileAssetId,
      input.bankRefNo
    );
    if (!updated) {
      throw AppError.notFound(
        "Sports payment or uploaded payment slip was not found",
        "SPORTS_PAYMENT_SLIP_ATTACH_FAILED"
      );
    }
    return updated;
  }

  async listAdminPayments(db: PrismaClient, query: ListAdminPaymentsQuery) {
    const pg = buildPagination(query);
    const { items, total } = await this.repo.listAdminPayments(db, {
      status: query.status,
      skip: pg.skip,
      take: pg.take,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async reviewPayment(db: PrismaClient, id: string, reviewerUserId: string, input: ReviewSportsPaymentInput) {
    return this.repo.reviewPayment(db, id, input.decision, reviewerUserId, input.receiptNumber, input.rejectedReason);
  }

  async listTeams(db: PrismaClient) {
    return this.repo.listTeams(db);
  }

  async createTeam(db: PrismaClient, input: CreateSportsTeamInput) {
    return this.repo.createTeam(db, input);
  }

  async addTeamMember(db: PrismaClient, teamId: string, input: AddTeamMemberInput) {
    const team = await this.repo.findTeamById(db, teamId);
    if (!team) {
      throw AppError.notFound("Sports team not found", "SPORTS_TEAM_NOT_FOUND");
    }
    return this.repo.addTeamMember(db, team.tenantId, team.id, input);
  }

  async inviteToTeam(db: PrismaClient, teamId: string, userId: string, expiresInDays: number) {
    const team = await this.repo.findTeamById(db, teamId);
    if (!team) {
      throw AppError.notFound("Sports team not found", "SPORTS_TEAM_NOT_FOUND");
    }
    const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
    return this.repo.createTeamInvitation(db, team.tenantId, team.id, userId, expiresAt);
  }

  async respondToInvitation(
    tx: PrismaTransactionClient,
    id: string,
    userId: string,
    decision: "ACCEPTED" | "REJECTED" | "DECLINED"
  ) {
    const result = await this.repo.respondToInvitation(tx, id, userId, decision);
    if (result.status === "NOT_FOUND") {
      throw AppError.notFound("Team invitation not found", "INVITATION_NOT_FOUND");
    }
    if (result.status === "TEAM_DELETED") {
      throw AppError.conflict("Cannot respond to invitation for a deleted team", "INVITATION_TEAM_DELETED");
    }
    if (result.status === "ALREADY_RESPONDED") {
      throw AppError.conflict("Team invitation has already been responded to", "INVITATION_ALREADY_RESPONDED");
    }
    if (result.status === "EXPIRED") {
      throw AppError.conflict("Team invitation has expired", "INVITATION_EXPIRED");
    }
    return result.invitation;
  }

  async getMyAthleteProfile(tx: PrismaTransactionClient, userId: string) {
    return this.repo.getAthleteProfile(tx, userId);
  }

  async upsertMyAthleteProfile(
    tx: PrismaTransactionClient,
    tenantId: string,
    userId: string,
    input: UpsertAthleteProfileInput
  ) {
    return this.repo.upsertAthleteProfile(tx, tenantId, userId, input);
  }

  async listTournaments(db: PrismaClient) {
    return this.repo.listTournaments(db);
  }

  async createTournament(db: PrismaClient, input: CreateTournamentInput) {
    return this.repo.createTournament(db, input);
  }

  async createBracket(db: PrismaClient, tournamentId: string, input: CreateBracketInput) {
    const t = await this.repo.findTournamentById(db, tournamentId);
    if (!t) {
      throw AppError.notFound("Sports tournament not found", "TOURNAMENT_NOT_FOUND");
    }
    return this.repo.createBracket(db, t.tenantId, t.id, input);
  }

  async createBracketMatch(db: PrismaClient, bracketId: string, input: CreateBracketMatchInput) {
    const b = await this.repo.findBracketById(db, bracketId);
    if (!b) {
      throw AppError.notFound("Tournament bracket not found", "BRACKET_NOT_FOUND");
    }
    return this.repo.createBracketMatch(db, b.tenantId, b.id, input);
  }

  async listFixtures(db: PrismaClient) {
    return this.repo.listFixtures(db);
  }

  private async validateFixtureInvariants(
    db: PrismaClient,
    state: {
      tenantId: string;
      tournamentId: string | null;
      sportName: string;
      homeTeam: string;
      awayTeam: string;
      homeTeamId: string | null;
      awayTeamId: string | null;
      startTime: Date;
    }
  ): Promise<void> {
    if (state.homeTeamId && state.awayTeamId && state.homeTeamId === state.awayTeamId) {
      throw AppError.badRequest("homeTeamId and awayTeamId must be different", "SAME_FIXTURE_TEAMS");
    }
    if (
      !state.homeTeamId &&
      !state.awayTeamId &&
      state.homeTeam.trim().toLowerCase() === state.awayTeam.trim().toLowerCase()
    ) {
      throw AppError.badRequest("homeTeam and awayTeam must be different", "SAME_FIXTURE_TEAMS");
    }

    if (Number.isNaN(state.startTime.getTime())) {
      throw AppError.badRequest("Invalid fixture startTime", "INVALID_FIXTURE_START_TIME");
    }

    let tournament: Awaited<ReturnType<PrismaClient["sportsTournament"]["findUnique"]>> = null;
    if (state.tournamentId) {
      tournament = await db.sportsTournament.findUnique({ where: { id: state.tournamentId } });
      if (!tournament) {
        throw AppError.badRequest("Referenced tournamentId does not exist", "INVALID_TOURNAMENT_ID");
      }
      if (tournament.tenantId !== state.tenantId) {
        throw AppError.badRequest(
          "Referenced tournament does not belong to fixture tenant",
          "TOURNAMENT_TENANT_MISMATCH"
        );
      }
      if (["cancelled", "completed", "archived", "inactive"].includes(tournament.status.toLowerCase())) {
        throw AppError.badRequest(
          "Cannot schedule or assign fixture for an inactive or completed tournament",
          "INACTIVE_TOURNAMENT"
        );
      }
      // Step A.3.5 Fix 2: Enforce fixture sportName <-> tournament sportName consistency
      if (state.sportName.trim().toLowerCase() !== tournament.sportName.trim().toLowerCase()) {
        throw AppError.badRequest(
          "Fixture sportName does not match tournament sportName",
          "FIXTURE_TOURNAMENT_SPORT_MISMATCH"
        );
      }
      if (state.startTime < tournament.startDate || state.startTime > tournament.endDate) {
        throw AppError.badRequest(
          "Fixture startTime must fall within tournament startDate and endDate",
          "FIXTURE_OUTSIDE_TOURNAMENT_DATES"
        );
      }
    }

    for (const teamId of [state.homeTeamId, state.awayTeamId]) {
      if (typeof teamId === "string") {
        const team = await db.sportsTeam.findFirst({
          where: { id: teamId, deletedAt: null },
          select: { id: true, tenantId: true, name: true, sportName: true, status: true },
        });
        if (!team) {
          throw AppError.badRequest(
            "Referenced sports team does not exist or has been deleted",
            "INVALID_FIXTURE_TEAM"
          );
        }
        if (team.status.toLowerCase() !== "active") {
          throw AppError.badRequest("Referenced sports team is not active", "INACTIVE_FIXTURE_TEAM");
        }
        if (team.tenantId !== state.tenantId) {
          throw AppError.badRequest("Referenced sports team does not belong to fixture tenant", "TEAM_TENANT_MISMATCH");
        }
        if (tournament) {
          if (team.sportName.trim().toLowerCase() !== tournament.sportName.trim().toLowerCase()) {
            throw AppError.badRequest(
              "Referenced sports team sport does not match tournament sport",
              "TEAM_TOURNAMENT_SPORT_MISMATCH"
            );
          }
          if (
            tournament.participatingTeams.length > 0 &&
            !tournament.participatingTeams.includes(team.id) &&
            !tournament.participatingTeams.includes(team.name)
          ) {
            throw AppError.badRequest(
              "Referenced sports team is not participating in the tournament",
              "TEAM_NOT_IN_TOURNAMENT"
            );
          }
        } else if (team.sportName.trim().toLowerCase() !== state.sportName.trim().toLowerCase()) {
          throw AppError.badRequest(
            "Referenced sports team sport does not match fixture sportName",
            "TEAM_FIXTURE_SPORT_MISMATCH"
          );
        }
      }
    }
  }

  async createFixture(db: PrismaClient, input: CreateFixtureInput) {
    await this.validateFixtureInvariants(db, {
      tenantId: input.tenantId,
      tournamentId: input.tournamentId ?? null,
      sportName: input.sportName,
      homeTeam: input.homeTeam,
      awayTeam: input.awayTeam,
      homeTeamId: input.homeTeamId ?? null,
      awayTeamId: input.awayTeamId ?? null,
      startTime: new Date(input.startTime),
    });
    return this.repo.createFixture(db, input);
  }

  async updateFixture(db: PrismaClient, id: string, input: UpdateFixtureInput) {
    const existing = await this.repo.findFixtureById(db, id);
    if (!existing) {
      throw AppError.notFound("Sports fixture not found", "SPORTS_FIXTURE_NOT_FOUND");
    }

    const nextTournamentId = input.tournamentId !== undefined ? input.tournamentId : existing.tournamentId;
    const nextSportName = input.sportName !== undefined ? input.sportName : existing.sportName;
    const nextHomeTeam = input.homeTeam !== undefined ? input.homeTeam : existing.homeTeam;
    const nextAwayTeam = input.awayTeam !== undefined ? input.awayTeam : existing.awayTeam;
    const nextHomeTeamId = input.homeTeamId !== undefined ? input.homeTeamId : existing.homeTeamId;
    const nextAwayTeamId = input.awayTeamId !== undefined ? input.awayTeamId : existing.awayTeamId;
    const nextStartTime = input.startTime !== undefined ? new Date(input.startTime) : existing.startTime;

    // Step A.3.5 Fix 1 (#12): Protect existing bracketMatch and liveMatchUpdate relationships from invalid rewrites
    if (input.tournamentId !== undefined && nextTournamentId !== existing.tournamentId) {
      const linkedBracketMatch = await db.bracketMatch.findFirst({
        where: { fixtureId: id },
        select: { id: true, bracket: { select: { tournamentId: true } } },
      });
      if (linkedBracketMatch && linkedBracketMatch.bracket.tournamentId !== nextTournamentId) {
        throw AppError.conflict(
          "Cannot change or clear tournamentId while fixture is linked to a tournament bracket match",
          "FIXTURE_LINKED_TO_BRACKET"
        );
      }
    }

    if (
      (input.homeTeamId !== undefined && nextHomeTeamId !== existing.homeTeamId) ||
      (input.awayTeamId !== undefined && nextAwayTeamId !== existing.awayTeamId)
    ) {
      const retainedTeamIds = [nextHomeTeamId, nextAwayTeamId].filter((tid): tid is string => typeof tid === "string");
      const orphanedTeamUpdate = await db.liveMatchUpdate.findFirst({
        where: {
          fixtureId: id,
          teamId: retainedTeamIds.length > 0 ? { not: null, notIn: retainedTeamIds } : { not: null },
        },
        select: { id: true },
      });
      if (orphanedTeamUpdate) {
        throw AppError.conflict(
          "Cannot replace or remove a team that already has recorded live match updates on this fixture",
          "FIXTURE_HAS_TEAM_UPDATES"
        );
      }
    }

    await this.validateFixtureInvariants(db, {
      tenantId: existing.tenantId,
      tournamentId: nextTournamentId,
      sportName: nextSportName,
      homeTeam: nextHomeTeam,
      awayTeam: nextAwayTeam,
      homeTeamId: nextHomeTeamId,
      awayTeamId: nextAwayTeamId,
      startTime: nextStartTime,
    });

    return this.repo.updateFixture(db, id, input);
  }

  async updateFixtureResult(db: PrismaClient, id: string, input: UpdateFixtureResultInput) {
    const f = await this.repo.findFixtureById(db, id);
    if (!f) {
      throw AppError.notFound("Sports fixture not found", "FIXTURE_NOT_FOUND");
    }
    return this.repo.updateFixtureResult(db, id, input);
  }

  async postLiveMatchUpdate(
    db: PrismaClient,
    fixtureId: string,
    updatedBy: string,
    input: CreateLiveMatchUpdateInput
  ) {
    const f = await this.repo.findFixtureById(db, fixtureId);
    if (!f) {
      throw AppError.notFound("Sports fixture not found", "FIXTURE_NOT_FOUND");
    }
    return this.repo.createLiveMatchUpdate(db, f.tenantId, f.id, updatedBy, input);
  }
}
