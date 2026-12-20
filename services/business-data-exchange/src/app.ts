import crypto from 'node:crypto';
import express, { type Express } from 'express';
import cors from 'cors';
import {
  EXCHANGE_ALLOWLIST,
  FORBIDDEN_EXTERNAL_FIELDS,
  type ExchangeEnvelope,
  type ExchangeEventType,
} from '@cbg/shared-schemas';
import { exchangeEnvelopeSchema } from '@cbg/validation';
import { StructuredLogger, createCorrelationMiddleware } from '@cbg/logging';
import type { DbClient } from '@cbg/database';

export interface ExchangeAppOptions {
  db: DbClient;
  exchangeSecret: string;
  commercialInboxUrl?: string;
  erpInboxUrl?: string;
  maxRetries?: number;
  deliverFn?: (targetUrl: string, envelope: ExchangeEnvelope) => Promise<boolean>;
}

export function validateExchangeEnvelope(envelope: ExchangeEnvelope): { valid: boolean; reason?: string } {
  const parsed = exchangeEnvelopeSchema.safeParse(envelope);
  if (!parsed.success) {
    return {
      valid: false,
      reason: parsed.error.issues[0]?.message || 'Missing required envelope headers',
    };
  }

  const allowlist = EXCHANGE_ALLOWLIST[envelope.eventType as ExchangeEventType];
  if (!allowlist) {
    return { valid: false, reason: `Unsupported eventType: ${envelope.eventType}` };
  }

  const keys = Object.keys(envelope.payload);
  for (const key of keys) {
    if ((FORBIDDEN_EXTERNAL_FIELDS as readonly string[]).includes(key)) {
      return { valid: false, reason: `Forbidden industrial/internal field blocked by data contract: ${key}` };
    }
    if (!allowlist.includes(key)) {
      return { valid: false, reason: `Unapproved outbound schema field rejected: ${key}` };
    }
  }

  const serialized = JSON.stringify(envelope.payload);
  for (const forbidden of FORBIDDEN_EXTERNAL_FIELDS) {
    if (serialized.includes(`"${forbidden}"`)) {
      return { valid: false, reason: `Nested forbidden field detected: ${forbidden}` };
    }
  }

  return { valid: true };
}

