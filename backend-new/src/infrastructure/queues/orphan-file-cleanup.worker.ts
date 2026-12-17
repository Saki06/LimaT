import { FileAssetStatus, PrismaClient } from "../../../generated/prisma-client";
import { PrivateStorageAdapter } from "../../modules/files/storage.adapter";
import { logger } from "../../utils/logger";
import { sanitizeDlqErrorReason } from "./queue.manager";

export const DEFAULT_ORPHAN_PENDING_AGE_MS = 60 * 60 * 1000; // 60 minutes (12x the 5-min presign TTL)
export const DEFAULT_ORPHAN_CLEANUP_BATCH_SIZE = 50;
export const DEFAULT_DELETE_PENDING_COOLDOWN_MS = 60 * 1000; // WCR-L07: 60s cooldown prevents duplicate S3 deletes across replicas
const MAX_PAGINATION_PAGES = 10;

export interface OrphanFileCleanupMetrics {
  scannedPending: number;
  scannedDeletePending: number;
  skippedReferenced: number;
  transitionedDeletePending: number;
  deleted: number;
  s3Failed: number;
}

export interface OrphanFileCleanupOptions {
  olderThanMs?: number;
  batchSize?: number;
  /** WCR-L07: Minimum age of a DELETE_PENDING row before Phase 2 retries it (default 60s). */
  retryCooldownMs?: number;
  tenantId?: string;
  now?: Date;
}

/**
 * Wave C.2 — Safe, idempotent soft-delete cleanup worker for expired orphan `PENDING` FileAssets.
 *
 * Security & DB Boundary Compliance:
 * - NEVER executes hard `DELETE` (honors `rls_file_asset_delete USING (FALSE)`).
 * - Uses lifecycle transitions ONLY: `PENDING -> DELETE_PENDING -> DELETED` (`deletedAt = now()`).
 * - NEVER touches `AVAILABLE` assets.
 * - Preserves tenant scoping (`tenantId` matched on every conditional `updateMany`).
 * - Verifies references across tables `newtoz_worker_role` is granted `SELECT` on (`PackageSubscription`, `TenantSubscription`).
 *   NOTE: `newtoz_worker_role` does not have `SELECT` grants on the other 6 referencing tables
 *   (`SuperAdminProfile`, `Lesson`, `Assignment`, `AssignmentSubmission`, `LibraryResource`, `SportsRegistrationPayment`).
 *   Full DB-level 8-table reference verification requires a future approved migration; application services already
 *   enforce `status === AVAILABLE` before attaching any `FileAsset`.
 */
export class OrphanPendingFileCleanupProcessor {
  constructor(
    private readonly workerPrisma: PrismaClient,
    private readonly storage: PrivateStorageAdapter
  ) {}

