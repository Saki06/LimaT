import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import express, { Express, NextFunction, Request, Response, Router } from "express";
import helmet from "helmet";
import { PrismaClient } from "../generated/prisma-client";
import { AppError } from "./common/errors/app-error";
import { sendError, sendSuccess } from "./common/responses/envelope";
import {
  applyHttpServerTimeouts,
  closeServerWithDeadline,
  installProcessFatalHandlers,
} from "./common/runtime/http-hardening";
import { AuthServiceEnvConfig, loadAuthServiceConfig } from "./config/auth-service-env";
import { createPrismaClient, disconnectPrismaClients } from "./database/prisma";
import { requestIdMiddleware } from "./middleware/request-id";
import { AuthInternalRepository } from "./services/auth-service/auth-internal.repository";
import { DedicatedAuthService } from "./services/auth-service/auth-service.core";
import {
  internalChangePasswordSchema,
  internalCompleteRegistrationSchema,
  internalCompleteSoloTutorSchema,
  internalGoogleLoginSchema,
  internalLoginSchema,
  internalLogoutSchema,
  internalRefreshSchema,
  internalResetPasswordSchema,
  internalVerifyEmailSchema,
} from "./services/auth-service/auth-service.schemas";
import { constantTimeEqualStrings } from "./utils/crypto";
import { createLogger } from "./utils/logger";

export const AUTH_SERVICE_IPC_HEADER = "x-auth-service-token";

export interface AuthServiceAppOptions {
  authRepository: AuthInternalRepository;
  authService?: DedicatedAuthService;
  sharedAuthToken?: string;
  requireMtls?: boolean;
  allowUnauthenticatedIpc?: boolean;
  logger?: ReturnType<typeof createLogger>;
  mountInternalRoutes?: (router: Router) => void;
}

