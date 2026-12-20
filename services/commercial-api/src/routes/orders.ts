import crypto from 'node:crypto';
import { Router } from 'express';
import type { DbClient, DbTx } from '@cbg/database';
import {
  calculateOrderPricing,
  canTransitionOrder,
  type ExchangeEnvelope,
  type OrderStatus,
} from '@cbg/shared-schemas';
import {
  availabilityCheckSchema,
  createOrderSchema,
  enquirySchema,
  quotationRequestSchema,
} from '@cbg/validation';
import {
  createCommercialAuthMiddleware,
  recordCommercialAudit,
  type AuthenticatedCommercialRequest,
} from '../middleware/auth.js';
import type { PaymentGatewayAdapter, PaymentProviderName } from '../services/payments.js';
import type { NotificationService } from '../services/notifications.js';
import { streamInvoicePdf } from '../services/invoice-pdf.js';

export interface OrdersRouterDeps {
  db: DbClient;
  jwtSecret: string;
  payments: PaymentGatewayAdapter;
  notifications: NotificationService;
  publishExchange: (envelope: ExchangeEnvelope) => Promise<void>;
}

export async function getActivePricingRule(tx: DbTx | DbClient, productId: string) {
  const res = await tx.query<{
    standard_rate_paise: string;
    dealer_rate_paise: string;
    freight_flat_paise: string;
    bulk_discount_bps: number;
    gst_rate_bps: number;
  }>(
    `SELECT standard_rate_paise, dealer_rate_paise, freight_flat_paise, bulk_discount_bps, gst_rate_bps
     FROM product_pricing
     WHERE product_id = $1 AND is_active = TRUE
     ORDER BY effective_from DESC LIMIT 1`,
    [productId]
  );
  const row = res.rows[0];
  if (!row) {
    return {
      standardRatePaise: 6000,
      dealerRatePaise: 5800,
      freightFlatPaise: 250000,
      bulkDiscountBps: 0,
      gstRateBps: 500,
    };
  }
  return {
    standardRatePaise: Number(row.standard_rate_paise),
    dealerRatePaise: Number(row.dealer_rate_paise),
    freightFlatPaise: Number(row.freight_flat_paise),
    bulkDiscountBps: Number(row.bulk_discount_bps || 0),
    gstRateBps: Number(row.gst_rate_bps || 500),
  };
}

export async function expireOverdueReservations(
  db: DbClient,
  notifications?: NotificationService
): Promise<number> {
  const expired = await db.query<{
    res_id: string;
    order_id: string;
    order_ref: string;
    allocation_id: string;
    reserved_kg: number;
    created_by_user_id: string;
    organization_id: string;
  }>(
    `SELECT r.id AS res_id, r.order_id, o.order_ref, r.allocation_id, r.reserved_kg, o.created_by_user_id, o.organization_id
     FROM reservations r
     JOIN orders o ON o.id = r.order_id
     WHERE r.status = 'ACTIVE' AND r.expires_at <= NOW()`
  );

  let count = 0;
  for (const row of expired.rows) {
    await db.withTransaction(async (tx) => {
      const upd = await tx.query(
        `UPDATE reservations SET status = 'EXPIRED', released_at = NOW()
         WHERE id = $1 AND status = 'ACTIVE' RETURNING id`,
        [row.res_id]
      );
      if (upd.rows.length === 0) return;

      await tx.query(
        `UPDATE sales_allocations SET reserved_kg = GREATEST(0, reserved_kg - $1), updated_at = NOW()
         WHERE id = $2`,
        [row.reserved_kg, row.allocation_id]
      );
      await tx.query(
        `UPDATE orders SET status = 'RESERVATION_EXPIRED', updated_at = NOW()
         WHERE id = $1 AND status IN ('RESERVED', 'PAYMENT_PENDING')`,
        [row.order_id]
      );
      await tx.query(
        `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, reason)
         VALUES ($1, $2, 'RESERVED', 'RESERVATION_EXPIRED', 'SYSTEM_SWEEPER', '15-minute reservation window expired')`,
        [crypto.randomUUID(), row.order_id]
      );
      count += 1;
    });

    if (notifications) {
      await notifications.notify({
        userId: row.created_by_user_id,
        organizationId: row.organization_id,
        eventType: 'RESERVATION_EXPIRED',
        title: `Reservation expired for ${row.order_ref}`,
        body: `The 15-minute inventory hold for ${row.reserved_kg} kg expired and quantity was restored to commercial pool.`,
        dedupKey: `res-exp:${row.res_id}`,
      });
    }
  }
  return count;
}