  async runCleanupBatch(options: OrphanFileCleanupOptions = {}): Promise<OrphanFileCleanupMetrics> {
    const olderThanMs = options.olderThanMs ?? DEFAULT_ORPHAN_PENDING_AGE_MS;
    const batchSize = Math.min(Math.max(options.batchSize ?? DEFAULT_ORPHAN_CLEANUP_BATCH_SIZE, 1), 200);
    const retryCooldownMs = Math.max(0, options.retryCooldownMs ?? DEFAULT_DELETE_PENDING_COOLDOWN_MS);
    const now = options.now ?? new Date();
    const cutoff = new Date(now.getTime() - olderThanMs);
    const retryCutoff = new Date(now.getTime() - retryCooldownMs);

    const metrics: OrphanFileCleanupMetrics = {
      scannedPending: 0,
      scannedDeletePending: 0,
      skippedReferenced: 0,
      transitionedDeletePending: 0,
      deleted: 0,
      s3Failed: 0,
    };

    // 1. WCR-M12: Cursor-paginated scan of expired PENDING FileAssets prevents head-of-line starvation
    // behind skippedReferenced rows.
    const failedInThisPass = new Set<string>();
    let pendingCursorId: string | undefined;
    for (let page = 0; page < MAX_PAGINATION_PAGES && metrics.transitionedDeletePending < batchSize; page++) {
      const expiredPending = await this.workerPrisma.fileAsset.findMany({
        where: {
          status: FileAssetStatus.PENDING,
          deletedAt: null,
          updatedAt: { lt: cutoff },
          ...(options.tenantId ? { tenantId: options.tenantId } : {}),
          ...(pendingCursorId ? { id: { gt: pendingCursorId } } : {}),
        },
        select: {
          id: true,
          tenantId: true,
          storageKey: true,
          status: true,
        },
        orderBy: { id: "asc" },
        take: batchSize,
      });
      if (expiredPending.length === 0) {
        break;
      }
      metrics.scannedPending += expiredPending.length;
      pendingCursorId = expiredPending[expiredPending.length - 1]!.id;

      for (const asset of expiredPending) {
        if (metrics.transitionedDeletePending >= batchSize) {
          break;
        }

        // Gate B C.2 (000012): Atomic single-transaction FOR UPDATE SKIP LOCKED + 8-table
        // VOLATILE security_internal.is_file_asset_referenced() guard when running on real PrismaClient.
        if (
          typeof this.workerPrisma.$transaction === "function" &&
          typeof this.workerPrisma.$queryRaw === "function"
        ) {
          const claimOutcome = await this.workerPrisma.$transaction(async (tx) => {
            const locked = await tx.$queryRaw<Array<{ id: string }>>`
              SELECT id
              FROM public."FileAsset"
              WHERE id = ${asset.id}::uuid
                AND tenant_id = ${asset.tenantId}::uuid
                AND status = 'PENDING'::public."FileAssetStatus"
                AND deleted_at IS NULL
                AND updated_at < ${cutoff}
              FOR UPDATE SKIP LOCKED
            `;
            if (locked.length !== 1) {
              return "SKIPPED_LOCKED" as const;
            }
            const refRows = await tx.$queryRaw<Array<{ referenced: boolean }>>`
              SELECT security_internal.is_file_asset_referenced(${asset.id}::uuid) AS referenced
            `;
            if (refRows[0]?.referenced) {
              return "REFERENCED" as const;
            }
            const updatedCount = await tx.$executeRaw`
              UPDATE public."FileAsset"
              SET status = 'DELETE_PENDING'::public."FileAssetStatus",
                  updated_at = ${now}
              WHERE id = ${asset.id}::uuid
                AND tenant_id = ${asset.tenantId}::uuid
                AND status = 'PENDING'::public."FileAssetStatus"
                AND deleted_at IS NULL
            `;
            return updatedCount === 1 ? ("CLAIMED" as const) : ("SKIPPED_LOCKED" as const);
          });

          if (claimOutcome === "REFERENCED") {
            metrics.skippedReferenced += 1;
            logger.warn(
              { fileAssetId: asset.id, tenantId: asset.tenantId },
              "Skipped orphan PENDING cleanup: FileAsset is referenced (8-table DB guard)"
            );
            continue;
          }
          if (claimOutcome !== "CLAIMED") {
            continue;
          }
          metrics.transitionedDeletePending += 1;

          const ok = await this.deleteS3AndFinalize(asset.id, asset.tenantId, asset.storageKey, now, metrics);
          if (!ok) {
            failedInThisPass.add(asset.id);
          }
          continue;
        }

        // Fallback path for lightweight unit-test mocks without $transaction/$queryRaw
        const isReferenced = await this.isReferencedInWorkerReadableTables(asset.id, asset.tenantId);
        if (isReferenced) {
          metrics.skippedReferenced += 1;
          logger.warn(
            { fileAssetId: asset.id, tenantId: asset.tenantId },
            "Skipped orphan PENDING cleanup: FileAsset is referenced"
          );
          continue;
        }

        // Conditional claim: PENDING -> DELETE_PENDING (race-safe against concurrent confirmUpload or duplicate workers)
        const claimed = await this.workerPrisma.fileAsset.updateMany({
          where: {
            id: asset.id,
            tenantId: asset.tenantId,
            status: FileAssetStatus.PENDING,
            deletedAt: null,
            updatedAt: { lt: cutoff },
          },
          data: {
            status: FileAssetStatus.DELETE_PENDING,
            updatedAt: now,
          },
        });
        if (claimed.count !== 1) {
          continue;
        }
        metrics.transitionedDeletePending += 1;

        const ok = await this.deleteS3AndFinalize(asset.id, asset.tenantId, asset.storageKey, now, metrics);
        if (!ok) {
          failedInThisPass.add(asset.id);
        }
      }

      if (expiredPending.length < batchSize) {
        break;
      }
    }

    // 2. WCR-M12 & WCR-L07: Cursor-paginated retry of previously claimed DELETE_PENDING rows
    // with cooldown filter (prevents duplicate S3 deletes across concurrent replicas and starvation).
    let retryCursorId: string | undefined;
    let retryProcessed = 0;
    for (let page = 0; page < MAX_PAGINATION_PAGES && retryProcessed < batchSize; page++) {
      const retryDeletePending = await this.workerPrisma.fileAsset.findMany({
        where: {
          status: FileAssetStatus.DELETE_PENDING,
          deletedAt: null,
          updatedAt: { lte: retryCutoff },
          ...(options.tenantId ? { tenantId: options.tenantId } : {}),
          ...(retryCursorId ? { id: { gt: retryCursorId } } : {}),
        },
        select: {
          id: true,
          tenantId: true,
          storageKey: true,
        },
        orderBy: { id: "asc" },
        take: batchSize,
      });
      if (retryDeletePending.length === 0) {
        break;
      }
      retryCursorId = retryDeletePending[retryDeletePending.length - 1]!.id;

      const eligibleRetries = retryDeletePending.filter((a) => !failedInThisPass.has(a.id));
      metrics.scannedDeletePending += eligibleRetries.length;

      for (const asset of eligibleRetries) {
        if (retryProcessed >= batchSize) {
          break;
        }
        retryProcessed += 1;
        await this.deleteS3AndFinalize(asset.id, asset.tenantId, asset.storageKey, now, metrics);
      }

      if (retryDeletePending.length < batchSize) {
        break;
      }
    }

    logger.info({ event: "orphan_pending_file_cleanup", ...metrics }, "Completed orphan PENDING file cleanup pass");
    return metrics;
  }

