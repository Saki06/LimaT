import { Request, Response, NextFunction } from "express";
import { PrismaClient, Role } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { sendSuccess } from "../../common/responses/envelope";
import type { RealtimeSocketHub } from "../../infrastructure/realtime/socket.server";
import { verifyChatRelationshipInTx } from "./chat-eligibility.helper";
import { CommunicationsService } from "./communications.service";

export class CommunicationsController {
  private realtimeHub?: RealtimeSocketHub;

  constructor(
    private readonly service: CommunicationsService,
    private readonly adminPrisma?: PrismaClient
  ) {}

  setRealtimeHub(hub: RealtimeSocketHub): void {
    this.realtimeHub = hub;
  }

  // ---- Announcements ----

  private isPrivilegedAdmin(req: Request): boolean {
    const role = req.auth?.role;
    return (role === Role.ADMIN || role === Role.SUPER_ADMIN) && Boolean(this.adminPrisma);
  }

  private async enrichAnnouncementAuthors<
    T extends { authorUserId?: string | null; createdAt?: Date | string }
  >(items: T[]): Promise<Array<T & { authorName: string; authorRole: string; publishedAt?: Date | string }>> {
    const authorIds = Array.from(
      new Set(items.map((item) => item.authorUserId).filter((id): id is string => Boolean(id)))
    );
    const authorMap = new Map<string, { name: string; role: string }>();

    if (this.adminPrisma && authorIds.length > 0) {
      const users = await this.adminPrisma.user.findMany({
        where: { id: { in: authorIds } },
        select: { id: true, firstName: true, lastName: true, role: true },
      });
      for (const u of users) {
        const f = (u.firstName || "").trim();
        const l = (u.lastName || "").trim();
        const name = (f && l && f.toLowerCase() === l.toLowerCase() ? f : `${f} ${l}`.trim()) || "Platform Member";
        const roleLabel =
          u.role === Role.ADMIN
            ? "Admin"
            : u.role === Role.SUPER_ADMIN
              ? "Super Admin"
              : u.role === Role.TEACHER
                ? "Tutor"
                : u.role;
        authorMap.set(u.id, { name, role: roleLabel });
      }
    }

    return items.map((item) => {
      const author = item.authorUserId ? authorMap.get(item.authorUserId) : undefined;
      return {
        ...item,
        authorName: author?.name || "Studio Educator",
        authorRole: author?.role || "Tutor",
        publishedAt: item.createdAt,
      };
    });
  }

