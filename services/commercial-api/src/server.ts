import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '@cbg/configuration';
import { createZoneDatabase, runZoneMigrations } from '@cbg/database';
import { ensureReferenceCatalog } from '@cbg/database/src/seed.js';
import { seedDevCredentials123 } from '@cbg/database/src/seed-dev.js';
import { createCacheClient } from '@cbg/cache';
import { StructuredLogger } from '@cbg/logging';
import { createCommercialApp } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

async function start() {
  const cfg = loadConfig();
  const logger = new StructuredLogger('commercial-api');
  const port = Number(process.env.PORT || cfg.COMMERCIAL_PORT || 4001);

  const db = createZoneDatabase({
    zone: 'commercial',
    connectionString: cfg.COMMERCIAL_DATABASE_URL,
    localDataDir: path.join(repoRoot, 'data', 'pg-commercial'),
  });
  await runZoneMigrations(db, path.join(repoRoot, 'databases', 'migrations', 'commercial'));
  await ensureReferenceCatalog({ commercialDb: db });
  if (cfg.ALLOW_DEMO_SEED) {
    await seedDevCredentials123({ commercialDb: db });
  }

  const cache = createCacheClient(cfg.REDIS_URL);

  const { app, runReservationSweeper, flushOutbox } = createCommercialApp({
    db,
    cache,
    nodeEnv: cfg.NODE_ENV,
    jwtSecret: cfg.COMMERCIAL_JWT_SECRET || 'cbg-commercial-dev-secret-v2',
    exchangeSecret: cfg.EXCHANGE_SECRET || 'cbg-exchange-dev-bridge-secret-v2',
    exchangeBaseUrl: cfg.EXCHANGE_BASE_URL,
    frontendOrigin: cfg.FRONTEND_ORIGIN,
    paymentConfig: {
      nodeEnv: cfg.NODE_ENV,
      razorpayKeyId: cfg.RAZORPAY_KEY_ID,
      razorpayKeySecret: cfg.RAZORPAY_KEY_SECRET,
      razorpayWebhookSecret: cfg.RAZORPAY_WEBHOOK_SECRET,
      cashfreeAppId: cfg.CASHFREE_APP_ID,
      cashfreeSecretKey: cfg.CASHFREE_SECRET_KEY,
      sandboxWebhookSecret: cfg.PAYMENT_WEBHOOK_SECRET || 'cbg-sandbox-webhook-dev-secret-v2',
    },
    notificationConfig: {
      resendApiKey: cfg.RESEND_API_KEY,
      emailFrom: cfg.EMAIL_FROM,
      msg91AuthKey: cfg.MSG91_AUTH_KEY,
      whatsappAccessToken: cfg.WHATSAPP_ACCESS_TOKEN,
    },
  });

  if (cfg.EXCHANGE_BASE_URL) {
    const publicBase = process.env.RENDER_EXTERNAL_URL || cfg.COMMERCIAL_BASE_URL;
    fetch(`${cfg.EXCHANGE_BASE_URL}/exchange/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-exchange-secret': cfg.EXCHANGE_SECRET || 'cbg-exchange-dev-bridge-secret-v2',
      },
      body: JSON.stringify({ service: 'COMMERCIAL_API', inboxUrl: `${publicBase}/exchange/inbox` }),
    }).catch(() => {});
  }

  setInterval(() => {
    runReservationSweeper().catch((err) => logger.warn('sweeper_err', { message: String(err) }));
    flushOutbox().catch((err) => logger.warn('outbox_err', { message: String(err) }));
  }, 15_000);

  app.listen(port, '0.0.0.0', () => {
    logger.info('service_started', { port, dbMode: db.mode, cacheMode: cache.mode });
  });
}

start().catch((err) => {
  console.error('Failed to start commercial-api:', err);
  process.exit(1);
});
