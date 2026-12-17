import { RequestHandler, Router } from "express";
import { Role } from "../../../generated/prisma-client";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { ResourcesController } from "./resources.controller";
import {
  createResourceSchema,
  listResourcesQuerySchema,
  resourceIdParamSchema,
  updateResourceSchema,
} from "./resources.schemas";

export function createResourcesRouter(
  controller: ResourcesController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();
  router.use(authMiddleware, verifiedActorMiddleware);

  router.get("/", validateRequest({ query: listResourcesQuerySchema }), controller.list);
  router.get("/saved", controller.listSaved);
  router.get("/:id", validateRequest({ params: resourceIdParamSchema }), controller.getById);
  router.post(
    "/",
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    validateRequest({ body: createResourceSchema }),
    controller.create
  );
  router.patch(
    "/:id",
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    validateRequest({ params: resourceIdParamSchema, body: updateResourceSchema }),
    controller.update
  );
  router.delete(
    "/:id",
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    validateRequest({ params: resourceIdParamSchema }),
    controller.softDelete
  );
  router.post("/:id/bookmark", validateRequest({ params: resourceIdParamSchema }), controller.bookmark);
  router.delete("/:id/bookmark", validateRequest({ params: resourceIdParamSchema }), controller.removeBookmark);
  // Step A: Resource view and download tracking
  router.post("/:id/view", validateRequest({ params: resourceIdParamSchema }), controller.recordView);
  router.post("/:id/download", validateRequest({ params: resourceIdParamSchema }), controller.recordDownload);

  return router;
}
