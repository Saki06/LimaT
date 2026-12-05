import { Prisma, SportsFixture } from '@prisma/client';

export async function createFixtureNotifications(
  tx: Prisma.TransactionClient,
  tenantId: string,
  fixture: SportsFixture,
  result: boolean,
): Promise<number> {
  const teamIds = [fixture.homeTeamId, fixture.awayTeamId].filter((id): id is string => Boolean(id));
  if (!teamIds.length) return 0;
  const members = await tx.sportsTeamMember.findMany({
    where: { tenantId, teamId: { in: teamIds }, isActive: true,
      team: { tenantId }, user: { tenantId, isActive: true } },
    select: { userId: true },
  });
  const recipientIds = [...new Set(members.map((member) => member.userId))];
  if (!recipientIds.length) return 0;
  const message = result
    ? `${fixture.homeTeam} ${fixture.homeScore} - ${fixture.awayScore} ${fixture.awayTeam}`
    : `${fixture.homeTeam} vs ${fixture.awayTeam} on ${fixture.date.toISOString().slice(0, 10)} at ${fixture.venue}.`;
  const created = await tx.notification.createMany({ data: recipientIds.map((recipientId) => ({
    tenantId, recipientId, type: result ? 'MATCH_RESULT' : 'FIXTURE_SCHEDULE',
    title: result ? 'Match result' : 'Match scheduled', message,
    relatedEntityId: fixture.id, relatedEntityType: 'FIXTURE', sentVia: 'IN_APP',
  })) });
  return created.count;
}
