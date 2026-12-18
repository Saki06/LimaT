export type ProcessDbRole =
  | "newtoz_user_role"
  | "newtoz_admin_role"
  | "newtoz_superadmin_role"
  | "newtoz_worker_role"
  | "newtoz_auth_role"
  | "newtoz_broker_role";

export interface DatabasePoolRolePolicy {
  processName: "api-user" | "api-admin" | "api-superadmin" | "worker" | "auth-service" | "nonce-broker";
  allowedRole: ProcessDbRole;
  /** Minimum allowed connection_limit (e.g. >= WORKER_CONCURRENCY for worker). */
  minConnectionLimit?: number;
  /** Maximum allowed connection_limit per process replica (prevents RDS exhaustion). */
  maxConnectionLimit?: number;
  /** Default connection_limit applied when omitted in URL. */
  defaultConnectionLimit: number;
  /** Default pool_timeout in seconds when omitted in URL. */
  defaultPoolTimeoutSeconds?: number;
  /** Default connect_timeout in seconds when omitted in URL. */
  defaultConnectTimeoutSeconds?: number;
  /** When true, missing connection_limit/pool_timeout/connect_timeout fails closed. */
  requireExplicitParams?: boolean;
  /** When true (non-production tests only), skips strict username allowlist check. */
  skipRoleCheck?: boolean;
}

export interface ValidatedDatabasePoolConfig {
  username: string;
  connectionLimit: number;
  poolTimeoutSeconds: number;
  connectTimeoutSeconds: number;
  pgbouncer: boolean;
  explicitlyConfigured: boolean;
}

const MIN_POOL_TIMEOUT_S = 1;
const MAX_POOL_TIMEOUT_S = 60;
const MIN_CONNECT_TIMEOUT_S = 1;
const MAX_CONNECT_TIMEOUT_S = 30;

function parseStrictIntParam(raw: string, paramName: string, min: number, max: number, processName: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new Error(
      `Invalid ${processName} database pool configuration (C.4): '${paramName}' must be an integer between ${min} and ${max} (got '${raw}')`
    );
  }
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    throw new Error(
      `Invalid ${processName} database pool configuration (C.4): '${paramName}' must be between ${min} and ${max} (got ${raw})`
    );
  }
  return num;
}

/**
 * Wave C.4 — Validates PostgreSQL Prisma connection URL, role allowlist, and pool/timeout parameters.
 *
 * Connection budget baseline (design calculation, NOT load-test verified):
 * - api-user:     default 20 (max 50)
 * - worker:       default 20 (min >= WORKER_CONCURRENCY, max 50)
 * - auth-service: default 15 (max 40)
 * - nonce-broker: default 15 (max 40)
 */
export function validateDatabasePoolParams(
  connectionUrl: string,
  policy: DatabasePoolRolePolicy
): ValidatedDatabasePoolConfig {
  let parsed: URL;
  try {
    parsed = new URL(connectionUrl);
  } catch {
    throw new Error(
      `SECURITY VIOLATION (C.4): ${policy.processName} database URL is malformed and cannot be parsed`
    );
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `SECURITY VIOLATION (C.4): ${policy.processName} database URL must use postgres:// or postgresql:// (got '${parsed.protocol}')`
    );
  }

  const username = decodeURIComponent(parsed.username || "");
  if (!policy.skipRoleCheck && username !== policy.allowedRole) {
    throw new Error(
      `SECURITY VIOLATION (C.4): ${policy.processName} database URL must connect exclusively as '${policy.allowedRole}' (got '${username || "<empty>"}')`
    );
  }

  const minConn = policy.minConnectionLimit ?? 1;
  const maxConn = policy.maxConnectionLimit ?? 50;
  const defaultPoolTimeout = policy.defaultPoolTimeoutSeconds ?? 10;
  const defaultConnectTimeout = policy.defaultConnectTimeoutSeconds ?? 5;

  const SINGLE_VALUE_PARAMS = ["connection_limit", "pool_timeout", "connect_timeout", "pgbouncer"] as const;
  for (const paramName of SINGLE_VALUE_PARAMS) {
    if (parsed.searchParams.getAll(paramName).length > 1) {
      throw new Error(
        `Invalid ${policy.processName} database pool configuration (C.4): duplicate '${paramName}' query parameter is forbidden`
      );
    }
  }

  const rawConnLimit = parsed.searchParams.get("connection_limit");
  const rawPoolTimeout = parsed.searchParams.get("pool_timeout");
  const rawConnectTimeout = parsed.searchParams.get("connect_timeout");
  const rawPgbouncer = parsed.searchParams.get("pgbouncer");

  if (policy.requireExplicitParams && (!rawConnLimit || !rawPoolTimeout || !rawConnectTimeout)) {
    throw new Error(
      `Invalid ${policy.processName} database pool configuration (C.4): connection_limit, pool_timeout, and connect_timeout are required`
    );
  }

  const connectionLimit =
    rawConnLimit !== null
      ? parseStrictIntParam(rawConnLimit, "connection_limit", minConn, maxConn, policy.processName)
      : Math.max(minConn, Math.min(maxConn, policy.defaultConnectionLimit));

  const poolTimeoutSeconds =
    rawPoolTimeout !== null
      ? parseStrictIntParam(rawPoolTimeout, "pool_timeout", MIN_POOL_TIMEOUT_S, MAX_POOL_TIMEOUT_S, policy.processName)
      : defaultPoolTimeout;

  const connectTimeoutSeconds =
    rawConnectTimeout !== null
      ? parseStrictIntParam(
          rawConnectTimeout,
          "connect_timeout",
          MIN_CONNECT_TIMEOUT_S,
          MAX_CONNECT_TIMEOUT_S,
          policy.processName
        )
      : defaultConnectTimeout;

  let pgbouncer = false;
  if (rawPgbouncer !== null) {
    if (rawPgbouncer !== "true" && rawPgbouncer !== "false") {
      throw new Error(
        `Invalid ${policy.processName} database pool configuration (C.4): 'pgbouncer' must be 'true' or 'false' (got '${rawPgbouncer}')`
      );
    }
    pgbouncer = rawPgbouncer === "true";
  }

  return {
    username,
    connectionLimit,
    poolTimeoutSeconds,
    connectTimeoutSeconds,
    pgbouncer,
    explicitlyConfigured: rawConnLimit !== null && rawPoolTimeout !== null && rawConnectTimeout !== null,
  };
}

/**
 * Returns a connection URL with validated bounded Prisma pool/timeout parameters populated
 * whenever omitted, preventing unbounded Prisma pool defaults at runtime.
 */
export function normalizeDatabaseUrlWithPoolDefaults(
  connectionUrl: string,
  policy: DatabasePoolRolePolicy
): string {
  const validated = validateDatabasePoolParams(connectionUrl, policy);
  const parsed = new URL(connectionUrl);
  if (!parsed.searchParams.has("connection_limit")) {
    parsed.searchParams.set("connection_limit", String(validated.connectionLimit));
  }
  if (!parsed.searchParams.has("pool_timeout")) {
    parsed.searchParams.set("pool_timeout", String(validated.poolTimeoutSeconds));
  }
  if (!parsed.searchParams.has("connect_timeout")) {
    parsed.searchParams.set("connect_timeout", String(validated.connectTimeoutSeconds));
  }
  return parsed.toString();
}
