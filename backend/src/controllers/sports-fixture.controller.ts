// @ts-nocheck
import { Response } from 'express';
import { Prisma, MatchStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { createFixtureNotifications } from '../services/sportsFixtureNotifications.service';

const getTenantId = (req: AuthenticatedRequest): string | null => req.user?.tenantId ?? null;

const requireSportsTenant = (req: AuthenticatedRequest, res: Response): string | null => {
  const tenantId = getTenantId(req);
  if (!req.user || !tenantId) {
    res.status(403).json({ success: false, message: 'A tenant account is required.' });
    return null;
  }
  return tenantId;
};

const requireSportsAdmin = (req: AuthenticatedRequest, res: Response): string | null => {
  const tenantId = requireSportsTenant(req, res);
  if (!tenantId) return null;
  if (!['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role || '')) {
    res.status(403).json({ success: false, message: 'Admin access required.' });
    return null;
  }
  return tenantId;
};

const requireSportsManager = (req: AuthenticatedRequest, res: Response): string | null => {
  const tenantId = requireSportsTenant(req, res);
  if (!tenantId) return null;
  if (!['ADMIN', 'TEACHER', 'SUPER_ADMIN'].includes(req.user?.role || '')) {
    res.status(403).json({ success: false, message: 'Sports management access required.' });
    return null;
  }
  return tenantId;
};

const attachTenantTournaments = async <T extends { tournamentId: string | null }>(
  fixtures: T[],
  tenantId: string,
): Promise<Array<T & { tournament: any | null }>> => {
  const tournamentIds = [...new Set(fixtures.map((fixture) => fixture.tournamentId).filter(Boolean))] as string[];
  const tournaments = tournamentIds.length
    ? await prisma.sportsTournament.findMany({ where: { id: { in: tournamentIds }, tenantId } })
    : [];
  const byId = new Map(tournaments.map((tournament) => [tournament.id, tournament]));
  return fixtures.map((fixture) => ({
    ...fixture,
    tournament: fixture.tournamentId ? byId.get(fixture.tournamentId) ?? null : null,
  }));
};

const retainTenantTeamReferences = async <T extends Record<string, any>>(
  records: T[],
  tenantId: string,
  fields: Array<keyof T>,
): Promise<T[]> => {
  const teamIds = [...new Set(records.flatMap((record) => fields
    .map((field) => record[field])
    .filter((id): id is string => typeof id === 'string' && id.length > 0)))];
  const teams = teamIds.length
    ? await prisma.sportsTeam.findMany({ where: { id: { in: teamIds }, tenantId }, select: { id: true } })
    : [];
  const validIds = new Set(teams.map((team) => team.id));
  return records.map((record) => Object.fromEntries(Object.entries(record).map(([field, value]) => [
    field,
    fields.includes(field as keyof T) && typeof value === 'string' && !validIds.has(value) ? null : value,
  ])) as T);
};

const getTenantBracketMatches = async (fixture: { id: string; tournamentId: string | null }, tenantId: string) => {
  if (!fixture.tournamentId) return [];
  const matches = await prisma.bracketMatch.findMany({
    where: { fixtureId: fixture.id, tenantId },
  });
  const bracketIds = [...new Set(matches.map((match) => match.bracketId))];
  if (!bracketIds.length) return [];
  const brackets = await prisma.tournamentBracket.findMany({
    where: { id: { in: bracketIds }, tenantId, tournamentId: fixture.tournamentId },
  });
  const bracketById = new Map(brackets.map((bracket) => [bracket.id, bracket]));
  const validMatches = matches.flatMap((match) => {
    const bracket = bracketById.get(match.bracketId);
    return bracket ? [{ ...match, bracket }] : [];
  });
  return retainTenantTeamReferences(validMatches, tenantId, ['team1Id', 'team2Id', 'winnerId']);
};

// Helper to ensure value is string (handles arrays from form data)
const ensureString = (val: any): string | null => {
  if (!val) return null;
  if (Array.isArray(val)) return val[0] || null;
  return String(val);
};

/**
 * Get all fixtures for a tenant with filters
 */
export const listFixtures = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { sportName, status, competitionName, tournamentId, page = 1, limit = 20 } = req.query;
    const pageNum = Math.max(1, parseInt(page as string) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit as string) || 20));
    const skip = (pageNum - 1) * limitNum;

    const where: Prisma.SportsFixtureWhereInput = {
      tenantId,
      ...(sportName && { sportName: { contains: sportName as string, mode: 'insensitive' } }),
      ...(status && { status: status as MatchStatus }),
      ...(competitionName && { competitionName: { contains: competitionName as string, mode: 'insensitive' } }),
      ...(tournamentId && { tournamentId: tournamentId as string }),
    };

    const [fixtures, total] = await Promise.all([
      prisma.sportsFixture.findMany({
        where,
        orderBy: { date: 'asc' },
        skip,
        take: limitNum,
      }),
      prisma.sportsFixture.count({ where }),
    ]);

    const safeFixtures = await attachTenantTournaments(fixtures, tenantId);
    res.status(200).json({
      success: true,
      data: safeFixtures,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (error: any) {
    console.error('Error listing fixtures:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Get a single fixture with details
 */
export const getFixtureById = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { fixtureId } = req.params;

    const fixture = await prisma.sportsFixture.findFirst({
      where: { id: fixtureId, tenantId },
    });

    if (!fixture) {
      res.status(404).json({ success: false, message: 'Fixture not found.' });
      return;
    }

    const [safeFixture, rawLiveUpdates, bracketMatches] = await Promise.all([
      attachTenantTournaments([fixture], tenantId),
      prisma.liveMatchUpdate.findMany({
        where: { fixtureId, tenantId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      getTenantBracketMatches(fixture, tenantId),
    ]);
    const liveUpdates = await retainTenantTeamReferences(rawLiveUpdates, tenantId, ['teamId']);
    res.status(200).json({
      success: true,
      data: { ...safeFixture[0], liveUpdates, bracketMatches },
    });
  } catch (error: any) {
    console.error('Error fetching fixture:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Create a new fixture
 */
export const createFixture = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsManager(req, res);
    if (!tenantId) return;

    const {
      tournamentId,
      sportName,
      homeTeam,
      awayTeam,
      homeTeamId,
      awayTeamId,
      homeDistrict,
      awayDistrict,
      competitionName,
      roundName,
      date,
      time,
      venue,
    } = req.body;

    if ([sportName, homeTeam, awayTeam, competitionName, venue].some((value) =>
      typeof value !== 'string' || !value.trim()) || !date) {
      res.status(400).json({
        success: false,
        message: 'sportName, homeTeam, awayTeam, competitionName, date, and venue are required.',
      });
      return;
    }
    if ([homeTeamId, awayTeamId].some((id) => id !== undefined && id !== null && (typeof id !== 'string' || !id.trim())) ||
        (homeTeamId && homeTeamId === awayTeamId)) {
      res.status(400).json({ success: false, message: 'Invalid fixture team selection.' });
      return;
    }
    const teamIds = [homeTeamId, awayTeamId].filter((id): id is string => typeof id === 'string');
    const selectedTeams = teamIds.length ? await prisma.sportsTeam.findMany({
      where: { tenantId, id: { in: teamIds }, sportName: { equals: sportName.trim(), mode: 'insensitive' } },
      select: { id: true, name: true },
    }) : [];
    if (selectedTeams.length !== teamIds.length) {
      res.status(400).json({ success: false, message: 'Selected teams must belong to this school and sport.' });
      return;
    }

    if (tournamentId !== undefined && tournamentId !== null && typeof tournamentId !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid tournament ID.' });
      return;
    }
    const normalizedTournamentId = typeof tournamentId === 'string' && tournamentId.trim()
      ? tournamentId.trim()
      : null;
    if (normalizedTournamentId) {
      const tournament = await prisma.sportsTournament.findFirst({
        where: { id: normalizedTournamentId, tenantId },
        select: { id: true },
      });
      if (!tournament) {
        res.status(404).json({ success: false, message: 'Tournament not found.' });
        return;
      }
    }

    const fixtureDate = new Date(date);
    if (Number.isNaN(fixtureDate.getTime())) {
      res.status(400).json({ success: false, message: 'Invalid date format.' });
      return;
    }

    const { fixture, notificationCount } = await prisma.$transaction(async (tx) => {
      const fixture = await tx.sportsFixture.create({
        data: {
        tenantId,
        tournamentId: normalizedTournamentId,
        sportName: sportName.trim(),
        homeTeam: selectedTeams.find((team) => team.id === homeTeamId)?.name ?? homeTeam.trim(),
        awayTeam: selectedTeams.find((team) => team.id === awayTeamId)?.name ?? awayTeam.trim(),
        homeTeamId: homeTeamId ?? null,
        awayTeamId: awayTeamId ?? null,
        homeDistrict: homeDistrict ? (homeDistrict as string).trim() : null,
        awayDistrict: awayDistrict ? (awayDistrict as string).trim() : null,
        competitionName: competitionName.trim(),
        roundName: roundName ? (roundName as string).trim() : null,
        date: fixtureDate,
        time: time || '00:00',
        venue: venue.trim(),
        status: 'UPCOMING',
        },
        include: { tournament: true },
      });
      const notificationCount = await createFixtureNotifications(tx, tenantId, fixture, false);
      return { fixture, notificationCount };
    });

    res.status(201).json({ success: true, data: fixture, notificationCount });
  } catch (error: any) {
    console.error('Error creating fixture:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Update fixture details (not live updates)
 */
export const updateFixture = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsManager(req, res);
    if (!tenantId) return;

    const { fixtureId } = req.params;
    const {
      tournamentId,
      sportName,
      homeTeam,
      awayTeam,
      homeTeamId,
      awayTeamId,
      competitionName,
      roundName,
      date,
      time,
      venue,
      status,
    } = req.body;

    const existing = await prisma.sportsFixture.findFirst({
      where: { id: fixtureId, tenantId },
    });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Fixture not found.' });
      return;
    }

    const data: Prisma.SportsFixtureUncheckedUpdateInput = {};
    if ([homeTeamId, awayTeamId].some((id) => id !== undefined && id !== null && (typeof id !== 'string' || !id.trim()))) {
      res.status(400).json({ success: false, message: 'Invalid fixture team selection.' });
      return;
    }
    const nextSport = typeof sportName === 'string' && sportName.trim() ? sportName.trim() : existing.sportName;
    const sportChanged = nextSport !== existing.sportName;
    const nextHomeId = homeTeamId !== undefined ? homeTeamId
      : sportChanged || (typeof homeTeam === 'string' && homeTeam.trim() !== existing.homeTeam) ? null : existing.homeTeamId;
    const nextAwayId = awayTeamId !== undefined ? awayTeamId
      : sportChanged || (typeof awayTeam === 'string' && awayTeam.trim() !== existing.awayTeam) ? null : existing.awayTeamId;
    if (nextHomeId && nextHomeId === nextAwayId) {
      res.status(400).json({ success: false, message: 'Fixture teams must be different.' });
      return;
    }
    const teamIds = [nextHomeId, nextAwayId].filter((id): id is string => typeof id === 'string');
    const selectedTeams = teamIds.length ? await prisma.sportsTeam.findMany({
      where: { tenantId, id: { in: teamIds }, sportName: { equals: nextSport, mode: 'insensitive' } },
      select: { id: true, name: true },
    }) : [];
    if (selectedTeams.length !== teamIds.length) {
      res.status(400).json({ success: false, message: 'Selected teams must belong to this school and sport.' });
      return;
    }
    data.homeTeamId = nextHomeId;
    data.awayTeamId = nextAwayId;
    if (tournamentId !== undefined) {
      if (tournamentId !== null && typeof tournamentId !== 'string') {
        res.status(400).json({ success: false, message: 'Invalid tournament ID.' });
        return;
      }
      if (typeof tournamentId === 'string') {
        const tournament = await prisma.sportsTournament.findFirst({
          where: { id: tournamentId, tenantId },
          select: { id: true },
        });
        if (!tournament) {
          res.status(404).json({ success: false, message: 'Tournament not found.' });
          return;
        }
      }
      data.tournamentId = tournamentId;
    }
    if (typeof sportName === 'string' && sportName.trim()) data.sportName = sportName.trim();
    if (typeof homeTeam === 'string' && homeTeam.trim()) data.homeTeam = homeTeam.trim();
    if (typeof awayTeam === 'string' && awayTeam.trim()) data.awayTeam = awayTeam.trim();
    if (nextHomeId) data.homeTeam = selectedTeams.find((team) => team.id === nextHomeId)!.name;
    if (nextAwayId) data.awayTeam = selectedTeams.find((team) => team.id === nextAwayId)!.name;
    if (typeof competitionName === 'string' && competitionName.trim()) data.competitionName = competitionName.trim();
    if (typeof roundName === 'string') data.roundName = roundName.trim() || null;
    if (date) {
      const dateObj = new Date(date);
      if (Number.isNaN(dateObj.getTime())) {
        res.status(400).json({ success: false, message: 'Invalid date format.' });
        return;
      }
      data.date = dateObj;
    }
    if (time) data.time = time;
    if (venue) data.venue = (venue as string).trim();
    if (status !== undefined) {
      if (!['UPCOMING', 'LIVE', 'COMPLETED', 'CANCELLED'].includes(status)) {
        res.status(400).json({ success: false, message: 'Invalid fixture status.' });
        return;
      }
      data.status = status;
    }

    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "SportsFixture" WHERE "id" = ${fixtureId} AND "tenantId" = ${tenantId} FOR UPDATE`;
      const before = await tx.sportsFixture.findFirst({ where: { id: fixtureId, tenantId } });
      if (!before) return { kind: 'not_found' as const };
      if (before.updatedAt.getTime() !== existing.updatedAt.getTime()) return { kind: 'changed' as const };
      const { count } = await tx.sportsFixture.updateMany({ where: { id: fixtureId, tenantId }, data });
      if (!count) return { kind: 'not_found' as const };
      const fixture = await tx.sportsFixture.findFirst({ where: { id: fixtureId, tenantId } });
      if (!fixture) return { kind: 'not_found' as const };
      const changed = fixture.homeTeamId !== before.homeTeamId || fixture.awayTeamId !== before.awayTeamId ||
        fixture.homeTeam !== before.homeTeam || fixture.awayTeam !== before.awayTeam ||
        fixture.date.getTime() !== before.date.getTime() || fixture.time !== before.time ||
        fixture.venue !== before.venue;
      if (changed) await createFixtureNotifications(tx, tenantId, fixture, false);
      return { kind: 'updated' as const, fixture };
    });
    if (outcome.kind === 'changed') {
      res.status(409).json({ success: false, message: 'Fixture changed. Reload and retry.' });
      return;
    }
    if (outcome.kind === 'not_found') {
      res.status(404).json({ success: false, message: 'Fixture not found.' });
      return;
    }
    const [updated] = await attachTenantTournaments([outcome.fixture], tenantId);

    res.status(200).json({ success: true, data: updated });
  } catch (error: any) {
    console.error('Error updating fixture:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Update live match score
 */
export const updateLiveScore = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsAdmin(req, res);
    if (!tenantId) return;

    const { fixtureId } = req.params;
    const { homeScore, awayScore, period, periodTime, event, playerName, teamId } = req.body;

    if (homeScore === undefined || awayScore === undefined) {
      res.status(400).json({ success: false, message: 'homeScore and awayScore are required.' });
      return;
    }

    if (typeof homeScore !== 'number' || typeof awayScore !== 'number' || homeScore < 0 || awayScore < 0) {
      res.status(400).json({ success: false, message: 'Scores must be non-negative numbers.' });
      return;
    }

    const fixture = await prisma.sportsFixture.findFirst({
      where: { id: fixtureId, tenantId },
    });

    if (!fixture) {
      res.status(404).json({ success: false, message: 'Fixture not found.' });
      return;
    }

    if (teamId !== undefined && teamId !== null) {
      if (typeof teamId !== 'string' || !teamId.trim()) {
        res.status(400).json({ success: false, message: 'Invalid team ID.' });
        return;
      }
      const team = await prisma.sportsTeam.findFirst({
        where: { id: teamId, tenantId },
        select: { id: true },
      });
      if (!team) {
        res.status(404).json({ success: false, message: 'Team not found.' });
        return;
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const { count } = await tx.sportsFixture.updateMany({
        where: { id: fixtureId, tenantId },
        data: {
          homeScore: homeScore.toString(),
          awayScore: awayScore.toString(),
          status: 'LIVE',
          recordedAt: new Date(),
        },
      });
      if (!count) return null;
      const liveUpdate = await tx.liveMatchUpdate.create({
        data: {
          tenantId,
          fixtureId,
          homeScore,
          awayScore,
          period: period || 1,
          periodTime: periodTime || null,
          event: event || null,
          playerName: playerName || null,
          teamId: teamId || null,
          updatedBy: req.user?.userId || 'SYSTEM',
        },
      });
      const updatedFixture = await tx.sportsFixture.findFirst({ where: { id: fixtureId, tenantId } });
      return updatedFixture ? { updatedFixture, liveUpdate } : null;
    });
    if (!result) {
      res.status(404).json({ success: false, message: 'Fixture not found.' });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        fixture: (await attachTenantTournaments([result.updatedFixture], tenantId))[0],
        liveUpdate: (await retainTenantTeamReferences([result.liveUpdate], tenantId, ['teamId']))[0],
      },
    });
  } catch (error: any) {
    console.error('Error updating live score:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Get live updates for a fixture
 */
export const getLiveUpdates = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { fixtureId } = req.params;
    const { limit = 50 } = req.query;
    const limitNum = Math.min(200, Math.max(1, parseInt(limit as string) || 50));

    const fixture = await prisma.sportsFixture.findFirst({
      where: { id: fixtureId, tenantId },
    });

    if (!fixture) {
      res.status(404).json({ success: false, message: 'Fixture not found.' });
      return;
    }

    const rawUpdates = await prisma.liveMatchUpdate.findMany({
      where: { fixtureId, tenantId },
      orderBy: { createdAt: 'desc' },
      take: limitNum,
    });
    const updates = await retainTenantTeamReferences(rawUpdates, tenantId, ['teamId']);

    res.status(200).json({
      success: true,
      data: updates.reverse(),
    });
  } catch (error: any) {
    console.error('Error fetching live updates:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Mark fixture as completed and record final score
 */
export const completeFixture = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsAdmin(req, res);
    if (!tenantId) return;

    const { fixtureId } = req.params;
    const { homeScore, awayScore, outcome, notes } = req.body;

    if (homeScore === undefined || awayScore === undefined) {
      res.status(400).json({ success: false, message: 'homeScore and awayScore are required.' });
      return;
    }

    const fixture = await prisma.sportsFixture.findFirst({
      where: { id: fixtureId, tenantId },
    });

    if (!fixture) {
      res.status(404).json({ success: false, message: 'Fixture not found.' });
      return;
    }

    let outcomeValue = outcome || 'DRAW';
    if (homeScore > awayScore) {
      outcomeValue = `${fixture.homeTeam} WON`;
    } else if (awayScore > homeScore) {
      outcomeValue = `${fixture.awayTeam} WON`;
    }

    const updatedFixture = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "SportsFixture" WHERE "id" = ${fixtureId} AND "tenantId" = ${tenantId} FOR UPDATE`;
      const before = await tx.sportsFixture.findFirst({ where: { id: fixtureId, tenantId } });
      if (!before) return null;
      const { count } = await tx.sportsFixture.updateMany({
        where: { id: fixtureId, tenantId },
        data: {
          homeScore: homeScore.toString(),
          awayScore: awayScore.toString(),
          outcome: outcomeValue,
          status: 'COMPLETED',
          recordedAt: new Date(),
        },
      });
      if (!count) return null;
      const updated = await tx.sportsFixture.findFirst({ where: { id: fixtureId, tenantId } });
      if (updated && (before.status !== 'COMPLETED' || before.homeScore !== updated.homeScore ||
          before.awayScore !== updated.awayScore)) {
        await createFixtureNotifications(tx, tenantId, updated, true);
      }
      return updated;
    });
    if (!updatedFixture) {
      res.status(404).json({ success: false, message: 'Fixture not found.' });
      return;
    }
    const [safeFixture, bracketMatches] = await Promise.all([
      attachTenantTournaments([updatedFixture], tenantId),
      getTenantBracketMatches(updatedFixture, tenantId),
    ]);

    res.status(200).json({ success: true, data: { ...safeFixture[0], bracketMatches } });
  } catch (error: any) {
    console.error('Error completing fixture:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Get fixtures by calendar view (filtered by date range, sport, etc)
 */
export const getFixturesByDateRange = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { startDate, endDate, sportName, venue } = req.query;

    if (!startDate || !endDate) {
      res.status(400).json({ success: false, message: 'startDate and endDate are required (ISO format).' });
      return;
    }

    const start = new Date(startDate as string);
    const end = new Date(endDate as string);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      res.status(400).json({ success: false, message: 'Invalid date format. Use ISO format (YYYY-MM-DD).' });
      return;
    }

    const where: Prisma.SportsFixtureWhereInput = {
      tenantId,
      date: {
        gte: start,
        lte: end,
      },
      ...(sportName && { sportName: { contains: sportName as string, mode: 'insensitive' } }),
      ...(venue && { venue: { contains: venue as string, mode: 'insensitive' } }),
    };

    const fixtures = await prisma.sportsFixture.findMany({
      where,
      orderBy: { date: 'asc' },
    });
    const safeFixtures = await attachTenantTournaments(fixtures, tenantId);

    // Group by date for calendar view
    const groupedByDate: Record<string, typeof fixtures> = {};
    safeFixtures.forEach((fixture) => {
      const dateStr = fixture.date.toISOString().split('T')[0];
      if (!groupedByDate[dateStr]) {
        groupedByDate[dateStr] = [];
      }
      groupedByDate[dateStr].push(fixture);
    });

    res.status(200).json({
      success: true,
      data: {
        fixtures: safeFixtures,
        groupedByDate,
        dateRange: {
          startDate: start.toISOString().split('T')[0],
          endDate: end.toISOString().split('T')[0],
        },
      },
    });
  } catch (error: any) {
    console.error('Error fetching fixtures by date range:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Get upcoming fixtures
 */
export const getUpcomingFixtures = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { limit = 20 } = req.query;
    const limitNum = Math.min(100, Math.max(1, parseInt(limit as string) || 20));

    const fixtures = await prisma.sportsFixture.findMany({
      where: {
        tenantId,
        status: 'UPCOMING',
        date: {
          gte: new Date(),
        },
      },
      orderBy: { date: 'asc' },
      take: limitNum,
    });

    res.status(200).json({ success: true, data: await attachTenantTournaments(fixtures, tenantId) });
  } catch (error: any) {
    console.error('Error fetching upcoming fixtures:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Get recently completed fixtures
 */
export const getRecentlyCompletedFixtures = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { limit = 20, days = 30 } = req.query;
    const limitNum = Math.min(100, Math.max(1, parseInt(limit as string) || 20));
    const daysNum = Math.max(1, parseInt(days as string) || 30);

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysNum);

    const fixtures = await prisma.sportsFixture.findMany({
      where: {
        tenantId,
        status: 'COMPLETED',
        recordedAt: {
          gte: cutoffDate,
        },
      },
      orderBy: { recordedAt: 'desc' },
      take: limitNum,
    });

    res.status(200).json({ success: true, data: await attachTenantTournaments(fixtures, tenantId) });
  } catch (error: any) {
    console.error('Error fetching recently completed fixtures:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};
