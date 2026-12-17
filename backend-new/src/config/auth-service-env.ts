import { z } from "zod";
import { normalizeDatabaseUrlWithPoolDefaults } from "../database/pool-config";

const FORBIDDEN_AUTH_SERVICE_DB_ROLES = [
  "postgres",
  "newtoz_worker_role",
  "newtoz_user_role",
  "newtoz_admin_role",
  "newtoz_superadmin_role",
  "newtoz_migrator",
  "newtoz_security_owner",
  "newtoz_broker_role",
  "newtoz_key_rotator",
  "newtoz_auth_reg_owner",
  "newtoz_auth_login_owner",
  "newtoz_auth_session_owner",
  "newtoz_auth_token_owner",
] as const;

const authServiceEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  AUTH_SERVICE_PORT: z.coerce.number().int().min(1).max(65535).default(4002),
  AUTH_SERVICE_HOST: z.string().min(1).default("127.0.0.1"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  // Dedicated auth-service database connection — MUST connect exclusively as newtoz_auth_role
  AUTH_DATABASE_URL: z.string().url("AUTH_DATABASE_URL must be a valid PostgreSQL connection URL"),

  // JWT signing configuration (HS256)
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_ISSUER: z.string().min(1).default("newtoz-lms"),
  JWT_AUDIENCE: z.string().min(1).default("newtoz-lms-clients"),

  // Private IPC authentication (mTLS or constant-time shared token; mandatory in production)
  AUTH_SERVICE_SHARED_AUTH_TOKEN: z.string().min(32).optional(),
  AUTH_SERVICE_TLS_CERT_PATH: z.string().min(1).optional(),
  AUTH_SERVICE_TLS_KEY_PATH: z.string().min(1).optional(),
  AUTH_SERVICE_TLS_CA_PATH: z.string().min(1).optional(),
  ALLOW_INSECURE_INTERNAL_IPC: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export type AuthServiceEnvConfig = z.infer<typeof authServiceEnvSchema>;

export function extractPostgresUsername(connectionUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(connectionUrl);
  } catch {
    throw new Error("SECURITY VIOLATION (WBR-L05): AUTH_DATABASE_URL is not a valid PostgreSQL connection URL.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `SECURITY VIOLATION (WBR-L05): AUTH_DATABASE_URL must use postgres:// or postgresql:// protocol (got '${parsed.protocol}').`
    );
  }
  return decodeURIComponent(parsed.username || "");
}

export function loadAuthServiceConfig(env: NodeJS.ProcessEnv = process.env): AuthServiceEnvConfig {
  // Defense-in-depth: auth-service must never hold credentials for other isolated processes
  if (env.WORKER_DATABASE_URL && env.WORKER_DATABASE_URL.trim().length > 0) {
    throw new Error("SECURITY VIOLATION: WORKER_DATABASE_URL must NOT be present in auth-service environment.");
  }
  if (env.DATABASE_URL && env.DATABASE_URL.trim().length > 0) {
    throw new Error("SECURITY VIOLATION: DATABASE_URL (api-user) must NOT be present in auth-service environment.");
  }
  if (env.BROKER_DATABASE_URL && env.BROKER_DATABASE_URL.trim().length > 0) {
    throw new Error("SECURITY VIOLATION: BROKER_DATABASE_URL must NOT be present in auth-service environment.");
  }
  if (env.CONTEXT_HMAC_SECRET && env.CONTEXT_HMAC_SECRET.trim().length > 0) {
    throw new Error("SECURITY VIOLATION: CONTEXT_HMAC_SECRET must NOT be present in auth-service environment.");
  }

  const parsed = authServiceEnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid auth-service configuration: ${details}`);
  }

  const cfg = parsed.data;
  const dbUser = extractPostgresUsername(cfg.AUTH_DATABASE_URL);
  if (
    FORBIDDEN_AUTH_SERVICE_DB_ROLES.includes(dbUser as (typeof FORBIDDEN_AUTH_SERVICE_DB_ROLES)[number]) ||
    dbUser !== "newtoz_auth_role"
  ) {
    throw new Error(
      `SECURITY VIOLATION: AUTH_DATABASE_URL must connect exclusively as 'newtoz_auth_role' (got '${dbUser || "<empty>"}').`
    );
  }
  // C.4 & WCR-H01: Validate & normalize auth-service Prisma pool parameters
  cfg.AUTH_DATABASE_URL = normalizeDatabaseUrlWithPoolDefaults(cfg.AUTH_DATABASE_URL, {
    processName: "auth-service",
    allowedRole: "newtoz_auth_role",
    defaultConnectionLimit: 15,
    maxConnectionLimit: 40,
  });

  const tlsFields = [cfg.AUTH_SERVICE_TLS_CERT_PATH, cfg.AUTH_SERVICE_TLS_KEY_PATH, cfg.AUTH_SERVICE_TLS_CA_PATH];
  const tlsSetCount = tlsFields.filter(Boolean).length;
  if (tlsSetCount > 0 && tlsSetCount < 3) {
    throw new Error(
      "Invalid auth-service TLS configuration: AUTH_SERVICE_TLS_CERT_PATH, AUTH_SERVICE_TLS_KEY_PATH, and AUTH_SERVICE_TLS_CA_PATH must all be set together."
    );
  }

  const hasMtls = tlsSetCount === 3;
  const hasSharedToken = Boolean(cfg.AUTH_SERVICE_SHARED_AUTH_TOKEN);
  if (cfg.NODE_ENV === "production") {
    if (!hasMtls && !hasSharedToken) {
      throw new Error(
        "SECURITY VIOLATION: auth-service requires mTLS or AUTH_SERVICE_SHARED_AUTH_TOKEN in production."
      );
    }
    // WBR-M07: Require TLS certs in production unless explicit service-mesh/loopback opt-out is enabled with shared token
    if (!hasMtls && !cfg.ALLOW_INSECURE_INTERNAL_IPC) {
      throw new Error(
        "SECURITY VIOLATION (WBR-M07): auth-service requires TLS certificates (AUTH_SERVICE_TLS_CERT_PATH/KEY_PATH/CA_PATH) in production, or explicitly set ALLOW_INSECURE_INTERNAL_IPC=true with AUTH_SERVICE_SHARED_AUTH_TOKEN for trusted service-mesh/loopback."
      );
    }
  }

  return cfg;
}
