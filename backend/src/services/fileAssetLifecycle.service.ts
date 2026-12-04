import { prisma } from '../config/prisma';
import { deletePrivateObject } from './privateFileStorage.service';

const STAGED_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const PENDING_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export const cleanupFileAssets = async (
  db: typeof prisma = prisma,
  deleteObject: (key: string) => Promise<void> = deletePrivateObject,
  now: Date = new Date(),
) => {
  const candidates = await db.fileAsset.findMany({
    where: {
      OR: [
        { status: 'DELETE_PENDING' },
        { status: 'STAGED', createdAt: { lt: new Date(now.getTime() - STAGED_MAX_AGE_MS) } },
        { status: 'PENDING', createdAt: { lt: new Date(now.getTime() - PENDING_MAX_AGE_MS) } },
      ],
    },
    select: { id: true, storageKey: true },
    take: 500,
    orderBy: { createdAt: 'asc' },
  });

  let deleted = 0;
  let retryableFailures = 0;
  for (const asset of candidates) {
    try {
      // DeleteObject is idempotent. A DB failure after deletion is safe to retry.
      await deleteObject(asset.storageKey);
      await db.fileAsset.update({
        where: { id: asset.id },
        data: { status: 'DELETED', deletedAt: now, entityId: null },
      });
      deleted += 1;
    } catch {
      retryableFailures += 1;
    }
  }
  return { scanned: candidates.length, deleted, retryableFailures };
};
