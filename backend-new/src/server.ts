import crypto from "node:crypto";
import express, { Request, Response } from "express";
import helmet from "helmet";
import { PrismaClient } from "../generated/prisma-client";
import { AppError } from "./common/errors/app-error";
import { sendSuccess } from "./common/responses/envelope";
import {
  applyHttpServerTimeouts,
  closeServerWithDeadline,
  installProcessFatalHandlers,
} from "./common/runtime/http-hardening";
import { ApiEnvConfig, loadApiConfig } from "./config/env";
import { checkDatabaseHealth } from "./database/health";
import { createPrismaClient, disconnectPrismaClients } from "./database/prisma";
import { AuditLogWriter, BullMQAuditLogDispatcher, NoopAuditLogWriter } from "./infrastructure/audit/audit-log.service";
import { createAuthMiddleware } from "./middleware/auth";
import { createCorsMiddleware, parseCorsAllowedOrigins, parseTrustProxySetting } from "./middleware/cors";
import { errorHandlerMiddleware } from "./middleware/error-handler";
import {
  createApiRateLimiter,
  createAuthRateLimiter,
  createStrictEmailAuthRateLimiter,
} from "./middleware/rate-limit";
import { RealtimeSocketHub } from "./infrastructure/realtime/socket.server";
import { requestIdMiddleware } from "./middleware/request-id";
import { createVerifiedActorMiddleware } from "./middleware/verified-actor";
import { QueueManager } from "./infrastructure/queues/queue.manager";
import { AuthChallengeDispatcher, BullMQAuthChallengeDispatcher } from "./infrastructure/queues/auth-challenge.dispatcher";
import { IORedisAdapter } from "./infrastructure/redis/redis.adapter";
import { AuthController } from "./modules/auth/auth.controller";
import { AuthRepository } from "./modules/auth/auth.repository";
import { createAuthRouter } from "./modules/auth/auth.routes";
import { AuthService } from "./modules/auth/auth.service";
import { FilesController } from "./modules/files/files.controller";
import { FilesRepository } from "./modules/files/files.repository";
import { createFilesRouter } from "./modules/files/files.routes";
import { createPaymentWebhookRouter } from "./modules/commerce/payment-webhook.routes";
import { PaymentWebhookIngestionService } from "./modules/commerce/payment-webhook.service";
import { FilesService } from "./modules/files/files.service";
import { S3PrivateStorageAdapter } from "./modules/files/s3-storage.adapter";
import { PrivateStorageAdapter, StubPrivateStorageAdapter } from "./modules/files/storage.adapter";
import { TenantController } from "./modules/tenant/tenant.controller";
import { TenantRepository } from "./modules/tenant/tenant.repository";
import { createTenantRouter } from "./modules/tenant/tenant.routes";
import { TenantService } from "./modules/tenant/tenant.service";
import { ClassesController } from "./modules/classes/classes.controller";
import { ClassesRepository } from "./modules/classes/classes.repository";
import { createClassesRouter } from "./modules/classes/classes.routes";
import { ClassesService } from "./modules/classes/classes.service";
import { AssignmentsController } from "./modules/assignments/assignments.controller";
import { AssignmentsRepository } from "./modules/assignments/assignments.repository";
import { createAssignmentsRouter } from "./modules/assignments/assignments.routes";
import { AssignmentsService } from "./modules/assignments/assignments.service";
import { QuizGraderWorker } from "./modules/quizzes/quiz-grader.worker";
import {
  BullMQQuizGradingDispatcher,
  DirectQuizGradingDispatcher,
  QuizGradingDispatcher,
} from "./modules/quizzes/quiz-grading.dispatcher";
import { QuizzesController } from "./modules/quizzes/quizzes.controller";
import { QuizzesRepository } from "./modules/quizzes/quizzes.repository";
import { createQuizzesRouter } from "./modules/quizzes/quizzes.routes";
import { QuizzesService } from "./modules/quizzes/quizzes.service";
import { CommerceController } from "./modules/commerce/commerce.controller";
import { CommerceRepository } from "./modules/commerce/commerce.repository";
import { createPackagesRouter, createSubscriptionsRouter } from "./modules/commerce/commerce.routes";
import { CommerceService } from "./modules/commerce/commerce.service";
import { CoursesController } from "./modules/courses/courses.controller";
import { CoursesRepository } from "./modules/courses/courses.repository";
import { createCoursesRouter, createLessonsRouter } from "./modules/courses/courses.routes";
import { CoursesService } from "./modules/courses/courses.service";
import { EnrollmentsController } from "./modules/enrollments/enrollments.controller";
import { EnrollmentsRepository } from "./modules/enrollments/enrollments.repository";
import { createEnrollmentsRouter } from "./modules/enrollments/enrollments.routes";
import { EnrollmentsService } from "./modules/enrollments/enrollments.service";
import { ParentsController } from "./modules/parents/parents.controller";
import { ParentsRepository } from "./modules/parents/parents.repository";
import { createParentsRouter } from "./modules/parents/parents.routes";
import { ParentsService } from "./modules/parents/parents.service";
import { StudentsController } from "./modules/students/students.controller";
import { StudentsRepository } from "./modules/students/students.repository";
import { createStudentsRouter } from "./modules/students/students.routes";
import { StudentsService } from "./modules/students/students.service";
import { TeachersController } from "./modules/teachers/teachers.controller";
import { TeachersRepository } from "./modules/teachers/teachers.repository";
import { createTeachersRouter } from "./modules/teachers/teachers.routes";
import { TeachersService } from "./modules/teachers/teachers.service";
import { UsersController } from "./modules/users/users.controller";
import { UsersRepository } from "./modules/users/users.repository";
import { createUsersRouter } from "./modules/users/users.routes";
import { UsersService } from "./modules/users/users.service";
import { AdminController } from "./modules/admin/admin.controller";
import { AdminRepository } from "./modules/admin/admin.repository";
import {
  createAdminRouter,
  createSaasSubscriptionsRouter,
  createSuperAdminRouter,
} from "./modules/admin/admin.routes";
import { AdminService } from "./modules/admin/admin.service";
import { ResourcesController } from "./modules/resources/resources.controller";
import { ResourcesRepository } from "./modules/resources/resources.repository";
import { createResourcesRouter } from "./modules/resources/resources.routes";
import { ResourcesService } from "./modules/resources/resources.service";
import { CommunicationsController } from "./modules/communications/communications.controller";
import { CommunicationsRepository } from "./modules/communications/communications.repository";
import {
  createAnnouncementsRouter,
  createChatRouter,
  createNotificationsRouter,
} from "./modules/communications/communications.routes";
import { CommunicationsService } from "./modules/communications/communications.service";
import { ReferralsController } from "./modules/referrals/referrals.controller";
import { ReferralsRepository } from "./modules/referrals/referrals.repository";
import { createReferralsRouter } from "./modules/referrals/referrals.routes";
import { ReferralsService } from "./modules/referrals/referrals.service";
import { SportsController } from "./modules/sports/sports.controller";
import { SportsRepository } from "./modules/sports/sports.repository";
import { createSportsRouter } from "./modules/sports/sports.routes";
import { SportsService } from "./modules/sports/sports.service";
import { HttpNonceBrokerClient, NonceBrokerClient } from "./services/nonce-broker/ipc.client";
import { AuthServiceClient, HttpAuthServiceClient } from "./services/auth-service/ipc.client";
import { EmailDeliveryAdapter, UnconfiguredEmailDeliveryAdapter } from "./utils/email.adapter";
import { logger } from "./utils/logger";
import { SmtpEmailDeliveryAdapter } from "./utils/smtp-email.adapter";

