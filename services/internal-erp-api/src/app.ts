import crypto from 'node:crypto';
import express, { type Express } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import type { DbClient } from '@cbg/database';
import type { CacheClient } from '@cbg/cache';
import type { IndustrialMonitor } from '@cbg/industrial-integration';
import { StructuredLogger, createCorrelationMiddleware } from '@cbg/logging';
import { csrfProtection } from '@cbg/security';
import type { ExchangeEnvelope } from '@cbg/shared-schemas';
import { createInternalAuthRouter } from './routes/auth.js';
import { createErpOperationsRouter } from './routes/operations.js';
import { createErpExchangeRouter } from './routes/exchange.js';

export interface InternalErpAppOptions {
  db: DbClient;
  historianDb?: DbClient;
  cache: CacheClient;
  nodeEnv: string;
  jwtSecret: string;
  exchangeSecret: string;
  exchangeBaseUrl?: string;
  commercialBaseUrl?: string;
  frontendOrigin?: string;
  mlServiceUrl?: string;
  industrialMonitor: IndustrialMonitor;
  publishExchangeFn?: (envelope: ExchangeEnvelope) => Promise<void>;
}

export function createInternalErpApp(opts: InternalErpAppOptions): {
  app: Express;
  flushOutbox: () => Promise<number>;
} {
  const app = express();
  const logger = new StructuredLogger('internal-erp-api');

  app.use(
    cors({
      origin: opts.frontendOrigin ? opts.frontendOrigin.split(',').map((s) => s.trim()) : true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(createCorrelationMiddleware(logger));
  app.use(csrfProtection('cbg_erp_session'));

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
          headers: { 'Content-Type': 'application/json', 'x-exchange-secret': opts.exchangeSecret },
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
    const rows = await opts.db.query<{ id: string; payload: ExchangeEnvelope }>(
      'SELECT id, payload FROM outbox WHERE published_at IS NULL ORDER BY created_at ASC LIMIT 25'
    );
    let sent = 0;
    for (const r of rows.rows) {
      const env = typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload;
      try {
        const res = await fetch(`${opts.exchangeBaseUrl}/exchange/publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-exchange-secret': opts.exchangeSecret },
          body: JSON.stringify(env),
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) {
          await opts.db.query('UPDATE outbox SET published_at = NOW() WHERE id = $1', [r.id]);
          sent += 1;
        }
      } catch {
        await opts.db.query('UPDATE outbox SET retry_count = retry_count + 1 WHERE id = $1', [r.id]);
      }
    }
    return sent;
  }

  app.get('/health', async (_req, res) => {
    const dbOk = await opts.db.healthCheck();
    res.status(dbOk ? 200 : 503).json({
      status: dbOk ? 'OK' : 'DEGRADED',
      service: 'internal-erp-api',
      dbMode: opts.db.mode,
      industrialMode: opts.industrialMonitor.mode,
    });
  });

  app.use(createInternalAuthRouter({ db: opts.db, cache: opts.cache, jwtSecret: opts.jwtSecret, nodeEnv: opts.nodeEnv }));
  app.use(
    createErpOperationsRouter({
      db: opts.db,
      historianDb: opts.historianDb,
      jwtSecret: opts.jwtSecret,
      nodeEnv: opts.nodeEnv,
      industrialMonitor: opts.industrialMonitor,
      commercialBaseUrl: opts.commercialBaseUrl,
      exchangeSecret: opts.exchangeSecret,
      mlServiceUrl: opts.mlServiceUrl,
      publishExchange,
    })
  );
  app.use(createErpExchangeRouter({ db: opts.db, exchangeSecret: opts.exchangeSecret }));

  return { app, flushOutbox };
}
