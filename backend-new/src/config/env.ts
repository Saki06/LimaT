import { z } from "zod";
import { normalizeDatabaseUrlWithPoolDefaults } from "../database/pool-config";
import { parseCorsAllowedOrigins, parseTrustProxySetting } from "../middleware/cors";

const booleanEnv = z.preprocess((val) => {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0" || normalized === "") return false;
  }
  return val;
}, z.boolean());

const ALLOWED_API_DB_ROLE = "newtoz_user_role";
const ALLOWED_ADMIN_DB_ROLE = "newtoz_admin_role";
const ALLOWED_SUPERADMIN_DB_ROLE = "newtoz_superadmin_role";

export function extractApiDbUsername(connectionUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(connectionUrl);
  } catch {
    throw new Error("SECURITY VIOLATION: DATABASE_URL must be a valid PostgreSQL connection URL");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("SECURITY VIOLATION: DATABASE_URL must use the postgresql:// or postgres:// protocol");
  }
  return decodeURIComponent(parsed.username || "");
}

const apiEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  // api-user runtime DB connection (newtoz_user_role ONLY — NEVER migrator/superadmin/security_owner/worker/auth)
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  // Optional dedicated least-privilege admin & super-admin DB pools (exact role enforced via new URL())
  ADMIN_DATABASE_URL: z.string().min(1).optional(),
  SUPERADMIN_DATABASE_URL: z.string().min(1).optional(),

  // Dedicated Auth Service private-VPC IPC endpoint (mTLS or shared token; mandatory in production)
  AUTH_SERVICE_URL: z.string().url("AUTH_SERVICE_URL must be a valid URL").optional(),
  AUTH_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(500).max(15000).optional(),
  AUTH_SERVICE_SHARED_AUTH_TOKEN: z.string().min(32).optional(),
  AUTH_SERVICE_CA_CERT_PATH: z.string().min(1).optional(),
  AUTH_SERVICE_CLIENT_CERT_PATH: z.string().min(1).optional(),
  AUTH_SERVICE_CLIENT_KEY_PATH: z.string().min(1).optional(),

  // Dedicated Nonce Broker private-VPC IPC endpoint (mTLS or shared token; mandatory in production)
  NONCE_BROKER_URL: z.string().url("NONCE_BROKER_URL must be a valid URL"),
  NONCE_BROKER_TIMEOUT_MS: z.coerce.number().int().min(500).max(15000).default(3000),
  NONCE_BROKER_CA_CERT_PATH: z.string().min(1).optional(),
  NONCE_BROKER_CLIENT_CERT_PATH: z.string().min(1).optional(),
  NONCE_BROKER_CLIENT_KEY_PATH: z.string().min(1).optional(),
  NONCE_BROKER_SHARED_AUTH_TOKEN: z.string().min(16).optional(),

  // CORS allowlist & trusted reverse-proxy hops (B1-M07)
  CORS_ALLOWED_ORIGINS: z.string().optional(),
  TRUST_PROXY: z.string().optional(),
  // Explicit opt-in if internal IPC runs over loopback/service-mesh HTTP in production (B1-M13)
  ALLOW_INSECURE_INTERNAL_IPC: booleanEnv.optional(),

  // JWT verification & signing (access tokens)
  JWT_ISSUER: z.string().min(1).default("newtoz-lms"),
  JWT_AUDIENCE: z.string().min(1).default("newtoz-lms-clients"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),

  // Dedicated signing secret for quiz attempt session tokens (never reuse JWT_SECRET in production)
  QUIZ_ATTEMPT_SIGNING_SECRET: z
    .string()
    .min(32, "QUIZ_ATTEMPT_SIGNING_SECRET must be at least 32 characters")
    .optional(),

  // Redis (ioredis, BullMQ queues, distributed rate limiting)
  REDIS_ENABLED: booleanEnv.optional(),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  REDIS_HOST: z.string().optional(),
  REDIS_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_DB: z.coerce.number().int().min(0).max(15).optional(),
  REDIS_TLS: booleanEnv.optional(),
  BULLMQ_PREFIX: z.string().min(1).optional(),

  // S3 / MinIO private object storage
  S3_ENABLED: booleanEnv.optional(),
  S3_ENDPOINT: z.string().url().optional().or(z.literal("")),
  S3_BUCKET: z.string().default("newtoz-lms-private-local"),
  S3_REGION: z.string().default("ap-south-1"),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: booleanEnv.optional(),

  // SMTP / Mailpit email delivery
  SMTP_ENABLED: booleanEnv.optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_SECURE: booleanEnv.optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  APP_BASE_URL: z.string().url().optional(),
  // Optional provider-agnostic payment webhook HMAC secret (C.3; gateway reconciliation deferred)
  PAYMENT_WEBHOOK_SECRET: z.string().min(32).optional(),
});

export type ApiEnvConfig = z.infer<typeof apiEnvSchema>;