export interface InfrastructureRuntime {
  redisAdapter?: IORedisAdapter;
  queueManager?: QueueManager;
  storageAdapter?: S3PrivateStorageAdapter;
  emailAdapter?: SmtpEmailDeliveryAdapter;
}

export function createInfrastructureRuntime(config: ApiEnvConfig): InfrastructureRuntime {
  const runtime: InfrastructureRuntime = {};

  if (config.REDIS_ENABLED) {
    const redisAdapter = new IORedisAdapter({
      url: config.REDIS_HOST ? undefined : config.REDIS_URL,
      host: config.REDIS_HOST,
      port: config.REDIS_PORT ?? 6379,
      password: config.REDIS_PASSWORD,
      db: config.REDIS_DB ?? 0,
      tls: config.REDIS_TLS ?? false,
    });
    const queueManager = new QueueManager({
      connection: redisAdapter.getBullMQConnectionOptions(),
      prefix: config.BULLMQ_PREFIX ?? "newtoz-bull",
    });
    queueManager.initializeStandardQueues();
    runtime.redisAdapter = redisAdapter;
    runtime.queueManager = queueManager;
  }

  if (config.S3_ENABLED && config.S3_ACCESS_KEY_ID && config.S3_SECRET_ACCESS_KEY) {
    runtime.storageAdapter = new S3PrivateStorageAdapter({
      bucket: config.S3_BUCKET,
      region: config.S3_REGION,
      endpoint: config.S3_ENDPOINT || undefined,
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      forcePathStyle: config.S3_FORCE_PATH_STYLE ?? true,
    });
  }

  if (config.SMTP_ENABLED && config.SMTP_HOST && config.SMTP_PORT && config.SMTP_FROM) {
    runtime.emailAdapter = new SmtpEmailDeliveryAdapter({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE ?? false,
      requireTls: config.NODE_ENV === "production" && !config.SMTP_SECURE,
      user: config.SMTP_USER || undefined,
      pass: config.SMTP_PASS || undefined,
      from: config.SMTP_FROM,
      appBaseUrl: config.APP_BASE_URL ?? "http://localhost:3000",
    });
  }

  return runtime;
}

