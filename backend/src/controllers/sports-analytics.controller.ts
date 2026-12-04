import { NextFunction, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';

function authorize(req: AuthenticatedRequest, res: Response): string | null {
  if (!req.user) {
    res.status(401).json({ message: 'Unauthorized' });
    return null;
  }
  if (!req.user.tenantId || !['ADMIN', 'SUPER_ADMIN'].includes(req.user.role)) {
    res.status(403).json({ message: 'Only tenant administrators can view analytics' });
    return null;
  }
  return req.user.tenantId;
}

function dateFilter(req: AuthenticatedRequest, res: Response): Prisma.DateTimeFilter | null {
  const { startDate, endDate } = req.query;
  if ((startDate !== undefined && typeof startDate !== 'string') ||
      (endDate !== undefined && typeof endDate !== 'string')) {
    res.status(400).json({ message: 'Invalid date range' });
    return null;
  }
  const start = startDate ? new Date(startDate) : undefined;
  const end = endDate ? new Date(endDate) : undefined;
  if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime())) ||
      (start && end && start > end)) {
    res.status(400).json({ message: 'Invalid date range' });
    return null;
  }
  return { ...(start && { gte: start }), ...(end && { lte: end }) };
}

function breakdown(rows: { key: string; count: number }[]): Record<string, number> {
  return Object.fromEntries(rows.map(({ key, count }) => [key, count]));
}

export class SportsAnalyticsController {
  async getDashboardSummary(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const tenantId = authorize(req, res);
    if (!tenantId) return;
    try {
      const [registrations, payments, tournaments, fixtures, activeTeams, athletes] = await Promise.all([
        prisma.sportsRegistration.count({ where: { event: { tenantId } } }),
        prisma.sportsRegistrationPayment.groupBy({ by: ['status'], where: { tenantId }, _count: { id: true } }),
        prisma.sportsTournament.count({ where: { tenantId } }),
        prisma.sportsFixture.groupBy({ by: ['status'], where: { tenantId }, _count: { id: true } }),
        prisma.sportsTeam.count({ where: { tenantId, status: 'active' } }),
        prisma.athleteProfile.count({ where: { tenantId } }),
      ]);
      const paymentBreakdown = breakdown(payments.map(p => ({ key: p.status, count: p._count.id })));
      const statusBreakdown = breakdown(fixtures.map(f => ({ key: f.status, count: f._count.id })));
      return res.json({
        registrations: { total: registrations, paymentsApproved: paymentBreakdown.APPROVED || 0,
          paymentsPending: (paymentBreakdown.PENDING || 0) + (paymentBreakdown.SUBMITTED || 0), paymentBreakdown },
        tournaments: { total: tournaments },
        fixtures: { total: fixtures.reduce((sum, f) => sum + f._count.id, 0), completed: statusBreakdown.COMPLETED || 0, statusBreakdown },
        teams: { active: activeTeams }, athletes: { total: athletes },
      });
    } catch (error) { next(error); }
  }

  async getRegistrationAnalytics(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const tenantId = authorize(req, res);
    if (!tenantId) return;
    const createdAt = dateFilter(req, res);
    if (!createdAt) return;
    const { sportEventId } = req.query;
    if (sportEventId !== undefined && typeof sportEventId !== 'string') {
      return res.status(400).json({ message: 'Invalid event identifier' });
    }
    try {
      const where: Prisma.SportsRegistrationWhereInput = {
        event: { tenantId }, createdAt, ...(sportEventId && { eventId: sportEventId }),
      };
      const [events, statuses] = await Promise.all([
        prisma.sportsRegistration.groupBy({ by: ['eventId'], where, _count: { id: true } }),
        prisma.sportsRegistration.groupBy({ by: ['status'], where, _count: { id: true } }),
      ]);
      const details = await prisma.sportsEvent.findMany({
        where: { tenantId, id: { in: events.map(e => e.eventId) } },
        select: { id: true, title: true, maxParticipants: true },
      });
      return res.json({
        totalRegistrations: events.reduce((sum, e) => sum + e._count.id, 0),
        bySport: events.map(e => {
          const event = details.find(item => item.id === e.eventId);
          const capacity = event?.maxParticipants ?? null;
          return { eventId: e.eventId, eventName: event?.title, registrations: e._count.id,
            capacity, capacityPercentage: capacity ? Math.round(e._count.id / capacity * 100) : 0 };
        }),
        byStatus: breakdown(statuses.map(s => ({ key: s.status, count: s._count.id }))),
      });
    } catch (error) { next(error); }
  }

