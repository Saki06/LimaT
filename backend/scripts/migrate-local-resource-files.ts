import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { prisma } from '../src/config/prisma';
import { putPrivateObject } from '../src/services/privateFileStorage.service';
import { validateDisplayFilename, verifyFileBuffer } from '../src/services/fileValidation.service';

const apply = process.argv.includes('--apply');
const legacyRoot = path.resolve(process.cwd(), 'uploads', 'resources');
const apiPrefix = '/api/resources/files/';
const refPattern = /^\/api\/resources\/files\/([0-9a-f-]{36}\.[a-z0-9]{1,8})$/i;

async function migrateOne(resource: any, field: 'fileUrl' | 'markingSchemeUrl', category: string) {
  const oldReference = resource[field];
  if (typeof oldReference !== 'string') return 'skipped';
  const match = refPattern.exec(oldReference);
  if (!match) return 'skipped';

  const filename = match[1];
  const candidate = path.resolve(legacyRoot, filename);
  if (!candidate.startsWith(`${legacyRoot}${path.sep}`)) return 'missing';

  let buffer: Buffer;
  try {
    buffer = await fs.readFile(candidate);
  } catch {
    return 'missing';
  }
  const declared = validateDisplayFilename(filename);
  const verified = declared && verifyFileBuffer(buffer, filename, declared.mimeType);
  if (!verified || !resource.tenantId) return 'invalid';

  if (!apply) return 'planned';

  const existingPending = await prisma.fileAsset.findFirst({
    where: {
      entityType: 'LIBRARY_RESOURCE',
      entityId: resource.id,
      category,
      originalFilename: verified.displayName,
      status: 'PENDING',
    },
  });
  const assetId = existingPending?.id || randomUUID();
  const storageKey = existingPending?.storageKey || `tenants/${resource.tenantId}/resources/${randomUUID()}`;

  if (!existingPending) {
    await prisma.fileAsset.create({
      data: {
        id: assetId,
        tenantId: resource.tenantId,
        uploaderId: resource.teacher?.userId || null,
        storageKey,
        originalFilename: verified.displayName,
        verifiedMimeType: verified.mimeType,
        sizeBytes: buffer.byteLength,
        category,
        entityType: 'LIBRARY_RESOURCE',
        entityId: resource.id,
        status: 'PENDING',
      },
    });
  }

  try {
    await putPrivateObject({ key: storageKey, body: buffer, contentType: verified.mimeType });
    const newReference = `${apiPrefix}${assetId}`;
    await prisma.$transaction(async (tx) => {
      const changed = await tx.libraryResource.updateMany({
        where: { id: resource.id, [field]: oldReference, tenantId: resource.tenantId },
        data: { [field]: newReference },
      });
      if (changed.count !== 1) throw new Error('Legacy file reference changed concurrently.');
      await tx.fileAsset.update({
        where: { id: assetId, status: 'PENDING' },
        data: { status: 'AVAILABLE' },
      });
    });
    // Keep source files until operators independently verify the migrated objects.
    return 'migrated';
  } catch {
    // A PENDING metadata record is deliberately retained for an idempotent retry.
    return 'failed';
  }
}

async function main() {
  const resources = await prisma.libraryResource.findMany({
    where: {
      OR: [
        { fileUrl: { startsWith: apiPrefix } },
        { markingSchemeUrl: { startsWith: apiPrefix } },
      ],
    },
    include: { teacher: { select: { userId: true } } },
  });

  const counts: Record<string, number> = {};
  for (const resource of resources) {
    for (const [field, category] of [
      ['fileUrl', 'RESOURCE_DOCUMENT'],
      ['markingSchemeUrl', 'RESOURCE_MARKING_SCHEME'],
    ] as const) {
      const result = await migrateOne(resource, field, category);
      counts[result] = (counts[result] || 0) + 1;
    }
  }
  process.stdout.write(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', resourceCount: resources.length, results: counts }) + '\n');
  if (!apply) process.stdout.write('No files were changed. Re-run with --apply only in a reviewed staging environment.\n');
}

main()
  .catch(() => {
    process.stderr.write('Local resource migration did not complete. Original files were not deleted.\n');
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
