import { Request, Response, NextFunction } from "express";
import { MatchStatus, Prisma, PrismaClient, Role } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/responses/envelope";
import { SportsService } from "./sports.service";

export class SportsController {
  constructor(
    private readonly service: SportsService,
    private readonly readPrisma: PrismaClient,
    private readonly adminPrisma?: PrismaClient
  ) {}

  private requireAdminDb(): PrismaClient {
    if (!this.adminPrisma) {
      throw new AppError(
        503,
        "Dedicated admin database role is not configured on this API instance",
        "ADMIN_ROLE_NOT_CONFIGURED"
      );
    }
    return this.adminPrisma;
  }

  private async resolveSportsTenantId(db: PrismaClient, req: Request): Promise<string> {
    const role = req.auth?.role;
    const jwtTenantId = req.auth?.tenantId ?? null;
    const bodyTenantId =
      typeof (req.body as { tenantId?: unknown })?.tenantId === "string"
        ? (req.body as { tenantId: string }).tenantId.trim()
        : "";

    if (role === Role.ADMIN) {
      if (!jwtTenantId) {
        throw AppError.forbidden(
          "Authenticated admin tenant context is required",
          "TENANT_CONTEXT_MISSING"
        );
      }
      if (bodyTenantId && bodyTenantId !== jwtTenantId) {
        throw AppError.forbidden(
          "Admin cannot create sports records outside their authenticated tenant scope",
          "FORBIDDEN_TENANT_SCOPE"
        );
      }
      return jwtTenantId;
    }

    if (role === Role.SUPER_ADMIN) {
      if (bodyTenantId) {
        const targetTenant = await db.tenant.findFirst({
          where: { id: bodyTenantId, deletedAt: null },
          select: { id: true, status: true },
        });
        if (!targetTenant) {
          throw AppError.notFound(
            "Target tenant was not found or has been deleted",
            "TENANT_NOT_FOUND"
          );
        }
        if (targetTenant.status !== "ACTIVE") {
          throw AppError.badRequest(
            "Target tenant is not active",
            "TENANT_INACTIVE"
          );
        }
        return targetTenant.id;
      }
      if (jwtTenantId) {
        return jwtTenantId;
      }
      const commonTenant = await db.tenant.findFirst({
        where: { type: "PLATFORM_COMMON", status: "ACTIVE", deletedAt: null },
        select: { id: true },
      });
      if (!commonTenant?.id) {
        throw AppError.badRequest(
          "Active PLATFORM_COMMON tenant context could not be resolved",
          "TENANT_CONTEXT_MISSING"
        );
      }
      return commonTenant.id;
    }

    throw AppError.forbidden("Insufficient role permissions", "FORBIDDEN_ROLE");
  }

