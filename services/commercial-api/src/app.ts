import crypto from 'node:crypto';
import express, { type Express } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import type { DbClient } from '@cbg/database';
import type { CacheClient } from '@cbg/cache';
import { StructuredLogger, createCorrelationMiddleware } from '@cbg/logging';
import { csrfProtection } from '@cbg/security';
import type { ExchangeEnvelope } from '@cbg/shared-schemas';
import { PaymentGatewayAdapter, type PaymentConfig } from './services/payments.js';
import { NotificationService, type NotificationChannelConfig } from './services/notifications.js';
import { createCommercialAuthRouter } from './routes/auth.js';
import { createCommercialOrdersRouter, expireOverdueReservations } from './routes/orders.js';
import { createCommercialVendorsRouter } from './routes/vendors.js';
import { createCommercialExchangeRouter } from './routes/exchange.js';

export interface CommercialAppOptions {
  db: DbClient;
  cache: CacheClient;
  nodeEnv: string;
  jwtSecret: string;
  exchangeSecret: string;
  exchangeBaseUrl?: string;
  frontendOrigin?: string;
  paymentConfig: PaymentConfig;
  notificationConfig: NotificationChannelConfig;
  publishExchangeFn?: (envelope: ExchangeEnvelope) => Promise<void>;
}

export function createCommercialApp(opts: CommercialAppOptions): {
  app: Express;
  payments: PaymentGatewayAdapter;
  runReservationSweeper: () => Promise<number>;
  flushOutbox: () => Promise<number>;
} {
  const app = express();
  const logger = new StructuredLogger('commercial-api');

  app.use(
    cors({
      origin: opts.frontendOrigin ? opts.frontendOrigin.split(',').map((s) => s.trim()) : true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(createCorrelationMiddleware(logger));
  app.use(csrfProtection('cbg_com_session'));

  const payments = new PaymentGatewayAdapter(opts.paymentConfig);
  const notifications = new NotificationService(opts.db, opts.notificationConfig);

  const publishExchange =
    opts.publishExchangeFn ??
    (async (envelope: ExchangeEnvelope) => {
      await opts.db.query(
        `INSERT INTO outbox (id, event_id, event_type, schema_version, correlation_id, payload)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT (event_id) DO NOTHING`,
        [
          crypto.randomUUID(),
          envelope.eventId,
          envelope.eventType,
          envelope.schemaVersion,
          envelope.correlationId,
          JSON.stringify(envelope),
        ]
      );
      if (!opts.exchangeBaseUrl) return;
      try {
        const res = await fetch(`${opts.exchangeBaseUrl}/exchange/publish`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-exchange-secret': opts.exchangeSecret,
          },
          body: JSON.stringify(envelope),
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) {
          await opts.db.query('UPDATE outbox SET published_at = NOW() WHERE event_id = $1', [envelope.eventId]);
        }
      } catch (err) {
        await opts.db.query(
          'UPDATE outbox SET retry_count = retry_count + 1, last_error = $1 WHERE event_id = $2',
          [String(err), envelope.eventId]
        );
      }
    });

  async function flushOutbox(): Promise<number> {
    if (!opts.exchangeBaseUrl) return 0;
    const pending = await opts.db.query<{ id: string; event_id: string; payload: ExchangeEnvelope }>(
      `SELECT id, event_id, payload FROM outbox WHERE published_at IS NULL ORDER BY created_at ASC LIMIT 25`
    );
    let sent = 0;
    for (const row of pending.rows) {
      const env = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
      try {
        const res = await fetch(`${opts.exchangeBaseUrl}/exchange/publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-exchange-secret': opts.exchangeSecret },
          body: JSON.stringify(env),
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) {
          await opts.db.query('UPDATE outbox SET published_at = NOW() WHERE id = $1', [row.id]);
          sent += 1;
        }
      } catch {
        await opts.db.query('UPDATE outbox SET retry_count = retry_count + 1 WHERE id = $1', [row.id]);
      }
    }
    return sent;
  }

  app.get('/health', async (_req, res) => {
    const dbOk = await opts.db.healthCheck();
    res.status(dbOk ? 200 : 503).json({
      status: dbOk ? 'OK' : 'DEGRADED',
      service: 'commercial-api',
      dbMode: opts.db.mode,
      cacheMode: opts.cache.mode,
      providers: payments.getAvailableProviders(),
    });
  });
  app.get('/api/health', async (_req, res) => {
    const dbOk = await opts.db.healthCheck();
    res.status(dbOk ? 200 : 503).json({ status: dbOk ? 'OK' : 'DEGRADED', service: 'commercial-api' });
  });

  app.use(
    createCommercialAuthRouter({
      db: opts.db,
      cache: opts.cache,
      jwtSecret: opts.jwtSecret,
      nodeEnv: opts.nodeEnv,
      notifications,
    })
  );
  app.use(
    createCommercialOrdersRouter({
      db: opts.db,
      jwtSecret: opts.jwtSecret,
      payments,
      notifications,
      publishExchange,
    })
  );
  app.use(createCommercialVendorsRouter({ db: opts.db, jwtSecret: opts.jwtSecret }));
  app.use(createCommercialExchangeRouter({ db: opts.db, exchangeSecret: opts.exchangeSecret }));

  return {
    app,
    payments,
    runReservationSweeper: () => expireOverdueReservations(opts.db, notifications),
    flushOutbox,
  };
}