export async function shutdownInfrastructureRuntime(runtime: InfrastructureRuntime): Promise<void> {
  if (runtime.queueManager) {
    await runtime.queueManager.close();
  }
  if (runtime.emailAdapter) {
    runtime.emailAdapter.close();
  }
  if (runtime.storageAdapter) {
    runtime.storageAdapter.destroy();
  }
  if (runtime.redisAdapter) {
    await runtime.redisAdapter.disconnect();
  }
}

export interface AppDependencies {
  config: ApiEnvConfig;
  userPrisma: PrismaClient;
  /** Optional dedicated newtoz_admin_role PrismaClient for Central Admin / Sports / Referrals admin routes. */
  adminPrisma?: PrismaClient;
  /** Optional dedicated newtoz_superadmin_role PrismaClient for Super Admin tenant/SaaS routes. */
  superAdminPrisma?: PrismaClient;
  /**
   * Optional legacy auth/test Prisma client injected ONLY by pre-Phase-A.5 integration tests.
   * Standalone `api-user` NEVER passes `authPrisma` and NEVER falls back to `userPrisma`.
   */
  authPrisma?: PrismaClient;
  authServiceClient?: AuthServiceClient;
  authChallengeDispatcher?: AuthChallengeDispatcher;
  brokerClient: NonceBrokerClient;
  redisAdapter?: IORedisAdapter;
  queueManager?: QueueManager;
  storageAdapter?: PrivateStorageAdapter;
  emailAdapter?: EmailDeliveryAdapter;
  quizGradingDispatcher?: QuizGradingDispatcher;
  auditLogWriter?: AuditLogWriter;
  apiRateLimiter?: express.RequestHandler;
  authRateLimiter?: express.RequestHandler;
}