  async getPaymentAnalytics(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const tenantId = authorize(req, res);
    if (!tenantId) return;
    const createdAt = dateFilter(req, res);
    if (!createdAt) return;
    try {
      const where = { tenantId, createdAt, currency: 'LKR' };
      const [statuses, methods, totals, approved] = await Promise.all([
        prisma.sportsRegistrationPayment.groupBy({ by: ['status'], where, _count: { id: true } }),
        prisma.sportsRegistrationPayment.groupBy({ by: ['paymentMethod'], where, _count: { id: true } }),
        prisma.sportsRegistrationPayment.aggregate({ where, _sum: { amount: true }, _count: { id: true } }),
        prisma.sportsRegistrationPayment.aggregate({ where: { ...where, status: 'APPROVED' }, _sum: { amount: true } }),
      ]);
      return res.json({
        currency: 'LKR', total: totals._count.id, totalAmount: totals._sum.amount?.toString() ?? '0',
        approvedAmount: approved._sum.amount?.toString() ?? '0',
        byStatus: breakdown(statuses.map(s => ({ key: s.status, count: s._count.id }))),
        byMethod: breakdown(methods.map(m => ({ key: m.paymentMethod, count: m._count.id }))),
      });
    } catch (error) { next(error); }
  }

  async getFixtureAnalytics(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const tenantId = authorize(req, res);
    if (!tenantId) return;
    const date = dateFilter(req, res);
    if (!date) return;
    const { tournamentId } = req.query;
    if (tournamentId !== undefined && typeof tournamentId !== 'string') {
      return res.status(400).json({ message: 'Invalid tournament identifier' });
    }
    try {
      const where: Prisma.SportsFixtureWhereInput = { tenantId, date, ...(tournamentId && { tournamentId }) };
      const [statuses, tournaments] = await Promise.all([
        prisma.sportsFixture.groupBy({ by: ['status'], where, _count: { id: true } }),
        prisma.sportsFixture.groupBy({ by: ['tournamentId'], where, _count: { id: true } }),
      ]);
      const details = await prisma.sportsTournament.findMany({
        where: { tenantId, id: { in: tournaments.flatMap(t => t.tournamentId ? [t.tournamentId] : []) } },
        select: { id: true, name: true },
      });
      const total = statuses.reduce((sum, s) => sum + s._count.id, 0);
      const byStatus = breakdown(statuses.map(s => ({ key: s.status, count: s._count.id })));
      const completed = byStatus.COMPLETED || 0;
      return res.json({ total, completed, completionRate: total ? Math.round(completed / total * 100) : 0,
        byStatus, byTournament: tournaments.map(t => ({ tournamentId: t.tournamentId,
          tournamentName: details.find(d => d.id === t.tournamentId)?.name ?? null, fixtures: t._count.id })) });
    } catch (error) { next(error); }
  }

  async getTeamAnalytics(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const tenantId = authorize(req, res);
    if (!tenantId) return;
    try {
      const teams = await prisma.sportsTeam.findMany({
        where: { tenantId }, select: { id: true, name: true, _count: { select: { members: { where: { tenantId, isActive: true } } } } },
      });
      const stats = teams.map(t => ({ teamId: t.id, teamName: t.name, members: t._count.members,
        totalFixtures: null, completedFixtures: null }));
      return res.json({ total: stats.length,
        averageTeamSize: stats.length ? Math.round(stats.reduce((sum, t) => sum + t.members, 0) / stats.length) : 0,
        teams: stats.sort((a, b) => b.members - a.members) });
    } catch (error) { next(error); }
  }

