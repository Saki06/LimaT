// @ts-nocheck
import { Response } from 'express';
import { Prisma, BracketType, MatchStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';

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

// Helper to ensure value is string (handles arrays from form data)
const ensureString = (val: any): string | null => {
  if (!val) return null;
  if (Array.isArray(val)) return val[0] || null;
  return String(val);
};

// Helper to ensure value is number
const ensureNumber = (val: any): number | null => {
  if (!val) return null;
  const str = Array.isArray(val) ? val[0] : String(val);
  const num = parseInt(str);
  return Number.isNaN(num) ? null : num;
};

/**
 * Create a new tournament bracket
 */
export const createBracket = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsAdmin(req, res);
    if (!tenantId) return;

    const body = req.body;
    const tournamentId = ensureString(body.tournamentId);
    const typeStr = ensureString(body.type);
    const stageNum = ensureNumber(body.stage);
    const stageNameStr = ensureString(body.stageName);
    const matchCountNum = ensureNumber(body.matchCount) || 0;

    if (!tournamentId || !typeStr || !stageNum) {
      res.status(400).json({
        success: false,
        message: 'tournamentId, type, and stage are required.',
      });
      return;
    }

    if (!['KNOCKOUT', 'GROUP', 'ROUND_ROBIN', 'LEAGUE'].includes(typeStr)) {
      res.status(400).json({
        success: false,
        message: 'type must be KNOCKOUT, GROUP, ROUND_ROBIN, or LEAGUE.',
      });
      return;
    }

    const tournament = await prisma.sportsTournament.findUnique({
      where: { id: tournamentId },
    });

    if (!tournament || tournament.tenantId !== tenantId) {
      res.status(404).json({ success: false, message: 'Tournament not found.' });
      return;
    }

    const bracket = await prisma.tournamentBracket.create({
      data: {
        tenantId,
        tournamentId,
        type: typeStr as BracketType,
        stage: stageNum,
        stageName: stageNameStr || `Round ${stageNum}`,
        matchCount: matchCountNum,
        status: 'pending',
      },
    });

    res.status(201).json({ success: true, data: bracket });
  } catch (error: any) {
    if (error.code === 'P2002') {
      res.status(409).json({ success: false, message: 'Bracket for this stage already exists.' });
      return;
    }
    console.error('Error creating bracket:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Get bracket by ID with all matches
 */
export const getBracketById = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { bracketId } = req.params;

    const bracket = await prisma.tournamentBracket.findUnique({
      where: { id: bracketId },
      include: {
        tournament: true,
        matches: {
          where: { tenantId },
          orderBy: { matchNumber: 'asc' },
          include: { fixture: true },
        },
      },
    });

    if (!bracket || bracket.tenantId !== tenantId) {
      res.status(404).json({ success: false, message: 'Bracket not found.' });
      return;
    }

    const tournament = await prisma.sportsTournament.findFirst({
      where: { id: bracket.tournamentId, tenantId },
      select: { id: true },
    });
    if (!tournament) {
      res.status(404).json({ success: false, message: 'Bracket not found.' });
      return;
    }
    bracket.matches = bracket.matches.filter((match: any) =>
      !match.fixture || match.fixture.tenantId === tenantId,
    );

    res.status(200).json({ success: true, data: bracket });
  } catch (error: any) {
    console.error('Error fetching bracket:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Get all brackets for a tournament
 */
export const getTournamentBrackets = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    // @ts-ignore
    const { tournamentId } = req.params;

    const tournament = await prisma.sportsTournament.findUnique({
      where: { id: tournamentId as string },
    });

    if (!tournament || tournament.tenantId !== tenantId) {
      res.status(404).json({ success: false, message: 'Tournament not found.' });
      return;
    }

    const brackets = await prisma.tournamentBracket.findMany({
      where: { tournamentId: tournamentId as string, tenantId },
      include: {
        matches: {
          where: { tenantId },
          orderBy: { matchNumber: 'asc' },
        },
      },
      orderBy: { stage: 'asc' },
    });

    res.status(200).json({ success: true, data: brackets });
  } catch (error: any) {
    console.error('Error fetching tournament brackets:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

export const addMatchToBracket = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsAdmin(req, res);
    if (!tenantId) return;

    const { bracketId } = req.params;
    const { matchNumber, team1Id, team1Name, team2Id, team2Name, fixtureId, scheduledDate, venue } =
      req.body;

    const matchNumVal = ensureNumber(matchNumber);
    const team1IdStr = ensureString(team1Id);
    const team1NameStr = ensureString(team1Name);
    const team2IdStr = ensureString(team2Id);
    const team2NameStr = ensureString(team2Name);
    const fixtureIdStr = ensureString(fixtureId);
    const venueStr = ensureString(venue);

    if (!matchNumVal || (!team1NameStr && !team1IdStr) || (!team2NameStr && !team2IdStr)) {
      res.status(400).json({
        success: false,
        message: 'matchNumber, team1Name or team1Id, and team2Name or team2Id are required.',
      });
      return;
    }

    const bracket = await prisma.tournamentBracket.findUnique({
      where: { id: bracketId },
    });

    if (!bracket || bracket.tenantId !== tenantId) {
      res.status(404).json({ success: false, message: 'Bracket not found.' });
      return;
    }

    const tournament = await prisma.sportsTournament.findFirst({
      where: { id: bracket.tournamentId, tenantId },
      select: { id: true },
    });
    if (!tournament) {
      res.status(404).json({ success: false, message: 'Bracket not found.' });
      return;
    }

    for (const teamId of [team1IdStr, team2IdStr].filter((value): value is string => Boolean(value))) {
      const team = await prisma.sportsTeam.findFirst({
        where: { id: teamId, tenantId },
        select: { id: true },
      });
      if (!team) {
        res.status(404).json({ success: false, message: 'Team not found.' });
        return;
      }
    }

    if (fixtureIdStr) {
      const fixture = await prisma.sportsFixture.findFirst({
        where: { id: fixtureIdStr, tenantId },
        select: { id: true, tournamentId: true },
      });
      if (!fixture || (fixture.tournamentId && fixture.tournamentId !== bracket.tournamentId)) {
        res.status(404).json({ success: false, message: 'Fixture not found for this bracket.' });
        return;
      }
    }

    // Check for duplicate match number in bracket
    const existing = await prisma.bracketMatch.findFirst({
      where: { bracketId, tenantId, matchNumber: matchNumVal },
    });

    if (existing) {
      res.status(409).json({ success: false, message: 'Match number already exists in this bracket.' });
      return;
    }

    const match = await prisma.bracketMatch.create({
      data: {
        tenantId,
        bracketId,
        matchNumber: matchNumVal,
        team1Id: team1IdStr,
        team1Name: team1NameStr,
        team2Id: team2IdStr,
        team2Name: team2NameStr,
        fixtureId: fixtureIdStr,
        scheduledDate: scheduledDate ? new Date(scheduledDate) : null,
        venue: venueStr,
        status: 'UPCOMING',
      },
      include: { fixture: true },
    });

    // Increment bracket's match count
    await prisma.tournamentBracket.update({
      where: { id: bracketId },
      data: { matchCount: bracket.matchCount + 1 },
    });

    res.status(201).json({ success: true, data: match });
  } catch (error: any) {
    console.error('Error adding match to bracket:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Update bracket match with result
 */
export const updateBracketMatchResult = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsAdmin(req, res);
    if (!tenantId) return;

    const { matchId } = req.params;
    const { team1Score, team2Score, winnerId, winnerName, notes } = req.body;

    if (team1Score === undefined || team2Score === undefined) {
      res.status(400).json({ success: false, message: 'team1Score and team2Score are required.' });
      return;
    }

    if (!winnerId && !winnerName) {
      res.status(400).json({ success: false, message: 'winnerId or winnerName is required.' });
      return;
    }

    const match = await prisma.bracketMatch.findUnique({
      where: { id: matchId },
      include: { bracket: true },
    });

    if (!match || match.tenantId !== tenantId || match.bracket?.tenantId !== tenantId) {
      res.status(404).json({ success: false, message: 'Match not found.' });
      return;
    }

    const tournamentForMatch = await prisma.sportsTournament.findFirst({
      where: { id: match.bracket.tournamentId, tenantId },
      select: { id: true },
    });
    if (!tournamentForMatch) {
      res.status(404).json({ success: false, message: 'Match not found.' });
      return;
    }

    if (winnerId) {
      if (typeof winnerId !== 'string') {
        res.status(400).json({ success: false, message: 'Invalid winning team ID.' });
        return;
      }
      const winnerTeam = await prisma.sportsTeam.findFirst({
        where: { id: winnerId, tenantId },
        select: { id: true },
      });
      if (!winnerTeam || ([match.team1Id, match.team2Id].some(Boolean) && ![match.team1Id, match.team2Id].includes(winnerId))) {
        res.status(404).json({ success: false, message: 'Winning team not found for this match.' });
        return;
      }
    } else if (
      typeof winnerName === 'string' &&
      [match.team1Name, match.team2Name].some(Boolean) &&
      ![match.team1Name, match.team2Name].includes(winnerName)
    ) {
      res.status(400).json({ success: false, message: 'Winner must be one of the teams in this match.' });
      return;
    }

    if (match.status === 'COMPLETED') {
      res.status(409).json({
        success: false,
        message: 'Cannot update result for an already completed match.',
      });
      return;
    }

    const changed = await prisma.bracketMatch.updateMany({
      where: { id: matchId, tenantId },
      data: {
        team1Score,
        team2Score,
        winnerId: winnerId || null,
        winnerName: winnerName || null,
        status: 'COMPLETED',
        notes: notes || null,
      },
    });
    if (changed.count !== 1) {
      res.status(404).json({ success: false, message: 'Match not found.' });
      return;
    }
    const updated = await prisma.bracketMatch.findFirst({
      where: { id: matchId, tenantId },
      include: { fixture: true, bracket: true },
    });

    res.status(200).json({ success: true, data: updated });
  } catch (error: any) {
    console.error('Error updating bracket match result:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Auto-progress winners to next round
 */
export const progressWinnerToNextRound = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsAdmin(req, res);
    if (!tenantId) return;

    const { matchId } = req.params;
    const { nextBracketId, nextMatchNumber } = req.body;

    if (!nextBracketId || !nextMatchNumber) {
      res.status(400).json({
        success: false,
        message: 'nextBracketId and nextMatchNumber are required.',
      });
      return;
    }

    const match = await prisma.bracketMatch.findUnique({
      where: { id: matchId },
      include: { bracket: { select: { id: true, tenantId: true, tournamentId: true } } },
    });

    if (!match || match.tenantId !== tenantId || match.bracket?.tenantId !== tenantId) {
      res.status(404).json({ success: false, message: 'Match not found.' });
      return;
    }

    const sourceTournament = await prisma.sportsTournament.findFirst({
      where: { id: match.bracket.tournamentId, tenantId },
      select: { id: true },
    });
    if (!sourceTournament) {
      res.status(404).json({ success: false, message: 'Match not found.' });
      return;
    }

    if (match.status !== 'COMPLETED') {
      res.status(409).json({
        success: false,
        message: 'Can only progress completed matches.',
      });
      return;
    }

    if (!match.winnerId && !match.winnerName) {
      res.status(409).json({
        success: false,
        message: 'Match has no winner set.',
      });
      return;
    }

    // Get or create match in next round
    const nextBracket = await prisma.tournamentBracket.findUnique({
      where: { id: nextBracketId },
    });

    if (
      !nextBracket ||
      nextBracket.tenantId !== tenantId ||
      nextBracket.tournamentId !== match.bracket.tournamentId
    ) {
      res.status(404).json({ success: false, message: 'Next bracket not found.' });
      return;
    }

    if (match.winnerId) {
      const winner = await prisma.sportsTeam.findFirst({
        where: { id: match.winnerId, tenantId },
        select: { id: true },
      });
      if (!winner || ![match.team1Id, match.team2Id].includes(match.winnerId)) {
        res.status(404).json({ success: false, message: 'Winner not found for this match.' });
        return;
      }
    } else if (
      match.winnerName &&
      [match.team1Name, match.team2Name].some(Boolean) &&
      ![match.team1Name, match.team2Name].includes(match.winnerName)
    ) {
      res.status(409).json({ success: false, message: 'Winner does not belong to this match.' });
      return;
    }

    const nextMatch = await prisma.$transaction(async (tx) => {
      let candidate = await tx.bracketMatch.findFirst({
        where: {
          bracketId: nextBracketId,
          tenantId,
          matchNumber: parseInt(nextMatchNumber),
        },
      });

      if (!candidate) {
        candidate = await tx.bracketMatch.create({
          data: {
            tenantId,
            bracketId: nextBracketId,
            matchNumber: parseInt(nextMatchNumber),
            team1Id: match.winnerId || null,
            team1Name: match.winnerName || null,
            status: 'UPCOMING',
          },
        });

        const bracketUpdate = await tx.tournamentBracket.updateMany({
          where: { id: nextBracketId, tenantId, tournamentId: match.bracket.tournamentId },
          data: { matchCount: { increment: 1 } },
        });
        if (bracketUpdate.count !== 1) {
          throw Object.assign(new Error('Next bracket not found.'), { statusCode: 404 });
        }
        return candidate;
      }

      const isTeam1Empty = !candidate.team1Id && !candidate.team1Name;
      const isTeam2Empty = !candidate.team2Id && !candidate.team2Name;
      if (!isTeam1Empty && !isTeam2Empty) {
        throw Object.assign(new Error('Next-round match already has both teams.'), { statusCode: 409 });
      }
      const slotWhere = isTeam1Empty
        ? { team1Id: null, team1Name: null }
        : { team2Id: null, team2Name: null };
      const changed = await tx.bracketMatch.updateMany({
        where: { id: candidate.id, tenantId, bracketId: nextBracketId, ...slotWhere },
        data: isTeam1Empty
          ? { team1Id: match.winnerId || null, team1Name: match.winnerName || null }
          : { team2Id: match.winnerId || null, team2Name: match.winnerName || null },
      });
      if (changed.count !== 1) {
        throw Object.assign(new Error('Next-round match changed. Reload and retry.'), { statusCode: 409 });
      }
      return tx.bracketMatch.findFirst({
        where: { id: candidate.id, tenantId, bracketId: nextBracketId },
        include: { fixture: true },
      });
    });

    res.status(200).json({
      success: true,
      data: {
        currentMatch: match,
        nextMatch,
      },
    });
  } catch (error: any) {
    if (error?.statusCode === 404 || error?.statusCode === 409) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    console.error('Error progressing winner:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Get bracket match results
 */
export const getBracketResults = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsTenant(req, res);
    if (!tenantId) return;

    const { bracketId } = req.params;

    const bracket = await prisma.tournamentBracket.findUnique({
      where: { id: bracketId },
      include: {
        matches: {
          where: { tenantId, status: 'COMPLETED' },
          orderBy: { matchNumber: 'asc' },
          include: { fixture: true },
        },
      },
    });

    if (!bracket || bracket.tenantId !== tenantId) {
      res.status(404).json({ success: false, message: 'Bracket not found.' });
      return;
    }

    const tournament = await prisma.sportsTournament.findFirst({
      where: { id: bracket.tournamentId, tenantId },
      select: { id: true },
    });
    if (!tournament) {
      res.status(404).json({ success: false, message: 'Bracket not found.' });
      return;
    }
    bracket.matches = bracket.matches.filter((match: any) =>
      !match.fixture || match.fixture.tenantId === tenantId,
    );

    res.status(200).json({ success: true, data: bracket });
  } catch (error: any) {
    console.error('Error fetching bracket results:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

/**
 * Update bracket status
 */
export const updateBracketStatus = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  try {
    const tenantId = requireSportsAdmin(req, res);
    if (!tenantId) return;

    const { bracketId } = req.params;
    const { status } = req.body;

    if (!status || !['pending', 'in_progress', 'completed'].includes(status)) {
      res.status(400).json({
        success: false,
        message: 'status must be pending, in_progress, or completed.',
      });
      return;
    }

    const bracket = await prisma.tournamentBracket.findUnique({
      where: { id: bracketId },
    });

    if (!bracket || bracket.tenantId !== tenantId) {
      res.status(404).json({ success: false, message: 'Bracket not found.' });
      return;
    }

    const tournament = await prisma.sportsTournament.findFirst({
      where: { id: bracket.tournamentId, tenantId },
      select: { id: true },
    });
    if (!tournament) {
      res.status(404).json({ success: false, message: 'Bracket not found.' });
      return;
    }

    const changed = await prisma.tournamentBracket.updateMany({
      where: { id: bracketId, tenantId },
      data: { status },
    });
    if (changed.count !== 1) {
      res.status(404).json({ success: false, message: 'Bracket not found.' });
      return;
    }
    const updated = await prisma.tournamentBracket.findFirst({
      where: { id: bracketId, tenantId },
      include: { matches: { where: { tenantId }, orderBy: { matchNumber: 'asc' } } },
    });

    res.status(200).json({ success: true, data: updated });
  } catch (error: any) {
    console.error('Error updating bracket status:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};