export function createApp(deps: AppDependencies) {
  const app = express();

  app.disable("x-powered-by");
  // B1-M07: Explicit trusted proxy hops & strict CORS origin allowlist
  app.set("trust proxy", parseTrustProxySetting(deps.config.TRUST_PROXY));
  app.use(
    createCorsMiddleware(
      parseCorsAllowedOrigins(deps.config.CORS_ALLOWED_ORIGINS, {
        requireHttps: deps.config.NODE_ENV === "production",
      })
    )
  );
  app.use(helmet());
  app.use(requestIdMiddleware);

  // C.5 & WBR-H02: Initialize AuditLogWriter early so webhook & module controllers share it
  if (deps.config.NODE_ENV === "production" && !deps.queueManager) {
    throw new Error(
      "SECURITY VIOLATION (WBR-H02): QueueManager/Redis is required in production; NoopAuditLogWriter fallback is forbidden"
    );
  }
  const auditLogWriter =
    deps.auditLogWriter ??
    (deps.queueManager ? new BullMQAuditLogDispatcher(deps.queueManager) : new NoopAuditLogWriter());

  const effectiveApiRateLimiter = deps.apiRateLimiter ?? createApiRateLimiter(deps.redisAdapter);
  const effectiveAuthRateLimiter = deps.authRateLimiter ?? createAuthRateLimiter(deps.redisAdapter);
  const effectiveEmailAuthRateLimiter =
    deps.authRateLimiter ?? createStrictEmailAuthRateLimiter(deps.redisAdapter);

  // C.3 & WCR-H03: Mount rate limiter + payment webhook router BEFORE express.json() so:
  // (1) unauthenticated webhook floods are rate-limited before HMAC/Redis/AuditLog amplification, and
  // (2) express.raw() preserves exact raw request bytes for constant-time HMAC-SHA256 verification.
  const paymentWebhookService = new PaymentWebhookIngestionService({
    webhookSecret: deps.config.PAYMENT_WEBHOOK_SECRET,
    queueManager: deps.queueManager,
    auditLog: auditLogWriter,
  });
  app.use("/api/v1/webhooks/payments", effectiveApiRateLimiter, createPaymentWebhookRouter(paymentWebhookService));

  app.use(express.json({ limit: "1mb" }));
  app.use(effectiveApiRateLimiter);

  // Health endpoints (never expose credentials, SQL, env vars, or HMAC keys)
  app.get("/health", (_req: Request, res: Response) => {
    sendSuccess(res, { status: "ok", service: "newtoz-lms-api" }, "Healthy");
  });

  app.get("/health/ready", async (_req: Request, res: Response) => {
    const [dbReady, redisReady, brokerReady, authReady] = await Promise.all([
      checkDatabaseHealth(deps.userPrisma),
      deps.redisAdapter ? deps.redisAdapter.isHealthy() : Promise.resolve(true),
      deps.brokerClient.isHealthy ? deps.brokerClient.isHealthy() : Promise.resolve(true),
      deps.authServiceClient?.isHealthy ? deps.authServiceClient.isHealthy() : Promise.resolve(true),
    ]);

    const allReady = dbReady && redisReady && brokerReady && authReady;
    const statusPayload = {
      status: allReady ? "ready" : "not_ready",
      database: dbReady ? "connected" : "unavailable",
      redis: deps.redisAdapter ? (redisReady ? "connected" : "unavailable") : "disabled",
      nonceBroker: brokerReady ? "connected" : "unavailable",
      authService: deps.authServiceClient ? (authReady ? "connected" : "unavailable") : "disabled",
    };

    if (!allReady) {
      res.status(503).json({
        success: false,
        message: "Service not ready",
        code: "NOT_READY",
        data: statusPayload,
        meta: { requestId: res.locals.requestId },
      });
      return;
    }
    sendSuccess(res, statusPayload, "Ready");
  });

  // Shared security middleware
  const authMiddleware = createAuthMiddleware({
    jwtSecret: deps.config.JWT_SECRET,
    jwtIssuer: deps.config.JWT_ISSUER,
    jwtAudience: deps.config.JWT_AUDIENCE,
  });

  const verifiedActorMiddleware = createVerifiedActorMiddleware({
    userPrisma: deps.userPrisma,
    brokerClient: deps.brokerClient,
  });

  // Wave 1 module wiring (ZERO fallback from authPrisma to userPrisma; B1-H03: never enqueue raw auth tokens)
  const emailAdapter = deps.emailAdapter ?? new UnconfiguredEmailDeliveryAdapter();
  const authChallengeDispatcher =
    deps.authChallengeDispatcher ??
    (deps.queueManager ? new BullMQAuthChallengeDispatcher(deps.queueManager) : undefined);
  const authRepo = deps.authPrisma ? new AuthRepository(deps.authPrisma) : undefined;
  const authService = new AuthService({
    repository: authRepo,
    authServiceClient: deps.authServiceClient,
    authChallengeDispatcher,
    jwtSecret: deps.config.JWT_SECRET,
    jwtIssuer: deps.config.JWT_ISSUER,
    jwtAudience: deps.config.JWT_AUDIENCE,
    emailAdapter,
  });
  const authController = new AuthController(authService, auditLogWriter);

  const tenantRepo = new TenantRepository();
  const tenantService = new TenantService(tenantRepo);
  const tenantController = new TenantController(tenantService, auditLogWriter, deps.adminPrisma, deps.superAdminPrisma);

  const storageAdapter =
    deps.storageAdapter ?? new StubPrivateStorageAdapter(deps.config.S3_BUCKET, deps.config.S3_REGION);
  const filesRepo = new FilesRepository();
  const filesService = new FilesService(filesRepo, storageAdapter, deps.adminPrisma ?? deps.superAdminPrisma);
  const filesController = new FilesController(filesService, auditLogWriter);

  // Wave 2 module wiring (7 core LMS modules)
  const usersController = new UsersController(new UsersService(new UsersRepository()), auditLogWriter);
  const teachersController = new TeachersController(
    new TeachersService(
      new TeachersRepository(deps.userPrisma, deps.authPrisma),
      deps.authServiceClient,
      authChallengeDispatcher
    ),
    auditLogWriter
  );
  const studentsController = new StudentsController(new StudentsService(new StudentsRepository()), deps.adminPrisma);
  const parentsController = new ParentsController(new ParentsService(new ParentsRepository(), deps.adminPrisma));
  const coursesController = new CoursesController(new CoursesService(new CoursesRepository(deps.userPrisma)));
  const classesController = new ClassesController(new ClassesService(new ClassesRepository()));
  const enrollmentsController = new EnrollmentsController(
    new EnrollmentsService(new EnrollmentsRepository()),
    auditLogWriter
  );
  const commerceController = new CommerceController(
    new CommerceService(new CommerceRepository(deps.userPrisma), auditLogWriter)
  );
  const assignmentsController = new AssignmentsController(new AssignmentsService(new AssignmentsRepository()));
  const quizGradingDispatcher: QuizGradingDispatcher =
    deps.quizGradingDispatcher ??
    (deps.queueManager
      ? new BullMQQuizGradingDispatcher(deps.queueManager)
      : deps.authPrisma
        ? new DirectQuizGradingDispatcher(new QuizGraderWorker(deps.authPrisma))
        : {
            async gradeAndPersistAttempt() {
              throw AppError.serviceUnavailable(
                "Quiz grading worker queue is not configured",
                "QUIZ_GRADING_UNAVAILABLE"
              );
            },
          });
  const quizAttemptSigningSecret =
    deps.config.QUIZ_ATTEMPT_SIGNING_SECRET ??
    crypto.createHmac("sha256", deps.config.JWT_SECRET).update("newtoz-quiz-attempt-signing-key-v1").digest("hex");
  const quizzesController = new QuizzesController(
    new QuizzesService(new QuizzesRepository(), quizGradingDispatcher, quizAttemptSigningSecret)
  );

  // Full parity modules (Admin, SuperAdmin, SaaS Subscriptions, Resources, Announcements, Chat, Notifications, Referrals, Sports)
  const adminController = new AdminController(
    new AdminService(new AdminRepository(), auditLogWriter),
    deps.adminPrisma,
    deps.superAdminPrisma
  );
  const resourcesController = new ResourcesController(
    new ResourcesService(new ResourcesRepository()),
    deps.adminPrisma ?? deps.superAdminPrisma
  );
  const communicationsController = new CommunicationsController(
    new CommunicationsService(new CommunicationsRepository()),
    deps.adminPrisma ?? deps.superAdminPrisma
  );
  app.locals.setRealtimeHub = (hub: RealtimeSocketHub) => {
    communicationsController.setRealtimeHub(hub);
  };
  const referralsController = new ReferralsController(
    new ReferralsService(new ReferralsRepository()),
    deps.adminPrisma ?? deps.superAdminPrisma
  );
  const sportsController = new SportsController(
    new SportsService(new SportsRepository()),
    deps.userPrisma,
    deps.adminPrisma ?? deps.superAdminPrisma
  );

  app.use(
    "/api/v1/auth",
    createAuthRouter(authController, authMiddleware, effectiveAuthRateLimiter, effectiveEmailAuthRateLimiter)
  );
  app.use("/api/v1/tenants", createTenantRouter(tenantController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/files", createFilesRouter(filesController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/users", createUsersRouter(usersController, authMiddleware, verifiedActorMiddleware));
  app.use(
    "/api/v1/teachers",
    createTeachersRouter(teachersController, authMiddleware, verifiedActorMiddleware, effectiveAuthRateLimiter)
  );
  app.use("/api/v1/students", createStudentsRouter(studentsController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/parents", createParentsRouter(parentsController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/courses", createCoursesRouter(coursesController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/lessons", createLessonsRouter(coursesController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/classes", createClassesRouter(classesController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/enrollments", createEnrollmentsRouter(enrollmentsController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/packages", createPackagesRouter(commerceController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/subscriptions", createSubscriptionsRouter(commerceController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/assignments", createAssignmentsRouter(assignmentsController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/quizzes", createQuizzesRouter(quizzesController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/admin", createAdminRouter(adminController, authMiddleware));
  app.use("/api/v1/super-admin", createSuperAdminRouter(adminController, authMiddleware));
  app.use(
    "/api/v1/saas-subscriptions",
    createSaasSubscriptionsRouter(adminController, authMiddleware, verifiedActorMiddleware)
  );
  app.use("/api/v1/resources", createResourcesRouter(resourcesController, authMiddleware, verifiedActorMiddleware));
  app.use(
    "/api/v1/announcements",
    createAnnouncementsRouter(communicationsController, authMiddleware, verifiedActorMiddleware)
  );
  app.use("/api/v1/chat", createChatRouter(communicationsController, authMiddleware, verifiedActorMiddleware));
  app.use(
    "/api/v1/notifications",
    createNotificationsRouter(communicationsController, authMiddleware, verifiedActorMiddleware)
  );
  app.use("/api/v1/referrals", createReferralsRouter(referralsController, authMiddleware, verifiedActorMiddleware));
  app.use("/api/v1/sports", createSportsRouter(sportsController, authMiddleware, verifiedActorMiddleware));

  // 404 fallback
  app.use((_req, _res, next) => {
    next(AppError.notFound("Route not found", "ROUTE_NOT_FOUND"));
  });

  // Centralized safe error handler
  app.use(errorHandlerMiddleware);

  return app;
}

if (require.main === module) {
  const config = loadApiConfig();
  // api-user runtime strictly uses newtoz_user_role ONLY — NEVER loads newtoz_worker_role credentials
  const userPrisma = createPrismaClient(config.DATABASE_URL);
  const adminPrisma = config.ADMIN_DATABASE_URL ? createPrismaClient(config.ADMIN_DATABASE_URL) : undefined;
  const superAdminPrisma = config.SUPERADMIN_DATABASE_URL
    ? createPrismaClient(config.SUPERADMIN_DATABASE_URL)
    : undefined;
  const allPrismaClients = [userPrisma, ...(adminPrisma ? [adminPrisma] : []), ...(superAdminPrisma ? [superAdminPrisma] : [])];
  const requireHttpsIpc = config.NODE_ENV === "production" && !config.ALLOW_INSECURE_INTERNAL_IPC;
  const brokerClient = new HttpNonceBrokerClient({
    baseUrl: config.NONCE_BROKER_URL,
    timeoutMs: config.NONCE_BROKER_TIMEOUT_MS,
    sharedAuthToken: config.NONCE_BROKER_SHARED_AUTH_TOKEN,
    caCertPath: config.NONCE_BROKER_CA_CERT_PATH,
    clientCertPath: config.NONCE_BROKER_CLIENT_CERT_PATH,
    clientKeyPath: config.NONCE_BROKER_CLIENT_KEY_PATH,
    requireHttps: requireHttpsIpc,
  });
  const authServiceClient =
    config.AUTH_SERVICE_URL && (config.AUTH_SERVICE_SHARED_AUTH_TOKEN || config.AUTH_SERVICE_CLIENT_CERT_PATH)
      ? new HttpAuthServiceClient({
          baseUrl: config.AUTH_SERVICE_URL,
          timeoutMs: config.AUTH_SERVICE_TIMEOUT_MS,
          sharedAuthToken: config.AUTH_SERVICE_SHARED_AUTH_TOKEN,
          caCertPath: config.AUTH_SERVICE_CA_CERT_PATH,
          clientCertPath: config.AUTH_SERVICE_CLIENT_CERT_PATH,
          clientKeyPath: config.AUTH_SERVICE_CLIENT_KEY_PATH,
          requireHttps: requireHttpsIpc,
        })
      : undefined;
  const infra = createInfrastructureRuntime(config);

  const app = createApp({
    config,
    userPrisma,
    adminPrisma,
    superAdminPrisma,
    authServiceClient,
    brokerClient,
    redisAdapter: infra.redisAdapter,
    queueManager: infra.queueManager,
    storageAdapter: infra.storageAdapter,
    emailAdapter: infra.emailAdapter,
  });
  const server = app.listen(config.PORT, () => {
    logger.info({ port: config.PORT, env: config.NODE_ENV }, "Newtoz LMS API listening");
  });
  applyHttpServerTimeouts(server);
  const allowedOrigins = new Set(
    parseCorsAllowedOrigins(config.CORS_ALLOWED_ORIGINS, {
      requireHttps: config.NODE_ENV === "production",
    })
  );
  const socketHub = new RealtimeSocketHub({
    httpServer: server,
    allowedOrigins,
    jwtSecret: config.JWT_SECRET,
    jwtIssuer: config.JWT_ISSUER,
    jwtAudience: config.JWT_AUDIENCE,
    userPrisma,
    brokerClient,
  });
  if (typeof app.locals.setRealtimeHub === "function") {
    app.locals.setRealtimeHub(socketHub);
  }

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info("Gracefully shutting down Newtoz LMS API...");
    try {
      await socketHub.close();
      await closeServerWithDeadline(server, 10_000);
      await shutdownInfrastructureRuntime(infra);
      await disconnectPrismaClients(allPrismaClients);
    } catch (err) {
      logger.error({ errMessage: err instanceof Error ? err.message : "Shutdown error" }, "API shutdown error");
    }
    process.exit(0);
  };
  installProcessFatalHandlers(logger, async () => {
    await closeServerWithDeadline(server, 5_000).catch(() => {});
    await shutdownInfrastructureRuntime(infra).catch(() => {});
    await disconnectPrismaClients(allPrismaClients).catch(() => {});
  });
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}
