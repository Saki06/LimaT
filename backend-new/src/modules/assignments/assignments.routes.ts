import { Router, RequestHandler } from "express";
import { Role } from "../../../generated/prisma-client";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { AssignmentsController } from "./assignments.controller";
import {
  assignmentIdParamSchema,
  assignmentSubmissionParamSchema,
  createAssignmentSchema,
  extendDeadlineSchema,
  gradeSubmissionSchema,
  listAssignmentsQuerySchema,
  listSubmissionsQuerySchema,
  submitAssignmentSchema,
  teacherSubmissionsQuerySchema,
  updateAssignmentSchema,
} from "./assignments.schemas";

export function createAssignmentsRouter(
  controller: AssignmentsController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ query: listAssignmentsQuerySchema }),
    controller.list
  );

  // Step A: Teacher's submissions list (registered BEFORE GET /:id)
  router.get(
    "/teacher/submissions",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ query: teacherSubmissionsQuerySchema }),
    controller.listTeacherSubmissions
  );

  router.get(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ params: assignmentIdParamSchema }),
    controller.getById
  );

  router.post(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ body: createAssignmentSchema }),
    controller.create
  );

  router.patch(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: assignmentIdParamSchema, body: updateAssignmentSchema }),
    controller.update
  );

  // Step A: Extend assignment deadline
  router.patch(
    "/:id/extend-deadline",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: assignmentIdParamSchema, body: extendDeadlineSchema }),
    controller.extendDeadline
  );

  router.delete(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: assignmentIdParamSchema }),
    controller.softDelete
  );

  router.post(
    "/:id/submissions",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: assignmentIdParamSchema, body: submitAssignmentSchema }),
    controller.submit
  );

  router.get(
    "/:id/submissions",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ params: assignmentIdParamSchema, query: listSubmissionsQuerySchema }),
    controller.listSubmissions
  );

  router.patch(
    "/:id/submissions/:submissionId/grade",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: assignmentSubmissionParamSchema, body: gradeSubmissionSchema }),
    controller.gradeSubmission
  );

  return router;
}
