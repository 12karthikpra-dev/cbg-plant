import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '@cbg/configuration';
import { createZoneDatabase, runZoneMigrations } from '@cbg/database';
import { ensureReferenceCatalog } from '@cbg/database/src/seed.js';
import { seedDevCredentials123 } from '@cbg/database/src/seed-dev.js';
import { createCacheClient } from '@cbg/cache';
import { StructuredLogger } from '@cbg/logging';
import { createIndustrialMonitor } from '@cbg/industrial-integration';
import { createInternalErpApp } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

async function start() {
  const cfg = loadConfig();
  const logger = new StructuredLogger('internal-erp-api');
  const port = Number(process.env.PORT || cfg.ERP_PORT || 4002);

  const erpDb = createZoneDatabase({
    zone: 'internal-erp',
    connectionString: cfg.ERP_DATABASE_URL,
    localDataDir: path.join(repoRoot, 'data', 'pg-internal-erp'),
  });
  const historianDb = createZoneDatabase({
    zone: 'historian',
    connectionString: cfg.HISTORIAN_DATABASE_URL,
    localDataDir: path.join(repoRoot, 'data', 'pg-historian'),
  });

  await runZoneMigrations(erpDb, path.join(repoRoot, 'databases', 'migrations', 'internal-erp'));
  await runZoneMigrations(historianDb, path.join(repoRoot, 'databases', 'migrations', 'historian'));
  await ensureReferenceCatalog({ erpDb, historianDb });
  if (cfg.ALLOW_DEMO_SEED) {
    await seedDevCredentials123({ erpDb });
  }

  const cache = createCacheClient(cfg.REDIS_URL);
  const industrialMonitor = createIndustrialMonitor({
    mode: cfg.INDUSTRIAL_DATA_MODE,
    gatewayUrl: cfg.INDUSTRIAL_GATEWAY_URL,
    historianDb,
  });
  industrialMonitor.startTicker(cfg.INDUSTRIAL_POLL_INTERVAL_MS);

  const { app, flushOutbox } = createInternalErpApp({
    db: erpDb,
    historianDb,
    cache,
    nodeEnv: cfg.NODE_ENV,
    jwtSecret: cfg.INTERNAL_JWT_SECRET || 'cbg-internal-erp-dev-secret-v2',
    exchangeSecret: cfg.EXCHANGE_SECRET || 'cbg-exchange-dev-bridge-secret-v2',
    exchangeBaseUrl: cfg.EXCHANGE_BASE_URL,
    commercialBaseUrl: cfg.COMMERCIAL_BASE_URL,
    frontendOrigin: cfg.FRONTEND_ORIGIN,
    mlServiceUrl: cfg.ML_SERVICE_URL,
    industrialMonitor,
  });

  if (cfg.EXCHANGE_BASE_URL) {
    const publicBase = process.env.RENDER_EXTERNAL_URL || cfg.INTERNAL_ERP_BASE_URL;
    fetch(`${cfg.EXCHANGE_BASE_URL}/exchange/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-exchange-secret': cfg.EXCHANGE_SECRET || 'cbg-exchange-dev-bridge-secret-v2',
      },
      body: JSON.stringify({ service: 'INTERNAL_ERP', inboxUrl: `${publicBase}/exchange/inbox` }),
    }).catch(() => {});
  }

  setInterval(() => {
    flushOutbox().catch((err) => logger.warn('outbox_err', { message: String(err) }));
  }, 15_000);

  app.listen(port, '0.0.0.0', () => {
    logger.info('service_started', {
      port,
      dbMode: erpDb.mode,
      industrialMode: industrialMonitor.mode,
    });
  });
}

start().catch((err) => {
  console.error('Failed to start internal-erp-api:', err);
  process.exit(1);
});
