import { PrismaClient } from "../../../generated/prisma-client";
import { logger } from "../../utils/logger";

export const DEFAULT_AUDIT_IDEMPOTENCY_RETENTION_DAYS = 30;
export const DEFAULT_AUDIT_IDEMPOTENCY_PURGE_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Gate B B7.4 (B12-G02) — Isolated Worker Processor for purging expired rows from
 * `security_internal.audit_idempotency_keys` via `security_internal.purge_expired_audit_idempotency_keys(int)`.
 *
 * Security Invariants:
 * - Executes strictly on `workerPrisma` (`newtoz_worker_role`), the ONLY runtime role granted EXECUTE.
 * - NEVER touches or deletes rows from `public."AuditLog"`.
 */
export class AuditIdempotencyPurgeProcessor {
  constructor(private readonly workerPrisma: PrismaClient) {}

  async runPurgePass(retentionDays = DEFAULT_AUDIT_IDEMPOTENCY_RETENTION_DAYS): Promise<number> {
    if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
      throw new Error("retentionDays must be an integer between 1 and 3650");
    }

    const readyRows = await this.workerPrisma.$queryRaw<Array<{ ready: boolean }>>`
      SELECT pg_catalog.to_regprocedure('security_internal.purge_expired_audit_idempotency_keys(integer)') IS NOT NULL AS ready
    `;
    if (!readyRows[0]?.ready) {
      return 0;
    }

    const rows = await this.workerPrisma.$queryRaw<Array<{ deleted: number }>>`
      SELECT security_internal.purge_expired_audit_idempotency_keys(${retentionDays}::integer) AS deleted
    `;
    const deleted = Number(rows[0]?.deleted ?? 0);
    if (deleted > 0) {
      logger.info(
        { event: "audit_idempotency_purge", retentionDays, deleted },
        "Purged expired audit idempotency keys"
      );
    }
    return deleted;
  }
}
