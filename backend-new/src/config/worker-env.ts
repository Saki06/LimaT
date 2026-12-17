import { z } from "zod";
import { normalizeDatabaseUrlWithPoolDefaults } from "../database/pool-config";

const booleanEnv = z.preprocess((val) => {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0" || normalized === "") return false;
  }
  return val;
}, z.boolean());

const ALLOWED_WORKER_DB_ROLE = "newtoz_worker_role";

export function extractWorkerDbUsername(connectionUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(connectionUrl);
  } catch {
    throw new Error("SECURITY VIOLATION: WORKER_DATABASE_URL must be a valid PostgreSQL connection URL");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("SECURITY VIOLATION: WORKER_DATABASE_URL must use the postgresql:// or postgres:// protocol");
  }
  return decodeURIComponent(parsed.username || "");
}

const workerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  // Worker-only DB connection (newtoz_worker_role ONLY)
  WORKER_DATABASE_URL: z.string().min(1, "WORKER_DATABASE_URL is required for worker process"),

  // Redis / BullMQ configuration
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  REDIS_HOST: z.string().optional(),
  REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_DB: z.coerce.number().int().min(0).max(15).default(0),
  REDIS_TLS: booleanEnv.default(false),
  BULLMQ_PREFIX: z.string().min(1).default("newtoz-bull"),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),

  // Outbox AES-256-GCM encryption key (64 hex chars = 256-bit; mandatory in production or when challenge outbox enabled)
  OUTBOX_ENCRYPTION_KEY_HEX: z.string().regex(/^[0-9a-fA-F]{64}$/, "OUTBOX_ENCRYPTION_KEY_HEX must be 64 hex chars").optional(),
  OUTBOX_ENCRYPTION_KEY_VERSION: z.string().min(1).max(32).default("v1"),

  // SMTP / Mailpit configuration for email delivery queue
  SMTP_ENABLED: booleanEnv.default(true),
  SMTP_HOST: z.string().default("127.0.0.1"),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_SECURE: booleanEnv.default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default("no-reply@newtoz.local"),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),

  // WCR-C01: S3 / MinIO private object storage for orphan PENDING file cleanup
  S3_ENABLED: booleanEnv.default(false),
  S3_ENDPOINT: z.string().url().optional().or(z.literal("")),
  S3_BUCKET: z.string().default("newtoz-lms-private-local"),
  S3_REGION: z.string().default("ap-south-1"),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: booleanEnv.optional(),
  ORPHAN_FILE_CLEANUP_INTERVAL_MS: z.coerce.number().int().min(60_000).max(86_400_000).default(15 * 60 * 1000),

  // WCR-M06: Worker liveness/readiness loopback HTTP health endpoint (port 0 disables listener)
  WORKER_HEALTH_HOST: z.string().min(1).default("127.0.0.1"),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(0).max(65535).default(0),
});

export type WorkerEnvConfig = z.infer<typeof workerEnvSchema>;

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerEnvConfig {
  const parsed = workerEnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid Worker environment configuration: ${issues}`);
  }

  const data = parsed.data;

  // Security guardrails: worker must NEVER hold Nonce Broker HMAC secrets, JWT signing secrets, or other process DB URLs (WBR-L05)
  if (env.CONTEXT_HMAC_SECRET && env.CONTEXT_HMAC_SECRET.trim().length > 0) {
    throw new Error("SECURITY VIOLATION: CONTEXT_HMAC_SECRET must NOT be present in worker environment");
  }
  if (env.DATABASE_URL && env.DATABASE_URL.trim().length > 0) {
    throw new Error("SECURITY VIOLATION (WBR-L05): DATABASE_URL must NOT be present in worker environment");
  }
  if (env.AUTH_DATABASE_URL && env.AUTH_DATABASE_URL.trim().length > 0) {
    throw new Error("SECURITY VIOLATION (WBR-L05): AUTH_DATABASE_URL must NOT be present in worker environment");
  }
  if (env.BROKER_DATABASE_URL && env.BROKER_DATABASE_URL.trim().length > 0) {
    throw new Error("SECURITY VIOLATION (WBR-L05): BROKER_DATABASE_URL must NOT be present in worker environment");
  }
  if (env.JWT_SECRET && env.JWT_SECRET.trim().length > 0) {
    throw new Error("SECURITY VIOLATION (WBR-L05): JWT_SECRET must NOT be present in worker environment");
  }

  const dbUser = extractWorkerDbUsername(data.WORKER_DATABASE_URL);
  if (dbUser !== ALLOWED_WORKER_DB_ROLE) {
    throw new Error(
      `SECURITY VIOLATION: WORKER_DATABASE_URL must connect exclusively as '${ALLOWED_WORKER_DB_ROLE}' (got '${dbUser || "<empty>"}')`
    );
  }
  // C.4 & WCR-H01/WCR-M13: Validate & normalize worker Prisma pool parameters
  // Worker runs 5 DB-using queues; enforce at least max(5, WORKER_CONCURRENCY) connections
  data.WORKER_DATABASE_URL = normalizeDatabaseUrlWithPoolDefaults(data.WORKER_DATABASE_URL, {
    processName: "worker",
    allowedRole: ALLOWED_WORKER_DB_ROLE,
    minConnectionLimit: Math.max(5, data.WORKER_CONCURRENCY),
    maxConnectionLimit: 50,
    defaultConnectionLimit: Math.max(20, data.WORKER_CONCURRENCY),
  });

  if (data.S3_ENABLED) {
    if (!data.S3_BUCKET || !data.S3_ACCESS_KEY_ID || !data.S3_SECRET_ACCESS_KEY) {
      throw new Error(
        "Invalid Worker environment configuration: S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required when S3_ENABLED=true"
      );
    }
  }

  if (!data.REDIS_URL && !data.REDIS_HOST) {
    throw new Error("Invalid Worker environment configuration: REDIS_URL or REDIS_HOST is required");
  }
  if (data.NODE_ENV === "production") {
    if (!data.OUTBOX_ENCRYPTION_KEY_HEX) {
      throw new Error("SECURITY VIOLATION: OUTBOX_ENCRYPTION_KEY_HEX is required in production");
    }
    // C.7 & WCR-H02: Require Redis TLS in production; when REDIS_HOST is set, REDIS_URL is ignored so REDIS_TLS=true is required
    const workerRedisTlsOk = data.REDIS_HOST
      ? Boolean(data.REDIS_TLS)
      : Boolean(data.REDIS_TLS) || Boolean(data.REDIS_URL && data.REDIS_URL.startsWith("rediss://"));
    if (!workerRedisTlsOk) {
      throw new Error(
        "SECURITY VIOLATION (C.7): Production Worker Redis requires TLS (set REDIS_TLS=true when using REDIS_HOST, or use rediss:// in REDIS_URL)"
      );
    }
    // WBR-L05: Reject unsafe local dev defaults in production
    if (data.SMTP_ENABLED) {
      const hostLower = data.SMTP_HOST.trim().toLowerCase();
      if (hostLower === "127.0.0.1" || hostLower === "localhost" || hostLower === "::1") {
        throw new Error("SECURITY VIOLATION (WBR-L05): SMTP_HOST cannot use local loopback default in production");
      }
      if (data.SMTP_FROM.trim().toLowerCase().endsWith(".local")) {
        throw new Error("SECURITY VIOLATION (WBR-L05): SMTP_FROM cannot use '.local' dev default in production");
      }
    }
    if (!data.APP_BASE_URL.startsWith("https://")) {
      throw new Error("SECURITY VIOLATION (WBR-L05): APP_BASE_URL must use https:// in production");
    }
  }

  return data;
}
