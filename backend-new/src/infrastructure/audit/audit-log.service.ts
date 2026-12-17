import crypto from "node:crypto";
import { AuditAction, PrismaClient, Role } from "../../../generated/prisma-client";
import { logger } from "../../utils/logger";
import { QueueManager, sanitizeDlqErrorReason } from "../queues/queue.manager";
import { buildHashedIdempotentJobId, QUEUE_NAMES } from "../queues/queue.types";

const MAX_AUDIT_DEPTH = 6;

const REDACTED_KEYS = new Set([
  "password",
  "passwordhash",
  "password_hash",
  "token",
  "accesstoken",
  "refreshtoken",
  "attempttoken",
  "challengetoken",
  "tokenhash",
  "token_hash",
  "secret",
  "authorization",
  "cookie",
  "set-cookie",
  "otp",
  "ciphertext",
  "encrypted_token_ciphertext",
  "hmac",
  "x-auth-service-token",
  "x-broker-auth",
  "x-api-key",
]);

/**
 * WBR-M06: Pattern-based secret key detection beyond exact key names.
 * Matches password, passphrase, secret, token, cookie, authorization, hmac, api_key,
 * private_key, ciphertext, credential, database_url, redis_url, smtp_pass, jwt, and standalone otp/pass.
 * Carefully avoids over-redacting harmless fields like `passed`, `totalQuestions`, `receiptNo`, `status`.
 */
const SENSITIVE_KEY_PATTERN =
  /(password|passphrase|secret|token|cookie|authorization|hmac|api[_-]?key|private[_-]?key|ciphertext|credential|database[_-]?url|redis[_-]?url|smtp[_-]?pass|jwt|(?:^|[^a-z])otp(?:$|[^a-z])|(?<=[a-z])Otp(?:$|[^a-z])|(?:^|[^a-z])pass(?:$|[^a-z])|(?<=[a-z])Pass(?:$|[^a-z]))/i;

export function isSensitiveAuditKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (REDACTED_KEYS.has(lower)) {
    return true;
  }
  return SENSITIVE_KEY_PATTERN.test(key);
}

/**
 * WBR-H01 & WBR-M06: Fail-closed recursive secret redaction with circular-reference protection.
 * - Never returns raw nested objects/arrays past MAX_AUDIT_DEPTH (returns "[MAX_DEPTH_TRUNCATED]").
 * - Tracks ancestor references via WeakSet to break cycles safely (returns "[CIRCULAR]").
 */
export function sanitizeAuditValue(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet<object>()
): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (depth >= MAX_AUDIT_DEPTH) {
    return "[MAX_DEPTH_TRUNCATED]";
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[CIRCULAR]";
    }
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        return value.slice(0, 50).map((item) => sanitizeAuditValue(item, depth + 1, seen));
      }
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (isSensitiveAuditKey(k)) {
          out[k] = "[REDACTED]";
        } else {
          out[k] = sanitizeAuditValue(v, depth + 1, seen);
        }
      }
      return out;
    } finally {
      seen.delete(value);
    }
  }
  return String(value);
}

/**
 * Wave C.5 (Gate A.5 Option 1): Canonical sub-actions stored in `metadataJson.subAction`
 * under existing `AuditAction.CONFIG_UPDATE` (zero enum / schema migration required).
 */
export const AUDIT_SUB_ACTIONS = {
  AUTH_REGISTER_COMPLETED: "AUTH_REGISTER_COMPLETED",
  AUTH_LOGIN_SUCCEEDED: "AUTH_LOGIN_SUCCEEDED",
  AUTH_LOGIN_FAILED: "AUTH_LOGIN_FAILED",
  AUTH_REFRESH_REPLAY_DETECTED: "AUTH_REFRESH_REPLAY_DETECTED",
  AUTH_LOGOUT: "AUTH_LOGOUT",
  AUTH_EMAIL_VERIFIED: "AUTH_EMAIL_VERIFIED",
  AUTH_PASSWORD_RESET: "AUTH_PASSWORD_RESET",
  TENANT_SETTINGS_UPDATED: "TENANT_SETTINGS_UPDATED",
  TEACHER_ONBOARDED: "TEACHER_ONBOARDED",
  TEACHER_PROFILE_UPDATED: "TEACHER_PROFILE_UPDATED",
  ENROLLMENT_CREATED: "ENROLLMENT_CREATED",
  ENROLLMENT_UPDATED: "ENROLLMENT_UPDATED",
  USER_PROFILE_UPDATED: "USER_PROFILE_UPDATED",
  FILE_UPLOAD_CONFIRMED: "FILE_UPLOAD_CONFIRMED",
  FILE_DOWNLOAD_ACCESSED: "FILE_DOWNLOAD_ACCESSED",
  WEBHOOK_EVENT_VERIFIED: "WEBHOOK_EVENT_VERIFIED",
  WEBHOOK_SIGNATURE_REJECTED: "WEBHOOK_SIGNATURE_REJECTED",
} as const;

