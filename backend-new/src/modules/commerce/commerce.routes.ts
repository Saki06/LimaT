import { Router, RequestHandler } from "express";
import { Role } from "../../../generated/prisma-client";
import { strictPaginationQuerySchema } from "../../common/validation/schemas";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { CommerceController } from "./commerce.controller";
import {
  createPackageSchema,
  createSubscriptionSchema,
  linkPackageCourseSchema,
  listPackagesQuerySchema,
  listSubscriptionsQuerySchema,
  packageCourseParamSchema,
  packageIdParamSchema,
  reviewSubscriptionSchema,
  subscriptionIdParamSchema,
  updatePackageSchema,
} from "./commerce.schemas";

function createOptionalAuthThenVerified(
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): RequestHandler {
  return (req, res, next) => {
    if (!req.headers.authorization) {
      next();
      return;
    }
    authMiddleware(req, res, (authErr) => {
      if (authErr) {
        next(authErr);
        return;
      }
      verifiedActorMiddleware(req, res, next);
    });
  };
}

export function createPackagesRouter(
  controller: CommerceController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();
  const optionalAuth = createOptionalAuthThenVerified(authMiddleware, verifiedActorMiddleware);

  // Public & authenticated package catalog
  router.get("/", validateRequest({ query: listPackagesQuerySchema }), optionalAuth, controller.listPackages);
  // Step A: Teacher's own packages (registered BEFORE GET /:id)
  router.get(
    "/my-packages",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ query: strictPaginationQuerySchema }),
    controller.getMyPackages
  );
  router.get("/:id", validateRequest({ params: packageIdParamSchema }), optionalAuth, controller.getPackageById);

  // Teacher package management
  router.post(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ body: createPackageSchema }),
    controller.createPackage
  );
  router.patch(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: packageIdParamSchema, body: updatePackageSchema }),
    controller.updatePackage
  );
  router.delete(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: packageIdParamSchema }),
    controller.softDeletePackage
  );

  // PackageCourse links
  router.post(
    "/:id/courses",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: packageIdParamSchema, body: linkPackageCourseSchema }),
    controller.linkCourse
  );
  router.delete(
    "/:id/courses/:courseId",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: packageCourseParamSchema }),
    controller.unlinkCourse
  );

  return router;
}

export function createSubscriptionsRouter(
  controller: CommerceController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.post(
    "/",
    authMiddleware,
    requireRoles(Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ body: createSubscriptionSchema }),
    controller.requestSubscription
  );

  router.get(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ query: listSubscriptionsQuerySchema }),
    controller.listSubscriptions
  );

  router.get(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ params: subscriptionIdParamSchema }),
    controller.getSubscriptionById
  );

  router.post(
    "/:id/review",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: subscriptionIdParamSchema, body: reviewSubscriptionSchema }),
    controller.reviewSubscription
  );

  return router;
}