  listLocations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await this.service.listLocations(this.readPrisma, req.query as never);
      sendSuccess(res, items, "Sports locations retrieved");
    } catch (err) {
      next(err);
    }
  };

  listDisciplines = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await this.service.listDisciplines(this.readPrisma);
      sendSuccess(res, items, "Sports disciplines retrieved");
    } catch (err) {
      next(err);
    }
  };

  createDiscipline = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireAdminDb();
      const tenantId = await this.resolveSportsTenantId(db, req);
      const created = await this.service.createDiscipline(db, { ...req.body, tenantId });
      sendSuccess(res, created, "Sports discipline created", 201);
    } catch (err) {
      next(err);
    }
  };

  listEvents = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await this.service.listEvents(this.readPrisma, req.query as never);
      sendSuccess(res, items, "Sports events retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getEvent = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const item = await this.service.getEventById(this.readPrisma, String(req.params.id));
      sendSuccess(res, item, "Sports event retrieved");
    } catch (err) {
      next(err);
    }
  };

  createEvent = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireAdminDb();
      const tenantId = await this.resolveSportsTenantId(db, req);
      const created = await this.service.createEvent(db, { ...req.body, tenantId });
      sendSuccess(res, created, "Sports event created", 201);
    } catch (err) {
      next(err);
    }
  };

  updateEvent = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await this.service.updateEvent(this.requireAdminDb(), String(req.params.id), req.body);
      sendSuccess(res, updated, "Sports event updated");
    } catch (err) {
      next(err);
    }
  };

  softDeleteEvent = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await this.service.softDeleteEvent(this.requireAdminDb(), String(req.params.id));
      sendSuccess(res, deleted, "Sports event cancelled");
    } catch (err) {
      next(err);
    }
  };

  registerForEvent = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reg = await req.runVerifiedTx!((tx) =>
        this.service.registerForEvent(tx, req.auth!.userId, req.body)
      );
      sendSuccess(res, reg, "Registered for sports event", 201);
    } catch (err) {
      next(err);
    }
  };

  listMyRegistrations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await req.runVerifiedTx!((tx) =>
        this.service.listMyRegistrations(tx, req.auth!.userId)
      );
      sendSuccess(res, items, "My sports registrations retrieved");
    } catch (err) {
      next(err);
    }
  };

  listAllRegistrations = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await this.service.listAllRegistrations(this.requireAdminDb());
      sendSuccess(res, items, "All sports registrations retrieved");
    } catch (err) {
      next(err);
    }
  };

  updateRegistrationStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await this.service.updateRegistrationStatus(
        this.requireAdminDb(),
        String(req.params.id),
        req.body
      );
      sendSuccess(res, updated, "Registration status updated");
    } catch (err) {
      next(err);
    }
  };

  submitPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const payment = await req.runVerifiedTx!((tx) =>
        this.service.submitPayment(tx, req.auth!.userId, req.body)
      );
      sendSuccess(res, payment, "Sports registration payment submitted", 201);
    } catch (err) {
      next(err);
    }
  };

  listRegistrationPayments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await req.runVerifiedTx!((tx) =>
        this.service.listPaymentsForStudentRegistration(tx, req.auth!.userId, String(req.params.id))
      );
      sendSuccess(res, items, "Sports registration payments retrieved");
    } catch (err) {
      next(err);
    }
  };

  attachPaymentSlip = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await req.runVerifiedTx!((tx) =>
        this.service.attachPaymentSlip(tx, req.auth!.userId, String(req.params.id), req.body)
      );
      sendSuccess(res, updated, "Sports payment slip attached");
    } catch (err) {
      next(err);
    }
  };

  listAdminPayments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await this.service.listAdminPayments(
        this.requireAdminDb(),
        req.query as never
      );
      sendSuccess(res, items, "Sports payments retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  reviewPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reviewed = await this.service.reviewPayment(
        this.requireAdminDb(),
        String(req.params.id),
        req.auth!.userId,
        req.body
      );
      sendSuccess(res, reviewed, "Sports payment reviewed");
    } catch (err) {
      next(err);
    }
  };

  listTeams = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const teams = await this.service.listTeams(this.readPrisma);
      sendSuccess(res, teams, "Sports teams retrieved");
    } catch (err) {
      next(err);
    }
  };

  createTeam = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireAdminDb();
      const tenantId = await this.resolveSportsTenantId(db, req);
      const team = await this.service.createTeam(db, { ...req.body, tenantId });
      sendSuccess(res, team, "Sports team created", 201);
    } catch (err) {
      next(err);
    }
  };

  addTeamMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const member = await this.service.addTeamMember(this.requireAdminDb(), String(req.params.id), req.body);
      sendSuccess(res, member, "Team member added", 201);
    } catch (err) {
      next(err);
    }
  };

  inviteToTeam = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const inv = await this.service.inviteToTeam(
        this.requireAdminDb(),
        String(req.params.id),
        req.body.userId,
        req.body.expiresInDays
      );
      sendSuccess(res, inv, "Team invitation sent", 201);
    } catch (err) {
      next(err);
    }
  };

  respondToInvitation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const resInv = await req.runVerifiedTx!((tx) =>
        this.service.respondToInvitation(tx, String(req.params.id), req.auth!.userId, req.body.decision)
      );
      sendSuccess(res, resInv, "Team invitation response saved");
    } catch (err) {
      next(err);
    }
  };

  getMyAthleteProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const profile = await req.runVerifiedTx!((tx) =>
        this.service.getMyAthleteProfile(tx, req.auth!.userId)
      );
      sendSuccess(res, profile, "Athlete profile retrieved");
    } catch (err) {
      next(err);
    }
  };

  upsertMyAthleteProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenantId = req.verifiedTenantId ?? req.auth!.tenantId!;
      const profile = await req.runVerifiedTx!((tx) =>
        this.service.upsertMyAthleteProfile(tx, tenantId, req.auth!.userId, req.body)
      );
      sendSuccess(res, profile, "Athlete profile saved");
    } catch (err) {
      next(err);
    }
  };

  listTournaments = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await this.service.listTournaments(this.readPrisma);
      sendSuccess(res, items, "Sports tournaments retrieved");
    } catch (err) {
      next(err);
    }
  };

  createTournament = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireAdminDb();
      const tenantId = await this.resolveSportsTenantId(db, req);
      const created = await this.service.createTournament(db, { ...req.body, tenantId });
      sendSuccess(res, created, "Sports tournament created", 201);
    } catch (err) {
      next(err);
    }
  };

  createBracket = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await this.service.createBracket(this.requireAdminDb(), String(req.params.id), req.body);
      sendSuccess(res, created, "Tournament bracket created", 201);
    } catch (err) {
      next(err);
    }
  };

  createBracketMatch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = await this.service.createBracketMatch(this.requireAdminDb(), String(req.params.id), req.body);
      sendSuccess(res, created, "Bracket match created", 201);
    } catch (err) {
      next(err);
    }
  };

  listFixtures = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await this.service.listFixtures(this.readPrisma);
      sendSuccess(res, items, "Sports fixtures retrieved");
    } catch (err) {
      next(err);
    }
  };

  createFixture = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireAdminDb();
      const tenantId = await this.resolveSportsTenantId(db, req);
      const created = await this.service.createFixture(db, { ...req.body, tenantId });
      sendSuccess(res, created, "Sports fixture scheduled", 201);
    } catch (err) {
      next(err);
    }
  };

  updateFixtureResult = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await this.service.updateFixtureResult(
        this.requireAdminDb(),
        String(req.params.id),
        req.body
      );
      sendSuccess(res, updated, "Fixture result updated");
    } catch (err) {
      next(err);
    }
  };

  postLiveMatchUpdate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const update = await this.service.postLiveMatchUpdate(
        this.requireAdminDb(),
        String(req.params.id),
        req.auth!.userId,
        req.body
      );
      sendSuccess(res, update, "Live match update posted", 201);
    } catch (err) {
      next(err);
    }
  };

  // ---- Step A: Sports Standings, My Teams/Invitations, and Team/Tournament/Fixture Update & Delete ----

  listStandings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sportName = typeof req.query.sportName === "string" ? req.query.sportName.trim() : undefined;
      const tournamentId = typeof req.query.tournamentId === "string" ? req.query.tournamentId.trim() : undefined;

      const fixtures = await this.readPrisma.sportsFixture.findMany({
        where: {
          status: MatchStatus.COMPLETED,
          ...(sportName ? { sportName } : {}),
          ...(tournamentId ? { tournamentId } : {}),
        },
        include: {
          tournament: { select: { id: true, name: true, winPoints: true, drawPoints: true, lossPoints: true } },
        },
        orderBy: { startTime: "asc" },
        take: 2000,
      });

      interface TeamStanding {
        team: string;
        played: number;
        won: number;
        drawn: number;
        lost: number;
        scoredFor: number;
        scoredAgainst: number;
        points: number;
        form: Array<"W" | "D" | "L">;
      }

      const groups = new Map<
        string,
        { groupKey: string; sportName: string; competitionName: string; tournamentId: string | null; teams: Map<string, TeamStanding> }
      >();

      const parseNumericScore = (raw: string | null): number | null => {
        if (!raw) return null;
        const match = raw.trim().match(/^(\d+(?:\.\d+)?)/);
        return match ? Number(match[1]) : null;
      };

      const ensureTeam = (map: Map<string, TeamStanding>, team: string): TeamStanding => {
        let entry = map.get(team);
        if (!entry) {
          entry = { team, played: 0, won: 0, drawn: 0, lost: 0, scoredFor: 0, scoredAgainst: 0, points: 0, form: [] };
          map.set(team, entry);
        }
        return entry;
      };

      for (const f of fixtures) {
        const hs = parseNumericScore(f.homeScore);
        const as = parseNumericScore(f.awayScore);
        if (hs === null || as === null) continue;

        const groupKey = f.tournamentId ? `tournament:${f.tournamentId}` : `${f.sportName}|${f.competitionName}`;
        let group = groups.get(groupKey);
        if (!group) {
          group = {
            groupKey,
            sportName: f.sportName,
            competitionName: f.tournament?.name ?? f.competitionName,
            tournamentId: f.tournamentId,
            teams: new Map(),
          };
          groups.set(groupKey, group);
        }

        const winPts = f.tournament?.winPoints ?? 2;
        const drawPts = f.tournament?.drawPoints ?? 1;
        const lossPts = f.tournament?.lossPoints ?? 0;

        const home = ensureTeam(group.teams, f.homeTeam);
        const away = ensureTeam(group.teams, f.awayTeam);
        home.played += 1;
        away.played += 1;
        home.scoredFor += hs;
        home.scoredAgainst += as;
        away.scoredFor += as;
        away.scoredAgainst += hs;

        if (hs > as) {
          home.won += 1;
          home.points += winPts;
          home.form.push("W");
          away.lost += 1;
          away.points += lossPts;
          away.form.push("L");
        } else if (hs < as) {
          away.won += 1;
          away.points += winPts;
          away.form.push("W");
          home.lost += 1;
          home.points += lossPts;
          home.form.push("L");
        } else {
          home.drawn += 1;
          away.drawn += 1;
          home.points += drawPts;
          away.points += drawPts;
          home.form.push("D");
          away.form.push("D");
        }
      }

      const standings = Array.from(groups.values()).map((g) => {
        const sorted = Array.from(g.teams.values()).sort((a, b) => {
          if (b.points !== a.points) return b.points - a.points;
          return b.scoredFor - b.scoredAgainst - (a.scoredFor - a.scoredAgainst);
        });
        return {
          groupKey: g.groupKey,
          sportName: g.sportName,
          competitionName: g.competitionName,
          tournamentId: g.tournamentId,
          rows: sorted.map((t, idx) => {
            const diff = t.scoredFor - t.scoredAgainst;
            return {
              rank: idx + 1,
              ...t,
              form: t.form.slice(-5),
              diffOrNrr: diff > 0 ? `+${diff}` : String(diff),
              statusText: idx < 2 ? "Playoff position" : "League",
              statusType: idx < 2 ? "playoff" : "league",
            };
          }),
        };
      });

      sendSuccess(res, standings, "Sports standings retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMyTeams = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // HIGH FIX (Step A.2): Filter team: { deletedAt: null } so soft-deleted teams never trigger Prisma null-relation 500
      const items = await req.runVerifiedTx!((tx) =>
        tx.sportsTeamMember.findMany({
          where: { userId: req.auth!.userId, isActive: true, team: { deletedAt: null } },
          include: { team: true },
          orderBy: { joinedAt: "desc" },
        })
      );
      sendSuccess(res, items, "My sports teams retrieved");
    } catch (err) {
      next(err);
    }
  };

  getMyTeamInvitations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // HIGH FIX (Step A.2): Filter team: { deletedAt: null } so soft-deleted teams never trigger Prisma null-relation 500
      const items = await req.runVerifiedTx!((tx) =>
        tx.sportsTeamInvitation.findMany({
          where: {
            userId: req.auth!.userId,
            status: "PENDING",
            expiresAt: { gt: new Date() },
            team: { deletedAt: null },
          },
          include: { team: true },
          orderBy: { createdAt: "desc" },
        })
      );
      sendSuccess(res, items, "My sports team invitations retrieved");
    } catch (err) {
      next(err);
    }
  };

  updateTeam = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireAdminDb();
      const id = String(req.params.id);
      const existing = await db.sportsTeam.findFirst({ where: { id, deletedAt: null } });
      if (!existing) {
        throw AppError.notFound("Sports team not found", "SPORTS_TEAM_NOT_FOUND");
      }
      const body = req.body as {
        sportName?: string;
        name?: string;
        coachName?: string;
        coachId?: string | null;
        trainingSchedule?: string;
        status?: string;
        players?: unknown[];
      };
      if (body.coachId) {
        const coach = await db.user.findFirst({
          where: { id: body.coachId, isActive: true, deletedAt: null },
          select: { id: true },
        });
        if (!coach) {
          throw AppError.badRequest("Specified coachId does not refer to an active user", "INVALID_COACH_ID");
        }
      }
      const updated = await db.sportsTeam.update({
        where: { id },
        data: {
          ...(body.sportName !== undefined ? { sportName: body.sportName } : {}),
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.coachName !== undefined ? { coachName: body.coachName } : {}),
          ...(body.coachId !== undefined ? { coachId: body.coachId } : {}),
          ...(body.trainingSchedule !== undefined ? { trainingSchedule: body.trainingSchedule } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.players !== undefined
            ? { players: body.players as Prisma.InputJsonValue, playersCount: body.players.length }
            : {}),
        },
      });
      sendSuccess(res, updated, "Sports team updated");
    } catch (err) {
      next(err);
    }
  };

  softDeleteTeam = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireAdminDb();
      const id = String(req.params.id);
      const existing = await db.sportsTeam.findFirst({ where: { id, deletedAt: null } });
      if (!existing) {
        throw AppError.notFound("Sports team not found", "SPORTS_TEAM_NOT_FOUND");
      }
      // PG17 rls_sports_team_delete is FOR DELETE USING (FALSE) -> soft-delete via UPDATE
      const updated = await db.sportsTeam.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      sendSuccess(res, { id: updated.id, deletedAt: updated.deletedAt }, "Sports team deleted");
    } catch (err) {
      next(err);
    }
  };

  updateTournament = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireAdminDb();
      const id = String(req.params.id);
      const existing = await db.sportsTournament.findUnique({ where: { id } });
      if (!existing) {
        throw AppError.notFound("Sports tournament not found", "SPORTS_TOURNAMENT_NOT_FOUND");
      }
      const body = req.body as Record<string, unknown>;
      const nextStart = typeof body.startDate === "string" ? new Date(body.startDate) : existing.startDate;
      const nextEnd = typeof body.endDate === "string" ? new Date(body.endDate) : existing.endDate;
      if (nextEnd < nextStart) {
        throw AppError.badRequest("endDate must be on or after startDate", "INVALID_TOURNAMENT_DATES");
      }
      const participatingTeams = Array.isArray(body.participatingTeams)
        ? (body.participatingTeams as string[])
        : undefined;

      const updated = await db.sportsTournament.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: String(body.name) } : {}),
          ...(body.sportName !== undefined ? { sportName: String(body.sportName) } : {}),
          ...(body.category !== undefined ? { category: String(body.category) } : {}),
          ...(body.format !== undefined ? { format: String(body.format) } : {}),
          ...(body.startDate !== undefined ? { startDate: nextStart } : {}),
          ...(body.endDate !== undefined ? { endDate: nextEnd } : {}),
          ...(body.venue !== undefined ? { venue: String(body.venue) } : {}),
          ...(body.organizer !== undefined ? { organizer: String(body.organizer) } : {}),
          ...(participatingTeams !== undefined
            ? { participatingTeams, teamsCount: participatingTeams.length }
            : {}),
          ...(body.status !== undefined ? { status: String(body.status) } : {}),
          ...(body.trophyTitle !== undefined ? { trophyTitle: String(body.trophyTitle) } : {}),
          ...(body.description !== undefined ? { description: String(body.description) } : {}),
          ...(body.rules !== undefined ? { rules: body.rules as string | null } : {}),
          ...(body.currentRound !== undefined ? { currentRound: body.currentRound as string | null } : {}),
          ...(body.champion !== undefined ? { champion: body.champion as string | null } : {}),
          ...(body.runnerUp !== undefined ? { runnerUp: body.runnerUp as string | null } : {}),
          ...(body.winPoints !== undefined ? { winPoints: Number(body.winPoints) } : {}),
          ...(body.drawPoints !== undefined ? { drawPoints: Number(body.drawPoints) } : {}),
          ...(body.lossPoints !== undefined ? { lossPoints: Number(body.lossPoints) } : {}),
        },
      });
      sendSuccess(res, updated, "Sports tournament updated");
    } catch (err) {
      next(err);
    }
  };

  deleteTournament = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireAdminDb();
      const id = String(req.params.id);
      const existing = await db.sportsTournament.findUnique({ where: { id } });
      if (!existing) {
        throw AppError.notFound("Sports tournament not found", "SPORTS_TOURNAMENT_NOT_FOUND");
      }
      const [bracketCount, fixtureCount] = await Promise.all([
        db.tournamentBracket.count({ where: { tournamentId: id } }),
        db.sportsFixture.count({ where: { tournamentId: id } }),
      ]);
      if (bracketCount > 0) {
        throw AppError.conflict(
          "Cannot delete tournament while tournament brackets still exist",
          "TOURNAMENT_HAS_BRACKETS"
        );
      }
      if (fixtureCount > 0) {
        throw AppError.conflict(
          "Cannot delete tournament while sports fixtures still reference it",
          "TOURNAMENT_HAS_FIXTURES"
        );
      }
      await db.sportsTournament.delete({ where: { id } });
      sendSuccess(res, { id }, "Sports tournament deleted");
    } catch (err) {
      next(err);
    }
  };

  updateFixture = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = await this.service.updateFixture(this.requireAdminDb(), String(req.params.id), req.body);
      sendSuccess(res, updated, "Sports fixture updated");
    } catch (err) {
      next(err);
    }
  };

  deleteFixture = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const db = this.requireAdminDb();
      const id = String(req.params.id);
      const existing = await db.sportsFixture.findUnique({ where: { id } });
      if (!existing) {
        throw AppError.notFound("Sports fixture not found", "SPORTS_FIXTURE_NOT_FOUND");
      }
      const [liveUpdatesCount, bracketMatchCount] = await Promise.all([
        db.liveMatchUpdate.count({ where: { fixtureId: id } }),
        db.bracketMatch.count({ where: { fixtureId: id } }),
      ]);
      if (liveUpdatesCount > 0 || bracketMatchCount > 0) {
        throw AppError.conflict(
          "Cannot delete fixture while live match updates or bracket matches reference it",
          "FIXTURE_HAS_DEPENDENCIES"
        );
      }
      await db.sportsFixture.delete({ where: { id } });
      sendSuccess(res, { id }, "Sports fixture deleted");
    } catch (err) {
      next(err);
    }
  };
}
