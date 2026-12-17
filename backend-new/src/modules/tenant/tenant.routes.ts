import { Router, RequestHandler } from "express";
import { z } from "zod";
import { Role } from "../../../generated/prisma-client";
import { strictPaginationQuerySchema, uuidSchema } from "../../common/validation/schemas";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { TenantController } from "./tenant.controller";
import { updateTenantProfileSchema } from "./tenant.schemas";

const tenantIdParamSchema = z.object({ id: uuidSchema }).strict();

export function createTenantRouter(
  controller: TenantController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get("/me", authMiddleware, tenantContextMiddleware, verifiedActorMiddleware, controller.getMe);
  router.patch(
    "/me",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ body: updateTenantProfileSchema }),
    controller.updateMe
  );

  // Step A: Tenant feature config for current actor
  router.get("/my-features", authMiddleware, verifiedActorMiddleware, controller.getMyFeatures);

  // Step A: Super Admin archived tenants & archive/restore lifecycle (newtoz_superadmin_role)
  router.get(
    "/archived",
    authMiddleware,
    requireRoles(Role.SUPER_ADMIN),
    validateRequest({ query: strictPaginationQuerySchema }),
    controller.listArchived
  );
  router.patch(
    "/:id/archive",
    authMiddleware,
    requireRoles(Role.SUPER_ADMIN),
    validateRequest({ params: tenantIdParamSchema }),
    controller.archiveTenant
  );
  router.patch(
    "/:id/restore",
    authMiddleware,
    requireRoles(Role.SUPER_ADMIN),
    validateRequest({ params: tenantIdParamSchema }),
    controller.restoreTenant
  );

  return router;
}
