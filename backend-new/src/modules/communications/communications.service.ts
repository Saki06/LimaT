import { Role } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { buildPagination, buildPaginationMeta } from "../../common/pagination/pagination";
import { PrismaTransactionClient } from "../../database/prisma";
import { CommunicationsRepository } from "./communications.repository";
import {
  CreateAnnouncementInput,
  ListAnnouncementsQuery,
  ListNotificationsQuery,
  SendChatMessageInput,
  UpdateAnnouncementInput,
  UpsertNotificationTemplateInput,
} from "./communications.schemas";

export class CommunicationsService {
  constructor(private readonly repo: CommunicationsRepository) {}

  // ---- Announcements ----

  async listAnnouncements(tx: PrismaTransactionClient, query: ListAnnouncementsQuery, callerRole?: Role) {
    const pg = buildPagination(query);
    const allowedAudiences =
      callerRole === Role.PARENT
        ? ["ALL", "PARENTS", "Everyone"]
        : callerRole === Role.STUDENT
          ? ["ALL", "STUDENTS", "Everyone"]
          : undefined;
    const { items, total } = await this.repo.listAnnouncements(tx, {
      skip: pg.skip,
      take: pg.take,
      priority: query.priority,
      targetAudience: query.targetAudience,
      allowedAudiences,
    });
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async getAnnouncementById(tx: PrismaTransactionClient, id: string) {
    const item = await this.repo.findAnnouncementById(tx, id);
    if (!item) {
      throw AppError.notFound("Announcement not found", "ANNOUNCEMENT_NOT_FOUND");
    }
    return item;
  }

  async createAnnouncement(
    tx: PrismaTransactionClient,
    tenantId: string,
    authorUserId: string,
    input: CreateAnnouncementInput
  ) {
    return this.repo.createAnnouncement(tx, tenantId, authorUserId, input);
  }

  async updateAnnouncement(
    tx: PrismaTransactionClient,
    id: string,
    tenantId: string,
    input: UpdateAnnouncementInput
  ) {
    const existing = await this.repo.findAnnouncementById(tx, id);
    if (!existing || existing.tenantId !== tenantId) {
      throw AppError.notFound("Announcement not found", "ANNOUNCEMENT_NOT_FOUND");
    }
    return this.repo.updateAnnouncement(tx, id, input);
  }

  async togglePinAnnouncement(tx: PrismaTransactionClient, id: string, tenantId: string) {
    const existing = await this.repo.findAnnouncementById(tx, id);
    if (!existing || existing.tenantId !== tenantId) {
      throw AppError.notFound("Announcement not found", "ANNOUNCEMENT_NOT_FOUND");
    }
    return this.repo.updateAnnouncement(tx, id, { isPinned: !existing.isPinned });
  }

  async softDeleteAnnouncement(tx: PrismaTransactionClient, id: string, tenantId: string) {
    const existing = await this.repo.findAnnouncementById(tx, id);
    if (!existing || existing.tenantId !== tenantId) {
      throw AppError.notFound("Announcement not found", "ANNOUNCEMENT_NOT_FOUND");
    }
    return this.repo.softDeleteAnnouncement(tx, id);
  }

  async markAnnouncementRead(tx: PrismaTransactionClient, id: string, userId: string) {
    const existing = await this.repo.findAnnouncementById(tx, id);
    if (!existing) {
      throw AppError.notFound("Announcement not found", "ANNOUNCEMENT_NOT_FOUND");
    }
    return this.repo.markAnnouncementRead(tx, existing.tenantId, existing.id, userId);
  }

  // ---- Chat ----

  async listConversations(tx: PrismaTransactionClient, userId: string) {
    const recent = await this.repo.listRecentChatMessages(tx, userId, 200);
    const byPeer = new Map<
      string,
      { peerUserId: string; tenantId: string; lastMessage: (typeof recent)[number]; unreadCount: number }
    >();
    for (const msg of recent) {
      const peerUserId = msg.senderId === userId ? msg.receiverId : msg.senderId;
      const existing = byPeer.get(peerUserId);
      const isUnread = msg.receiverId === userId && msg.readAt === null;
      if (!existing) {
        byPeer.set(peerUserId, {
          peerUserId,
          tenantId: msg.tenantId,
          lastMessage: msg,
          unreadCount: isUnread ? 1 : 0,
        });
      } else if (isUnread) {
        existing.unreadCount += 1;
      }
    }
    return Array.from(byPeer.values());
  }

  async listConversationMessages(
    tx: PrismaTransactionClient,
    userId: string,
    peerUserId: string,
    query: { page?: number; limit?: number }
  ) {
    const pg = buildPagination(query);
    await this.repo.markConversationRead(tx, userId, peerUserId);
    const { items, total } = await this.repo.listConversationMessages(tx, userId, peerUserId, pg.skip, pg.take);
    return { items, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async sendMessage(
    tx: PrismaTransactionClient,
    senderId: string,
    verifiedTenantId: string,
    input: SendChatMessageInput
  ) {
    if (input.receiverId === senderId) {
      throw AppError.badRequest("Cannot send a chat message to yourself", "INVALID_CHAT_RECIPIENT");
    }
    const targetTenantId = input.tenantId ?? verifiedTenantId;
    return this.repo.createChatMessage(tx, targetTenantId, senderId, input.receiverId, input.content);
  }

  async markMessageRead(tx: PrismaTransactionClient, id: string, receiverId: string) {
    const res = await this.repo.markChatMessageRead(tx, id, receiverId);
    return { id, updatedCount: res.count };
  }

  async softDeleteMessage(tx: PrismaTransactionClient, id: string, senderId: string) {
    const res = await this.repo.softDeleteChatMessage(tx, id, senderId);
    if (res.count === 0) {
      throw AppError.notFound("Chat message not found", "CHAT_MESSAGE_NOT_FOUND");
    }
    return { id, deleted: true };
  }

  // ---- Notifications ----

  async listNotifications(tx: PrismaTransactionClient, userId: string, query: ListNotificationsQuery) {
    const pg = buildPagination(query);
    const { items, total, unreadCount } = await this.repo.listNotifications(tx, userId, {
      skip: pg.skip,
      take: pg.take,
      unreadOnly: query.unreadOnly,
    });
    return { items, unreadCount, meta: buildPaginationMeta(pg.page, pg.limit, total) };
  }

  async markNotificationRead(tx: PrismaTransactionClient, id: string, userId: string) {
    const res = await this.repo.markNotificationRead(tx, id, userId);
    return { id, markedRead: res.count > 0 };
  }

  async markAllNotificationsRead(tx: PrismaTransactionClient, userId: string) {
    const res = await this.repo.markAllNotificationsRead(tx, userId);
    return { markedCount: res.count };
  }

  async listTemplates(tx: PrismaTransactionClient, tenantId: string) {
    return this.repo.listTemplates(tx, tenantId);
  }

  async upsertTemplate(tx: PrismaTransactionClient, tenantId: string, input: UpsertNotificationTemplateInput) {
    return this.repo.upsertTemplate(tx, tenantId, input);
  }

  async deleteTemplate(tx: PrismaTransactionClient, id: string, tenantId: string) {
    const res = await this.repo.deleteTemplate(tx, id, tenantId);
    if (res.count === 0) {
      throw AppError.notFound("Notification template not found", "TEMPLATE_NOT_FOUND");
    }
    return { id, deleted: true };
  }
}
