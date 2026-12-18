import { RequestHandler, Router } from "express";
import { z } from "zod";
import { Role } from "../../../generated/prisma-client";
import { uuidSchema } from "../../common/validation/schemas";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { CommunicationsController } from "./communications.controller";
import {
  commIdParamSchema,
  createAnnouncementSchema,
  listAnnouncementsQuerySchema,
  listChatMessagesQuerySchema,
  listNotificationsQuerySchema,
  peerUserIdParamSchema,
  sendChatMessageSchema,
  updateAnnouncementSchema,
  upsertNotificationTemplateSchema,
} from "./communications.schemas";

export function createAnnouncementsRouter(
  controller: CommunicationsController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();
  router.use(authMiddleware, verifiedActorMiddleware);

  router.get("/", validateRequest({ query: listAnnouncementsQuerySchema }), controller.listAnnouncements);
  router.get("/:id", validateRequest({ params: commIdParamSchema }), controller.getAnnouncement);
  router.post(
    "/",
    requireRoles(Role.TEACHER, Role.ADMIN, Role.SUPER_ADMIN),
    tenantContextMiddleware,
    validateRequest({ body: createAnnouncementSchema }),
    controller.createAnnouncement
  );
  router.patch(
    "/:id",
    requireRoles(Role.TEACHER, Role.ADMIN, Role.SUPER_ADMIN),
    tenantContextMiddleware,
    validateRequest({ params: commIdParamSchema, body: updateAnnouncementSchema }),
    controller.updateAnnouncement
  );
  router.patch(
    "/:id/pin",
    requireRoles(Role.TEACHER, Role.ADMIN, Role.SUPER_ADMIN),
    tenantContextMiddleware,
    validateRequest({ params: commIdParamSchema }),
    controller.togglePinAnnouncement
  );
  router.delete(
    "/:id",
    requireRoles(Role.TEACHER, Role.ADMIN, Role.SUPER_ADMIN),
    tenantContextMiddleware,
    validateRequest({ params: commIdParamSchema }),
    controller.softDeleteAnnouncement
  );
  router.post("/:id/read", validateRequest({ params: commIdParamSchema }), controller.markAnnouncementRead);

  return router;
}

export function createChatRouter(
  controller: CommunicationsController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();
  router.use(authMiddleware, verifiedActorMiddleware);

  router.get("/conversations", controller.listConversations);
  // Step A: Chat eligibility check between caller and partnerId (User/TeacherProfile/StudentProfile ID)
  router.get(
    "/eligibility/:partnerId",
    validateRequest({ params: z.object({ partnerId: uuidSchema }).strict() }),
    controller.getChatEligibility
  );
  router.get(
    "/messages/:peerUserId",
    validateRequest({ params: peerUserIdParamSchema, query: listChatMessagesQuerySchema }),
    controller.listMessages
  );
  router.post("/messages", validateRequest({ body: sendChatMessageSchema }), controller.sendMessage);
  router.post("/messages/:id/read", validateRequest({ params: commIdParamSchema }), controller.markMessageRead);
  router.delete("/messages/:id", validateRequest({ params: commIdParamSchema }), controller.softDeleteMessage);

  return router;
}

export function createNotificationsRouter(
  controller: CommunicationsController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();
  router.use(authMiddleware, verifiedActorMiddleware);

  router.get("/", validateRequest({ query: listNotificationsQuerySchema }), controller.listNotifications);
  router.patch("/:id/read", validateRequest({ params: commIdParamSchema }), controller.markNotificationRead);
  router.post("/read-all", controller.markAllNotificationsRead);
  router.get("/templates", requireRoles(Role.TEACHER), tenantContextMiddleware, controller.listTemplates);
  router.post(
    "/templates",
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    validateRequest({ body: upsertNotificationTemplateSchema }),
    controller.upsertTemplate
  );
  router.delete(
    "/templates/:id",
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    validateRequest({ params: commIdParamSchema }),
    controller.deleteTemplate
  );

  return router;
}
