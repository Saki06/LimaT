import { Router, RequestHandler } from "express";
import { Role } from "../../../generated/prisma-client";
import { requireRoles } from "../../middleware/rbac";
import { validateRequest } from "../../middleware/validate";
import { ParentsController } from "./parents.controller";
import {
  createParentLinkSchema,
  parentLinkIdParamSchema,
  updateParentProfileSchema,
} from "./parents.schemas";

export function createParentsRouter(
  controller: ParentsController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get("/me", authMiddleware, requireRoles(Role.PARENT), verifiedActorMiddleware, controller.getMe);
  router.patch(
    "/me",
    authMiddleware,
    requireRoles(Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ body: updateParentProfileSchema }),
    controller.updateMe
  );
  router.get(
    "/me/children",
    authMiddleware,
    requireRoles(Role.PARENT),
    verifiedActorMiddleware,
    controller.getChildren
  );
  router.post(
    "/me/links",
    authMiddleware,
    requireRoles(Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ body: createParentLinkSchema }),
    controller.createLink
  );
  router.delete(
    "/me/links/:linkId",
    authMiddleware,
    requireRoles(Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ params: parentLinkIdParamSchema }),
    controller.revokeLink
  );

  // Step A: Parent Dashboard & Sports Achievements
  router.get("/dashboard", authMiddleware, requireRoles(Role.PARENT), verifiedActorMiddleware, controller.getDashboard);
  router.get(
    "/sports-achievements",
    authMiddleware,
    requireRoles(Role.PARENT),
    verifiedActorMiddleware,
    controller.getSportsAchievements
  );

  return router;
}
