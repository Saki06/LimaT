import { Router, RequestHandler } from "express";
import { Role } from "../../../generated/prisma-client";
import { requireRoles } from "../../middleware/rbac";
import { validateRequest } from "../../middleware/validate";
import { StudentsController } from "./students.controller";
import {
  linkIdParamSchema,
  listStudentsQuerySchema,
  respondGuardianLinkSchema,
  studentIdParamSchema,
  updateStudentProfileSchema,
} from "./students.schemas";

export function createStudentsRouter(
  controller: StudentsController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get("/me", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getMe);
  router.patch(
    "/me",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ body: updateStudentProfileSchema }),
    controller.updateMe
  );
  router.get(
    "/me/guardian-requests",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    controller.listGuardianRequests
  );
  router.post(
    "/me/guardian-requests/:linkId/respond",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: linkIdParamSchema, body: respondGuardianLinkSchema }),
    controller.respondGuardianRequest
  );

  // Step A: Student Dashboard & "My" Views (registered BEFORE GET /:id)
  router.get("/dashboard", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getDashboard);
  router.get("/my-courses", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getMyCourses);
  router.get("/my-packages", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getMyPackages);
  router.get("/my-purchases", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getMyPurchases);
  router.get("/my-assignments", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getMyAssignments);
  router.get("/my-results", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getMyResults);
  router.get("/my-live-classes", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getMyLiveClasses);
  router.get("/my-timetable", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getMyTimetable);
  router.get("/my-resources", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getMyResources);
  router.get("/completed-lessons", authMiddleware, requireRoles(Role.STUDENT), verifiedActorMiddleware, controller.getCompletedLessons);

  router.get(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.PARENT, Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ query: listStudentsQuerySchema }),
    controller.list
  );
  router.get(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.PARENT, Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: studentIdParamSchema }),
    controller.getById
  );

  return router;
}
