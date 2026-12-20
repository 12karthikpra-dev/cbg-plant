import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createZoneDatabase,
  rollbackLastMigration,
  runZoneMigrations,
  type DatabaseZone,
} from '../../packages/database/src/index.js';
import { ensureReferenceCatalog } from '../../packages/database/src/seed.js';
import { migrateCommercialJsonToDb, migrateErpJsonToDb } from '../../packages/database/src/migrate-json.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

describe('Phase 2: Separated PostgreSQL Migrations, Persistence & Non-Destructive JSON Migration', () => {
  it('applies migrations cleanly across all 4 isolated zones and supports rollback', async () => {
    const zones: DatabaseZone[] = ['commercial', 'internal-erp', 'historian', 'exchange'];
    for (const zone of zones) {
      const db = createZoneDatabase({ zone });
      const migDir = path.join(REPO_ROOT, 'databases', 'migrations', zone);
      const applied = await runZoneMigrations(db, migDir);
      expect(applied).toEqual(['001_initial.sql']);

      // Re-running is idempotent
      const second = await runZoneMigrations(db, migDir);
      expect(second).toEqual([]);

      // Rollback & re-apply works cleanly
      const rolled = await rollbackLastMigration(db, migDir);
      expect(rolled).toBe('001_initial.down.sql');
      const reapplied = await runZoneMigrations(db, migDir);
      expect(reapplied).toEqual(['001_initial.sql']);
      await db.close();
    }
  });

  it('persists operational records to disk across database restarts', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cbg-persist-'));
    const migDir = path.join(REPO_ROOT, 'databases', 'migrations', 'commercial');

    try {
      const db1 = createZoneDatabase({ zone: 'commercial', localDataDir: tempDir });
      await runZoneMigrations(db1, migDir);
      await ensureReferenceCatalog({ commercialDb: db1 });
      await db1.query(
        `INSERT INTO enquiries (id, full_name, company_name, business_email, enquiry_type, summary)
         VALUES ('enq-persist-1', 'Test Buyer', 'Test Corp', 'test@corp.in', 'CBG', 'Persistence verify')`
      );
      await db1.close();

      // Reopen from disk — simulates service restart
      const db2 = createZoneDatabase({ zone: 'commercial', localDataDir: tempDir });
      const res = await db2.query<{ id: string; full_name: string }>(
        `SELECT id, full_name FROM enquiries WHERE id = 'enq-persist-1'`
      );
      expect(res.rows).toEqual([{ id: 'enq-persist-1', full_name: 'Test Buyer' }]);
      await db2.close();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('migrates legacy commercial and ERP JSON data non-destructively and verifies counts & totals', async () => {
    const commercialJson = path.join(REPO_ROOT, 'services/commercial-api/data/commercial-db.json');
    const erpJson = path.join(REPO_ROOT, 'services/internal-erp-api/data/internal-erp-db.json');

    const beforeCommercialStat = fs.statSync(commercialJson);
    const beforeErpStat = fs.statSync(erpJson);

    const commercialDb = createZoneDatabase({ zone: 'commercial' });
    const erpDb = createZoneDatabase({ zone: 'internal-erp' });

    await runZoneMigrations(commercialDb, path.join(REPO_ROOT, 'databases/migrations/commercial'));
    await runZoneMigrations(erpDb, path.join(REPO_ROOT, 'databases/migrations/internal-erp'));
    await ensureReferenceCatalog({ commercialDb, erpDb });

    const comReport = await migrateCommercialJsonToDb(commercialJson, commercialDb);
    const erpReport = await migrateErpJsonToDb(erpJson, erpDb);

    expect(comReport.verified).toBe(true);
    expect(comReport.sourceDeleted).toBe(false);
    expect(comReport.financialTotals.ordersTotalPaise.matched).toBe(true);
    expect(comReport.financialTotals.invoicesTotalPaise.matched).toBe(true);

    expect(erpReport.verified).toBe(true);
    expect(erpReport.sourceDeleted).toBe(false);
    expect(erpReport.financialTotals.expensesPaise.matched).toBe(true);

    // Original JSON files untouched
    expect(fs.statSync(commercialJson).size).toBe(beforeCommercialStat.size);
    expect(fs.statSync(erpJson).size).toBe(beforeErpStat.size);

    await commercialDb.close();
    await erpDb.close();
  });
});