export type AuditSubAction = (typeof AUDIT_SUB_ACTIONS)[keyof typeof AUDIT_SUB_ACTIONS];

export interface AuditLogEntry {
  idempotencyKey?: string;
  occurredAt?: string | Date;
  tenantId?: string | null;
  actorUserId?: string | null;
  actorRole?: Role | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  reason?: string | null;
  beforeJson?: Record<string, unknown> | null;
  afterJson?: Record<string, unknown> | null;
  metadataJson?: Record<string, unknown> | null;
  requestId?: string | null;
  ipAddress?: string | null;
}

export interface AuditLogWriter {
  record(entry: AuditLogEntry): Promise<void>;
}

/**
 * Direct PostgreSQL AuditLog writer — MUST ONLY be called with `newtoz_worker_role`
 * (or admin/superadmin roles permitted by `rls_audit_log_insert`).
 */
export class DirectWorkerAuditLogWriter implements AuditLogWriter {
  constructor(private readonly workerPrisma: PrismaClient) {}

  async record(entry: AuditLogEntry): Promise<void> {
    const id = entry.idempotencyKey
      ? deterministicUuid(`audit:${entry.idempotencyKey}`)
      : crypto.randomUUID();
    // WBR-M05: Use stable event timestamp so composite PK (id, created_at) is truly idempotent on retries
    const occurredAt = entry.occurredAt ? new Date(entry.occurredAt) : new Date();
    const validOccurredAt = Number.isNaN(occurredAt.getTime()) ? new Date() : occurredAt;

    const beforeStr = entry.beforeJson != null ? JSON.stringify(sanitizeAuditValue(entry.beforeJson)) : null;
    const afterStr = entry.afterJson != null ? JSON.stringify(sanitizeAuditValue(entry.afterJson)) : null;
    const metaStr = entry.metadataJson != null ? JSON.stringify(sanitizeAuditValue(entry.metadataJson)) : null;

    const reasonStr = entry.reason != null ? String(entry.reason).slice(0, 500) : null;

    // Use parameterized INSERT without RETURNING because newtoz_worker_role intentionally
    // has append-only INSERT privilege (ZERO SELECT) on public."AuditLog".
    try {
      await this.workerPrisma.$executeRaw`
        INSERT INTO public."AuditLog"
          (id, tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, reason, before_json, after_json, metadata_json, request_id, ip_address, created_at)
        VALUES (
          ${id}::uuid,
          ${entry.tenantId ?? null}::uuid,
          ${entry.actorUserId ?? null}::uuid,
          ${entry.actorRole ?? null}::public."Role",
          ${entry.action}::public."AuditAction",
          ${entry.entityType.slice(0, 80)},
          ${entry.entityId ?? null}::uuid,
          ${reasonStr},
          ${beforeStr}::jsonb,
          ${afterStr}::jsonb,
          ${metaStr}::jsonb,
          ${entry.requestId ?? null},
          ${entry.ipAddress ?? null},
          ${validOccurredAt}::timestamptz
        )
      `;
    } catch (err) {
      // WBR-M05: With stable (id, created_at), retries collide on composite PK and return 23505/P2002
      // without needing ON CONFLICT (which requires SELECT privilege on arbiter columns in PostgreSQL 17).
      const e = err as { code?: string; meta?: { code?: string } };
      if (e?.code === "P2002" || e?.meta?.code === "23505") {
        return;
      }
      throw err;
    }
  }
}

