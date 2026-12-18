import { PrismaClient } from "../../../generated/prisma-client";
import { createLogger } from "../../utils/logger";

const logger = createLogger("user-anonymization-worker");

export const DEFAULT_USER_ANONYMIZATION_RETENTION_DAYS = 90;
export const DEFAULT_USER_ANONYMIZATION_BATCH_SIZE = 200;
export const DEFAULT_USER_ANONYMIZATION_INTERVAL_MS = 6 * 60 * 60 * 1000; // every 6 hours

export interface UserAnonymizationResult {
  anonymizedCount: number;
  skippedFunctionMissing: boolean;
}

/**
 * PAR-AUTH-02: Periodic worker job that calls
 * `security_internal.anonymize_expired_deleted_users(retentionDays, batchSize)`
 * via `newtoz_worker_role` (000013 §5.5) to scrub PII on users soft-deleted >= 90 days ago.
 */
export class UserAnonymizationProcessor {
  constructor(
    private readonly workerPrisma: PrismaClient,
    private readonly retentionDays: number = DEFAULT_USER_ANONYMIZATION_RETENTION_DAYS,
    private readonly batchSize: number = DEFAULT_USER_ANONYMIZATION_BATCH_SIZE
  ) {}

  async runOnce(): Promise<UserAnonymizationResult> {
    const fnRows = await this.workerPrisma.$queryRaw<Array<{ exists: boolean }>>`
      SELECT (pg_catalog.to_regprocedure('security_internal.anonymize_expired_deleted_users(integer, integer)') IS NOT NULL) AS exists
    `;
    if (!fnRows[0]?.exists) {
      return { anonymizedCount: 0, skippedFunctionMissing: true };
    }

    const rows = await this.workerPrisma.$queryRaw<Array<{ count: number }>>`
      SELECT security_internal.anonymize_expired_deleted_users(
        ${this.retentionDays}::integer,
        ${this.batchSize}::integer
      ) AS count
    `;
    const anonymizedCount = Number(rows[0]?.count ?? 0);
    if (anonymizedCount > 0) {
      logger.info(
        { event: "users_anonymized", anonymizedCount, retentionDays: this.retentionDays },
        "Anonymized expired soft-deleted user records"
      );
    }
    return { anonymizedCount, skippedFunctionMissing: false };
  }
}
