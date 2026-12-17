import { Router, RequestHandler } from "express";
import { z } from "zod";
import { LiveClassStatus, Role } from "../../../generated/prisma-client";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { ClassesController } from "./classes.controller";
import {
  classIdParamSchema,
  createClassSchema,
  listClassesQuerySchema,
  updateClassSchema,
} from "./classes.schemas";

export function createClassesRouter(
  controller: ClassesController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get("/", authMiddleware, verifiedActorMiddleware, validateRequest({ query: listClassesQuerySchema }), controller.list);
  router.get(
    "/:id/attendance",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: classIdParamSchema }),
    controller.listAttendance
  );
  router.get("/:id", authMiddleware, verifiedActorMiddleware, validateRequest({ params: classIdParamSchema }), controller.getById);

  router.post(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ body: createClassSchema }),
    controller.create
  );
  router.patch(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: classIdParamSchema, body: updateClassSchema }),
    controller.update
  );
  // Step A: Dedicated live class status update
  router.patch(
    "/:id/status",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({
      params: classIdParamSchema,
      body: z.object({ status: z.nativeEnum(LiveClassStatus) }).strict(),
    }),
    controller.updateStatus
  );
  router.delete(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: classIdParamSchema }),
    controller.softDelete
  );
  router.post(
    "/:id/attendance/join",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: classIdParamSchema }),
    controller.join
  );
  router.patch(
    "/:id/attendance/leave",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: classIdParamSchema }),
    controller.leave
  );

  return router;
}