/**
 * RLS-compliant BullMQ dispatcher used by `api-user` (`newtoz_user_role` has zero direct
 * INSERT permission on public."AuditLog" per `rls_audit_log_insert`). Redacts all secrets
 * BEFORE enqueuing; isolated `worker` (`newtoz_worker_role`) persists the immutable row.
 *
 * WBR-H02: Fails loudly (logs error + rethrows) when Redis/BullMQ enqueue fails so audit
 * loss is never silently swallowed.
 */
export class BullMQAuditLogDispatcher implements AuditLogWriter {
  constructor(private readonly queueManager: QueueManager) {}

  async record(entry: AuditLogEntry): Promise<void> {
    const idem = entry.idempotencyKey ?? crypto.randomUUID();
    const occurredAt = entry.occurredAt ? new Date(entry.occurredAt).toISOString() : new Date().toISOString();
    // WCR-M11: Use collision-resistant SHA-256 BullMQ jobId
    const jobId = buildHashedIdempotentJobId("audit", idem);
    try {
      await this.queueManager.enqueue(
        QUEUE_NAMES.AUDIT_LOGS,
        "persist-audit-log",
        {
          idempotencyKey: idem,
          occurredAt,
          tenantId: entry.tenantId ?? null,
          actorUserId: entry.actorUserId ?? null,
          actorRole: entry.actorRole ?? null,
          action: entry.action,
          entityType: entry.entityType.slice(0, 80),
          entityId: entry.entityId ?? null,
          reason: entry.reason != null ? String(entry.reason).slice(0, 500) : null,
          beforeJson:
            entry.beforeJson != null
              ? (sanitizeAuditValue(entry.beforeJson) as Record<string, unknown>)
              : null,
          afterJson:
            entry.afterJson != null
              ? (sanitizeAuditValue(entry.afterJson) as Record<string, unknown>)
              : null,
          metadataJson:
            entry.metadataJson != null
              ? (sanitizeAuditValue(entry.metadataJson) as Record<string, unknown>)
              : null,
          requestId: entry.requestId ?? null,
          ipAddress: entry.ipAddress ?? null,
        },
        {
          jobId,
          attempts: 5,
          backoff: { type: "exponential", delay: 500 },
          removeOnComplete: true,
        }
      );
    } catch (err) {
      logger.error(
        {
          auditDeliveryFailed: true,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          requestId: entry.requestId ?? null,
          errMessage: sanitizeDlqErrorReason(err),
        },
        "CRITICAL: Failed to enqueue AuditLog event to Redis/BullMQ"
      );
      throw err;
    }
  }
}

/**
 * WCR-M08: Extracts the server-generated requestId populated by requestIdMiddleware.
 * Never trusts raw client `x-request-id` headers for audit idempotency or correlation.
 */
export function getTrustedRequestId(res: { locals?: { requestId?: unknown } }): string | null {
  const raw = res?.locals?.requestId;
  return typeof raw === "string" && raw.trim().length > 0 ? raw : null;
}

/**
 * WCR-M09: Safe Gate A post-commit audit dispatch helper.
 * Because PostgreSQL has ALREADY committed before this runs (Option 1 without Gate B B7.4
 * transactional outbox), a transient Redis/BullMQ error MUST NOT convert a committed business
 * mutation (e.g. login/register/profile update) into a misleading HTTP 500.
 * Instead, emits a CRITICAL structured alert for alerting/triage and returns false.
 * NOTE: Full atomic DB-commit + audit guarantee requires Gate B migration B7.4.
 */
export async function recordPostCommitAuditSafely(
  auditLog: AuditLogWriter,
  entry: AuditLogEntry
): Promise<boolean> {
  try {
    await auditLog.record(entry);
    return true;
  } catch (err) {
    logger.error(
      {
        postCommitAuditEnqueueFailed: true,
        requiresGateBB74Outbox: true,
        action: entry.action,
        subAction: entry.metadataJson?.subAction ?? null,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        requestId: entry.requestId ?? null,
        errMessage: sanitizeDlqErrorReason(err),
      },
      "CRITICAL (WCR-M09): Post-commit AuditLog enqueue failed; DB mutation already committed (atomic guarantee requires Gate B B7.4)"
    );
    return false;
  }
}