export function createCommercialOrdersRouter(deps: OrdersRouterDeps): Router {
  const router = Router();
  const requireAuth = createCommercialAuthMiddleware(deps.db, deps.jwtSecret);

  // Public Catalog & Enquiries (Zero internal stock / telemetry exposure)
  router.get('/api/products', async (_req, res) => {
    const prods = await deps.db.query(
      `SELECT p.id, p.sku, p.name, p.grade, p.unit, p.min_order_kg, p.max_order_kg,
              COALESCE(pr.standard_rate_paise, p.base_rate_paise) AS standard_rate_paise,
              COALESCE(pr.dealer_rate_paise, p.base_rate_paise) AS dealer_rate_paise,
              COALESCE(pr.freight_flat_paise, 250000) AS freight_flat_paise,
              COALESCE(pr.bulk_discount_bps, 0) AS bulk_discount_bps,
              COALESCE(pr.gst_rate_bps, p.gst_rate_bps) AS gst_rate_bps
       FROM products p
       LEFT JOIN product_pricing pr ON pr.product_id = p.id AND pr.is_active = TRUE
       WHERE p.is_active = TRUE
       ORDER BY p.sku ASC`
    );
    return res.json({ products: prods.rows, pricingPolicy: 'Centralized server pricing engine active' });
  });

  router.post('/api/enquiries', async (req, res) => {
    const parsed = enquirySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
    }
    const id = `enq-${crypto.randomUUID().slice(0, 8)}`;
    await deps.db.query(
      `INSERT INTO enquiries (id, full_name, company_name, business_email, enquiry_type, summary, consent_accepted)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, parsed.data.fullName, parsed.data.companyName, parsed.data.businessEmail, parsed.data.enquiryType, parsed.data.summary, parsed.data.consentAccepted]
    );
    return res.status(201).json({
      id,
      message: 'Enquiry recorded. Our commercial sales engineering desk will respond within 1 business day.',
    });
  });

  router.get('/api/commercial/meta', (_req, res) => {
    return res.json({
      providers: deps.payments.getAvailableProviders(),
      reservationTtlMinutes: 15,
      supportedDeliveryModes: ['DELIVERY', 'PICKUP'],
    });
  });

  // Check Commercial Availability (Customers & Bulk Dealers ONLY — strictly omits physical stock & plant IDs)
  router.post(
    '/api/availability/check',
    requireAuth(['CUSTOMER', 'DEALER'], 'commercial:buy_cbg'),
    async (req: AuthenticatedCommercialRequest, res) => {
      const parsed = availabilityCheckSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
      }
      await expireOverdueReservations(deps.db, deps.notifications);

      const prodRes = await deps.db.query<{ id: string; sku: string; name: string; min_order_kg: number; max_order_kg: number }>(
        'SELECT id, sku, name, min_order_kg, max_order_kg FROM products WHERE sku = $1 AND is_active = TRUE',
        [parsed.data.product]
      );
      const prod = prodRes.rows[0];
      if (!prod) return res.status(404).json({ error: 'PRODUCT_NOT_FOUND' });

      if (parsed.data.requested_kg < prod.min_order_kg || parsed.data.requested_kg > prod.max_order_kg) {
        return res.status(400).json({
          error: 'QUANTITY_OUT_OF_RANGE',
          message: `Quantity must be between ${prod.min_order_kg} kg and ${prod.max_order_kg} kg.`,
        });
      }

      const allocRes = await deps.db.query<{
        approved_pool_kg: number;
        reserved_kg: number;
        committed_kg: number;
      }>(
        `SELECT approved_pool_kg, reserved_kg, committed_kg
         FROM sales_allocations
         WHERE allocation_date = $1 AND product_id = $2
         ORDER BY CASE WHEN channel = $3 THEN 0 WHEN channel = 'BOTH' THEN 1 ELSE 2 END LIMIT 1`,
        [parsed.data.delivery_date, prod.id, req.commercialUser!.role === 'DEALER' ? 'BULK_CONTRACT' : 'DIRECT']
      );

      const alloc = allocRes.rows[0];
      const remainingKg = alloc ? Math.max(0, alloc.approved_pool_kg - alloc.reserved_kg - alloc.committed_kg) : 0;

      if (!alloc || remainingKg < parsed.data.requested_kg) {
        return res.json({
          decision: 'NO_OFFER',
          reason: 'Requested quantity exceeds approved commercial dispatch pool for this date.',
          requested_kg: parsed.data.requested_kg,
          delivery_date: parsed.data.delivery_date,
        });
      }

      const contractRes = await deps.db.query<{ agreed_rate_paise: string }>(
        `SELECT agreed_rate_paise FROM contracts
         WHERE organization_id = $1 AND product_id = $2 AND status = 'ACTIVE'
           AND effective_from <= $3 AND effective_to >= $3
         LIMIT 1`,
        [req.commercialUser!.organizationId, prod.id, parsed.data.delivery_date]
      );

      const rule = await getActivePricingRule(deps.db, prod.id);
      const breakdown = calculateOrderPricing({
        rule,
        buyerRole: req.commercialUser!.role === 'DEALER' ? 'DEALER' : 'CUSTOMER',
        quantityKg: parsed.data.requested_kg,
        deliveryMode: parsed.data.mode,
        contractRatePaise: contractRes.rows[0] ? Number(contractRes.rows[0].agreed_rate_paise) : null,
      });

      return res.json({
        decision: 'OFFER_AVAILABLE',
        productSku: prod.sku,
        productName: prod.name,
        delivery_date: parsed.data.delivery_date,
        mode: parsed.data.mode,
        pricing: breakdown,
        reservationWindowMinutes: 15,
      });
    }
  );

  // Create Order + Atomic 15-min Inventory Hold
  router.post(
    '/api/orders',
    requireAuth(['CUSTOMER', 'DEALER'], 'commercial:buy_cbg'),
    async (req: AuthenticatedCommercialRequest, res) => {
      const parsed = createOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
      }
      await expireOverdueReservations(deps.db, deps.notifications);

      const data = parsed.data;
      const orgId = req.commercialUser!.organizationId;
      const idempotencyKey = data.idempotencyKey || crypto.randomUUID();

      // Idempotent replay return
      const existingOrder = await deps.db.query(
        'SELECT * FROM orders WHERE organization_id = $1 AND idempotency_key = $2',
        [orgId, idempotencyKey]
      );
      if (existingOrder.rows[0]) {
        return res.status(200).json({ order: existingOrder.rows[0], idempotentReplay: true });
      }

      const orgRes = await deps.db.query<{
        verification_status: string;
        credit_limit_paise: string;
        credit_used_paise: string;
      }>('SELECT verification_status, credit_limit_paise, credit_used_paise FROM organizations WHERE id = $1', [orgId]);
      const org = orgRes.rows[0];
      if (!org) return res.status(404).json({ error: 'ORG_NOT_FOUND' });

      if (data.useCredit && org.verification_status !== 'APPROVED') {
        return res.status(403).json({
          error: 'CREDIT_REQUIRES_APPROVAL',
          message: 'Business credit terms require approved organization verification.',
        });
      }

      const prodRes = await deps.db.query<{ id: string; sku: string; name: string; min_order_kg: number; max_order_kg: number }>(
        'SELECT id, sku, name, min_order_kg, max_order_kg FROM products WHERE sku = $1 AND is_active = TRUE',
        [data.productSku]
      );
      const prod = prodRes.rows[0];
      if (!prod) return res.status(404).json({ error: 'PRODUCT_NOT_FOUND' });
      if (data.requestedKg < prod.min_order_kg || data.requestedKg > prod.max_order_kg) {
        return res.status(400).json({
          error: 'QUANTITY_OUT_OF_RANGE',
          message: `Quantity must be between ${prod.min_order_kg} and ${prod.max_order_kg} kg.`,
        });
      }

      let addressPayload = data.deliveryAddress || null;
      if (!addressPayload && data.addressId) {
        const addrRes = await deps.db.query(
          'SELECT label, line1, city, state, pincode FROM saved_addresses WHERE id = $1 AND organization_id = $2',
          [data.addressId, orgId]
        );
        if (addrRes.rows[0]) addressPayload = addrRes.rows[0] as typeof addressPayload;
      }

      try {
        const created = await deps.db.withTransaction(async (tx) => {
          const allocRes = await tx.query<{
            id: string;
            approved_pool_kg: number;
            reserved_kg: number;
            committed_kg: number;
          }>(
            `SELECT id, approved_pool_kg, reserved_kg, committed_kg
             FROM sales_allocations
             WHERE allocation_date = $1 AND product_id = $2
             FOR UPDATE`,
            [data.deliveryDate, prod.id]
          );

          const alloc = allocRes.rows[0];
          const remaining = alloc ? alloc.approved_pool_kg - alloc.reserved_kg - alloc.committed_kg : 0;
          if (!alloc || remaining < data.requestedKg) {
            const err = new Error('INSUFFICIENT_COMMERCIAL_ALLOCATION');
            (err as Error & { statusCode?: number }).statusCode = 409;
            throw err;
          }

          const contractRes = await tx.query<{ agreed_rate_paise: string }>(
            `SELECT agreed_rate_paise FROM contracts
             WHERE organization_id = $1 AND product_id = $2 AND status = 'ACTIVE'
               AND effective_from <= $3 AND effective_to >= $3 LIMIT 1`,
            [orgId, prod.id, data.deliveryDate]
          );

          const rule = await getActivePricingRule(tx, prod.id);
          const pricing = calculateOrderPricing({
            rule,
            buyerRole: req.commercialUser!.role === 'DEALER' ? 'DEALER' : 'CUSTOMER',
            quantityKg: data.requestedKg,
            deliveryMode: data.deliveryMode,
            contractRatePaise: contractRes.rows[0] ? Number(contractRes.rows[0].agreed_rate_paise) : null,
          });

          // Credit limit check if buyer chooses approved business credit
          let orderStatus: OrderStatus = 'RESERVED';
          let paymentStatus = 'PENDING';
          if (data.useCredit) {
            const availableCredit = Number(org.credit_limit_paise) - Number(org.credit_used_paise);
            if (availableCredit < pricing.totalPaise) {
              const err = new Error('CREDIT_LIMIT_EXCEEDED');
              (err as Error & { statusCode?: number }).statusCode = 409;
              throw err;
            }
            orderStatus = 'CONFIRMED';
            paymentStatus = 'AUTHORIZED';
          }

          const orderId = `ord-${crypto.randomUUID().slice(0, 8)}`;
          const orderRef = `CBG-ORD-${Date.now().toString().slice(-6)}${crypto.randomInt(10, 99)}`;
          const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

          if (data.useCredit) {
            await tx.query(
              `UPDATE sales_allocations SET committed_kg = committed_kg + $1, updated_at = NOW() WHERE id = $2`,
              [data.requestedKg, alloc.id]
            );
            await tx.query(
              `UPDATE organizations SET credit_used_paise = credit_used_paise + $1, updated_at = NOW() WHERE id = $2`,
              [pricing.totalPaise, orgId]
            );
          } else {
            await tx.query(
              `UPDATE sales_allocations SET reserved_kg = reserved_kg + $1, updated_at = NOW() WHERE id = $2`,
              [data.requestedKg, alloc.id]
            );
          }

          await tx.query(
            `INSERT INTO orders (id, order_ref, organization_id, created_by_user_id, product_id, delivery_mode, delivery_date, delivery_address_json, requested_kg, unit_rate_paise, subtotal_paise, freight_paise, discount_paise, tax_paise, total_paise, status, payment_status, reservation_expires_at, is_recurring, recurrence_interval, idempotency_key)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
            [
              orderId,
              orderRef,
              orgId,
              req.commercialUser!.userId,
              prod.id,
              data.deliveryMode,
              data.deliveryDate,
              addressPayload ? JSON.stringify(addressPayload) : null,
              data.requestedKg,
              pricing.unitRatePaise,
              pricing.subtotalPaise,
              pricing.freightPaise,
              pricing.discountPaise,
              pricing.taxPaise,
              pricing.totalPaise,
              orderStatus,
              paymentStatus,
              data.useCredit ? null : expiresAt,
              data.isRecurring,
              data.recurrenceInterval || null,
              idempotencyKey,
            ]
          );

          await tx.query(
            `INSERT INTO order_items (id, order_id, product_id, quantity_kg, unit_rate_paise, discount_paise, tax_paise, line_total_paise)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [crypto.randomUUID(), orderId, prod.id, data.requestedKg, pricing.unitRatePaise, pricing.discountPaise, pricing.taxPaise, pricing.totalPaise]
          );

          const resId = `res-${crypto.randomUUID().slice(0, 8)}`;
          await tx.query(
            `INSERT INTO reservations (id, order_id, allocation_id, reserved_kg, status, expires_at)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [resId, orderId, alloc.id, data.requestedKg, data.useCredit ? 'CONVERTED' : 'ACTIVE', expiresAt]
          );

          await tx.query(
            `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, reason)
             VALUES ($1,$2,'DRAFT',$3,$4,$5)`,
            [crypto.randomUUID(), orderId, orderStatus, req.commercialUser!.email, data.useCredit ? 'Confirmed against approved credit limit' : '15-minute inventory reservation created']
          );

          let invoiceRef: string | null = null;
          if (data.useCredit) {
            invoiceRef = `INV-${Date.now().toString().slice(-6)}${crypto.randomInt(10, 99)}`;
            await tx.query(
              `INSERT INTO invoices (id, invoice_ref, order_id, organization_id, billable_kg, subtotal_paise, freight_paise, discount_paise, gst_paise, total_paise)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
              [
                `inv-${crypto.randomUUID().slice(0, 8)}`,
                invoiceRef,
                orderId,
                orgId,
                data.requestedKg,
                pricing.subtotalPaise,
                pricing.freightPaise,
                pricing.discountPaise,
                pricing.taxPaise,
                pricing.totalPaise,
              ]
            );
          }

          return {
            id: orderId,
            orderRef,
            status: orderStatus,
            paymentStatus,
            expiresAt: data.useCredit ? null : expiresAt,
            pricing,
            invoiceRef,
            deliveryDate: data.deliveryDate,
            deliveryMode: data.deliveryMode,
            requestedKg: data.requestedKg,
          };
        });

        if (created.status === 'CONFIRMED') {
          await deps.publishExchange({
            eventId: crypto.randomUUID(),
            eventType: 'OrderConfirmed',
            schemaVersion: '1.0',
            correlationId: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
            source: 'COMMERCIAL_API',
            payload: {
              orderRef: created.orderRef,
              commercialOrderId: created.id,
              organizationId: orgId,
              productSku: prod.sku,
              committedKg: data.requestedKg,
              deliveryDate: data.deliveryDate,
              deliveryMode: data.deliveryMode,
              totalPaise: created.pricing.totalPaise,
            },
          });
        }

        await deps.notifications.notify({
          userId: req.commercialUser!.userId,
          organizationId: orgId,
          recipientEmail: req.commercialUser!.email,
          eventType: created.status === 'CONFIRMED' ? 'ORDER_CONFIRMED' : 'RESERVATION_CREATED',
          title: `Order ${created.orderRef} ${created.status === 'CONFIRMED' ? 'confirmed' : 'reserved'}`,
          body: `${data.requestedKg} kg of ${prod.name} scheduled for ${data.deliveryDate}. Total ₹${(created.pricing.totalPaise / 100).toLocaleString('en-IN')}.`,
          dedupKey: `ord-create:${created.id}`,
        });

        return res.status(201).json({ order: created, pricing: created.pricing });
      } catch (err) {
        const status = (err as Error & { statusCode?: number }).statusCode || 500;
        return res.status(status).json({ error: (err as Error).message });
      }
    }
  );

  // Create Server Payment Order (Razorpay / Cashfree / Isolated Sandbox Test)
  router.post(
    '/api/payments/create',
    requireAuth(['CUSTOMER', 'DEALER'], 'commercial:buy_cbg'),
    async (req: AuthenticatedCommercialRequest, res) => {
      const { orderId, provider } = req.body || {};
      if (!orderId) return res.status(400).json({ error: 'ORDER_ID_REQUIRED' });
      await expireOverdueReservations(deps.db, deps.notifications);

      const ordRes = await deps.db.query<{
        id: string;
        order_ref: string;
        organization_id: string;
        total_paise: string;
        status: string;
        reservation_expires_at: string | null;
      }>('SELECT * FROM orders WHERE id = $1 AND organization_id = $2', [orderId, req.commercialUser!.organizationId]);
      const order = ordRes.rows[0];
      if (!order) return res.status(404).json({ error: 'ORDER_NOT_FOUND' });

      if (order.status === 'RESERVATION_EXPIRED' || (order.reservation_expires_at && new Date(order.reservation_expires_at).getTime() <= Date.now())) {
        return res.status(409).json({
          error: 'RESERVATION_EXPIRED',
          message: '15-minute reservation expired. Please check availability and place a fresh reservation.',
        });
      }
      if (!['RESERVED', 'PAYMENT_PENDING', 'PAYMENT_FAILED'].includes(order.status)) {
        return res.status(409).json({ error: 'ORDER_NOT_PAYABLE', message: `Order in status ${order.status} cannot accept payment.` });
      }

      const created = await deps.payments.createServerOrder({
        preferredProvider: provider as PaymentProviderName | undefined,
        orderId: order.id,
        orderRef: order.order_ref,
        amountPaise: Number(order.total_paise),
      });

      if (!created.configured) {
        return res.status(503).json({
          error: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
          provider: created.provider,
          message: created.disabledReason,
        });
      }

      await deps.db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO payments (id, order_id, provider, provider_order_id, amount_paise, currency, status)
           VALUES ($1, $2, $3, $4, $5, 'INR', 'PROCESSING')`,
          [crypto.randomUUID(), order.id, created.provider, created.providerOrderId, created.amountPaise]
        );
        await tx.query(
          `UPDATE orders SET status = 'PAYMENT_PENDING', payment_status = 'PROCESSING', updated_at = NOW() WHERE id = $1`,
          [order.id]
        );
      });

      return res.json({
        orderId: order.id,
        orderRef: order.order_ref,
        payment: created,
      });
    }
  );

  // Payment Webhook Verification (Signature Verified, Amount/Currency Checked, Deduplicated)
  router.post('/api/payments/webhook', async (req, res) => {
    const provider = String(req.header('x-payment-provider') || req.body?.provider || 'SANDBOX_TEST').toUpperCase() as PaymentProviderName;
    const signature = String(req.header('x-webhook-signature') || req.header('x-razorpay-signature') || '');
    const rawPayload = JSON.stringify(req.body || {});

    const verified = deps.payments.verifyWebhookSignature({ provider, rawPayload, signatureHeader: signature });
    if (!verified) {
      await recordCommercialAudit(deps.db, {
        actorRole: 'WEBHOOK',
        action: 'PAYMENT_WEBHOOK_SIGNATURE_INVALID',
        targetResource: String(req.body?.orderId || 'unknown'),
        outcome: 'DENY',
        metadata: { provider },
      });
      return res.status(401).json({ error: 'INVALID_WEBHOOK_SIGNATURE' });
    }

    const { providerEventId, orderId, amountPaise, currency = 'INR', status, refundId } = req.body || {};
    if (!providerEventId || !orderId || !status) {
      return res.status(400).json({ error: 'INVALID_WEBHOOK_PAYLOAD' });
    }

    // Duplicate webhook deduplication
    const dup = await deps.db.query('SELECT id FROM payment_events WHERE provider_event_id = $1', [providerEventId]);
    if (dup.rows.length > 0) {
      return res.status(200).json({ status: 'DEDUPLICATED', providerEventId });
    }

    try {
      const outcome = await deps.db.withTransaction(async (tx) => {
        const ordRes = await tx.query<{
          id: string;
          order_ref: string;
          organization_id: string;
          created_by_user_id: string;
          product_id: string;
          requested_kg: number;
          delivery_date: string;
          delivery_mode: 'DELIVERY' | 'PICKUP';
          subtotal_paise: string;
          freight_paise: string;
          discount_paise: string;
          tax_paise: string;
          total_paise: string;
          status: string;
        }>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);

        const order = ordRes.rows[0];
        if (!order) {
          const e = new Error('ORDER_NOT_FOUND');
          (e as Error & { statusCode?: number }).statusCode = 404;
          throw e;
        }

        if (currency !== 'INR') {
          const e = new Error('CURRENCY_MISMATCH');
          (e as Error & { statusCode?: number }).statusCode = 422;
          throw e;
        }

        const expectedTotal = Number(order.total_paise);
        const paidAmt = Number(amountPaise || 0);

        // Refund confirmation webhook
        if (status === 'REFUNDED') {
          await tx.query(
            `INSERT INTO payment_events (id, order_id, provider, provider_event_id, amount_paise, currency, signature_verified, status, raw_payload)
             VALUES ($1,$2,$3,$4,$5,'INR',TRUE,'REFUNDED',$6::jsonb)`,
            [crypto.randomUUID(), order.id, provider, providerEventId, paidAmt || expectedTotal, rawPayload]
          );
          await tx.query(
            `UPDATE refunds SET status = 'CONFIRMED', provider_refund_id = COALESCE($2, provider_refund_id), confirmed_at = NOW()
             WHERE order_id = $1 AND status = 'REFUND_PENDING'`,
            [order.id, refundId || null]
          );
          await tx.query(
            `UPDATE orders SET status = 'REFUNDED', payment_status = 'REFUNDED', updated_at = NOW() WHERE id = $1`,
            [order.id]
          );
          await tx.query(
            `INSERT INTO credit_notes (id, credit_note_ref, order_id, organization_id, amount_paise, reason)
             VALUES ($1,$2,$3,$4,$5,'Confirmed refund credit note')
             ON CONFLICT (credit_note_ref) DO NOTHING`,
            [crypto.randomUUID(), `CN-${order.order_ref}`, order.id, order.organization_id, paidAmt || expectedTotal]
          );
          return { status: 'REFUNDED', order };
        }

        if (status === 'FAILED') {
          await tx.query(
            `INSERT INTO payment_events (id, order_id, provider, provider_event_id, amount_paise, currency, signature_verified, status, raw_payload)
             VALUES ($1,$2,$3,$4,$5,'INR',TRUE,'FAILED',$6::jsonb)`,
            [crypto.randomUUID(), order.id, provider, providerEventId, paidAmt || expectedTotal, rawPayload]
          );
          await tx.query(
            `UPDATE orders SET status = 'PAYMENT_FAILED', payment_status = 'FAILED', updated_at = NOW() WHERE id = $1`,
            [order.id]
          );
          return { status: 'PAYMENT_FAILED', order };
        }

        // Captured / Authorized payment
        if (paidAmt <= 0) {
          const e = new Error('INVALID_AMOUNT');
          (e as Error & { statusCode?: number }).statusCode = 422;
          throw e;
        }

        const isPartial = paidAmt < expectedTotal;
        await tx.query(
          `INSERT INTO payment_events (id, order_id, provider, provider_event_id, amount_paise, currency, signature_verified, status, raw_payload)
           VALUES ($1,$2,$3,$4,$5,'INR',TRUE,$6,$7::jsonb)`,
          [crypto.randomUUID(), order.id, provider, providerEventId, paidAmt, isPartial ? 'PARTIALLY_PAID' : 'PAID', rawPayload]
        );

        if (isPartial) {
          await tx.query(
            `UPDATE orders SET payment_status = 'PARTIALLY_PAID', updated_at = NOW() WHERE id = $1`,
            [order.id]
          );
          return { status: 'PARTIALLY_PAID', order };
        }

        if (paidAmt !== expectedTotal) {
          const e = new Error('AMOUNT_MISMATCH');
          (e as Error & { statusCode?: number }).statusCode = 422;
          throw e;
        }

        const resv = await tx.query<{ id: string; allocation_id: string; status: string; expires_at: string }>(
          'SELECT id, allocation_id, status, expires_at FROM reservations WHERE order_id = $1 FOR UPDATE',
          [order.id]
        );
        const reservation = resv.rows[0];
        if (!reservation || reservation.status === 'EXPIRED' || (reservation.status === 'ACTIVE' && new Date(reservation.expires_at).getTime() <= Date.now())) {
          const e = new Error('RESERVATION_EXPIRED_BEFORE_CAPTURE');
          (e as Error & { statusCode?: number }).statusCode = 409;
          throw e;
        }

        await tx.query(`UPDATE reservations SET status = 'CONVERTED' WHERE id = $1`, [reservation.id]);
        await tx.query(
          `UPDATE sales_allocations
           SET reserved_kg = GREATEST(0, reserved_kg - $1), committed_kg = committed_kg + $1, updated_at = NOW()
           WHERE id = $2`,
          [order.requested_kg, reservation.allocation_id]
        );
        await tx.query(
          `UPDATE orders SET status = 'CONFIRMED', payment_status = 'PAID', reservation_expires_at = NULL, updated_at = NOW() WHERE id = $1`,
          [order.id]
        );
        await tx.query(
          `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, reason)
           VALUES ($1,$2,$3,'CONFIRMED','PAYMENT_WEBHOOK',$4)`,
          [crypto.randomUUID(), order.id, order.status, `Verified payment ${providerEventId}`]
        );

        const invRef = `INV-${order.order_ref.replace('CBG-ORD-', '')}`;
        await tx.query(
          `INSERT INTO invoices (id, invoice_ref, order_id, organization_id, billable_kg, subtotal_paise, freight_paise, discount_paise, gst_paise, total_paise)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (order_id) DO NOTHING`,
          [
            `inv-${crypto.randomUUID().slice(0, 8)}`,
            invRef,
            order.id,
            order.organization_id,
            order.requested_kg,
            Number(order.subtotal_paise),
            Number(order.freight_paise),
            Number(order.discount_paise),
            Number(order.tax_paise),
            Number(order.total_paise),
          ]
        );

        const prodRow = await tx.query<{ sku: string }>('SELECT sku FROM products WHERE id = $1', [order.product_id]);
        return {
          status: 'CONFIRMED',
          order,
          invoiceRef: invRef,
          productSku: prodRow.rows[0]?.sku || 'CBG-IS16087',
          paidAmt,
        };
      });

      if (outcome.status === 'CONFIRMED') {
        await deps.publishExchange({
          eventId: crypto.randomUUID(),
          eventType: 'OrderConfirmed',
          schemaVersion: '1.0',
          correlationId: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          source: 'COMMERCIAL_API',
          payload: {
            orderRef: outcome.order.order_ref,
            commercialOrderId: outcome.order.id,
            organizationId: outcome.order.organization_id,
            productSku: outcome.productSku!,
            committedKg: outcome.order.requested_kg,
            deliveryDate: outcome.order.delivery_date,
            deliveryMode: outcome.order.delivery_mode,
            totalPaise: Number(outcome.order.total_paise),
          },
        });
        await deps.publishExchange({
          eventId: crypto.randomUUID(),
          eventType: 'PaymentSettled',
          schemaVersion: '1.0',
          correlationId: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          source: 'COMMERCIAL_API',
          payload: {
            orderRef: outcome.order.order_ref,
            invoiceRef: outcome.invoiceRef!,
            settledPaise: outcome.paidAmt!,
            currency: 'INR',
          },
        });
        await deps.notifications.notify({
          userId: outcome.order.created_by_user_id,
          organizationId: outcome.order.organization_id,
          eventType: 'PAYMENT_CONFIRMED',
          title: `Payment confirmed for ${outcome.order.order_ref}`,
          body: `Invoice ${outcome.invoiceRef} generated for ${outcome.order.requested_kg} kg CBG.`,
          dedupKey: `pay-conf:${providerEventId}`,
        });
      }

      return res.status(200).json({ status: outcome.status, providerEventId, invoiceRef: outcome.invoiceRef });
    } catch (err) {
      const statusCode = (err as Error & { statusCode?: number }).statusCode || 500;
      return res.status(statusCode).json({ error: (err as Error).message });
    }
  });

  // Cancel Order & Restore Inventory / Initiate Refund
  router.post(
    '/api/orders/:id/cancel',
    requireAuth(['CUSTOMER', 'DEALER'], 'commercial:view_own_orders'),
    async (req: AuthenticatedCommercialRequest, res) => {
      const reason = String(req.body?.reason || 'Cancelled by buyer').trim();
      try {
        const result = await deps.db.withTransaction(async (tx) => {
          const ordRes = await tx.query<{
            id: string;
            order_ref: string;
            organization_id: string;
            requested_kg: number;
            total_paise: string;
            status: string;
            payment_status: string;
          }>('SELECT * FROM orders WHERE id = $1 AND organization_id = $2 FOR UPDATE', [
            req.params.id,
            req.commercialUser!.organizationId,
          ]);
          const order = ordRes.rows[0];
          if (!order) {
            const e = new Error('ORDER_NOT_FOUND');
            (e as Error & { statusCode?: number }).statusCode = 404;
            throw e;
          }
          if (!canTransitionOrder(order.status, 'CANCELLED')) {
            const e = new Error(`INVALID_STATE_TRANSITION_FROM_${order.status}`);
            (e as Error & { statusCode?: number }).statusCode = 409;
            throw e;
          }

          const resv = await tx.query<{ id: string; allocation_id: string; status: string }>(
            'SELECT id, allocation_id, status FROM reservations WHERE order_id = $1 FOR UPDATE',
            [order.id]
          );
          if (resv.rows[0]) {
            const r = resv.rows[0];
            if (r.status === 'ACTIVE') {
              await tx.query(
                `UPDATE sales_allocations SET reserved_kg = GREATEST(0, reserved_kg - $1), updated_at = NOW() WHERE id = $2`,
                [order.requested_kg, r.allocation_id]
              );
              await tx.query(`UPDATE reservations SET status = 'RELEASED', released_at = NOW() WHERE id = $1`, [r.id]);
            } else if (r.status === 'CONVERTED') {
              await tx.query(
                `UPDATE sales_allocations SET committed_kg = GREATEST(0, committed_kg - $1), updated_at = NOW() WHERE id = $2`,
                [order.requested_kg, r.allocation_id]
              );
              await tx.query(`UPDATE reservations SET status = 'RELEASED', released_at = NOW() WHERE id = $1`, [r.id]);
            }
          }

          const wasPaid = order.payment_status === 'PAID';
          const nextStatus = wasPaid ? 'REFUND_PENDING' : 'CANCELLED';
          const nextPayStatus = wasPaid ? 'REFUND_PENDING' : order.payment_status;

          await tx.query(
            `UPDATE orders SET status = $1, payment_status = $2, cancelled_reason = $3, updated_at = NOW() WHERE id = $4`,
            [nextStatus, nextPayStatus, reason, order.id]
          );
          await tx.query(
            `INSERT INTO order_status_history (id, order_id, from_status, to_status, changed_by, reason)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [crypto.randomUUID(), order.id, order.status, nextStatus, req.commercialUser!.email, reason]
          );

          let refundRef: string | null = null;
          if (wasPaid) {
            refundRef = `RFD-${order.order_ref.replace('CBG-ORD-', '')}`;
            await tx.query(
              `INSERT INTO refunds (id, order_id, refund_ref, amount_paise, reason, status, initiated_by)
               VALUES ($1,$2,$3,$4,$5,'REFUND_PENDING',$6)`,
              [crypto.randomUUID(), order.id, refundRef, Number(order.total_paise), reason, req.commercialUser!.email]
            );
          }

          return { id: order.id, orderRef: order.order_ref, status: nextStatus, paymentStatus: nextPayStatus, refundRef };
        });

        return res.json({ order: result, inventoryRestored: true });
      } catch (err) {
        return res.status((err as Error & { statusCode?: number }).statusCode || 500).json({ error: (err as Error).message });
      }
    }
  );

  // Buyer Orders, Timeline, Invoices & PDFs
  router.get('/api/orders/me', requireAuth(['CUSTOMER', 'DEALER'], 'commercial:view_own_orders'), async (req: AuthenticatedCommercialRequest, res) => {
    await expireOverdueReservations(deps.db, deps.notifications);
    const search = String(req.query.q || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || '').trim().toUpperCase();
    const rows = await deps.db.query(
      `SELECT o.*, p.sku AS product_sku, p.name AS product_name
       FROM orders o
       JOIN products p ON p.id = o.product_id
       WHERE o.organization_id = $1
       ORDER BY o.created_at DESC LIMIT 100`,
      [req.commercialUser!.organizationId]
    );
    const filtered = rows.rows.filter((r) => {
      const okQ = !search || String(r.order_ref).toLowerCase().includes(search) || String(r.product_name).toLowerCase().includes(search);
      const okS = !statusFilter || statusFilter === 'ALL' || String(r.status) === statusFilter;
      return okQ && okS;
    });
    return res.json({ orders: filtered });
  });

  router.get('/api/orders/:id', requireAuth(['CUSTOMER', 'DEALER'], 'commercial:view_own_orders'), async (req: AuthenticatedCommercialRequest, res) => {
    const row = await deps.db.query(
      `SELECT o.*, p.sku AS product_sku, p.name AS product_name
       FROM orders o JOIN products p ON p.id = o.product_id
       WHERE o.id = $1 AND o.organization_id = $2`,
      [req.params.id, req.commercialUser!.organizationId]
    );
    if (!row.rows[0]) return res.status(404).json({ error: 'ORDER_NOT_FOUND' });
    const history = await deps.db.query('SELECT * FROM order_status_history WHERE order_id = $1 ORDER BY created_at ASC', [
      req.params.id,
    ]);
    const refunds = await deps.db.query('SELECT * FROM refunds WHERE order_id = $1 ORDER BY created_at DESC', [req.params.id]);
    return res.json({ order: row.rows[0], timeline: history.rows, refunds: refunds.rows });
  });

  router.get('/api/invoices/me', requireAuth(['CUSTOMER', 'DEALER'], 'commercial:view_own_orders'), async (req: AuthenticatedCommercialRequest, res) => {
    const rows = await deps.db.query(
      `SELECT i.*, o.order_ref, o.delivery_date, o.payment_status
       FROM invoices i JOIN orders o ON o.id = i.order_id
       WHERE i.organization_id = $1 ORDER BY i.issued_at DESC`,
      [req.commercialUser!.organizationId]
    );
    return res.json({ invoices: rows.rows });
  });

  router.get('/api/invoices/:id/pdf', requireAuth(['CUSTOMER', 'DEALER'], 'commercial:view_own_orders'), async (req: AuthenticatedCommercialRequest, res) => {
    const inv = await deps.db.query<{
      invoice_ref: string;
      issued_at: string;
      billable_kg: number;
      subtotal_paise: string;
      freight_paise: string;
      discount_paise: string;
      gst_paise: string;
      total_paise: string;
      order_ref: string;
      unit_rate_paise: string;
      product_name: string;
      legal_name: string;
      gstin: string | null;
      city: string | null;
      state: string | null;
    }>(
      `SELECT i.*, o.order_ref, o.unit_rate_paise, p.name AS product_name, org.legal_name, org.gstin, org.city, org.state
       FROM invoices i
       JOIN orders o ON o.id = i.order_id
       JOIN products p ON p.id = o.product_id
       JOIN organizations org ON org.id = i.organization_id
       WHERE i.id = $1 AND i.organization_id = $2`,
      [req.params.id, req.commercialUser!.organizationId]
    );
    const row = inv.rows[0];
    if (!row) return res.status(404).json({ error: 'INVOICE_NOT_FOUND' });

    streamInvoicePdf(res, {
      invoiceRef: row.invoice_ref,
      orderRef: row.order_ref,
      issuedAt: row.issued_at,
      buyerName: row.legal_name,
      buyerGstin: row.gstin,
      buyerAddress: [row.city, row.state].filter(Boolean).join(', '),
      productName: row.product_name,
      quantityKg: row.billable_kg,
      unitRatePaise: Number(row.unit_rate_paise),
      subtotalPaise: Number(row.subtotal_paise),
      freightPaise: Number(row.freight_paise),
      discountPaise: Number(row.discount_paise),
      gstPaise: Number(row.gst_paise),
      totalPaise: Number(row.total_paise),
      gstRateBps: 500,
    });
  });

  router.get('/api/shipments/me', requireAuth(['CUSTOMER', 'DEALER'], 'commercial:view_own_orders'), async (req: AuthenticatedCommercialRequest, res) => {
    const rows = await deps.db.query(
      `SELECT s.*, o.order_ref, o.delivery_date
       FROM shipments s JOIN orders o ON o.id = s.order_id
       WHERE o.organization_id = $1 ORDER BY s.updated_at DESC`,
      [req.commercialUser!.organizationId]
    );
    return res.json({ shipments: rows.rows });
  });

  router.post('/api/shipments/:id/acknowledge', requireAuth(['CUSTOMER', 'DEALER'], 'commercial:view_own_orders'), async (req: AuthenticatedCommercialRequest, res) => {
    const sh = await deps.db.query<{ id: string; order_id: string }>(
      `SELECT s.id, s.order_id FROM shipments s JOIN orders o ON o.id = s.order_id
       WHERE s.id = $1 AND o.organization_id = $2`,
      [req.params.id, req.commercialUser!.organizationId]
    );
    if (!sh.rows[0]) return res.status(404).json({ error: 'SHIPMENT_NOT_FOUND' });
    await deps.db.withTransaction(async (tx) => {
      await tx.query(`UPDATE shipments SET status = 'DELIVERED', actual_delivery_at = NOW(), updated_at = NOW() WHERE id = $1`, [
        sh.rows[0].id,
      ]);
      await tx.query(`UPDATE orders SET status = 'COMPLETED', updated_at = NOW() WHERE id = $1`, [sh.rows[0].order_id]);
    });
    return res.json({ acknowledged: true });
  });

  router.get('/api/contracts/me', requireAuth(['CUSTOMER', 'DEALER'], 'commercial:view_own_orders'), async (req: AuthenticatedCommercialRequest, res) => {
    const rows = await deps.db.query('SELECT * FROM contracts WHERE organization_id = $1 ORDER BY created_at DESC', [
      req.commercialUser!.organizationId,
    ]);
    return res.json({ contracts: rows.rows });
  });

  router.get('/api/quotations/me', requireAuth(['CUSTOMER', 'DEALER'], 'commercial:view_own_orders'), async (req: AuthenticatedCommercialRequest, res) => {
    const rows = await deps.db.query('SELECT * FROM quotations WHERE organization_id = $1 ORDER BY created_at DESC', [
      req.commercialUser!.organizationId,
    ]);
    return res.json({ quotations: rows.rows });
  });

  router.post('/api/quotations', requireAuth(['CUSTOMER', 'DEALER'], 'commercial:buy_cbg'), async (req: AuthenticatedCommercialRequest, res) => {
    const parsed = quotationRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
    const prod = await deps.db.query<{ id: string }>('SELECT id FROM products WHERE sku = $1', [parsed.data.productSku]);
    const productId = prod.rows[0]?.id || 'prod-cbg-std';
    const rule = await getActivePricingRule(deps.db, productId);
    const pricing = calculateOrderPricing({
      rule,
      buyerRole: req.commercialUser!.role === 'DEALER' ? 'DEALER' : 'CUSTOMER',
      quantityKg: parsed.data.requestedKg,
      deliveryMode: 'DELIVERY',
    });
    const id = `qte-${crypto.randomUUID().slice(0, 8)}`;
    const quoteRef = `QTE-${Date.now().toString().slice(-6)}`;
    const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
    await deps.db.query(
      `INSERT INTO quotations (id, quote_ref, organization_id, product_id, requested_kg, frequency, quoted_rate_paise, freight_paise, gst_paise, total_paise, notes, status, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'QUOTED',$12)`,
      [
        id,
        quoteRef,
        req.commercialUser!.organizationId,
        productId,
        parsed.data.requestedKg,
        parsed.data.frequency,
        pricing.unitRatePaise,
        pricing.freightPaise,
        pricing.taxPaise,
        pricing.totalPaise,
        parsed.data.notes || null,
        expiresAt,
      ]
    );
    return res.status(201).json({ id, quoteRef, pricing, expiresAt });
  });

  // Support Tickets (all external categories)
  router.post('/api/support', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    const { subject, description, orderRef, priority } = req.body || {};
    if (!subject || !description) return res.status(400).json({ error: 'SUBJECT_AND_DESCRIPTION_REQUIRED' });
    const id = `tkt-${crypto.randomUUID().slice(0, 8)}`;
    await deps.db.query(
      `INSERT INTO support_tickets (id, organization_id, created_by_user_id, order_ref, subject, description, priority, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'OPEN')`,
      [id, req.commercialUser!.organizationId, req.commercialUser!.userId, orderRef || null, subject, description, priority || 'NORMAL']
    );
    return res.status(201).json({ id, status: 'OPEN' });
  });

  router.get('/api/support/me', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    const rows = await deps.db.query(
      'SELECT * FROM support_tickets WHERE organization_id = $1 ORDER BY created_at DESC',
      [req.commercialUser!.organizationId]
    );
    return res.json({ tickets: rows.rows });
  });

  return router;
}