  listAnnouncements = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // BUG-ADMIN-E2E-001: ADMIN/SUPER_ADMIN are rejected by user-plane nonce-broker;
      // route privileged announcement queries through adminPrisma (newtoz_admin_role) while
      // keeping STUDENT/TEACHER/PARENT strictly inside req.runVerifiedTx (FORCE RLS).
      const { items, meta } = this.isPrivilegedAdmin(req)
        ? await this.service.listAnnouncements(this.adminPrisma! as never, req.query as never, req.auth?.role)
        : await req.runVerifiedTx!((tx) => this.service.listAnnouncements(tx, req.query as never, req.auth?.role));
      const enriched = await this.enrichAnnouncementAuthors(items);
      sendSuccess(res, enriched, "Announcements retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  getAnnouncement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const item = this.isPrivilegedAdmin(req)
        ? await this.service.getAnnouncementById(this.adminPrisma! as never, String(req.params.id))
        : await req.runVerifiedTx!((tx) => this.service.getAnnouncementById(tx, String(req.params.id)));
      const [enriched] = await this.enrichAnnouncementAuthors([item]);
      sendSuccess(res, enriched, "Announcement retrieved");
    } catch (err) {
      next(err);
    }
  };

  createAnnouncement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const created = this.isPrivilegedAdmin(req)
        ? await this.service.createAnnouncement(this.adminPrisma! as never, req.verifiedTenantId!, req.auth!.userId, req.body)
        : await req.runVerifiedTx!((tx) =>
            this.service.createAnnouncement(tx, req.verifiedTenantId!, req.auth!.userId, req.body)
          );
      sendSuccess(res, created, "Announcement published", 201);
    } catch (err) {
      next(err);
    }
  };

  updateAnnouncement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = this.isPrivilegedAdmin(req)
        ? await this.service.updateAnnouncement(this.adminPrisma! as never, String(req.params.id), req.verifiedTenantId!, req.body)
        : await req.runVerifiedTx!((tx) =>
            this.service.updateAnnouncement(tx, String(req.params.id), req.verifiedTenantId!, req.body)
          );
      sendSuccess(res, updated, "Announcement updated");
    } catch (err) {
      next(err);
    }
  };

  togglePinAnnouncement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const updated = this.isPrivilegedAdmin(req)
        ? await this.service.togglePinAnnouncement(this.adminPrisma! as never, String(req.params.id), req.verifiedTenantId!)
        : await req.runVerifiedTx!((tx) =>
            this.service.togglePinAnnouncement(tx, String(req.params.id), req.verifiedTenantId!)
          );
      sendSuccess(res, updated, "Announcement pin status toggled");
    } catch (err) {
      next(err);
    }
  };

  softDeleteAnnouncement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = this.isPrivilegedAdmin(req)
        ? await this.service.softDeleteAnnouncement(this.adminPrisma! as never, String(req.params.id), req.verifiedTenantId!)
        : await req.runVerifiedTx!((tx) =>
            this.service.softDeleteAnnouncement(tx, String(req.params.id), req.verifiedTenantId!)
          );
      sendSuccess(res, deleted, "Announcement deleted");
    } catch (err) {
      next(err);
    }
  };

  markAnnouncementRead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const announcementId = String(req.params.id);
      const userId = req.auth!.userId;
      const role = req.auth!.role;
      if (this.isPrivilegedAdmin(req)) {
        const ann = await this.service.getAnnouncementById(this.adminPrisma! as never, announcementId);
        // AnnouncementRead has a composite FK (tenant_id, user_id) -> User(tenant_id, id).
        // Only persist AnnouncementRead for announcements in the admin's own tenant; for cross-tenant
        // tutor announcements viewed in Central Admin moderation, return an idempotent read ack.
        if (ann.tenantId === req.auth!.tenantId) {
          const read = await this.service.markAnnouncementRead(this.adminPrisma! as never, announcementId, userId);
          sendSuccess(res, read, "Announcement marked as read");
          return;
        }
        sendSuccess(res, { id: announcementId, announcementId, readAt: new Date().toISOString() }, "Announcement marked as read");
        return;
      }
      const read = await req.runVerifiedTx!(async (tx) => {
        try {
          return await this.service.markAnnouncementRead(tx, announcementId, userId);
        } catch (err) {
          // BUG-STUDENT-E2E-003: Allow enrolled Student/Parent with ACTIVE PackageSubscription
          // to mark their Solo Tutor's announcement as read after verifying active tenant entitlement under RLS.
          if ((role === Role.STUDENT || role === Role.PARENT) && this.adminPrisma) {
            const activeSubs = await tx.packageSubscription.findMany({
              where: { status: "ACTIVE", endDate: { gte: new Date() } },
              select: { tenantId: true },
            });
            const activeTenantIds = [...new Set(activeSubs.map((s) => s.tenantId))];
            if (activeTenantIds.length > 0) {
              const ann = await this.adminPrisma.announcement.findFirst({
                where: { id: announcementId, tenantId: { in: activeTenantIds }, deletedAt: null },
                select: { id: true, tenantId: true },
              });
              if (ann) {
                return tx.announcementRead.upsert({
                  where: { announcementId_userId: { announcementId: ann.id, userId } },
                  create: { tenantId: ann.tenantId, announcementId: ann.id, userId },
                  update: {},
                  select: { id: true, announcementId: true, readAt: true },
                });
              }
            }
          }
          throw err;
        }
      });
      sendSuccess(res, read, "Announcement marked as read");
    } catch (err) {
      next(err);
    }
  };

  // ---- Chat ----

  listConversations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const conversations = await req.runVerifiedTx!((tx) =>
        this.service.listConversations(tx, req.auth!.userId)
      );

      const peerInfoById = new Map<string, { name: string; avatarUrl: string | null; role: string }>();
      if (conversations.length > 0 && this.adminPrisma) {
        const peerIds = Array.from(new Set(conversations.map((c) => c.peerUserId)));
        const users = await this.adminPrisma.user.findMany({
          where: { id: { in: peerIds } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
            role: true,
            tenant: { select: { brandingJson: true } },
          },
        });
        for (const u of users) {
          const fn = (u.firstName || "").trim();
          const ln = (u.lastName || "").trim();
          const full = fn && ln && fn.toLowerCase() !== ln.toLowerCase() ? `${fn} ${ln}` : fn || ln || "User";
          const branding =
            u.tenant?.brandingJson && typeof u.tenant.brandingJson === "object" && !Array.isArray(u.tenant.brandingJson)
              ? (u.tenant.brandingJson as Record<string, unknown>)
              : null;
          const tenantAvatar =
            typeof branding?.avatarUrl === "string" && branding.avatarUrl.trim() ? branding.avatarUrl.trim() : null;
          peerInfoById.set(u.id, { name: full, avatarUrl: u.avatarUrl || tenantAvatar, role: u.role });
        }
      }

      const enriched = conversations.map((c) => {
        const peer = peerInfoById.get(c.peerUserId);
        return {
          id: c.peerUserId,
          peerUserId: c.peerUserId,
          tenantId: c.tenantId,
          name: peer?.name || "Chat Contact",
          avatarUrl: peer?.avatarUrl ?? null,
          role: peer?.role || "USER",
          packageName: "Direct Chat",
          lastMessage: c.lastMessage?.content ?? "",
          lastMessageAt: c.lastMessage?.createdAt ?? null,
          unreadCount: c.unreadCount,
        };
      });

      sendSuccess(res, enriched, "Conversations retrieved");
    } catch (err) {
      next(err);
    }
  };

  getChatEligibility = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const callerId = req.auth!.userId;
      const callerRole = req.auth!.role;
      const partnerId = String(req.params.partnerId);

      if (callerRole === Role.SUPER_ADMIN) {
        throw AppError.forbidden("Super Admins do not participate in tutoring chat", "CHAT_ROLE_FORBIDDEN");
      }
      if (partnerId === callerId) {
        throw AppError.badRequest("Cannot check chat eligibility with yourself", "SELF_CHAT_NOT_ALLOWED");
      }

      const result = await req.runVerifiedTx!((tx) =>
        verifyChatRelationshipInTx(
          tx,
          { userId: callerId, role: callerRole, tenantId: req.verifiedTenantId ?? req.auth?.tenantId ?? null },
          partnerId
        )
      );

      // CRITICAL SECURITY FIX (Step A.2): NEVER query adminPrisma or return partner PII when isEnrolled is false
      if (!result.isEnrolled) {
        sendSuccess(
          res,
          {
            isEnrolled: false,
            packageName: null,
            partner: null,
          },
          "Chat eligibility checked"
        );
        return;
      }

      let partnerMeta: {
        id: string;
        role: Role | null;
        firstName: string | null;
        lastName: string | null;
        avatarUrl: string | null;
        teacherProfile: { id: string; publicSlug: string; specialization: string | null } | null;
      } = {
        id: result.partnerUserId,
        role: result.partnerRole,
        firstName: null,
        lastName: null,
        avatarUrl: null,
        teacherProfile: result.teacherProfile
          ? {
              id: result.teacherProfile.id,
              publicSlug: result.teacherProfile.publicSlug,
              specialization: result.teacherProfile.specialization,
            }
          : null,
      };

      if (this.adminPrisma) {
        const userRow = await this.adminPrisma.user.findFirst({
          where: { id: result.partnerUserId, deletedAt: null },
          select: { id: true, role: true, firstName: true, lastName: true, avatarUrl: true },
        });
        if (userRow) {
          partnerMeta = {
            ...partnerMeta,
            id: userRow.id,
            role: userRow.role,
            firstName: userRow.firstName,
            lastName: userRow.lastName,
            avatarUrl: userRow.avatarUrl,
          };
        }
      }

      sendSuccess(
        res,
        {
          isEnrolled: true,
          packageName: result.packageName,
          partner: partnerMeta,
        },
        "Chat eligibility checked"
      );
    } catch (err) {
      next(err);
    }
  };

  listMessages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listConversationMessages(tx, req.auth!.userId, String(req.params.peerUserId), req.query as never)
      );
      sendSuccess(res, items, "Messages retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  sendMessage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body as { receiverId: string; content: string; tenantId?: string };
      const message = await req.runVerifiedTx!(async (tx) => {
        const rel = await verifyChatRelationshipInTx(
          tx,
          { userId: req.auth!.userId, role: req.auth!.role, tenantId: req.verifiedTenantId ?? req.auth?.tenantId ?? null },
          body.receiverId
        );
        if (!rel.isEnrolled || !rel.sharedTenantId) {
          throw AppError.forbidden("Not eligible to message this user", "CHAT_NOT_ELIGIBLE");
        }
        // Derive tenantId strictly from verified relationship (never trust client-supplied tenantId)
        return this.service.sendMessage(tx, req.auth!.userId, rel.sharedTenantId, {
          receiverId: rel.partnerUserId,
          content: body.content,
        });
      });

      this.realtimeHub?.emitChatMessage(message.senderId, message.receiverId, {
        id: message.id,
        tenantId: message.tenantId,
        senderId: message.senderId,
        receiverId: message.receiverId,
        content: message.content,
        readAt: message.readAt ? message.readAt.toISOString() : null,
        createdAt: message.createdAt.toISOString(),
      });

      sendSuccess(res, { ...message, message: message.content }, "Message sent", 201);
    } catch (err) {
      next(err);
    }
  };

  markMessageRead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.markMessageRead(tx, String(req.params.id), req.auth!.userId)
      );
      sendSuccess(res, result, "Message marked as read");
    } catch (err) {
      next(err);
    }
  };

  softDeleteMessage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.softDeleteMessage(tx, String(req.params.id), req.auth!.userId)
      );
      sendSuccess(res, result, "Message deleted");
    } catch (err) {
      next(err);
    }
  };

  // ---- Notifications ----

  listNotifications = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { items, unreadCount, meta } = await req.runVerifiedTx!((tx) =>
        this.service.listNotifications(tx, req.auth!.userId, req.query as never)
      );
      sendSuccess(res, { items, unreadCount }, "Notifications retrieved", 200, meta);
    } catch (err) {
      next(err);
    }
  };

  markNotificationRead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.markNotificationRead(tx, String(req.params.id), req.auth!.userId)
      );
      sendSuccess(res, result, "Notification marked as read");
    } catch (err) {
      next(err);
    }
  };

  markAllNotificationsRead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.markAllNotificationsRead(tx, req.auth!.userId)
      );
      sendSuccess(res, result, "All notifications marked as read");
    } catch (err) {
      next(err);
    }
  };

  listTemplates = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await req.runVerifiedTx!((tx) =>
        this.service.listTemplates(tx, req.verifiedTenantId!)
      );
      sendSuccess(res, items, "Notification templates retrieved");
    } catch (err) {
      next(err);
    }
  };

  upsertTemplate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const template = await req.runVerifiedTx!((tx) =>
        this.service.upsertTemplate(tx, req.verifiedTenantId!, req.body)
      );
      sendSuccess(res, template, "Notification template saved", 201);
    } catch (err) {
      next(err);
    }
  };

  deleteTemplate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await req.runVerifiedTx!((tx) =>
        this.service.deleteTemplate(tx, String(req.params.id), req.verifiedTenantId!)
      );
      sendSuccess(res, result, "Notification template deleted");
    } catch (err) {
      next(err);
    }
  };
}