  async getSportAnalytics(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const tenantId = authorize(req, res);
    if (!tenantId) return;
    try {
      const events = await prisma.sportsEvent.findMany({
        where: { tenantId }, select: { id: true, title: true, maxParticipants: true,
          _count: { select: { registrations: true } } },
      });
      const sports = (await Promise.all(events.map(async e => ({
        eventId: e.id, eventName: e.title, totalRegistrations: e._count.registrations,
        approvedParticipants: await prisma.sportsRegistration.count({
          where: { eventId: e.id, event: { tenantId }, paymentStatus: 'PAID' },
        }),
        totalFixtures: null,
        capacity: e.maxParticipants, utilizationPercentage: e.maxParticipants
          ? Math.round(e._count.registrations / e.maxParticipants * 100) : 0,
      }))))
        .sort((a, b) => b.totalRegistrations - a.totalRegistrations);
      return res.json({ total: sports.length, totalRegistrations: sports.reduce((sum, s) => sum + s.totalRegistrations, 0),
        mostPopular: sports[0] ?? null, sports });
    } catch (error) { next(error); }
  }

  async getTournamentAnalytics(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const tenantId = authorize(req, res);
    if (!tenantId) return;
    try {
      const tournaments = await prisma.sportsTournament.findMany({
        where: { tenantId },
        select: { id: true, name: true, format: true, startDate: true, endDate: true, participatingTeams: true,
          _count: { select: { brackets: true, fixtures: { where: { tenantId } } } } },
      });
      const completed = await prisma.sportsFixture.groupBy({
        by: ['tournamentId'], where: { tenantId, status: 'COMPLETED' }, _count: { id: true },
      });
      const stats = tournaments.map(t => {
        const done = completed.find(f => f.tournamentId === t.id)?._count.id ?? 0;
        return { tournamentId: t.id, tournamentName: t.name, format: t.format, startDate: t.startDate,
          endDate: t.endDate, participatingTeams: t.participatingTeams.length, brackets: t._count.brackets,
          fixtures: t._count.fixtures, completedFixtures: done,
          progressPercentage: t._count.fixtures ? Math.round(done / t._count.fixtures * 100) : 0 };
      });
      return res.json({ total: stats.length, tournaments: stats });
    } catch (error) { next(error); }
  }

  async getDateWiseAnalytics(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const tenantId = authorize(req, res);
    if (!tenantId) return;
    const range = dateFilter(req, res);
    if (!range) return;
    const metric = req.query.metric ?? 'registrations';
    if (typeof metric !== 'string' || !['registrations', 'payments', 'fixtures'].includes(metric)) {
      return res.status(400).json({ message: 'Invalid metric' });
    }
    try {
      let dates: Date[];
      if (metric === 'registrations') {
        const rows = await prisma.sportsRegistration.findMany({ where: { event: { tenantId }, createdAt: range }, select: { createdAt: true } });
        dates = rows.map(r => r.createdAt);
      } else if (metric === 'payments') {
        const rows = await prisma.sportsRegistrationPayment.findMany({ where: { tenantId, status: 'APPROVED', createdAt: range }, select: { createdAt: true } });
        dates = rows.map(r => r.createdAt);
      } else {
        const rows = await prisma.sportsFixture.findMany({ where: { tenantId, date: range }, select: { date: true } });
        dates = rows.map(r => r.date);
      }
      const counts = new Map<string, number>();
      for (const date of dates) {
        const day = date.toISOString().slice(0, 10);
        counts.set(day, (counts.get(day) ?? 0) + 1);
      }
      return res.json({ metric, data: [...counts].sort(([a], [b]) => a.localeCompare(b))
        .map(([date, count]) => ({ date, count })) });
    } catch (error) { next(error); }
  }
}

export default new SportsAnalyticsController();
