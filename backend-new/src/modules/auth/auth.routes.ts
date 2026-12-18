import { Router, RequestHandler } from "express";
import { Role } from "../../../generated/prisma-client";
import { authRateLimiter, strictEmailAuthRateLimiter } from "../../middleware/rate-limit";
import { validateRequest } from "../../middleware/validate";
import { AuthController } from "./auth.controller";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  googleAuthSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerChallengeSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "./auth.schemas";

function pinRegistrationRole(role: Role): RequestHandler {
  return (req, _res, next) => {
    if (req.body && typeof req.body === "object") {
      req.body.role = role;
    }
    next();
  };
}

export function createAuthRouter(
  controller: AuthController,
  authMiddleware: RequestHandler,
  rateLimiter: RequestHandler = authRateLimiter,
  emailRateLimiter: RequestHandler = strictEmailAuthRateLimiter
): Router {
  const router = Router();

  router.post(
    "/register/challenge",
    emailRateLimiter,
    validateRequest({ body: registerChallengeSchema }),
    controller.requestRegisterChallenge
  );
  router.post("/register", rateLimiter, validateRequest({ body: registerSchema }), controller.register);
  // Role-specific legacy registration endpoints preserving challenge-first + auth-service security
  router.post(
    "/register/student",
    rateLimiter,
    pinRegistrationRole(Role.STUDENT),
    validateRequest({ body: registerSchema }),
    controller.register
  );
  router.post(
    "/register/parent",
    rateLimiter,
    pinRegistrationRole(Role.PARENT),
    validateRequest({ body: registerSchema }),
    controller.register
  );
  router.post("/login", rateLimiter, validateRequest({ body: loginSchema }), controller.login);
  router.post("/google", rateLimiter, validateRequest({ body: googleAuthSchema }), controller.googleAuth);
  router.post("/refresh", rateLimiter, validateRequest({ body: refreshSchema }), controller.refresh);
  router.post("/logout", rateLimiter, authMiddleware, validateRequest({ body: logoutSchema }), controller.logout);
  router.post("/verify-email", rateLimiter, validateRequest({ body: verifyEmailSchema }), controller.verifyEmail);
  router.post(
    "/resend-verification",
    emailRateLimiter,
    validateRequest({ body: resendVerificationSchema }),
    controller.resendVerification
  );
  router.post(
    "/forgot-password",
    emailRateLimiter,
    validateRequest({ body: forgotPasswordSchema }),
    controller.forgotPassword
  );
  router.post(
    "/reset-password",
    rateLimiter,
    validateRequest({ body: resetPasswordSchema }),
    controller.resetPassword
  );
  router.post(
    "/change-password",
    rateLimiter,
    authMiddleware,
    validateRequest({ body: changePasswordSchema }),
    controller.changePassword
  );

  return router;
}
