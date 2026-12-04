import { prisma } from '../config/prisma';
import {
  decryptProviderConfig,
  encryptProviderConfig,
  equalJson,
  getActiveProviderKeyId,
  isEncryptedProviderConfig,
  type ProviderChannel,
} from './sportsProviderSecret.service';

export interface ProviderSecretMigrationOptions {
  apply?: boolean;
  rotate?: boolean;
}

export interface ProviderSecretMigrationResult {
  mode: 'dry-run' | 'apply' | 'rotate-dry-run' | 'rotate';
  scanned: number;
  planned: number;
  migrated: number;
  alreadyCurrent: number;
  conflicts: number;
  failed: number;
}

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const migrateSportsProviderSecrets = async (
  db: any = prisma,
  options: ProviderSecretMigrationOptions = {},
): Promise<ProviderSecretMigrationResult> => {
  const apply = options.apply === true;
  const rotate = options.rotate === true;
  const result: ProviderSecretMigrationResult = {
    mode: rotate ? (apply ? 'rotate' : 'rotate-dry-run') : (apply ? 'apply' : 'dry-run'),
    scanned: 0,
    planned: 0,
    migrated: 0,
    alreadyCurrent: 0,
    conflicts: 0,
    failed: 0,
  };
  let activeKeyId: string;
  try {
    activeKeyId = getActiveProviderKeyId();
  } catch {
    // Surface configuration failure as a count only; never echo key material.
    result.failed = 1;
    return result;
  }
  const models: Array<{ delegate: any; channel: ProviderChannel }> = [
    { delegate: db.emailNotificationService, channel: 'EMAIL' },
    { delegate: db.sMSNotificationService ?? db.smsNotificationService, channel: 'SMS' },
  ];

  for (const { delegate, channel } of models) {
    const records = await delegate.findMany({
      select: { id: true, tenantId: true, provider: true, providerConfig: true, updatedAt: true },
      orderBy: { updatedAt: 'asc' },
    });
    for (const record of records) {
      result.scanned += 1;
      try {
        const alreadyEncrypted = isEncryptedProviderConfig(record.providerConfig);
        let config: Record<string, unknown>;
        if (alreadyEncrypted) {
          config = decryptProviderConfig(record.tenantId, channel, record.provider, record.providerConfig);
          if (!rotate || record.providerConfig.keyId === activeKeyId) {
            result.alreadyCurrent += 1;
            continue;
          }
        } else {
          if (!isJsonObject(record.providerConfig)) throw new Error('Legacy config invalid.');
          config = record.providerConfig;
        }

        const replacement = encryptProviderConfig(record.tenantId, channel, record.provider, config);
        const verified = decryptProviderConfig(record.tenantId, channel, record.provider, replacement);
        if (!equalJson(config, verified)) throw new Error('Encryption verification failed.');
        result.planned += 1;
        if (!apply) continue;

        // Compare-and-swap prevents a concurrent settings edit from being lost.
        const updated = await delegate.updateMany({
          where: { id: record.id, updatedAt: record.updatedAt },
          data: { providerConfig: replacement },
        });
        if (updated.count !== 1) result.conflicts += 1;
        else result.migrated += 1;
      } catch {
        // Never include provider/config contents in diagnostics.
        result.failed += 1;
      }
    }
  }
  return result;
};
