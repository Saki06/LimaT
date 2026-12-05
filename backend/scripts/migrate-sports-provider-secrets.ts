import { prisma } from '../src/config/prisma';
import { migrateSportsProviderSecrets } from '../src/services/sportsProviderSecretMigration.service';

const apply = process.argv.includes('--apply');
const rotate = process.argv.includes('--rotate');

async function main() {
  if (rotate && !apply) {
    process.stdout.write('Rotation dry-run: records will be inspected and verified but not changed.\n');
  }
  const result = await migrateSportsProviderSecrets(prisma, { apply, rotate });
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (!apply) process.stdout.write('Dry-run only. Re-run with --apply after reviewing counts in a safe environment.\n');
  if (result.failed > 0 || result.conflicts > 0) process.exitCode = 1;
}

main()
  .catch(() => {
    process.stderr.write('Sports provider secret migration failed. Configuration/data values were not logged.\n');
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
