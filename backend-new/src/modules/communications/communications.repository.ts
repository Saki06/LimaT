import { PrismaTransactionClient } from "../../database/prisma";
import {
  CreateAnnouncementInput,
  UpdateAnnouncementInput,
  UpsertNotificationTemplateInput,
} from "./communications.schemas";

const ANNOUNCEMENT_SELECT = {
  id: true,
  tenantId: true,
  authorUserId: true,
  title: true,
  content: true,
  priority: true,
  targetAudience: true,
  isPinned: true,
  createdAt: true,
  updatedAt: true,
} as const;

const CHAT_MESSAGE_SELECT = {
  id: true,
  tenantId: true,
  senderId: true,
  receiverId: true,
  content: true,
  readAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export class CommunicationsRepository {
  // ---- Announcements ----

  async listAnnouncements(
    tx: PrismaTransactionClient,
    params: { skip: number; take: number; priority?: string; targetAudience?: string; allowedAudiences?: string[] }
  ) {
    const where = {
      deletedAt: null,
      ...(params.priority ? { priority: params.priority } : {}),
      ...(params.targetAudience
        ? { targetAudience: params.targetAudience }
        : params.allowedAudiences
          ? { targetAudience: { in: params.allowedAudiences } }
          : {}),
    };
    const [items, total] = await Promise.all([
      tx.announcement.findMany({
        where,
        select: ANNOUNCEMENT_SELECT,
        orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
        skip: params.skip,
        take: params.take,
      }),
      tx.announcement.count({ where }),
    ]);
    return { items, total };
  }

  async findAnnouncementById(tx: PrismaTransactionClient, id: string) {
    return tx.announcement.findFirst({
      where: { id, deletedAt: null },
      select: ANNOUNCEMENT_SELECT,
    });
  }

  async createAnnouncement(
    tx: PrismaTransactionClient,
    tenantId: string,
    authorUserId: string,
    input: CreateAnnouncementInput
  ) {
    return tx.announcement.create({
      data: {
        tenantId,
        authorUserId,
        title: input.title,
        content: input.content,
        priority: input.priority,
        targetAudience: input.targetAudience,
        isPinned: input.isPinned,
      },
      select: ANNOUNCEMENT_SELECT,
    });
  }

  async updateAnnouncement(tx: PrismaTransactionClient, id: string, input: UpdateAnnouncementInput) {
    return tx.announcement.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.content !== undefined ? { content: input.content } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.targetAudience !== undefined ? { targetAudience: input.targetAudience } : {}),
        ...(input.isPinned !== undefined ? { isPinned: input.isPinned } : {}),
      },
      select: ANNOUNCEMENT_SELECT,
    });
  }

  async softDeleteAnnouncement(tx: PrismaTransactionClient, id: string) {
    return tx.announcement.update({
      where: { id },
      data: { deletedAt: new Date() },
      select: { id: true, deletedAt: true },
    });
  }

  async markAnnouncementRead(tx: PrismaTransactionClient, tenantId: string, announcementId: string, userId: string) {
    return tx.announcementRead.upsert({
      where: { announcementId_userId: { announcementId, userId } },
      create: { tenantId, announcementId, userId },
      update: {},
      select: { id: true, announcementId: true, readAt: true },
    });
  }

  // ---- Chat ----

  async listConversationMessages(
    tx: PrismaTransactionClient,
    userId: string,
    peerUserId: string,
    skip: number,
    take: number
  ) {
    const where = {
      deletedAt: null,
      OR: [
        { senderId: userId, receiverId: peerUserId },
        { senderId: peerUserId, receiverId: userId },
      ],
    };
    const [items, total] = await Promise.all([
      tx.chatMessage.findMany({
        where,
        select: CHAT_MESSAGE_SELECT,
        orderBy: { createdAt: "desc" },
        skip,
        take,
      }),
      tx.chatMessage.count({ where }),
    ]);
    return { items, total };
  }

  async listRecentChatMessages(tx: PrismaTransactionClient, userId: string, take = 100) {
    return tx.chatMessage.findMany({
      where: {
        deletedAt: null,
        OR: [{ senderId: userId }, { receiverId: userId }],
      },
      select: CHAT_MESSAGE_SELECT,
      orderBy: { createdAt: "desc" },
      take,
    });
  }

  async createChatMessage(
    tx: PrismaTransactionClient,
    tenantId: string,
    senderId: string,
    receiverId: string,
    content: string
  ) {
    return tx.chatMessage.create({
      data: { tenantId, senderId, receiverId, content },
      select: CHAT_MESSAGE_SELECT,
    });
  }

  async markChatMessageRead(tx: PrismaTransactionClient, id: string, receiverId: string) {
    return tx.chatMessage.updateMany({
      where: { id, receiverId, deletedAt: null, readAt: null },
      data: { readAt: new Date() },
    });
  }

  async markConversationRead(tx: PrismaTransactionClient, receiverId: string, senderId: string) {
    return tx.chatMessage.updateMany({
      where: { senderId, receiverId, deletedAt: null, readAt: null },
      data: { readAt: new Date() },
    });
  }

  async softDeleteChatMessage(tx: PrismaTransactionClient, id: string, senderId: string) {
    return tx.chatMessage.updateMany({
      where: { id, senderId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  }

  // ---- Notifications ----

  async listNotifications(
    tx: PrismaTransactionClient,
    recipientId: string,
    params: { skip: number; take: number; unreadOnly?: boolean }
  ) {
    const where = {
      recipientId,
      ...(params.unreadOnly ? { isRead: false } : {}),
    };
    const [items, total, unreadCount] = await Promise.all([
      tx.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
      }),
      tx.notification.count({ where }),
      tx.notification.count({ where: { recipientId, isRead: false } }),
    ]);
    return { items, total, unreadCount };
  }

  async markNotificationRead(tx: PrismaTransactionClient, id: string, recipientId: string) {
    return tx.notification.updateMany({
      where: { id, recipientId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllNotificationsRead(tx: PrismaTransactionClient, recipientId: string) {
    return tx.notification.updateMany({
      where: { recipientId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async listTemplates(tx: PrismaTransactionClient, tenantId: string) {
    return tx.notificationTemplate.findMany({
      where: { tenantId },
      orderBy: { name: "asc" },
    });
  }

  async upsertTemplate(tx: PrismaTransactionClient, tenantId: string, input: UpsertNotificationTemplateInput) {
    return tx.notificationTemplate.upsert({
      where: { tenantId_name: { tenantId, name: input.name } },
      create: {
        tenantId,
        name: input.name,
        channel: input.channel,
        subject: input.subject ?? null,
        bodyTemplate: input.bodyTemplate,
      },
      update: {
        channel: input.channel,
        subject: input.subject ?? null,
        bodyTemplate: input.bodyTemplate,
      },
    });
  }

  async deleteTemplate(tx: PrismaTransactionClient, id: string, tenantId: string) {
    return tx.notificationTemplate.deleteMany({
      where: { id, tenantId },
    });
  }
}
