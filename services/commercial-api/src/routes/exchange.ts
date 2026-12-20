import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import type { DbClient } from '@cbg/database';
import { deterministicId } from '@cbg/database/src/seed.js';
import type { ExchangeEnvelope } from '@cbg/shared-schemas';
import { hashPasswordArgon2id } from '@cbg/security';

export function createCommercialExchangeRouter(opts: {
  db: DbClient;
  exchangeSecret: string;
}): Router {
  const router = Router();

  function requireExchangeSecret(req: Request, res: Response, next: NextFunction) {
    if (req.header('x-exchange-secret') !== opts.exchangeSecret) {
      return res.status(401).json({ error: 'UNAUTHORIZED_EXCHANGE' });
    }
    return next();
  }

  router.post('/exchange/inbox', requireExchangeSecret, async (req, res) => {
    const env = req.body as ExchangeEnvelope;
    if (!env?.eventId || !env?.eventType) {
      return res.status(400).json({ error: 'INVALID_ENVELOPE' });
    }

    const dup = await opts.db.query('SELECT event_id FROM inbox WHERE event_id = $1', [env.eventId]);
    if (dup.rows.length > 0) {
      return res.json({ status: 'DEDUPLICATED' });
    }

    await opts.db.withTransaction(async (tx) => {
      if (env.eventType === 'AllocationApproved') {
        const p = env.payload as {
          allocationDate: string;
          channel: 'DIRECT' | 'BULK_CONTRACT' | 'BOTH';
          productSku: string;
          approvedPoolKg: number;
          version: number;
        };
        const prod = await tx.query<{ id: string }>('SELECT id FROM products WHERE sku = $1', [p.productSku || 'CBG-IS16087']);
        const productId = prod.rows[0]?.id || 'prod-cbg-std';

        const existing = await tx.query<{ id: string; version: number }>(
          'SELECT id, version FROM sales_allocations WHERE allocation_date = $1 AND channel = $2 AND product_id = $3 FOR UPDATE',
          [p.allocationDate, p.channel || 'BOTH', productId]
        );

        if (existing.rows[0]) {
          // Reject stale version overwriting newer allocation
          if (Number(p.version) <= existing.rows[0].version) {
            await tx.query('INSERT INTO inbox (event_id, event_type) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
              env.eventId,
              env.eventType,
            ]);
            return;
          }
          await tx.query(
            `UPDATE sales_allocations SET approved_pool_kg = $1, version = $2, exchange_event_id = $3, updated_at = NOW()
             WHERE id = $4`,
            [Number(p.approvedPoolKg), Number(p.version), env.eventId, existing.rows[0].id]
          );
        } else {
          await tx.query(
            `INSERT INTO sales_allocations (id, allocation_date, channel, product_id, approved_pool_kg, reserved_kg, committed_kg, version, exchange_event_id)
             VALUES ($1,$2,$3,$4,$5,0,0,$6,$7)`,
            [
              deterministicId('alc', `${p.allocationDate}:${p.channel}:${productId}`),
              p.allocationDate,
              p.channel || 'BOTH',
              productId,
              Number(p.approvedPoolKg),
              Number(p.version || 1),
              env.eventId,
            ]
          );
        }
      } else if (env.eventType === 'DispatchUpdated') {
        const p = env.payload as { orderRef: string; shipmentRef: string; status: string; estimatedDeliveryDate: string };
        const ord = await tx.query<{ id: string }>('SELECT id FROM orders WHERE order_ref = $1', [p.orderRef]);
        if (ord.rows[0]) {
          await tx.query(
            `INSERT INTO shipments (id, shipment_ref, order_id, status, estimated_delivery_date)
             VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (order_id) DO UPDATE SET status = EXCLUDED.status, estimated_delivery_date = EXCLUDED.estimated_delivery_date, updated_at = NOW()`,
            [crypto.randomUUID(), p.shipmentRef || `SHP-${p.orderRef}`, ord.rows[0].id, p.status, p.estimatedDeliveryDate]
          );
        }
      }

      await tx.query('INSERT INTO inbox (event_id, event_type) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
        env.eventId,
        env.eventType,
      ]);
    });

    return res.json({ status: 'PROCESSED', eventId: env.eventId });
  });

  // Protected Internal-ERP Admin Bridge
  router.get('/exchange/admin/data', requireExchangeSecret, async (_req, res) => {
    const [orgs, users, orders, supplierDeliveries, supplierPOs, shipments, invoices, pricing, products, settings, tickets] =
      await Promise.all([
        opts.db.query('SELECT * FROM organizations ORDER BY created_at DESC'),
        opts.db.query('SELECT id, email, phone, full_name, organization_id, role, email_verified, is_active, created_at FROM users ORDER BY created_at DESC'),
        opts.db.query(
          `SELECT o.*, org.legal_name AS organization_name, p.sku AS product_sku, p.name AS product_name
           FROM orders o
           JOIN organizations org ON org.id = o.organization_id
           JOIN products p ON p.id = o.product_id
           ORDER BY o.created_at DESC LIMIT 200`
        ),
        opts.db.query('SELECT * FROM feedstock_supplier_deliveries ORDER BY scheduled_date DESC'),
        opts.db.query('SELECT * FROM contracts ORDER BY created_at DESC'),
        opts.db.query('SELECT * FROM shipments ORDER BY updated_at DESC'),
        opts.db.query('SELECT * FROM invoices ORDER BY issued_at DESC'),
        opts.db.query('SELECT pr.*, p.sku FROM product_pricing pr JOIN products p ON p.id = pr.product_id'),
        opts.db.query('SELECT * FROM products ORDER BY sku ASC'),
        opts.db.query('SELECT * FROM commercial_settings'),
        opts.db.query('SELECT * FROM support_tickets ORDER BY created_at DESC'),
      ]);

    const brandSetting = settings.rows.find((s) => s.key === 'brand_config')?.value_json || {};
    return res.json({
      organizations: orgs.rows,
      users: users.rows,
      orders: orders.rows,
      supplierDeliveries: supplierDeliveries.rows,
      contracts: supplierPOs.rows,
      shipments: shipments.rows,
      invoices: invoices.rows,
      pricing: pricing.rows,
      products: products.rows,
      settings: brandSetting,
      supportTickets: tickets.rows,
    });
  });

  router.put('/exchange/admin/orders/:id/status', requireExchangeSecret, async (req, res) => {
    const { status, reason } = req.body || {};
    if (!status) return res.status(400).json({ error: 'STATUS_REQUIRED' });
    const ord = await opts.db.query<{ id: string; status: string }>('SELECT id, status FROM orders WHERE id = $1', [req.params.id]);
    if (!ord.rows[0]) return res.status(404).json({ error: 'ORDER_NOT_FOUND' });

    await opts.db.withTransaction(async (tx) => {
      await tx.query('UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2', [status, req.params.id]);
      await tx.query(
        `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, reason)
         VALUES ($1,$2,$3,$4,'INTERNAL_ADMIN',$5)`,
        [crypto.randomUUID(), req.params.id, ord.rows[0].status, status, reason || 'Updated via Internal ERP']
      );
    });
    return res.json({ updated: true, status });
  });

  router.post('/exchange/admin/deliveries', requireExchangeSecret, async (req, res) => {
    const { organizationId, material, expectedKg, scheduledDate, poRef } = req.body || {};
    if (!organizationId || !material || !expectedKg || !scheduledDate) {
      return res.status(400).json({ error: 'MISSING_DELIVERY_FIELDS' });
    }
    const id = `fdel-${crypto.randomUUID().slice(0, 8)}`;
    const deliveryRef = `FD-${Date.now().toString().slice(-6)}`;
    await opts.db.query(
      `INSERT INTO feedstock_supplier_deliveries (id, delivery_ref, po_ref, organization_id, material_category, expected_kg, scheduled_date, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'SCHEDULED')`,
      [id, deliveryRef, poRef || 'PO-ERP', organizationId, material, Number(expectedKg), scheduledDate]
    );
    return res.status(201).json({ id, deliveryRef });
  });

  router.put('/exchange/admin/deliveries/:id/status', requireExchangeSecret, async (req, res) => {
    const { status, receivedKg, moisturePct, weighbridgeTicketRef, settlementStatus } = req.body || {};
    await opts.db.query(
      `UPDATE feedstock_supplier_deliveries
       SET status = COALESCE($1, status),
           received_kg = COALESCE($2, received_kg),
           moisture_pct = COALESCE($3, moisture_pct),
           weighbridge_ticket_ref = COALESCE($4, weighbridge_ticket_ref),
           settlement_status = COALESCE($5, settlement_status)
       WHERE id = $6`,
      [status || null, receivedKg ?? null, moisturePct ?? null, weighbridgeTicketRef || null, settlementStatus || null, req.params.id]
    );
    return res.json({ updated: true });
  });

  router.post('/exchange/admin/accounts', requireExchangeSecret, async (req, res) => {
    const { fullName, companyName, email, phone, category, password, creditLimitPaise } = req.body || {};
    if (!fullName || !companyName || !email || !category || !password) {
      return res.status(400).json({ error: 'MISSING_FIELDS' });
    }
    const normalizedEmail = String(email).toLowerCase();
    const orgId = `org-${crypto.randomUUID().slice(0, 8)}`;
    const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
    const pwHash = await hashPasswordArgon2id(password);
    await opts.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO organizations (id, code, legal_name, category, verification_status, credit_limit_paise)
         VALUES ($1,$2,$3,$4,'APPROVED',$5)`,
        [orgId, `${category.slice(0, 3)}-${Math.floor(1000 + Math.random() * 9000)}`, companyName, category, Number(creditLimitPaise || 0)]
      );
      await tx.query(
        `INSERT INTO users (id, email, phone, full_name, password_hash, organization_id, role, email_verified)
         VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE)`,
        [userId, normalizedEmail, phone || null, fullName, pwHash, orgId, category]
      );
    });
    return res.status(201).json({ id: userId, organizationId: orgId, email: normalizedEmail });
  });

  router.put('/exchange/admin/accounts/:id', requireExchangeSecret, async (req, res) => {
    const { verificationStatus, creditLimitPaise, isActive } = req.body || {};
    const userRes = await opts.db.query<{ organization_id: string }>('SELECT organization_id FROM users WHERE id = $1', [req.params.id]);
    const orgId = userRes.rows[0]?.organization_id || req.params.id;
    await opts.db.query(
      `UPDATE organizations SET
         verification_status = COALESCE($1, verification_status),
         credit_limit_paise = COALESCE($2, credit_limit_paise),
         is_active = COALESCE($3, is_active),
         updated_at = NOW()
       WHERE id = $4`,
      [verificationStatus || null, creditLimitPaise ?? null, isActive ?? null, orgId]
    );
    if (typeof isActive === 'boolean') {
      await opts.db.query('UPDATE users SET is_active = $1 WHERE organization_id = $2', [isActive, orgId]);
    }
    return res.json({ updated: true });
  });

  router.put('/exchange/admin/pricing', requireExchangeSecret, async (req, res) => {
    const { productId = 'prod-cbg-std', standardRatePaise, dealerRatePaise, freightFlatPaise, bulkDiscountBps, gstRateBps } = req.body || {};
    await opts.db.query(
      `UPDATE product_pricing SET
         standard_rate_paise = COALESCE($1, standard_rate_paise),
         dealer_rate_paise = COALESCE($2, dealer_rate_paise),
         freight_flat_paise = COALESCE($3, freight_flat_paise),
         bulk_discount_bps = COALESCE($4, bulk_discount_bps),
         gst_rate_bps = COALESCE($5, gst_rate_bps)
       WHERE product_id = $6 AND is_active = TRUE`,
      [standardRatePaise ?? null, dealerRatePaise ?? null, freightFlatPaise ?? null, bulkDiscountBps ?? null, gstRateBps ?? null, productId]
    );
    return res.json({ updated: true });
  });

  router.put('/exchange/admin/settings', requireExchangeSecret, async (req, res) => {
    const { brandName, supportEmail, referencePricePaise } = req.body || {};
    if (referencePricePaise) {
      await opts.db.query(
        'UPDATE product_pricing SET standard_rate_paise = $1 WHERE product_id = $2 AND is_active = TRUE',
        [Number(referencePricePaise), 'prod-cbg-std']
      );
    }
    await opts.db.query(
      `INSERT INTO commercial_settings (key, value_json, updated_at)
       VALUES ('brand_config', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value_json = commercial_settings.value_json || EXCLUDED.value_json, updated_at = NOW()`,
      [JSON.stringify({ ...(brandName ? { brandName } : {}), ...(supportEmail ? { supportEmail } : {}) })]
    );
    return res.json({ updated: true });
  });

  return router;
}
