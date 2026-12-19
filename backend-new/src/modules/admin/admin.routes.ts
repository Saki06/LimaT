import { RequestHandler, Router } from "express";
import { Role } from "../../../generated/prisma-client";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { AdminController } from "./admin.controller";
import {
  attachSubscriptionSlipSchema,
  createTenantSubscriptionSchema,
  idParamSchema,
  listAdminUsersQuerySchema,
  listAuditLogsQuerySchema,
  listTenantsQuerySchema,
  listTenantSubscriptionsQuerySchema,
  reviewTenantSubscriptionSchema,
  updatePlatformBankDetailsSchema,
  updateSuperAdminProfileSchema,
  updateTenantFeatureConfigSchema,
  updateTenantStatusSchema,
  updateUserStatusSchema,
  verifyTeacherSchema,
} from "./admin.schemas";

export function createAdminRouter(
  controller: AdminController,
  authMiddleware: RequestHandler
): Router {
  const router = Router();
  router.use(authMiddleware, requireRoles(Role.ADMIN, Role.SUPER_ADMIN));

  router.get("/overview", controller.getOverview);
  router.get("/users", validateRequest({ query: listAdminUsersQuerySchema }), controller.listUsers);
  router.get("/users/:id", validateRequest({ params: idParamSchema }), controller.getUserById);
  router.patch("/users/:id/status", validateRequest({ params: idParamSchema, body: updateUserStatusSchema }), controller.updateUserStatus);
  router.delete("/users/:id", validateRequest({ params: idParamSchema }), controller.softDeleteUser);
  router.get("/teachers", controller.listTeachers);
  router.patch("/teachers/:id/verify", validateRequest({ params: idParamSchema, body: verifyTeacherSchema }), controller.verifyTeacher);
  router.get("/audit-logs", validateRequest({ query: listAuditLogsQuerySchema }), controller.listAuditLogs);

  return router;
}

export function createSuperAdminRouter(
  controller: AdminController,
  authMiddleware: RequestHandler
): Router {
  const router = Router();
  router.use(authMiddleware, requireRoles(Role.SUPER_ADMIN));

  router.get("/tenants", validateRequest({ query: listTenantsQuerySchema }), controller.listTenants);
  router.get("/tenants/:id", validateRequest({ params: idParamSchema }), controller.getTenantById);
  router.patch("/tenants/:id/status", validateRequest({ params: idParamSchema, body: updateTenantStatusSchema }), controller.updateTenantStatus);
  router.patch("/tenants/:id/features", validateRequest({ params: idParamSchema, body: updateTenantFeatureConfigSchema }), controller.updateTenantFeatureConfig);
  router.get("/profile", controller.getSuperAdminProfile);
  router.patch("/profile", validateRequest({ body: updateSuperAdminProfileSchema }), controller.updateSuperAdminProfile);
  router.get("/billing/bank-details", controller.getPlatformBankDetails);
  router.patch(
    "/billing/bank-details",
    validateRequest({ body: updatePlatformBankDetailsSchema }),
    controller.updatePlatformBankDetails
  );

  // Step A: Super Admin Platform Statistics
  router.get("/statistics/tenants", controller.getTenantStatistics);
  router.get("/statistics/mrr", controller.getMrrStatistics);
  router.get("/statistics/students", controller.getStudentStatistics);

  return router;
}

export function createSaasSubscriptionsRouter(
  controller: AdminController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get("/plans", controller.getSaasPlans);
  router.get(
    "/bank-details",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.ADMIN, Role.SUPER_ADMIN),
    controller.getPlatformBankDetails
  );
  router.post(
    "/",
    authMiddleware,
    verifiedActorMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    validateRequest({ body: createTenantSubscriptionSchema }),
    controller.submitTenantSubscription
  );
  router.patch(
    "/:id/slip",
    authMiddleware,
    verifiedActorMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    validateRequest({ params: idParamSchema, body: attachSubscriptionSlipSchema }),
    controller.attachSubscriptionSlip
  );
  router.get(
    "/me",
    authMiddleware,
    verifiedActorMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    validateRequest({ query: listTenantSubscriptionsQuerySchema }),
    controller.listMyTenantSubscriptions
  );
  router.get(
    "/",
    authMiddleware,
    requireRoles(Role.SUPER_ADMIN),
    validateRequest({ query: listTenantSubscriptionsQuerySchema }),
    controller.listAllTenantSubscriptions
  );
  router.post(
    "/:id/review",
    authMiddleware,
    requireRoles(Role.SUPER_ADMIN),
    validateRequest({ params: idParamSchema, body: reviewTenantSubscriptionSchema }),
    controller.reviewTenantSubscription
  );

  return router;
}
