import { z } from "zod";
import { NotificationChannel } from "../../../generated/prisma-client";
import { paginationQuerySchema, uuidSchema } from "../../common/validation/schemas";

export const commIdParamSchema = z.object({ id: uuidSchema }).strict();
export const peerUserIdParamSchema = z.object({ peerUserId: uuidSchema }).strict();

// ---- Announcements ----

export const listAnnouncementsQuerySchema = paginationQuerySchema.extend({
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  targetAudience: z.enum(["ALL", "STUDENTS", "PARENTS", "TEACHERS"]).optional(),
});

export const createAnnouncementSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    content: z.string().trim().min(2).max(10_000),
    priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
    targetAudience: z.enum(["ALL", "STUDENTS", "PARENTS", "TEACHERS"]).default("ALL"),
    isPinned: z.boolean().default(false),
  })
  .strict();

export const updateAnnouncementSchema = createAnnouncementSchema.partial().strict();

// ---- Chat ----

export const sendChatMessageSchema = z
  .object({
    tenantId: uuidSchema.optional(),
    receiverId: uuidSchema,
    content: z.string().trim().min(1).max(4000),
  })
  .strict();

export const listChatMessagesQuerySchema = paginationQuerySchema;

// ---- Notifications ----

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unreadOnly: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export const upsertNotificationTemplateSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    channel: z.nativeEnum(NotificationChannel),
    subject: z.string().trim().max(200).nullable().optional(),
    bodyTemplate: z.string().trim().min(2).max(10_000),
  })
  .strict();

export type ListAnnouncementsQuery = z.infer<typeof listAnnouncementsQuerySchema>;
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;
export type UpdateAnnouncementInput = z.infer<typeof updateAnnouncementSchema>;
export type SendChatMessageInput = z.infer<typeof sendChatMessageSchema>;
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
export type UpsertNotificationTemplateInput = z.infer<typeof upsertNotificationTemplateSchema>;
