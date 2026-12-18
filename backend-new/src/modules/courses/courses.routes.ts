import { Router, RequestHandler } from "express";
import { Role } from "../../../generated/prisma-client";
import { strictPaginationQuerySchema } from "../../common/validation/schemas";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { CoursesController } from "./courses.controller";
import {
  courseIdParamSchema,
  courseLessonParamSchema,
  courseModuleParamSchema,
  courseProgressQuerySchema,
  createCourseModuleSchema,
  createCourseSchema,
  createLessonSchema,
  lessonIdParamSchema,
  listCoursesQuerySchema,
  updateCourseModuleSchema,
  updateCourseSchema,
  updateLessonSchema,
} from "./courses.schemas";

export function createCoursesRouter(
  controller: CoursesController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get("/", authMiddleware, verifiedActorMiddleware, validateRequest({ query: listCoursesQuerySchema }), controller.list);
  // Step A: Teacher's own courses (registered BEFORE GET /:id)
  router.get(
    "/my-courses",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ query: strictPaginationQuerySchema }),
    controller.getMyCourses
  );
  router.get("/:id", authMiddleware, verifiedActorMiddleware, validateRequest({ params: courseIdParamSchema }), controller.getById);

  router.get(
    "/:id/progress",
    authMiddleware,
    requireRoles(Role.STUDENT, Role.PARENT, Role.TEACHER),
    verifiedActorMiddleware,
    validateRequest({ params: courseIdParamSchema, query: courseProgressQuerySchema }),
    controller.getCourseProgress
  );

  router.post(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ body: createCourseSchema }),
    controller.create
  );
  router.patch(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: courseIdParamSchema, body: updateCourseSchema }),
    controller.update
  );
  router.delete(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: courseIdParamSchema }),
    controller.softDelete
  );

  // CourseModule CRUD
  router.post(
    "/:id/modules",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: courseIdParamSchema, body: createCourseModuleSchema }),
    controller.createModule
  );
  router.patch(
    "/:id/modules/:moduleId",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: courseModuleParamSchema, body: updateCourseModuleSchema }),
    controller.updateModule
  );
  router.delete(
    "/:id/modules/:moduleId",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: courseModuleParamSchema }),
    controller.softDeleteModule
  );

  // Lesson CRUD
  router.post(
    "/:id/modules/:moduleId/lessons",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: courseModuleParamSchema, body: createLessonSchema }),
    controller.createLesson
  );
  router.patch(
    "/:id/modules/:moduleId/lessons/:lessonId",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: courseLessonParamSchema, body: updateLessonSchema }),
    controller.updateLesson
  );
  router.delete(
    "/:id/modules/:moduleId/lessons/:lessonId",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: courseLessonParamSchema }),
    controller.softDeleteLesson
  );

  return router;
}

/**
 * Dedicated /api/v1/lessons router:
 * - GET /:lessonId supports both anonymous PUB (free-preview only via PG17 RLS)
 *   and authenticated STUDENT/PARENT/TEACHER (entitlement/tenant enforced via verified tx + RLS).
 * - POST /:lessonId/complete records StudentLessonCompletion (STUDENT + entitlement only).
 */
export function createLessonsRouter(
  controller: CoursesController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  const optionalAuthThenVerified: RequestHandler = (req, res, next) => {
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

  router.get(
    "/:lessonId",
    validateRequest({ params: lessonIdParamSchema }),
    optionalAuthThenVerified,
    controller.getLessonDetail
  );

  router.post(
    "/:lessonId/complete",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: lessonIdParamSchema }),
    controller.completeLesson
  );

  return router;
}