export function createAuthServiceIpcMiddleware(options: {
  sharedAuthToken?: string;
  requireMtls?: boolean;
  allowUnauthenticatedIpc?: boolean;
}) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const hasMtls = Boolean(options.requireMtls);
      const hasSharedToken = Boolean(options.sharedAuthToken);

      if (!hasMtls && !hasSharedToken) {
        if (options.allowUnauthenticatedIpc) {
          next();
          return;
        }
        throw AppError.serviceUnavailable(
          "Auth service IPC authentication is not configured",
          "AUTH_IPC_MISCONFIGURED"
        );
      }

      if (hasMtls) {
        const socket = req.socket as unknown as { authorized?: boolean };
        if (!socket.authorized) {
          throw AppError.unauthorized("Valid mTLS client certificate required", "AUTH_IPC_MTLS_REQUIRED");
        }
      }

      if (hasSharedToken && options.sharedAuthToken) {
        const provided = req.header(AUTH_SERVICE_IPC_HEADER) ?? "";
        if (!constantTimeEqualStrings(provided, options.sharedAuthToken)) {
          throw AppError.unauthorized("Invalid auth-service IPC credentials", "AUTH_IPC_UNAUTHORIZED");
        }
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

export function createAuthServiceApp(options: AuthServiceAppOptions): Express {
  const app = express();
  const authLogger = options.logger ?? createLogger("newtoz-auth-service");

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(requestIdMiddleware);
  app.use(express.json({ limit: "64kb" }));

  // Public health/readiness probes (internal cluster healthcheck only; zero sensitive info)
  app.get("/health", (_req: Request, res: Response) => {
    sendSuccess(res, { status: "ok", service: "auth-service" }, "Healthy");
  });

  app.get("/health/ready", async (_req: Request, res: Response) => {
    let timer: NodeJS.Timeout | undefined;
    try {
      // WBR-L03: Bound readiness DB probe to 2000ms and omit internal dbRole from unauthenticated response
      await Promise.race([
        options.authRepository.verifyAuthRoleConnection(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Auth service DB readiness timeout")), 2000);
          timer.unref();
        }),
      ]);
      sendSuccess(
        res,
        {
          status: "ready",
          service: "auth-service",
          isolationVerified: true,
        },
        "Ready"
      );
    } catch (err) {
      authLogger.error(
        { errMessage: err instanceof Error ? err.message : "Readiness check failed" },
        "Auth service readiness check failed"
      );
      sendError(res, 503, "Auth service database isolation check failed", "AUTH_SERVICE_NOT_READY");
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  });

  // Private authenticated IPC router — NEVER exposed publicly
  const internalRouter = Router();
  internalRouter.use(
    createAuthServiceIpcMiddleware({
      sharedAuthToken: options.sharedAuthToken,
      requireMtls: options.requireMtls,
      allowUnauthenticatedIpc: options.allowUnauthenticatedIpc,
    })
  );

  internalRouter.get("/ping", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const isolation = await options.authRepository.verifyAuthRoleConnection();
      sendSuccess(res, { ok: true, role: isolation.roleName }, "Authenticated IPC OK");
    } catch (err) {
      next(err);
    }
  });

  if (options.authService) {
    const authService = options.authService;

    internalRouter.post("/auth/register/complete", async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = internalCompleteRegistrationSchema.safeParse(req.body);
        if (!parsed.success) {
          throw AppError.badRequest("Invalid registration completion request", "VALIDATION_ERROR");
        }
        const result = await authService.completeUserRegistration(parsed.data);
        sendSuccess(res, result, "Account registered and verified", 201);
      } catch (err) {
        next(err);
      }
    });

    internalRouter.post("/auth/teachers/onboard/complete", async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = internalCompleteSoloTutorSchema.safeParse(req.body);
        if (!parsed.success) {
          throw AppError.badRequest("Invalid Solo Tutor onboarding completion request", "VALIDATION_ERROR");
        }
        const result = await authService.completeSoloTutorOnboarding(parsed.data);
        sendSuccess(res, result, "Solo Tutor onboarded and verified", 201);
      } catch (err) {
        next(err);
      }
    });

    internalRouter.post("/auth/login", async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = internalLoginSchema.safeParse(req.body);
        if (!parsed.success) {
          throw AppError.badRequest("Invalid login request", "VALIDATION_ERROR");
        }
        const result = await authService.login(parsed.data);
        sendSuccess(res, result, "Login successful", 200);
      } catch (err) {
        next(err);
      }
    });

    internalRouter.post("/auth/google", async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = internalGoogleLoginSchema.safeParse(req.body);
        if (!parsed.success) {
          throw AppError.badRequest("Invalid Google login request", "VALIDATION_ERROR");
        }
        const result = await authService.loginWithGoogle(parsed.data);
        sendSuccess(res, result, "Google login successful", 200);
      } catch (err) {
        next(err);
      }
    });

    internalRouter.post("/auth/refresh", async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = internalRefreshSchema.safeParse(req.body);
        if (!parsed.success) {
          throw AppError.badRequest("Invalid refresh token request", "VALIDATION_ERROR");
        }
        const result = await authService.rotateRefreshToken(parsed.data);
        sendSuccess(res, result, "Token refreshed", 200);
      } catch (err) {
        next(err);
      }
    });

    internalRouter.post("/auth/logout", async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = internalLogoutSchema.safeParse(req.body);
        if (!parsed.success) {
          throw AppError.badRequest("Invalid logout request", "VALIDATION_ERROR");
        }
        const result = await authService.logout(parsed.data);
        sendSuccess(res, result, "Logged out successfully", 200);
      } catch (err) {
        next(err);
      }
    });

    internalRouter.post("/auth/verify-email", async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = internalVerifyEmailSchema.safeParse(req.body);
        if (!parsed.success) {
          throw AppError.badRequest("Invalid email verification request", "VALIDATION_ERROR");
        }
        const result = await authService.verifyEmail(parsed.data);
        sendSuccess(res, result, "Email verified successfully", 200);
      } catch (err) {
        next(err);
      }
    });

    internalRouter.post("/auth/reset-password", async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = internalResetPasswordSchema.safeParse(req.body);
        if (!parsed.success) {
          throw AppError.badRequest("Invalid password reset request", "VALIDATION_ERROR");
        }
        const result = await authService.resetPassword(parsed.data);
        sendSuccess(res, result, "Password has been reset successfully", 200);
      } catch (err) {
        next(err);
      }
    });

    internalRouter.post("/auth/change-password", async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = internalChangePasswordSchema.safeParse(req.body);
        if (!parsed.success) {
          throw AppError.badRequest("Invalid password change request", "VALIDATION_ERROR");
        }
        const result = await authService.changePassword(parsed.data);
        sendSuccess(res, result, "Password changed successfully", 200);
      } catch (err) {
        next(err);
      }
    });
  }

  if (options.mountInternalRoutes) {
    options.mountInternalRoutes(internalRouter);
  }

  app.use("/internal", internalRouter);

  app.use((_req: Request, res: Response) => {
    sendError(res, 404, "Route not found", "ROUTE_NOT_FOUND");
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : undefined;
    const bodyErr = err as { type?: string; status?: number };
    if (bodyErr?.type === "entity.parse.failed" || (err instanceof SyntaxError && bodyErr?.status === 400)) {
      sendError(res, 400, "Malformed JSON request body", "INVALID_JSON");
      return;
    }
    if (bodyErr?.type === "entity.too.large" || bodyErr?.status === 413) {
      sendError(res, 413, "Request payload too large", "PAYLOAD_TOO_LARGE");
      return;
    }
    if (err instanceof AppError) {
      authLogger.warn({ requestId, code: err.code, status: err.statusCode }, err.message);
      sendError(res, err.statusCode, err.message, err.code, err.details);
      return;
    }
    const safeMsg = err instanceof Error ? err.message : "Unknown error";
    authLogger.error(
      { requestId, errName: err instanceof Error ? err.name : "Error", errMessage: safeMsg },
      "Unhandled auth-service error"
    );
    sendError(res, 500, "Internal authentication service error", "AUTH_SERVICE_INTERNAL_ERROR");
  });

  return app;
}