  private async isFileAssetReferencedDb(fileAssetId: string, tenantId: string): Promise<boolean> {
    if (typeof this.workerPrisma.$queryRaw === "function") {
      const rows = await this.workerPrisma.$queryRaw<Array<{ referenced: boolean }>>`
        SELECT security_internal.is_file_asset_referenced(${fileAssetId}::uuid) AS referenced
      `;
      return Boolean(rows[0]?.referenced);
    }
    return this.isReferencedInWorkerReadableTables(fileAssetId, tenantId);
  }

  private async isReferencedInWorkerReadableTables(fileAssetId: string, tenantId: string): Promise<boolean> {
    const [pkgRef, tenantSubRef] = await Promise.all([
      this.workerPrisma.packageSubscription.findFirst({
        where: { tenantId, slipFileAssetId: fileAssetId },
        select: { id: true },
      }),
      this.workerPrisma.tenantSubscription.findFirst({
        where: { tenantId, slipFileAssetId: fileAssetId },
        select: { id: true },
      }),
    ]);
    return Boolean(pkgRef || tenantSubRef);
  }

  private async deleteS3AndFinalize(
    fileAssetId: string,
    tenantId: string,
    storageKey: string,
    now: Date,
    metrics: OrphanFileCleanupMetrics
  ): Promise<boolean> {
    // R2-C2-01 Defense-in-Depth: Re-check all 8 referencing tables BEFORE deleting S3 object
    // in BOTH Phase 1 and Phase 2. If referenced, abort S3 delete and restore PENDING.
    const referencedNow = await this.isFileAssetReferencedDb(fileAssetId, tenantId);
    if (referencedNow) {
      metrics.skippedReferenced += 1;
      await this.workerPrisma.fileAsset
        .updateMany({
          where: {
            id: fileAssetId,
            tenantId,
            status: FileAssetStatus.DELETE_PENDING,
            deletedAt: null,
          },
          data: {
            status: FileAssetStatus.PENDING,
            updatedAt: now,
          },
        })
        .catch(() => {});
      logger.error(
        {
          event: "orphan_file_s3_delete_aborted_referenced",
          fileAssetId,
          tenantId,
        },
        "CRITICAL (C.2 R2-C2-01): Aborted S3 deletion because FileAsset became referenced before delete; restored PENDING"
      );
      return false;
    }

    try {
      await this.storage.deleteObject({
        storageKey,
        signal: AbortSignal.timeout(5_000),
      });
    } catch (err) {
      metrics.s3Failed += 1;
      // WCR-M12 & WCR-L07: Touch updatedAt so persistently failing DELETE_PENDING rows enter cooldown backoff
      await this.workerPrisma.fileAsset
        .updateMany({
          where: {
            id: fileAssetId,
            tenantId,
            status: FileAssetStatus.DELETE_PENDING,
            deletedAt: null,
          },
          data: {
            updatedAt: now,
          },
        })
        .catch(() => {});
      logger.warn(
        {
          event: "orphan_file_s3_delete_failed",
          fileAssetId,
          tenantId,
          errMessage: sanitizeDlqErrorReason(err),
        },
        "S3 object deletion failed for DELETE_PENDING FileAsset; will retry after cooldown"
      );
      return false;
    }

    const finalized = await this.workerPrisma.fileAsset.updateMany({
      where: {
        id: fileAssetId,
        tenantId,
        status: FileAssetStatus.DELETE_PENDING,
        deletedAt: null,
      },
      data: {
        status: FileAssetStatus.DELETED,
        deletedAt: now,
      },
    });
    if (finalized.count === 1) {
      metrics.deleted += 1;
    }
    return true;
  }
}
