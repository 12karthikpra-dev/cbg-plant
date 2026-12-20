import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import type { DbClient } from '@cbg/database';
import type { ExchangeEnvelope } from '@cbg/shared-schemas';
import { recordLedgerMovement } from '../services/inventory-ledger.js';

export function createErpExchangeRouter(opts: { db: DbClient; exchangeSecret: string }): Router {
  const router = Router();

  function requireSecret(req: Request, res: Response, next: NextFunction) {
    if (req.header('x-exchange-secret') !== opts.exchangeSecret) {
      return res.status(401).json({ error: 'UNAUTHORIZED_EXCHANGE' });
    }
    return next();
  }

  router.post('/exchange/inbox', requireSecret, async (req, res) => {
    const env = req.body as ExchangeEnvelope;
    if (!env?.eventId || !env?.eventType) {
      return res.status(400).json({ error: 'INVALID_ENVELOPE' });
    }

    const dup = await opts.db.query('SELECT event_id FROM inbox WHERE event_id = $1', [env.eventId]);
    if (dup.rows.length > 0) {
      return res.json({ status: 'DEDUPLICATED' });
    }

    await opts.db.withTransaction(async (tx) => {
      if (env.eventType === 'OrderConfirmed') {
        const p = env.payload as {
          orderRef: string;
          commercialOrderId: string;
          organizationId: string;
          productSku: string;
          committedKg: number;
          deliveryDate: string;
          deliveryMode: string;
          totalPaise: number;
        };
        await tx.query(
          `INSERT INTO confirmed_commercial_orders (id, order_ref, commercial_order_id, organization_id, product_sku, committed_kg, delivery_date, delivery_mode, total_paise, dispatch_status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'QUEUED')
           ON CONFLICT (order_ref) DO NOTHING`,
          [
            crypto.randomUUID(),
            p.orderRef,
            p.commercialOrderId,
            p.organizationId,
            p.productSku,
            Number(p.committedKg),
            p.deliveryDate,
            p.deliveryMode,
            Number(p.totalPaise),
          ]
        );
      }

      await tx.query('INSERT INTO inbox (event_id, event_type) VALUES ($1,$2) ON CONFLICT DO NOTHING', [
        env.eventId,
        env.eventType,
      ]);
    });

    if (env.eventType === 'OrderConfirmed') {
      const p = env.payload as { orderRef: string; committedKg: number; deliveryDate: string };
      await recordLedgerMovement(opts.db, {
        plantId: 'CBG_001',
        ledgerDate: p.deliveryDate,
        entryType: 'COMMITMENT',
        deltaKg: -Number(p.committedKg),
        referenceType: 'COMMERCIAL_ORDER',
        referenceId: p.orderRef,
        createdBy: 'BUSINESS_DATA_EXCHANGE',
        reason: `Commercial order ${p.orderRef} confirmed`,
      });
    }

    return res.json({ status: 'PROCESSED', eventId: env.eventId });
  });

  return router;
}
