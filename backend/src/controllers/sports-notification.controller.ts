import { NextFunction, Response } from 'express';
import { NotificationType, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { createFixtureNotifications } from '../services/sportsFixtureNotifications.service';

function scope(req: AuthenticatedRequest, res: Response, admin = false) {
  const user = req.user;
  if (!user?.userId || !user.tenantId) {
    res.status(401).json({ message: 'A tenant account is required.' });
    return null;
  }
  if (admin && !['ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
    res.status(403).json({ message: 'Sports administration access is required.' });
    return null;
  }
  return { tenantId: user.tenantId, recipientId: user.userId };
}

function param(value: unknown): string | null {
  return typeof value === 'string' && value.trim() && value.length <= 128 ? value.trim() : null;
}

function pagination(value: unknown, fallback: number, max: number): number | null {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n <= max ? n : null;
}

export class SportsNotificationController {
  async getUserNotifications(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const identity = scope(req, res);
    if (!identity) return;
    const limit = pagination(req.query.limit, 20, 100);
    const offset = pagination(req.query.offset, 0, 100000);
    const read = req.query.read;
    const type = req.query.type;
    if (!limit || offset === null || (read !== undefined && read !== 'true' && read !== 'false') ||
        (type !== undefined && (typeof type !== 'string' || !Object.values(NotificationType).includes(type as NotificationType)))) {
      return res.status(400).json({ message: 'Invalid notification filter or pagination.' });
    }
    try {
      const where: Prisma.NotificationWhereInput = {
        ...identity, ...(read !== undefined && { read: read === 'true' }),
        ...(type && { type: type as NotificationType }),
      };
      const [data, total] = await Promise.all([
        prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit, skip: offset }),
        prisma.notification.count({ where }),
      ]);
      return res.json({ success: true, data, pagination: { total, limit, offset } });
    } catch (error) { next(error); }
  }

  async markAsRead(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const identity = scope(req, res);
    if (!identity) return;
    const id = param(req.params.notificationId);
    if (!id) return res.status(400).json({ message: 'Invalid notification ID.' });
    try {
      const updated = await prisma.notification.updateMany({
        where: { ...identity, id }, data: { read: true, readAt: new Date() },
      });
      if (!updated.count) return res.status(404).json({ message: 'Notification not found.' });
      return res.json({ success: true, message: 'Notification marked as read.' });
    } catch (error) { next(error); }
  }

  async markMultipleAsRead(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const identity = scope(req, res);
    if (!identity) return;
    const ids = req.body?.notificationIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 100 ||
        ids.some(id => !param(id)) || new Set(ids).size !== ids.length) {
      return res.status(400).json({ message: 'Provide between 1 and 100 distinct notification IDs.' });
    }
    try {
      const updated = await prisma.notification.updateMany({
        where: { ...identity, id: { in: ids } }, data: { read: true, readAt: new Date() },
      });
      return res.json({ success: true, count: updated.count, message: 'Accessible notifications marked as read.' });
    } catch (error) { next(error); }
  }

  async deleteNotification(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const identity = scope(req, res);
    if (!identity) return;
    const id = param(req.params.notificationId);
    if (!id) return res.status(400).json({ message: 'Invalid notification ID.' });
    try {
      const deleted = await prisma.notification.deleteMany({ where: { ...identity, id } });
      if (!deleted.count) return res.status(404).json({ message: 'Notification not found.' });
      return res.json({ success: true, message: 'Notification deleted.' });
    } catch (error) { next(error); }
  }

  async getUnreadCount(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const identity = scope(req, res);
    if (!identity) return;
    try {
      const unreadCount = await prisma.notification.count({ where: { ...identity, read: false } });
      return res.json({ success: true, unreadCount });
    } catch (error) { next(error); }
  }

  async sendNotification(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const identity = scope(req, res, true);
    if (!identity) return;
    const { recipientIds, type, title, message } = req.body || {};
    if (!Array.isArray(recipientIds) || !recipientIds.length || recipientIds.length > 100 ||
        recipientIds.some(id => !param(id)) || new Set(recipientIds).size !== recipientIds.length ||
        typeof type !== 'string' || !Object.values(NotificationType).includes(type as NotificationType) ||
        typeof title !== 'string' || !title.trim() || title.length > 200 ||
        typeof message !== 'string' || !message.trim() || message.length > 2000) {
      return res.status(400).json({ message: 'Invalid notification details.' });
    }
    try {
      const recipients = await prisma.user.findMany({
        where: { tenantId: identity.tenantId, id: { in: recipientIds }, isActive: true }, select: { id: true },
      });
      if (recipients.length !== recipientIds.length) return res.status(400).json({ message: 'Some recipients are unavailable.' });
      const result = await prisma.notification.createMany({
        data: recipients.map(({ id }) => ({
          tenantId: identity.tenantId, recipientId: id, type: type as NotificationType,
          title: title.trim(), message: message.trim(), sentVia: 'IN_APP',
        })),
      });
      return res.status(201).json({ count: result.count, message: 'In-app notifications created.' });
    } catch (error) { next(error); }
  }

  async sendRegistrationConfirmation(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const identity = scope(req, res, true);
    if (!identity) return;
    const id = param(req.params.registrationId);
    if (!id) return res.status(400).json({ message: 'Invalid registration ID.' });
    try {
      const registration = await prisma.sportsRegistration.findFirst({
        where: { id, event: { tenantId: identity.tenantId }, user: { tenantId: identity.tenantId } },
        select: { id: true, userId: true, event: { select: { title: true } } },
      });
      if (!registration) return res.status(404).json({ message: 'Registration not found.' });
      const notification = await prisma.notification.create({ data: {
        tenantId: identity.tenantId, recipientId: registration.userId, type: 'REGISTRATION_CONFIRMATION',
        title: 'Registration submitted', message: `Your registration for ${registration.event.title} was submitted.`,
        relatedEntityId: registration.id, relatedEntityType: 'REGISTRATION', sentVia: 'IN_APP',
      } });
      return res.status(201).json(notification);
    } catch (error) { next(error); }
  }

  async sendPaymentStatusNotification(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const identity = scope(req, res, true);
    if (!identity) return;
    const id = param(req.params.paymentId);
    if (!id) return res.status(400).json({ message: 'Invalid payment ID.' });
    try {
      const payment = await prisma.sportsRegistrationPayment.findFirst({
        where: { id, tenantId: identity.tenantId,
          registration: { event: { tenantId: identity.tenantId }, user: { tenantId: identity.tenantId } } },
        select: { id: true, status: true, registration: { select: { userId: true, event: { select: { title: true } } } } },
      });
      if (!payment) return res.status(404).json({ message: 'Payment not found.' });
      const notification = await prisma.notification.create({ data: {
        tenantId: identity.tenantId, recipientId: payment.registration.userId, type: 'PAYMENT_STATUS_CHANGE',
        title: 'Payment status updated', message: `Your payment for ${payment.registration.event.title} is ${payment.status.toLowerCase()}.`,
        relatedEntityId: payment.id, relatedEntityType: 'PAYMENT', sentVia: 'IN_APP',
      } });
      return res.status(201).json(notification);
    } catch (error) { next(error); }
  }

  private async sendFixture(req: AuthenticatedRequest, res: Response, next: NextFunction, result: boolean) {
    const identity = scope(req, res, true);
    if (!identity) return;
    const id = param(req.params.fixtureId);
    if (!id) return res.status(400).json({ message: 'Invalid fixture ID.' });
    try {
      const fixture = await prisma.sportsFixture.findFirst({ where: { id, tenantId: identity.tenantId } });
      if (!fixture) return res.status(404).json({ message: 'Fixture not found.' });
      if (!fixture.homeTeamId && !fixture.awayTeamId) {
        return res.status(409).json({ message: 'Link fixture teams before sending team notifications.' });
      }
      if (result && (fixture.status !== 'COMPLETED' || fixture.homeScore === null || fixture.awayScore === null)) {
        return res.status(409).json({ message: 'A completed fixture with scores is required.' });
      }
      const count = await prisma.$transaction((tx) => createFixtureNotifications(tx, identity.tenantId, fixture, result));
      if (!count) return res.status(409).json({ message: 'No active team members found.' });
      return res.status(201).json({ count, message: 'In-app notifications created.' });
    } catch (error) { next(error); }
  }

  async sendFixtureNotification(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    return this.sendFixture(req, res, next, false);
  }

  async sendMatchResultNotification(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    return this.sendFixture(req, res, next, true);
  }
}

export default new SportsNotificationController();