export function createExchangeApp(opts: ExchangeAppOptions): {
  app: Express;
  processRetryQueue: () => Promise<number>;
} {
  const app = express();
  const logger = new StructuredLogger('business-data-exchange');
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(createCorrelationMiddleware(logger));

  const maxRetries = opts.maxRetries ?? 6;
  let defaultCommercialInbox = opts.commercialInboxUrl || 'http://localhost:4001/exchange/inbox';
  let defaultErpInbox = opts.erpInboxUrl || 'http://localhost:4002/exchange/inbox';

  const defaultDeliver = async (targetUrl: string, envelope: ExchangeEnvelope): Promise<boolean> => {
    try {
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-exchange-secret': opts.exchangeSecret,
        },
        body: JSON.stringify(envelope),
        signal: AbortSignal.timeout(5000),
      });
      return res.ok;
    } catch {
      return false;
    }
  };
  const deliver = opts.deliverFn ?? defaultDeliver;

  async function resolveTargetUrl(targetZone: 'COMMERCIAL_API' | 'INTERNAL_ERP'): Promise<string> {
    const row = await opts.db.query<{ inbox_url: string }>(
      'SELECT inbox_url FROM exchange_endpoints WHERE zone_name = $1',
      [targetZone]
    );
    if (row.rows[0]?.inbox_url) return row.rows[0].inbox_url;
    return targetZone === 'COMMERCIAL_API' ? defaultCommercialInbox : defaultErpInbox;
  }

  function requireSecret(req: express.Request, res: express.Response, next: express.NextFunction) {
    if (req.header('x-exchange-secret') !== opts.exchangeSecret) {
      return res.status(401).json({ error: 'UNAUTHORIZED_EXCHANGE', message: 'Invalid x-exchange-secret' });
    }
    return next();
  }

  async function processRetryQueue(): Promise<number> {
    const due = await opts.db.query<{
      id: string;
      event_id: string;
      event_type: ExchangeEventType;
      schema_version: '1.0';
      correlation_id: string;
      source: 'INTERNAL_ERP' | 'COMMERCIAL_API';
      target_zone: 'COMMERCIAL_API' | 'INTERNAL_ERP';
      payload: Record<string, unknown>;
      retry_count: number;
      max_retries: number;
      created_at: string;
    }>(
      `SELECT id, event_id, event_type, schema_version, correlation_id, source, target_zone, payload, retry_count, max_retries, created_at
       FROM exchange_events
       WHERE delivery_status = 'QUEUED_RETRY' AND (next_retry_at IS NULL OR next_retry_at <= NOW())
       ORDER BY created_at ASC LIMIT 50`
    );

    let processed = 0;
    for (const item of due.rows) {
      const targetUrl = await resolveTargetUrl(item.target_zone);
      const envelope: ExchangeEnvelope = {
        eventId: item.event_id,
        eventType: item.event_type,
        schemaVersion: item.schema_version,
        correlationId: item.correlation_id,
        timestamp: new Date(item.created_at).toISOString(),
        source: item.source,
        payload: typeof item.payload === 'string' ? JSON.parse(item.payload) : item.payload,
      };
      const ok = await deliver(targetUrl, envelope);
      processed += 1;

      if (ok) {
        await opts.db.query(
          `UPDATE exchange_events SET delivery_status = 'DELIVERED', delivered_at = NOW(), last_error = NULL WHERE id = $1`,
          [item.id]
        );
      } else {
        const nextCount = item.retry_count + 1;
        if (nextCount >= item.max_retries) {
          await opts.db.withTransaction(async (tx) => {
            await tx.query(
              `UPDATE exchange_events SET delivery_status = 'DEAD_LETTER', retry_count = $2, last_error = 'Max retries exhausted' WHERE id = $1`,
              [item.id, nextCount]
            );
            await tx.query(
              `INSERT INTO exchange_dead_letter (id, event_id, event_type, source, payload, failure_reason)
               VALUES ($1, $2, $3, $4, $5::jsonb, 'Max retries exhausted')
               ON CONFLICT (event_id) DO NOTHING`,
              [crypto.randomUUID(), item.event_id, item.event_type, item.source, JSON.stringify(envelope.payload)]
            );
          });
        } else {
          const backoffSec = Math.min(300, Math.pow(2, nextCount) * 2);
          const nextRetry = new Date(Date.now() + backoffSec * 1000).toISOString();
          await opts.db.query(
            `UPDATE exchange_events SET retry_count = $2, next_retry_at = $3, last_error = 'Target inbox unreachable' WHERE id = $1`,
            [item.id, nextCount, nextRetry]
          );
        }
      }
    }
    return processed;
  }

  app.get('/health', async (_req, res) => {
    const dbOk = await opts.db.healthCheck();
    res.status(dbOk ? 200 : 503).json({
      status: dbOk ? 'OK' : 'DEGRADED',
      service: 'business-data-exchange',
      dbMode: opts.db.mode,
    });
  });

  app.post('/exchange/register', requireSecret, async (req, res) => {
    const { service, inboxUrl } = req.body || {};
    if (service === 'COMMERCIAL_API' && typeof inboxUrl === 'string') {
      defaultCommercialInbox = inboxUrl;
      await opts.db.query(
        `INSERT INTO exchange_endpoints (zone_name, inbox_url, updated_at) VALUES ('COMMERCIAL_API', $1, NOW())
         ON CONFLICT (zone_name) DO UPDATE SET inbox_url = EXCLUDED.inbox_url, updated_at = NOW()`,
        [inboxUrl]
      );
    } else if (service === 'INTERNAL_ERP' && typeof inboxUrl === 'string') {
      defaultErpInbox = inboxUrl;
      await opts.db.query(
        `INSERT INTO exchange_endpoints (zone_name, inbox_url, updated_at) VALUES ('INTERNAL_ERP', $1, NOW())
         ON CONFLICT (zone_name) DO UPDATE SET inbox_url = EXCLUDED.inbox_url, updated_at = NOW()`,
        [inboxUrl]
      );
    } else {
      return res.status(400).json({ error: 'INVALID_ENDPOINT' });
    }
    return res.json({ status: 'REGISTERED', service, inboxUrl });
  });

  app.post('/exchange/publish', requireSecret, async (req, res) => {
    const envelope = req.body as ExchangeEnvelope;
    const validation = validateExchangeEnvelope(envelope);

    if (!validation.valid) {
      await opts.db.query(
        `INSERT INTO exchange_dead_letter (id, event_id, event_type, source, payload, failure_reason)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)
         ON CONFLICT (event_id) DO NOTHING`,
        [
          crypto.randomUUID(),
          envelope?.eventId || crypto.randomUUID(),
          envelope?.eventType || 'UNKNOWN',
          envelope?.source || 'UNKNOWN',
          JSON.stringify(envelope?.payload || {}),
          validation.reason || 'Schema validation failed',
        ]
      );
      return res.status(422).json({
        error: 'EXCHANGE_CONTRACT_VIOLATION',
        reason: validation.reason,
      });
    }

    const existing = await opts.db.query<{ delivery_status: string }>(
      'SELECT delivery_status FROM exchange_events WHERE event_id = $1',
      [envelope.eventId]
    );
    if (existing.rows.length > 0) {
      return res.status(200).json({
        status: 'DEDUPLICATED',
        eventId: envelope.eventId,
        deliveryStatus: existing.rows[0].delivery_status,
      });
    }

    const targetZone = envelope.source === 'INTERNAL_ERP' ? 'COMMERCIAL_API' : 'INTERNAL_ERP';
    const targetUrl = await resolveTargetUrl(targetZone);
    const delivered = await deliver(targetUrl, envelope);
    const deliveryStatus = delivered ? 'DELIVERED' : 'QUEUED_RETRY';
    const nextRetryAt = delivered ? null : new Date(Date.now() + 2000).toISOString();

    await opts.db.query(
      `INSERT INTO exchange_events (id, event_id, event_type, schema_version, correlation_id, source, target_zone, payload, delivery_status, retry_count, max_retries, next_retry_at, last_error, delivered_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,0,$10,$11,$12,$13)`,
      [
        crypto.randomUUID(),
        envelope.eventId,
        envelope.eventType,
        envelope.schemaVersion,
        envelope.correlationId,
        envelope.source,
        targetZone,
        JSON.stringify(envelope.payload),
        deliveryStatus,
        maxRetries,
        nextRetryAt,
        delivered ? null : 'Initial delivery failed; scheduled with exponential backoff',
        delivered ? new Date().toISOString() : null,
      ]
    );

    return res.status(delivered ? 200 : 202).json({
      status: deliveryStatus,
      eventId: envelope.eventId,
      targetZone,
    });
  });

  app.get('/exchange/status', async (_req, res) => {
    const counts = await opts.db.query<{ delivery_status: string; cnt: string }>(
      'SELECT delivery_status, COUNT(*)::text AS cnt FROM exchange_events GROUP BY delivery_status'
    );
    const map = Object.fromEntries(counts.rows.map((r) => [r.delivery_status, Number(r.cnt)]));
    const dlqCnt = await opts.db.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM exchange_dead_letter WHERE replayed_at IS NULL');
    const recent = await opts.db.query(
      `SELECT event_id, event_type, source, target_zone, delivery_status, retry_count, last_error, created_at, delivered_at
       FROM exchange_events ORDER BY created_at DESC LIMIT 25`
    );
    return res.json({
      deliveredCount: map.DELIVERED || 0,
      queuedRetryCount: map.QUEUED_RETRY || 0,
      deadLetterCount: Number(dlqCnt.rows[0]?.cnt || 0),
      recentEvents: recent.rows,
    });
  });

  app.get('/exchange/dlq', requireSecret, async (_req, res) => {
    const dlq = await opts.db.query(
      'SELECT * FROM exchange_dead_letter ORDER BY quarantined_at DESC LIMIT 50'
    );
    return res.json({ deadLetterEvents: dlq.rows });
  });

  app.post('/exchange/dlq/:eventId/replay', requireSecret, async (req, res) => {
    const { eventId } = req.params;
    const ev = await opts.db.query<{
      event_id: string;
      event_type: ExchangeEventType;
      schema_version: '1.0';
      correlation_id: string;
      source: 'INTERNAL_ERP' | 'COMMERCIAL_API';
      target_zone: 'COMMERCIAL_API' | 'INTERNAL_ERP';
      payload: Record<string, unknown>;
      created_at: string;
    }>('SELECT * FROM exchange_events WHERE event_id = $1', [eventId]);

    if (ev.rows.length === 0) {
      return res.status(404).json({ error: 'EVENT_NOT_FOUND' });
    }
    const row = ev.rows[0];
    const targetUrl = await resolveTargetUrl(row.target_zone);
    const envelope: ExchangeEnvelope = {
      eventId: row.event_id,
      eventType: row.event_type,
      schemaVersion: row.schema_version,
      correlationId: row.correlation_id,
      timestamp: new Date(row.created_at).toISOString(),
      source: row.source,
      payload: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
    };
    const ok = await deliver(targetUrl, envelope);
    if (!ok) {
      return res.status(502).json({ error: 'REPLAY_FAILED', message: 'Target inbox still unreachable' });
    }
    await opts.db.withTransaction(async (tx) => {
      await tx.query(
        `UPDATE exchange_events SET delivery_status = 'DELIVERED', delivered_at = NOW(), last_error = NULL WHERE event_id = $1`,
        [eventId]
      );
      await tx.query('UPDATE exchange_dead_letter SET replayed_at = NOW() WHERE event_id = $1', [eventId]);
    });
    return res.json({ status: 'REPLAYED', eventId });
  });

  app.post('/exchange/reconcile', requireSecret, async (_req, res) => {
    const deliveredOrders = await opts.db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM exchange_events WHERE event_type = 'OrderConfirmed' AND delivery_status = 'DELIVERED'`
    );
    const pendingOrders = await opts.db.query<{ event_id: string }>(
      `SELECT event_id FROM exchange_events WHERE event_type = 'OrderConfirmed' AND delivery_status != 'DELIVERED'`
    );
    const retried = await processRetryQueue();
    const status = pendingOrders.rows.length === 0 ? 'MATCHED' : 'DISCREPANCIES_FOUND';
    const runId = crypto.randomUUID();
    await opts.db.query(
      `INSERT INTO exchange_reconciliation_runs (id, commercial_orders_count, erp_orders_count, discrepancies_json, status)
       VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [
        runId,
        Number(deliveredOrders.rows[0].cnt) + pendingOrders.rows.length,
        Number(deliveredOrders.rows[0].cnt),
        JSON.stringify(pendingOrders.rows),
        status,
      ]
    );
    return res.json({ runId, status, retriedCount: retried, pendingCount: pendingOrders.rows.length });
  });

  return { app, processRetryQueue };
}
