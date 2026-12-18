import { z } from "zod";
import { normalizeDatabaseUrlWithPoolDefaults } from "../../database/pool-config";

const FORBIDDEN_BROKER_DB_ROLES = [
  "postgres",
  "newtoz_worker_role",
  "newtoz_user_role",
  "newtoz_admin_role",
  "newtoz_superadmin_role",
  "newtoz_migrator",
  "newtoz_security_owner",
  "newtoz_key_rotator",
  "newtoz_auth_role",
  "newtoz_auth_reg_owner",
  "newtoz_auth_login_owner",
  "newtoz_auth_session_owner",
  "newtoz_auth_token_owner",
] as const;

const brokerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NONCE_BROKER_PORT: z.coerce.number().int().min(1).max(65535).default(8443),
  NONCE_BROKER_HOST: z.string().min(1).optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  // Dedicated newtoz_broker_role autocommit connection ONLY
  BROKER_DATABASE_URL: z.string().url("BROKER_DATABASE_URL must be a valid PostgreSQL connection URL"),

  // Signing key held ONLY by Nonce Broker (never present in api-user or worker)
  CONTEXT_HMAC_KEY_ID: z.string().regex(/^[a-zA-Z0-9_-]{8,64}$/, "Invalid CONTEXT_HMAC_KEY_ID"),
  CONTEXT_HMAC_SECRET: z.string().min(32, "CONTEXT_HMAC_SECRET must be at least 32 characters"),

  // Independent JWT verification parameters
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_ISSUER: z.string().min(1).default("newtoz-lms"),
  JWT_AUDIENCE: z.string().min(1).default("newtoz-lms-clients"),

  // Private IPC authentication (mTLS certs or shared auth token — mandatory in production)
  BROKER_TLS_CA_PATH: z.string().min(1).optional(),
  BROKER_TLS_CERT_PATH: z.string().min(1).optional(),
  BROKER_TLS_KEY_PATH: z.string().min(1).optional(),
  NONCE_BROKER_SHARED_AUTH_TOKEN: z.string().min(16).optional(),
  ALLOW_INSECURE_INTERNAL_IPC: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  // WBR-L07: Configurable internal IPC rate limit (health routes are exempt)
  NONCE_BROKER_RATE_LIMIT_MAX: z.coerce.number().int().min(100).max(100000).optional(),
});

export type BrokerEnvConfig = z.infer<typeof brokerEnvSchema>;

export function extractBrokerDbUsername(connectionUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(connectionUrl);
  } catch {
    throw new Error("SECURITY VIOLATION (WBR-L05): BROKER_DATABASE_URL is not a valid PostgreSQL connection URL.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `SECURITY VIOLATION (WBR-L05): BROKER_DATABASE_URL must use postgres:// or postgresql:// protocol (got '${parsed.protocol}').`
    );
  }
  return decodeURIComponent(parsed.username || "");
}

export function validateBrokerConfigSecurity(cfg: BrokerEnvConfig): void {
  const dbUser = extractBrokerDbUsername(cfg.BROKER_DATABASE_URL);
  if (
    FORBIDDEN_BROKER_DB_ROLES.includes(dbUser as (typeof FORBIDDEN_BROKER_DB_ROLES)[number]) ||
    dbUser !== "newtoz_broker_role"
  ) {
    throw new Error(
      `SECURITY VIOLATION: BROKER_DATABASE_URL must connect exclusively as 'newtoz_broker_role' (got '${dbUser || "<empty>"}').`
    );
  }
  // C.4 & WCR-H01: Validate & normalize nonce-broker Prisma pool parameters
  cfg.BROKER_DATABASE_URL = normalizeDatabaseUrlWithPoolDefaults(cfg.BROKER_DATABASE_URL, {
    processName: "nonce-broker",
    allowedRole: "newtoz_broker_role",
    defaultConnectionLimit: 15,
    maxConnectionLimit: 40,
  });

  // WBR-L05: CONTEXT_HMAC_SECRET must never equal JWT_SECRET
  if (cfg.CONTEXT_HMAC_SECRET === cfg.JWT_SECRET) {
    throw new Error("SECURITY VIOLATION (WBR-L05): CONTEXT_HMAC_SECRET must differ from JWT_SECRET.");
  }

  const tlsCount = [cfg.BROKER_TLS_CA_PATH, cfg.BROKER_TLS_CERT_PATH, cfg.BROKER_TLS_KEY_PATH].filter(Boolean).length;
  if (tlsCount > 0 && tlsCount < 3) {
    throw new Error(
      "Invalid Nonce Broker TLS configuration: BROKER_TLS_CA_PATH, BROKER_TLS_CERT_PATH, and BROKER_TLS_KEY_PATH must all be set together."
    );
  }

  const hasMtls = tlsCount === 3;
  const hasSharedToken = Boolean(cfg.NONCE_BROKER_SHARED_AUTH_TOKEN);
  if (cfg.NODE_ENV === "production") {
    if (!hasMtls && !hasSharedToken) {
      throw new Error(
        "SECURITY VIOLATION: Nonce Broker requires mTLS or NONCE_BROKER_SHARED_AUTH_TOKEN in production."
      );
    }
    if (cfg.NONCE_BROKER_SHARED_AUTH_TOKEN && cfg.NONCE_BROKER_SHARED_AUTH_TOKEN.length < 32) {
      throw new Error(
        "SECURITY VIOLATION (B1-I01): NONCE_BROKER_SHARED_AUTH_TOKEN must be at least 32 characters in production."
      );
    }
    // WBR-M07: Require TLS certs in production unless explicit service-mesh/loopback opt-out is enabled with shared token
    if (!hasMtls && !cfg.ALLOW_INSECURE_INTERNAL_IPC) {
      throw new Error(
        "SECURITY VIOLATION (WBR-M07): Nonce Broker requires TLS certificates (BROKER_TLS_CA_PATH/CERT_PATH/KEY_PATH) in production, or explicitly set ALLOW_INSECURE_INTERNAL_IPC=true with NONCE_BROKER_SHARED_AUTH_TOKEN for trusted service-mesh/loopback."
      );
    }
  }
}

export function loadBrokerConfig(env: NodeJS.ProcessEnv = process.env): BrokerEnvConfig {
  if (env.DATABASE_URL && env.DATABASE_URL.trim().length > 0) {
    throw new Error("SECURITY VIOLATION (WBR-L05): DATABASE_URL (api-user) must NOT be present in Nonce Broker environment.");
  }
  if (env.WORKER_DATABASE_URL && env.WORKER_DATABASE_URL.trim().length > 0) {
    throw new Error("SECURITY VIOLATION: WORKER_DATABASE_URL must NOT be present in Nonce Broker environment.");
  }
  if (env.AUTH_DATABASE_URL && env.AUTH_DATABASE_URL.trim().length > 0) {
    throw new Error("SECURITY VIOLATION: AUTH_DATABASE_URL must NOT be present in Nonce Broker environment.");
  }

  const parsed = brokerEnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid Nonce Broker configuration: ${issues}`);
  }

  validateBrokerConfigSecurity(parsed.data);
  return parsed.data;
}
