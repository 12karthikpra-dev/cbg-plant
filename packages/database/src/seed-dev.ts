import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZoneDatabase, runZoneMigrations, type DbClient } from './index.js';
import { ensureReferenceCatalog } from './seed.js';
import { hashPasswordArgon2id } from '@cbg/security';
import { addDaysIndia, getIndiaDateString } from '@cbg/configuration';

export async function seedDevCredentials123(opts: { commercialDb?: DbClient; erpDb?: DbClient }) {
  const pwHash = await hashPasswordArgon2id('123');
  const today = getIndiaDateString();
  const d2 = addDaysIndia(today, 2);
  const d3 = addDaysIndia(today, 3);

  if (opts.commercialDb) {
    await opts.commercialDb.query(
      `INSERT INTO organizations (id, code, legal_name, category, gstin, city, state, verification_status, credit_limit_paise, credit_used_paise)
       VALUES ('org-dev-123', 'DLR-123', 'GreenGrid Partner Enterprise', 'DEALER', '27AAACG1234A1Z5', 'Pune', 'Maharashtra', 'APPROVED', 250000000, 0)
       ON CONFLICT (id) DO NOTHING`
    );
    await opts.commercialDb.query(
      `INSERT INTO users (id, email, phone, full_name, password_hash, organization_id, role, email_verified, phone_verified)
       VALUES ('usr-dev-123', '123@gmail.com', '+91 98220 00123', 'Dev Partner User', $1, 'org-dev-123', 'DEALER', TRUE, TRUE)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, email_verified = TRUE, is_active = TRUE`,
      [pwHash]
    );
    await opts.commercialDb.query(
      `INSERT INTO memberships (id, user_id, organization_id, role, status)
       VALUES ('mem-dev-123', 'usr-dev-123', 'org-dev-123', 'DEALER', 'ACTIVE')
       ON CONFLICT (user_id, organization_id, role) DO NOTHING`
    );
    await opts.commercialDb.query(
      `INSERT INTO sales_allocations (id, allocation_date, channel, product_id, approved_pool_kg, reserved_kg, committed_kg, version, exchange_event_id)
       VALUES
         ('alc-dev-1', $1, 'BOTH', 'prod-cbg-std', 5000, 0, 0, 1, 'evt-seed-alc-1'),
         ('alc-dev-2', $2, 'BOTH', 'prod-cbg-std', 5000, 0, 0, 1, 'evt-seed-alc-2'),
         ('alc-dev-3', $3, 'BOTH', 'prod-cbg-std', 5000, 0, 0, 1, 'evt-seed-alc-3')
       ON CONFLICT (allocation_date, channel, product_id) DO NOTHING`,
      [today, d2, d3]
    );
  }

  if (opts.erpDb) {
    await opts.erpDb.query(
      `INSERT INTO employees (id, email, full_name, plant_id, role, password_hash, mfa_enabled, mfa_secret, is_active)
       VALUES ('emp-dev-123', '123@gmail.com', 'Plant Director & Admin', 'CBG_001', 'OWNER_DIRECTOR', $1, FALSE, 'DISABLED', TRUE)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, mfa_enabled = FALSE, is_active = TRUE`,
      [pwHash]
    );
    await opts.erpDb.query(
      `INSERT INTO production_batches (id, batch_ref, plant_id, production_date, shift, source_type, cbg_output_kg, uptime_pct, planned_capacity_kg, approval_status, entered_by, approved_by)
       VALUES ('bat-dev-today', 'BAT-DEV-TODAY', 'CBG_001', $1, 'FULL_DAY', 'VERIFIED_SENSOR', 9240, 96.8, 10000, 'APPROVED', '123@gmail.com', '123@gmail.com')
       ON CONFLICT (plant_id, production_date, shift) DO NOTHING`,
      [today]
    );
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(__dirname, '../../..');
  const commercialDb = createZoneDatabase({ zone: 'commercial', localDataDir: path.join(repoRoot, 'data', 'pg-commercial') });
  const erpDb = createZoneDatabase({ zone: 'internal-erp', localDataDir: path.join(repoRoot, 'data', 'pg-internal-erp') });
  await runZoneMigrations(commercialDb, path.join(repoRoot, 'databases', 'migrations', 'commercial'));
  await runZoneMigrations(erpDb, path.join(repoRoot, 'databases', 'migrations', 'internal-erp'));
  await ensureReferenceCatalog({ commercialDb, erpDb });
  await seedDevCredentials123({ commercialDb, erpDb });
  await commercialDb.close();
  await erpDb.close();
  console.log('Seeded 123@gmail.com / 123 across Commercial & Internal ERP databases.');
}
