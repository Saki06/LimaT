import { Router, RequestHandler } from "express";
import { Role } from "../../../generated/prisma-client";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { EnrollmentsController } from "./enrollments.controller";
import {
  createEnrollmentSchema,
  enrollmentIdParamSchema,
  entitlementCourseParamSchema,
  listEnrollmentsQuerySchema,
  updateEnrollmentSchema,
} from "./enrollments.schemas";

export function createEnrollmentsRouter(
  controller: EnrollmentsController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get(
    "/entitlement/:courseId",
    authMiddleware,
    requireRoles(Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ params: entitlementCourseParamSchema }),
    controller.checkEntitlement
  );

  router.get(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ query: listEnrollmentsQuerySchema }),
    controller.list
  );
  router.get(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ params: enrollmentIdParamSchema }),
    controller.getById
  );
  router.post(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ body: createEnrollmentSchema }),
    controller.create
  );
  router.patch(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: enrollmentIdParamSchema, body: updateEnrollmentSchema }),
    controller.update
  );

  return router;
}