let cachedConfig: ApiEnvConfig | null = null;

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiEnvConfig {
  const parsed = apiEnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid API environment configuration: ${issues}`);
  }

  const data = parsed.data;

  // Security guardrails: api-user must NEVER hold Nonce Broker HMAC secrets or worker DB credentials
  if (env.CONTEXT_HMAC_SECRET && data.NODE_ENV === "production") {
    throw new Error("SECURITY VIOLATION: CONTEXT_HMAC_SECRET must NOT be present in api-user environment");
  }
  if (env.WORKER_DATABASE_URL) {
    throw new Error("SECURITY VIOLATION: WORKER_DATABASE_URL must NOT be present in api-user environment");
  }
  if (env.AUTH_DATABASE_URL && data.NODE_ENV !== "test") {
    throw new Error(
      "SECURITY VIOLATION: AUTH_DATABASE_URL must NOT be present in api-user environment; configure AUTH_SERVICE_URL instead"
    );
  }
  const dbUser = extractApiDbUsername(data.DATABASE_URL);
  if (dbUser !== ALLOWED_API_DB_ROLE) {
    throw new Error(
      `SECURITY VIOLATION: api-user DATABASE_URL must connect exclusively as '${ALLOWED_API_DB_ROLE}' (got '${dbUser || "<empty>"}')`
    );
  }
  if (data.ADMIN_DATABASE_URL) {
    const adminUser = extractApiDbUsername(data.ADMIN_DATABASE_URL);
    if (adminUser !== ALLOWED_ADMIN_DB_ROLE) {
      throw new Error(
        `SECURITY VIOLATION: ADMIN_DATABASE_URL must connect exclusively as '${ALLOWED_ADMIN_DB_ROLE}' (got '${adminUser || "<empty>"}')`
      );
    }
    data.ADMIN_DATABASE_URL = normalizeDatabaseUrlWithPoolDefaults(data.ADMIN_DATABASE_URL, {
      processName: "api-admin",
      allowedRole: ALLOWED_ADMIN_DB_ROLE,
      defaultConnectionLimit: 10,
      maxConnectionLimit: 25,
    });
  }
  if (data.SUPERADMIN_DATABASE_URL) {
    const superAdminUser = extractApiDbUsername(data.SUPERADMIN_DATABASE_URL);
    if (superAdminUser !== ALLOWED_SUPERADMIN_DB_ROLE) {
      throw new Error(
        `SECURITY VIOLATION: SUPERADMIN_DATABASE_URL must connect exclusively as '${ALLOWED_SUPERADMIN_DB_ROLE}' (got '${superAdminUser || "<empty>"}')`
      );
    }
    data.SUPERADMIN_DATABASE_URL = normalizeDatabaseUrlWithPoolDefaults(data.SUPERADMIN_DATABASE_URL, {
      processName: "api-superadmin",
      allowedRole: ALLOWED_SUPERADMIN_DB_ROLE,
      defaultConnectionLimit: 5,
      maxConnectionLimit: 15,
    });
  }
  if (data.NODE_ENV === "production" && !data.QUIZ_ATTEMPT_SIGNING_SECRET) {
    throw new Error("SECURITY VIOLATION: QUIZ_ATTEMPT_SIGNING_SECRET is required in production");
  }
  const authTlsCount = [
    data.AUTH_SERVICE_CA_CERT_PATH,
    data.AUTH_SERVICE_CLIENT_CERT_PATH,
    data.AUTH_SERVICE_CLIENT_KEY_PATH,
  ].filter(Boolean).length;
  if (authTlsCount > 0 && authTlsCount < 3) {
    throw new Error(
      "Invalid API environment configuration: AUTH_SERVICE_CA_CERT_PATH, AUTH_SERVICE_CLIENT_CERT_PATH, and AUTH_SERVICE_CLIENT_KEY_PATH must all be set together"
    );
  }
  const brokerTlsCount = [
    data.NONCE_BROKER_CA_CERT_PATH,
    data.NONCE_BROKER_CLIENT_CERT_PATH,
    data.NONCE_BROKER_CLIENT_KEY_PATH,
  ].filter(Boolean).length;
  if (brokerTlsCount > 0 && brokerTlsCount < 3) {
    throw new Error(
      "Invalid API environment configuration: NONCE_BROKER_CA_CERT_PATH, NONCE_BROKER_CLIENT_CERT_PATH, and NONCE_BROKER_CLIENT_KEY_PATH must all be set together"
    );
  }
  // Validate CORS allowlist, trust proxy, and normalize Prisma pool params at startup (B1-M07, WBR-L06, C.4, WCR-H01)
  parseCorsAllowedOrigins(data.CORS_ALLOWED_ORIGINS, { requireHttps: data.NODE_ENV === "production" });
  parseTrustProxySetting(data.TRUST_PROXY);
  data.DATABASE_URL = normalizeDatabaseUrlWithPoolDefaults(data.DATABASE_URL, {
    processName: "api-user",
    allowedRole: ALLOWED_API_DB_ROLE,
    defaultConnectionLimit: 20,
    maxConnectionLimit: 50,
  });

  if (data.NODE_ENV === "production") {
    if (!data.AUTH_SERVICE_URL) {
      throw new Error("SECURITY VIOLATION: AUTH_SERVICE_URL is required in production");
    }
    if (authTlsCount !== 3 && !data.AUTH_SERVICE_SHARED_AUTH_TOKEN) {
      throw new Error(
        "SECURITY VIOLATION: AUTH_SERVICE_SHARED_AUTH_TOKEN or mTLS client certs are required in production"
      );
    }
    if (brokerTlsCount !== 3 && !data.NONCE_BROKER_SHARED_AUTH_TOKEN) {
      throw new Error(
        "SECURITY VIOLATION: NONCE_BROKER_SHARED_AUTH_TOKEN or mTLS client certs are required in production"
      );
    }
    // B1-I01: Require >= 32 chars for production Nonce Broker shared token
    if (data.NONCE_BROKER_SHARED_AUTH_TOKEN && data.NONCE_BROKER_SHARED_AUTH_TOKEN.length < 32) {
      throw new Error(
        "SECURITY VIOLATION (B1-I01): NONCE_BROKER_SHARED_AUTH_TOKEN must be at least 32 characters in production"
      );
    }
    // B1-M13: Enforce HTTPS for production internal IPC unless explicit service-mesh exception is enabled
    if (!data.ALLOW_INSECURE_INTERNAL_IPC) {
      if (!data.AUTH_SERVICE_URL.startsWith("https://")) {
        throw new Error(
          "SECURITY VIOLATION (B1-M13): AUTH_SERVICE_URL must use https:// in production (or explicitly set ALLOW_INSECURE_INTERNAL_IPC=true for trusted service-mesh/loopback)"
        );
      }
      if (!data.NONCE_BROKER_URL.startsWith("https://")) {
        throw new Error(
          "SECURITY VIOLATION (B1-M13): NONCE_BROKER_URL must use https:// in production (or explicitly set ALLOW_INSECURE_INTERNAL_IPC=true for trusted service-mesh/loopback)"
        );
      }
    }
    // WBR-H02 & C.7: Require Redis + TLS in production
    if (!data.REDIS_ENABLED) {
      throw new Error(
        "SECURITY VIOLATION (WBR-H02): REDIS_ENABLED=true is required in production for distributed rate limiting, auth challenges, and AuditLog delivery"
      );
    }
    // WCR-H02: When REDIS_HOST is set, runtime ignores REDIS_URL — require REDIS_TLS=true explicitly
    const apiRedisTlsOk = data.REDIS_HOST
      ? Boolean(data.REDIS_TLS)
      : Boolean(data.REDIS_TLS) || Boolean(data.REDIS_URL && data.REDIS_URL.startsWith("rediss://"));
    if (!apiRedisTlsOk) {
      throw new Error(
        "SECURITY VIOLATION (C.7): Production Redis requires TLS (set REDIS_TLS=true when using REDIS_HOST, or use rediss:// in REDIS_URL)"
      );
    }
  }
  if (data.QUIZ_ATTEMPT_SIGNING_SECRET && data.QUIZ_ATTEMPT_SIGNING_SECRET === data.JWT_SECRET) {
    throw new Error("SECURITY VIOLATION: QUIZ_ATTEMPT_SIGNING_SECRET must differ from JWT_SECRET");
  }

  // Startup validation for enabled external infrastructure adapters
  if (data.REDIS_ENABLED && !data.REDIS_URL && !data.REDIS_HOST) {
    throw new Error("Invalid API environment configuration: REDIS_URL or REDIS_HOST is required when REDIS_ENABLED=true");
  }
  if (data.S3_ENABLED) {
    if (!data.S3_BUCKET || !data.S3_ACCESS_KEY_ID || !data.S3_SECRET_ACCESS_KEY) {
      throw new Error(
        "Invalid API environment configuration: S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required when S3_ENABLED=true"
      );
    }
  }
  if (data.SMTP_ENABLED) {
    if (!data.SMTP_HOST || !data.SMTP_PORT || !data.SMTP_FROM) {
      throw new Error(
        "Invalid API environment configuration: SMTP_HOST, SMTP_PORT, and SMTP_FROM are required when SMTP_ENABLED=true"
      );
    }
    // WCR-I03: Reject local loopback SMTP host / .local sender in production
    if (data.NODE_ENV === "production") {
      const hostLower = data.SMTP_HOST.trim().toLowerCase();
      if (hostLower === "127.0.0.1" || hostLower === "localhost" || hostLower === "::1") {
        throw new Error("SECURITY VIOLATION (WCR-I03): SMTP_HOST cannot use local loopback default in production");
      }
      if (data.SMTP_FROM.trim().toLowerCase().endsWith(".local")) {
        throw new Error("SECURITY VIOLATION (WCR-I03): SMTP_FROM cannot use '.local' dev default in production");
      }
    }
  }

  cachedConfig = data;
  return cachedConfig;
}

export function getApiConfig(): ApiEnvConfig {
  if (!cachedConfig) {
    return loadApiConfig();
  }
  return cachedConfig;
}
