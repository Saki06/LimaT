import { Router, RequestHandler } from "express";
import { z } from "zod";
import { Role } from "../../../generated/prisma-client";
import { requireRoles } from "../../middleware/rbac";
import { tenantContextMiddleware } from "../../middleware/tenant-context";
import { validateRequest } from "../../middleware/validate";
import { QuizzesController } from "./quizzes.controller";
import {
  createQuizQuestionSchema,
  createQuizSchema,
  listAttemptsQuerySchema,
  listQuizzesQuerySchema,
  quizIdParamSchema,
  quizQuestionParamSchema,
  submitQuizAttemptSchema,
  updateQuizQuestionSchema,
  updateQuizSchema,
} from "./quizzes.schemas";

export function createQuizzesRouter(
  controller: QuizzesController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ query: listQuizzesQuerySchema }),
    controller.list
  );

  router.get(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ params: quizIdParamSchema }),
    controller.getById
  );

  router.post(
    "/",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ body: createQuizSchema }),
    controller.create
  );

  router.patch(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: quizIdParamSchema, body: updateQuizSchema }),
    controller.update
  );

  // Step A: Extend quiz deadline
  router.patch(
    "/:id/extend-deadline",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({
      params: quizIdParamSchema,
      body: z
        .object({
          extensionHours: z.number().finite().positive().max(8760).optional(),
          newDueDate: z.string().datetime().optional(),
        })
        .strict()
        .refine((d) => d.extensionHours !== undefined || d.newDueDate !== undefined, {
          message: "Either extensionHours (>0) or newDueDate (ISO datetime) is required",
        }),
    }),
    controller.extendDeadline
  );

  router.delete(
    "/:id",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: quizIdParamSchema }),
    controller.softDelete
  );

  // Question & Answer Key Management (TEACHER only)
  router.post(
    "/:id/questions",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: quizIdParamSchema, body: createQuizQuestionSchema }),
    controller.addQuestion
  );

  router.patch(
    "/:id/questions/:questionId",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: quizQuestionParamSchema, body: updateQuizQuestionSchema }),
    controller.updateQuestion
  );

  router.delete(
    "/:id/questions/:questionId",
    authMiddleware,
    requireRoles(Role.TEACHER),
    tenantContextMiddleware,
    verifiedActorMiddleware,
    validateRequest({ params: quizQuestionParamSchema }),
    controller.deleteQuestion
  );

  // Student Attempt Start & Worker-Graded Submission
  router.post(
    "/:id/attempts/start",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: quizIdParamSchema }),
    controller.startAttempt
  );

  router.post(
    "/:id/attempts/submit",
    authMiddleware,
    requireRoles(Role.STUDENT),
    verifiedActorMiddleware,
    validateRequest({ params: quizIdParamSchema, body: submitQuizAttemptSchema }),
    controller.submitAttempt
  );

  // Read-only Attempt Results (TEACHER own tenant, STUDENT self, PARENT linked children)
  router.get(
    "/:id/attempts",
    authMiddleware,
    requireRoles(Role.TEACHER, Role.STUDENT, Role.PARENT),
    verifiedActorMiddleware,
    validateRequest({ params: quizIdParamSchema, query: listAttemptsQuerySchema }),
    controller.listAttempts
  );

  return router;
}
