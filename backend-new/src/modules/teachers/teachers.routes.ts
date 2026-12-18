import { Router, RequestHandler } from "express";
import { Role } from "../../../generated/prisma-client";
import { authRateLimiter } from "../../middleware/rate-limit";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { TeachersController } from "./teachers.controller";
import {
  listTeachersQuerySchema,
  onboardChallengeSchema,
  onboardTeacherSchema,
  teacherIdParamSchema,
  teacherSlugParamSchema,
  updateTeacherProfileSchema,
} from "./teachers.schemas";

export function createTeachersRouter(
  controller: TeachersController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler,
  rateLimiter: RequestHandler = authRateLimiter
): Router {
  const router = Router();

  // Integrated Solo Tutor + Tenant onboarding (challenge-first; no standalone Tenant business module)
  router.post(
    "/onboard/challenge",
    rateLimiter,
    validateRequest({ body: onboardChallengeSchema }),
    controller.requestOnboardChallenge
  );
  router.post("/onboard", rateLimiter, validateRequest({ body: onboardTeacherSchema }), controller.onboard);

  // Authenticated Solo Tutor self-management
  router.get(
    "/me",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    controller.getMe
  );
  router.patch(
    "/me",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ body: updateTeacherProfileSchema }),
    controller.updateMe
  );

  router.get(
    "/me/dashboard",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    controller.getMyDashboard
  );

  // Public verified tutor directory & slug lookup (by-slug MUST be registered before /:id)
  router.get("/", validateRequest({ query: listTeachersQuerySchema }), controller.listPublic);
  router.get("/by-slug/:slug", validateRequest({ params: teacherSlugParamSchema }), controller.getPublicBySlug);
  router.get("/:id", validateRequest({ params: teacherIdParamSchema }), controller.getPublicById);

  return router;
}
