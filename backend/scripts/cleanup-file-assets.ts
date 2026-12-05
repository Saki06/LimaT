import { prisma } from '../src/config/prisma';
import { cleanupFileAssets } from '../src/services/fileAssetLifecycle.service';

async function main() {
  const result = await cleanupFileAssets();
  process.stdout.write(JSON.stringify(result) + '\n');
}

main()
  .catch(() => {
    process.stderr.write('File-asset cleanup did not complete. Check storage configuration and retry.\n');
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
