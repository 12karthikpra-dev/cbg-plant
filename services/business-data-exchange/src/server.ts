import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '@cbg/configuration';
import { createZoneDatabase, runZoneMigrations } from '@cbg/database';
import { StructuredLogger } from '@cbg/logging';
import { createExchangeApp } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

async function start() {
  const cfg = loadConfig();
  const logger = new StructuredLogger('business-data-exchange');
  const port = Number(process.env.PORT || cfg.EXCHANGE_PORT || 4003);
  const exchangeSecret = cfg.EXCHANGE_SECRET || 'cbg-exchange-dev-bridge-secret-v2';

  const db = createZoneDatabase({
    zone: 'exchange',
    connectionString: cfg.EXCHANGE_DATABASE_URL,
    localDataDir: path.join(repoRoot, 'data', 'pg-exchange'),
  });

  await runZoneMigrations(db, path.join(repoRoot, 'databases', 'migrations', 'exchange'));

  const { app, processRetryQueue } = createExchangeApp({
    db,
    exchangeSecret,
    commercialInboxUrl: process.env.COMMERCIAL_INBOX_URL || `${cfg.COMMERCIAL_BASE_URL}/exchange/inbox`,
    erpInboxUrl: process.env.ERP_INBOX_URL || `${cfg.INTERNAL_ERP_BASE_URL}/exchange/inbox`,
  });

  setInterval(() => {
    processRetryQueue().catch((err) => logger.warn('retry_worker_error', { message: String(err) }));
  }, 4000);

  app.listen(port, '0.0.0.0', () => {
    logger.info('service_started', { port, dbMode: db.mode });
  });
}

start().catch((err) => {
  console.error('Failed to start business-data-exchange:', err);
  process.exit(1);
});
