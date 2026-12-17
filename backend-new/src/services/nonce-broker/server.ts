import fs from "node:fs";
import https from "node:https";
import http from "node:http";
import express, { Request, Response, NextFunction } from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { PrismaClient } from "../../../generated/prisma-client";
import { AppError } from "../../common/errors/app-error";
import { sendError, sendSuccess } from "../../common/responses/envelope";
import {
  applyHttpServerTimeouts,
  closeServerWithDeadline,
  installProcessFatalHandlers,
} from "../../common/runtime/http-hardening";
import { checkDatabaseHealth } from "../../database/health";
import { createPrismaClient, disconnectPrismaClients } from "../../database/prisma";
import { constantTimeEqualStrings } from "../../utils/crypto";
import { createLogger } from "../../utils/logger";
import { BrokerEnvConfig, loadBrokerConfig, validateBrokerConfigSecurity } from "./config";
import { NonceBrokerService } from "./broker.service";

const bindRequestSchema = z
  .object({
    token: z.string().min(10).max(4096),
    targetTxid: z.string().regex(/^\d+$/, "targetTxid must be a numeric XID8"),
  })
  .strict(); // Rejects any caller-supplied user_id or extra fields!

export interface NonceBrokerServerOptions {
  brokerService: NonceBrokerService;
  brokerPrisma?: PrismaClient;
  sharedAuthToken?: string;
  requireMtls?: boolean;
  allowUnauthenticatedIpc?: boolean;
  rateLimitMax?: number;
}

export function createNonceBrokerApp(options: NonceBrokerServerOptions) {
  const app = express();
  const brokerLogger = createLogger("newtoz-nonce-broker");

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(express.json({ limit: "16kb" }));

  // WBR-L07: Register health endpoints BEFORE rateLimit so liveness/readiness probes are never throttled
  app.get("/health", (_req: Request, res: Response) => {
    sendSuccess(res, { status: "ok", service: "nonce-broker" }, "Healthy");
  });

  app.get("/health/ready", async (_req: Request, res: Response) => {
    if (options.brokerPrisma) {
      const dbOk = await checkDatabaseHealth(options.brokerPrisma);
      if (!dbOk) {
        sendError(res, 503, "Nonce broker database unavailable", "BROKER_DB_UNAVAILABLE");
        return;
      }
    }
    sendSuccess(res, { status: "ready", service: "nonce-broker", database: "ok" }, "Ready");
  });

  app.use(
    rateLimit({
      windowMs: 60_000,
      max: options.rateLimitMax ?? 10_000,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  app.post("/internal/bind-nonce", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const hasMtls = Boolean(options.requireMtls);
      const hasSharedToken = Boolean(options.sharedAuthToken);

      // Fail closed if neither mTLS nor sharedAuthToken is configured unless explicitly opted in for non-prod
      if (!hasMtls && !hasSharedToken && !options.allowUnauthenticatedIpc) {
        throw AppError.serviceUnavailable(
          "Nonce broker IPC authentication is not configured",
          "BROKER_IPC_MISCONFIGURED"
        );
      }

      // Authenticate private IPC caller (mTLS client cert or constant-time shared auth token)
      if (hasMtls) {
        const socket = req.socket as unknown as { authorized?: boolean };
        if (!socket.authorized) {
          throw AppError.unauthorized("Valid mTLS client certificate required", "MTLS_REQUIRED");
        }
      }
      if (hasSharedToken && options.sharedAuthToken) {
        const provided = req.header("x-broker-auth") ?? "";
        if (!constantTimeEqualStrings(provided, options.sharedAuthToken)) {
          throw AppError.unauthorized("Invalid broker IPC credentials", "BROKER_IPC_UNAUTHORIZED");
        }
      }

      const parsed = bindRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw AppError.badRequest("Invalid nonce binding request", "INVALID_BIND_REQUEST");
      }

      const result = await options.brokerService.bindNonceForTransaction(parsed.data);
      sendSuccess(res, result, "Nonce bound", 200);
    } catch (err) {
      next(err);
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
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
      brokerLogger.warn({ code: err.code, status: err.statusCode }, err.message);
      sendError(res, err.statusCode, err.message, err.code);
      return;
    }
    const safeMsg = err instanceof Error ? err.message : "Unknown error";
    brokerLogger.error({ errName: err instanceof Error ? err.name : "Error", errMessage: safeMsg }, "Unexpected nonce broker error");
    sendError(res, 500, "Internal broker error", "BROKER_INTERNAL_ERROR");
  });

  return app;
}

export function startNonceBrokerServer(config: BrokerEnvConfig = loadBrokerConfig()): {
  server: http.Server | https.Server;
  brokerPrisma: PrismaClient;
} {
  validateBrokerConfigSecurity(config);
  const brokerPrisma = createPrismaClient(config.BROKER_DATABASE_URL);
  const brokerService = new NonceBrokerService({
    brokerPrisma,
    jwtSecret: config.JWT_SECRET,
    jwtIssuer: config.JWT_ISSUER,
    jwtAudience: config.JWT_AUDIENCE,
    hmacKeyId: config.CONTEXT_HMAC_KEY_ID,
    hmacSecret: config.CONTEXT_HMAC_SECRET,
  });

  const hasTls = Boolean(config.BROKER_TLS_CERT_PATH && config.BROKER_TLS_KEY_PATH && config.BROKER_TLS_CA_PATH);
  const app = createNonceBrokerApp({
    brokerService,
    brokerPrisma,
    sharedAuthToken: config.NONCE_BROKER_SHARED_AUTH_TOKEN,
    requireMtls: hasTls,
    allowUnauthenticatedIpc: false,
    rateLimitMax: config.NONCE_BROKER_RATE_LIMIT_MAX,
  });

  const server = hasTls
    ? https.createServer(
        {
          ca: fs.readFileSync(config.BROKER_TLS_CA_PATH!),
          cert: fs.readFileSync(config.BROKER_TLS_CERT_PATH!),
          key: fs.readFileSync(config.BROKER_TLS_KEY_PATH!),
          // WCR-M03: Allow unauthenticated TLS handshakes for orchestrator /health probes while
          // /internal/bind-nonce strictly enforces req.socket.authorized === true (401 MTLS_REQUIRED).
          requestCert: true,
          rejectUnauthorized: false,
          minVersion: "TLSv1.2",
        },
        app
      )
    : http.createServer(app);

  applyHttpServerTimeouts(server);
  // C.6: Default bind host to 127.0.0.1 for safe localhost isolation unless explicitly configured
  server.listen(config.NONCE_BROKER_PORT, config.NONCE_BROKER_HOST ?? "127.0.0.1");
  return { server, brokerPrisma };
}

if (require.main === module) {
  const brokerLogger = createLogger("newtoz-nonce-broker");
  const cfg = loadBrokerConfig();
  const { server, brokerPrisma } = startNonceBrokerServer(cfg);
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await closeServerWithDeadline(server, 10_000);
      await disconnectPrismaClients([brokerPrisma]);
    } catch (err) {
      brokerLogger.error({ errMessage: err instanceof Error ? err.message : "Shutdown error" }, "Nonce broker shutdown error");
    }
    process.exit(0);
  };
  installProcessFatalHandlers(brokerLogger, async () => {
    await closeServerWithDeadline(server, 5_000).catch(() => {});
    await disconnectPrismaClients([brokerPrisma]);
  });
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}
