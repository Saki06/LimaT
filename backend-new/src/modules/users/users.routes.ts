import { Router, RequestHandler } from "express";
import { validateRequest } from "../../middleware/validate";
import { UsersController } from "./users.controller";
import { updateUserProfileSchema } from "./users.schemas";

export function createUsersRouter(
  controller: UsersController,
  authMiddleware: RequestHandler,
  verifiedActorMiddleware: RequestHandler
): Router {
  const router = Router();

  router.get("/me", authMiddleware, verifiedActorMiddleware, controller.getMe);
  router.patch(
    "/me",
    authMiddleware,
    verifiedActorMiddleware,
    validateRequest({ body: updateUserProfileSchema }),
    controller.updateMe
  );

  return router;
}
