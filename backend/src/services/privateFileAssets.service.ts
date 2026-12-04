import { randomUUID } from 'crypto';
import { prisma } from '../config/prisma';
import { assertPrivateStorageConfigured, putPrivateObject } from './privateFileStorage.service';
import { verifyFileBuffer, VerifiedFile } from './fileValidation.service';

export interface UploadedPrivateFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export class PrivateFileError extends Error {
  constructor(message: string, public readonly statusCode: number) {
    super(message);
    this.name = 'PrivateFileError';
  }
}

export interface StorePrivateFileInput {
  file: UploadedPrivateFile;
  tenantId: string;
  uploaderId: string;
  category: string;
  entityType: string;
  entityId: string;
  keyPrefix: string;
  maxBytes: number;
  allowedMimeTypes?: string[];
}

/**
 * Persist a retryable PENDING FileAsset, then write bytes to the private provider.
 * Callers must bind the asset and mark it AVAILABLE in the same DB transaction
 * that persists the owning domain record. On failure, DELETE_PENDING is safe to
 * process later; this function never deletes an object or legacy source.
 */
export async function storePrivateFile(input: StorePrivateFileInput): Promise<{
  assetId: string;
  storageKey: string;
  verified: VerifiedFile;
}> {
  const { file } = input;
  if (!file?.buffer || !Number.isInteger(file.size) || file.size < 1 || file.size > input.maxBytes) {
    throw new PrivateFileError('The file is missing or exceeds the upload limit.', file?.size > input.maxBytes ? 413 : 400);
  }
  const verified = verifyFileBuffer(file.buffer, file.originalname, file.mimetype);
  if (!verified || (input.allowedMimeTypes && !input.allowedMimeTypes.includes(verified.mimeType))) {
    throw new PrivateFileError('The uploaded file type or signature is invalid.', 400);
  }
  if (!/^[a-zA-Z0-9/_-]{1,180}$/.test(input.keyPrefix)) {
    throw new PrivateFileError('The file could not be stored safely.', 400);
  }
  try {
    assertPrivateStorageConfigured();
  } catch {
    throw new PrivateFileError('Private file storage is not configured.', 503);
  }

  const assetId = randomUUID();
  const storageKey = `${input.keyPrefix}/${assetId}`;
  await prisma.fileAsset.create({
    data: {
      id: assetId,
      tenantId: input.tenantId,
      uploaderId: input.uploaderId,
      storageKey,
      originalFilename: verified.displayName,
      verifiedMimeType: verified.mimeType,
      sizeBytes: file.size,
      category: input.category,
      entityType: input.entityType,
      entityId: input.entityId,
      status: 'PENDING',
    },
  });

  try {
    await putPrivateObject({ key: storageKey, body: file.buffer, contentType: verified.mimeType });
  } catch {
    await prisma.fileAsset.updateMany({
      where: { id: assetId, tenantId: input.tenantId, status: 'PENDING' },
      data: { status: 'DELETE_PENDING' },
    }).catch(() => undefined);
    throw new PrivateFileError('Private file storage is unavailable.', 503);
  }
  return { assetId, storageKey, verified };
}

export async function markPrivateFileForDeletion(
  assetId: string,
  tenantId: string,
  db: Pick<typeof prisma, 'fileAsset'> = prisma,
): Promise<void> {
  await db.fileAsset.updateMany({
    where: { id: assetId, tenantId, status: { in: ['AVAILABLE', 'PENDING'] } },
    data: { status: 'DELETE_PENDING' },
  });
}

export const privateFileResponseHeaders = (filename: string, mimeType: string) => ({
  'Content-Type': mimeType,
  'Content-Disposition': `inline; filename="${filename.replace(/["\r\n]/g, '_')}"`,
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
});