export interface TransactionalAuditResult {
  auditLogId: string;
  auditCreatedAt: Date;
  deduplicated: boolean;
}

type QueryableTx = {
  $queryRaw?: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => Promise<T>;
};

/**
 * B7.4: Persists an immutable AuditLog entry atomically inside the caller's
 * verified PostgreSQL transaction (`newtoz_user_role`) via `security_internal.append_audit_log(...)`.
 */
export async function appendTransactionalAuditLog(
  tx: QueryableTx,
  entry: AuditLogEntry
): Promise<TransactionalAuditResult> {
  if (typeof tx.$queryRaw !== "function") {
    throw new Error("appendTransactionalAuditLog requires a Prisma transaction with $queryRaw");
  }
  const idempotencyKey = entry.idempotencyKey?.trim() || `tx_audit:${crypto.randomUUID()}`;
  const beforeStr = entry.beforeJson != null ? JSON.stringify(sanitizeAuditValue(entry.beforeJson)) : null;
  const afterStr = entry.afterJson != null ? JSON.stringify(sanitizeAuditValue(entry.afterJson)) : null;
  const metaStr = entry.metadataJson != null ? JSON.stringify(sanitizeAuditValue(entry.metadataJson)) : null;

  const rows = await tx.$queryRaw<
    Array<{
      audit_log_id: string;
      audit_created_at: Date;
      deduplicated: boolean;
    }>
  >`
    SELECT audit_log_id, audit_created_at, deduplicated
    FROM security_internal.append_audit_log(
      ${idempotencyKey},
      ${entry.action}::public."AuditAction",
      ${entry.entityType},
      ${entry.entityId ?? null},
      ${entry.reason ?? null},
      ${beforeStr}::jsonb,
      ${afterStr}::jsonb,
      ${metaStr}::jsonb,
      ${entry.requestId ?? null},
      ${entry.ipAddress ?? null}
    )
  `;
  const row = rows[0];
  if (!row) {
    throw new Error("security_internal.append_audit_log returned no rows");
  }
  return {
    auditLogId: row.audit_log_id,
    auditCreatedAt: new Date(row.audit_created_at),
    deduplicated: Boolean(row.deduplicated),
  };
}

export async function hasTransactionalAuditFunction(tx: QueryableTx): Promise<boolean> {
  if (typeof tx.$queryRaw !== "function") {
    return false;
  }
  const rows = await tx.$queryRaw<Array<{ ready: boolean }>>`
    SELECT pg_catalog.to_regprocedure(
      'security_internal.append_audit_log(text,public."AuditAction",text,text,text,jsonb,jsonb,jsonb,text,text)'
    ) IS NOT NULL AS ready
  `;
  return Boolean(rows[0]?.ready);
}

/**
 * B7.4 controller helper for same-tenant verified-tx mutations:
 * - On PostgreSQL transactions where migration 000011 (`security_internal.append_audit_log`) is present:
 *   persists atomically inside the business transaction (fails closed on any DB/RLS/idempotency error).
 * - On pre-000011 databases or mock unit-test transactions without `$queryRaw`:
 *   delegates to `fallbackWriter` so rolling deploys & pre-Gate-B test suites remain compatible.
 */
export async function recordTransactionalAuditInTx(
  tx: unknown,
  fallbackWriter: AuditLogWriter,
  entry: AuditLogEntry
): Promise<void> {
  const queryable = tx as QueryableTx | null | undefined;
  if (queryable && (await hasTransactionalAuditFunction(queryable))) {
    await appendTransactionalAuditLog(queryable, entry);
    return;
  }
  await recordPostCommitAuditSafely(fallbackWriter, entry);
}

export class NoopAuditLogWriter implements AuditLogWriter {
  async record(_entry: AuditLogEntry): Promise<void> {
    // No-op in isolated tests without a worker/queue
  }
}

function deterministicUuid(seed: string): string {
  const bytes = crypto.createHash("sha256").update(seed).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