export interface RunningAuthService {
  app: Express;
  server: http.Server | https.Server;
  authPrisma: PrismaClient;
  authRepository: AuthInternalRepository;
  authService: DedicatedAuthService;
  stop: () => Promise<void>;
}

export async function startAuthServiceServer(
  config: AuthServiceEnvConfig = loadAuthServiceConfig(),
  overrides?: {
    authPrisma?: PrismaClient;
    logger?: ReturnType<typeof createLogger>;
    mountInternalRoutes?: (router: Router) => void;
  }
): Promise<RunningAuthService> {
  const authPrisma = overrides?.authPrisma ?? createPrismaClient(config.AUTH_DATABASE_URL);
  const ownsPrisma = !overrides?.authPrisma;
  const authRepository = new AuthInternalRepository(authPrisma);
  const authService = new DedicatedAuthService({
    repository: authRepository,
    jwtSecret: config.JWT_SECRET,
    jwtIssuer: config.JWT_ISSUER,
    jwtAudience: config.JWT_AUDIENCE,
  });

  try {
    // Fail closed at startup if DB is not connected strictly as isolated newtoz_auth_role
    await authRepository.verifyAuthRoleConnection();

    const hasMtls = Boolean(
      config.AUTH_SERVICE_TLS_CERT_PATH && config.AUTH_SERVICE_TLS_KEY_PATH && config.AUTH_SERVICE_TLS_CA_PATH
    );
    const app = createAuthServiceApp({
      authRepository,
      authService,
      sharedAuthToken: config.AUTH_SERVICE_SHARED_AUTH_TOKEN,
      requireMtls: hasMtls,
      allowUnauthenticatedIpc: false,
      logger: overrides?.logger,
      mountInternalRoutes: overrides?.mountInternalRoutes,
    });

    const server = hasMtls
      ? https.createServer(
          {
            ca: fs.readFileSync(config.AUTH_SERVICE_TLS_CA_PATH!),
            cert: fs.readFileSync(config.AUTH_SERVICE_TLS_CERT_PATH!),
            key: fs.readFileSync(config.AUTH_SERVICE_TLS_KEY_PATH!),
            // WCR-M03: Allow unauthenticated TLS handshakes for orchestrator /health probes while
            // all /internal/* routes strictly enforce req.socket.authorized === true (401 AUTH_IPC_MTLS_REQUIRED).
            requestCert: true,
            rejectUnauthorized: false,
            minVersion: "TLSv1.2",
          },
          app
        )
      : http.createServer(app);

    applyHttpServerTimeouts(server);

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(config.AUTH_SERVICE_PORT, config.AUTH_SERVICE_HOST, () => {
        server.off("error", reject);
        resolve();
      });
    });

    const stop = async (): Promise<void> => {
      await closeServerWithDeadline(server, 10_000);
      if (ownsPrisma) {
        await disconnectPrismaClients([authPrisma]);
      }
    };

    return { app, server, authPrisma, authRepository, authService, stop };
  } catch (startupErr) {
    // WCR-M14: Disconnect authPrisma on startup failure so failed startups never leak DB connections
    if (ownsPrisma) {
      await disconnectPrismaClients([authPrisma]).catch(() => {});
    }
    throw startupErr;
  }
}

if (require.main === module) {
  const logger = createLogger("newtoz-auth-service");
  const config = loadAuthServiceConfig();
  startAuthServiceServer(config)
    .then((runtime) => {
      logger.info(
        { host: config.AUTH_SERVICE_HOST, port: config.AUTH_SERVICE_PORT, env: config.NODE_ENV },
        "Newtoz LMS dedicated auth-service listening"
      );

      let shuttingDown = false;
      const shutdown = async (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        logger.info({ signal }, "Gracefully shutting down auth-service...");
        try {
          await runtime.stop();
          process.exit(0);
        } catch (err) {
          logger.error({ err }, "Error during auth-service shutdown");
          process.exit(1);
        }
      };

      process.on("SIGINT", () => void shutdown("SIGINT"));
      process.on("SIGTERM", () => void shutdown("SIGTERM"));
      installProcessFatalHandlers(logger, () => runtime.stop());
    })
    .catch((err) => {
      logger.fatal({ err }, "Failed to start Newtoz LMS dedicated auth-service");
      process.exit(1);
    });
}
