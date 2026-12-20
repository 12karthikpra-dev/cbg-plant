import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZoneDatabase, runZoneMigrations, rollbackLastMigration, type DatabaseZone } from './index.js';
import { ensureReferenceCatalog } from './seed.js';
import { migrateCommercialJsonToDb, migrateErpJsonToDb } from './migrate-json.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

function getMigrationDir(zone: DatabaseZone): string {
  return path.join(repoRoot, 'databases', 'migrations', zone);
}

function getLocalPgDir(zone: DatabaseZone): string {
  return path.join(repoRoot, 'data', `pg-${zone}`);
}

async function main() {
  const cmd = process.argv[2] || 'up';
  const targetZone = (process.argv[3] || 'all') as DatabaseZone | 'all';

  const zones: Array<{ zone: DatabaseZone; envKey: string }> = [
    { zone: 'commercial', envKey: 'COMMERCIAL_DATABASE_URL' },
    { zone: 'internal-erp', envKey: 'ERP_DATABASE_URL' },
    { zone: 'historian', envKey: 'HISTORIAN_DATABASE_URL' },
    { zone: 'exchange', envKey: 'EXCHANGE_DATABASE_URL' },
  ];

  const selected = targetZone === 'all' ? zones : zones.filter((z) => z.zone === targetZone);

  for (const { zone, envKey } of selected) {
    const db = createZoneDatabase({
      zone,
      connectionString: process.env[envKey],
      localDataDir: getLocalPgDir(zone),
    });

    try {
      if (cmd === 'rollback') {
        const rolled = await rollbackLastMigration(db, getMigrationDir(zone));
        console.log(`[${zone}] rollback: ${rolled ?? 'nothing to rollback'}`);
      } else if (cmd === 'migrate-json') {
        await runZoneMigrations(db, getMigrationDir(zone));
        if (zone === 'commercial') {
          await ensureReferenceCatalog({ commercialDb: db });
          const report = await migrateCommercialJsonToDb(
            path.join(repoRoot, 'services/commercial-api/data/commercial-db.json'),
            db
          );
          console.log('[commercial] JSON migration verification:', JSON.stringify(report, null, 2));
        } else if (zone === 'internal-erp') {
          await ensureReferenceCatalog({ erpDb: db });
          const report = await migrateErpJsonToDb(
            path.join(repoRoot, 'services/internal-erp-api/data/internal-erp-db.json'),
            db
          );
          console.log('[internal-erp] JSON migration verification:', JSON.stringify(report, null, 2));
        }
      } else {
        const applied = await runZoneMigrations(db, getMigrationDir(zone));
        console.log(`[${zone}] mode=${db.mode}, applied=${applied.length ? applied.join(',') : 'up-to-date'}`);
      }
    } finally {
      await db.close();
    }
  }
}

main().catch((err) => {
  console.error('Migration command failed:', err);
  process.exit(1);
});
