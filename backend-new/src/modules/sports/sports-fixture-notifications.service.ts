import { NotificationType, PrismaClient } from "../../../generated/prisma-client";
import { NotificationQueueDispatcher } from "../../infrastructure/queues/notification.dispatcher";

export interface FixtureNotificationTarget {
  id: string;
  tenantId: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeScore: string | null;
  awayScore: string | null;
  venue: string;
  startTime: Date;
}

/**
 * Legacy Parity (`backend/src/services/sportsFixtureNotifications.service.ts`):
 * Resolves active members of participating teams and enqueues idempotent BullMQ
 * `NOTIFICATIONS` jobs (never writing directly from api-user or bypassing worker isolation).
 */
export class SportsFixtureNotificationService {
  constructor(private readonly dispatcher?: NotificationQueueDispatcher) {}

  async notifyFixtureEvent(
    db: PrismaClient,
    fixture: FixtureNotificationTarget,
    isResult: boolean
  ): Promise<{ recipientCount: number; enqueued: number }> {
    if (!this.dispatcher) {
      return { recipientCount: 0, enqueued: 0 };
    }
    const teamIds = [fixture.homeTeamId, fixture.awayTeamId].filter((id): id is string => Boolean(id));
    if (teamIds.length === 0) {
      return { recipientCount: 0, enqueued: 0 };
    }

    const members = await db.sportsTeamMember.findMany({
      where: {
        tenantId: fixture.tenantId,
        teamId: { in: teamIds },
        isActive: true,
      },
      select: { userId: true },
    });

    const recipientIds = [...new Set(members.map((m) => m.userId))];
    if (recipientIds.length === 0) {
      return { recipientCount: 0, enqueued: 0 };
    }

    const title = isResult ? "Match result" : "Match scheduled";
    const message = isResult
      ? `${fixture.homeTeam} ${fixture.homeScore ?? "-"} - ${fixture.awayScore ?? "-"} ${fixture.awayTeam}`
      : `${fixture.homeTeam} vs ${fixture.awayTeam} on ${fixture.startTime.toISOString().slice(0, 10)} at ${fixture.venue}.`;

    let enqueued = 0;
    for (const recipientId of recipientIds) {
      await this.dispatcher.enqueueNotification({
        idempotencyKey: `sports_fixture:${fixture.id}:${isResult ? "result" : "schedule"}:${recipientId}`,
        tenantId: fixture.tenantId,
        recipientId,
        type: isResult ? NotificationType.MATCH_RESULT : NotificationType.FIXTURE_SCHEDULE,
        title,
        message,
        entityType: "SportsFixture",
        entityId: fixture.id,
      });
      enqueued += 1;
    }

    return { recipientCount: recipientIds.length, enqueued };
  }
}
