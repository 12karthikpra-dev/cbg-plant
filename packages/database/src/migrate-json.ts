import fs from 'node:fs';
import crypto from 'node:crypto';
import type { DbClient } from './index.js';
import { deterministicId } from './seed.js';

export interface MigrationVerificationReport {
  zone: 'commercial' | 'internal-erp';
  sourceFile: string;
  sourceDeleted: false;
  counts: Record<string, { source: number; migrated: number; matched: boolean }>;
  financialTotals: Record<string, { sourcePaise: number; migratedPaise: number; matched: boolean }>;
  verified: boolean;
}

/**
 * Non-destructive migration from legacy commercial-db.json into PostgreSQL.
 * Never modifies or deletes the source JSON file.
 */
export async function migrateCommercialJsonToDb(
  jsonPath: string,
  db: DbClient
): Promise<MigrationVerificationReport> {
  if (!fs.existsSync(jsonPath)) {
    throw new Error(`Source JSON file not found: ${jsonPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));

  const orgs = raw.organizations || [];
  const users = raw.users || [];
  const products = raw.products || [];
  const allocations = raw.allocations || [];
  const orders = raw.orders || [];
  const invoices = raw.invoices || [];
  const shipments = raw.shipments || [];
  const quotations = raw.quotations || [];
  const contracts = raw.contracts || [];
  const supplierDeliveries = raw.supplierDeliveries || [];
  const supportTickets = raw.supportTickets || [];

  await db.withTransaction(async (tx) => {
    for (const o of orgs) {
      await tx.query(
        `INSERT INTO organizations (id, code, legal_name, category, gstin, city, state, verification_status, credit_limit_paise, credit_used_paise)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
        [
          o.id,
          o.code || o.id.toUpperCase(),
          o.legalName,
          o.category,
          o.gstin || null,
          o.city || null,
          o.state || null,
          o.verificationStatus || 'PENDING_REVIEW',
          Number(o.creditLimitPaise || 0),
          Number(o.creditUsedPaise || 0),
        ]
      );
    }

    for (const u of users) {
      const legacyHash = u.passwordHash?.startsWith('$') ? u.passwordHash : `legacy_sha256:${u.passwordHash || ''}`;
      await tx.query(
        `INSERT INTO users (id, email, phone, full_name, password_hash, organization_id, role, email_verified, phone_verified)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (email) DO NOTHING`,
        [
          u.id,
          String(u.email).toLowerCase(),
          u.phone || null,
          u.fullName,
          legacyHash,
          u.organizationId,
          u.role,
          Boolean(u.otpVerified ?? true),
          Boolean(u.otpVerified ?? false),
        ]
      );
      await tx.query(
        `INSERT INTO memberships (id, user_id, organization_id, role, status)
         VALUES ($1,$2,$3,$4,'ACTIVE') ON CONFLICT (user_id, organization_id, role) DO NOTHING`,
        [deterministicId('mem', `${u.id}:${u.organizationId}:${u.role}`), u.id, u.organizationId, u.role]
      );
    }

    for (const p of products) {
      await tx.query(
        `INSERT INTO products (id, sku, name, grade, unit, min_order_kg, max_order_kg, base_rate_paise, gst_rate_bps)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (sku) DO NOTHING`,
        [
          p.id,
          p.sku,
          p.name,
          p.grade || 'Standard',
          p.unit || 'kg',
          Number(p.minOrderKg || 50),
          Number(p.maxOrderKg || 10000),
          Number(p.baseRatePaise || 6000),
          Number(p.gstRateBps ?? 500),
        ]
      );
    }

    const prodBySku = await tx.query<{ id: string; sku: string }>('SELECT id, sku FROM products');
    const skuMap = new Map(prodBySku.rows.map((r) => [r.sku, r.id]));

    for (const a of allocations) {
      const productId = skuMap.get(a.productSku) || 'prod-cbg-std';
      await tx.query(
        `INSERT INTO sales_allocations (id, allocation_date, channel, product_id, approved_pool_kg, reserved_kg, committed_kg, version, exchange_event_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (allocation_date, channel, product_id) DO NOTHING`,
        [
          a.id || deterministicId('alc', `${a.allocationDate}:${a.channel}`),
          a.allocationDate,
          a.channel || 'BOTH',
          productId,
          Number(a.approvedPoolKg || 0),
          Number(a.reservedKg || 0),
          Number(a.committedKg || 0),
          Number(a.version || 1),
          a.exchangeEventId || crypto.randomUUID(),
        ]
      );
    }

    const firstUserByOrg = new Map<string, string>();
    for (const u of users) {
      if (!firstUserByOrg.has(u.organizationId)) firstUserByOrg.set(u.organizationId, u.id);
    }

    for (const o of orders) {
      const productId = skuMap.get(o.productSku) || 'prod-cbg-std';
      const userId = firstUserByOrg.get(o.organizationId) || users[0]?.id;
      if (!userId) continue;
      const subtotal = Number(o.unitRatePaise || 6000) * Number(o.requestedKg || 0);
      await tx.query(
        `INSERT INTO orders (id, order_ref, organization_id, created_by_user_id, product_id, delivery_mode, delivery_date, requested_kg, unit_rate_paise, subtotal_paise, freight_paise, tax_paise, total_paise, status, payment_status, idempotency_key, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         ON CONFLICT (order_ref) DO NOTHING`,
        [
          o.id,
          o.orderRef,
          o.organizationId,
          userId,
          productId,
          o.deliveryMode || 'DELIVERY',
          o.deliveryDate,
          Number(o.requestedKg),
          Number(o.unitRatePaise),
          subtotal,
          Number(o.freightPaise || 0),
          Number(o.taxPaise || 0),
          Number(o.totalPaise),
          o.status,
          o.paymentStatus === 'CAPTURED' || o.paymentStatus === 'PAID' ? 'PAID' : 'PENDING',
          o.idempotencyKey || o.orderRef,
          o.createdAt || new Date().toISOString(),
          o.updatedAt || o.createdAt || new Date().toISOString(),
        ]
      );
    }

    for (const inv of invoices) {
      await tx.query(
        `INSERT INTO invoices (id, invoice_ref, order_id, organization_id, billable_kg, subtotal_paise, gst_paise, total_paise, issued_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (invoice_ref) DO NOTHING`,
        [
          inv.id,
          inv.invoiceRef,
          inv.orderId,
          inv.organizationId,
          Number(inv.billableKg),
          Number(inv.subtotalPaise),
          Number(inv.gstPaise),
          Number(inv.totalPaise),
          inv.issuedAt || new Date().toISOString(),
        ]
      );
    }

    for (const sh of shipments) {
      await tx.query(
        `INSERT INTO shipments (id, shipment_ref, order_id, transporter_org_id, vehicle_reg, status, estimated_delivery_date, timeline_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) ON CONFLICT (shipment_ref) DO NOTHING`,
        [
          sh.id,
          sh.shipmentRef,
          sh.orderId,
          sh.transporterOrgId || null,
          sh.vehicleNumber || null,
          sh.status || 'SCHEDULED',
          sh.estimatedDeliveryDate || null,
          JSON.stringify(sh.milestones || []),
        ]
      );
    }

    for (const q of quotations) {
      await tx.query(
        `INSERT INTO quotations (id, quote_ref, organization_id, product_id, requested_kg, frequency, quoted_rate_paise, status, version, created_at)
         VALUES ($1,$2,$3,'prod-cbg-std',$4,$5,$6,$7,$8,$9) ON CONFLICT (quote_ref) DO NOTHING`,
        [
          q.id,
          q.quoteRef,
          q.organizationId,
          Number(q.requestedKg),
          q.frequency || 'MONTHLY',
          Number(q.quotedRatePaise || 5800),
          q.status || 'QUOTED',
          Number(q.version || 1),
          q.createdAt || new Date().toISOString(),
        ]
      );
    }

    for (const c of contracts) {
      await tx.query(
        `INSERT INTO contracts (id, organization_id, contract_ref, product_id, agreed_rate_paise, monthly_commitment_kg, effective_from, effective_to, status)
         VALUES ($1,$2,$3,'prod-cbg-std',$4,$5,$6,$7,$8) ON CONFLICT (contract_ref) DO NOTHING`,
        [
          c.id,
          c.organizationId,
          c.contractRef,
          Number(c.agreedRatePaise),
          Number(c.monthlyCommitmentKg),
          c.effectiveFrom,
          c.effectiveTo,
          c.status || 'ACTIVE',
        ]
      );
    }

    for (const d of supplierDeliveries) {
      await tx.query(
        `INSERT INTO feedstock_supplier_deliveries (id, delivery_ref, po_ref, organization_id, material_category, expected_kg, scheduled_date, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (delivery_ref) DO NOTHING`,
        [
          d.id,
          d.deliveryId || d.id,
          d.poRef || 'PO-MIGRATED',
          d.organizationId,
          d.material,
          Number(d.quantityKg),
          d.scheduledDate,
          d.status || 'SCHEDULED',
        ]
      );
    }

    for (const t of supportTickets) {
      await tx.query(
        `INSERT INTO support_tickets (id, organization_id, subject, description, status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        [t.id, t.organizationId, t.subject, t.description, t.status || 'OPEN', t.createdAt || new Date().toISOString()]
      );
    }
  });

  // Verify counts & financial sums
  const orgCnt = (await db.query<{ c: string }>('SELECT COUNT(*)::text AS c FROM organizations')).rows[0].c;
  const ordStats = (await db.query<{ c: string; s: string }>('SELECT COUNT(*)::text AS c, COALESCE(SUM(total_paise),0)::text AS s FROM orders')).rows[0];
  const invStats = (await db.query<{ c: string; s: string }>('SELECT COUNT(*)::text AS c, COALESCE(SUM(total_paise),0)::text AS s FROM invoices')).rows[0];

  const srcOrderSum = orders.reduce((acc: number, o: { totalPaise?: number }) => acc + Number(o.totalPaise || 0), 0);
  const srcInvSum = invoices.reduce((acc: number, i: { totalPaise?: number }) => acc + Number(i.totalPaise || 0), 0);

  const counts = {
    organizations: { source: orgs.length, migrated: Number(orgCnt), matched: Number(orgCnt) >= orgs.length },
    orders: { source: orders.length, migrated: Number(ordStats.c), matched: Number(ordStats.c) >= orders.length },
    invoices: { source: invoices.length, migrated: Number(invStats.c), matched: Number(invStats.c) >= invoices.length },
  };
  const financialTotals = {
    ordersTotalPaise: { sourcePaise: srcOrderSum, migratedPaise: Number(ordStats.s), matched: Number(ordStats.s) === srcOrderSum },
    invoicesTotalPaise: { sourcePaise: srcInvSum, migratedPaise: Number(invStats.s), matched: Number(invStats.s) === srcInvSum },
  };

  return {
    zone: 'commercial',
    sourceFile: jsonPath,
    sourceDeleted: false,
    counts,
    financialTotals,
    verified:
      Object.values(counts).every((c) => c.matched) &&
      Object.values(financialTotals).every((f) => f.matched),
  };
}

/**
 * Non-destructive migration from legacy internal-erp-db.json into Internal ERP PostgreSQL.
 */
export async function migrateErpJsonToDb(
  jsonPath: string,
  db: DbClient
): Promise<MigrationVerificationReport> {
  if (!fs.existsSync(jsonPath)) {
    throw new Error(`Source JSON file not found: ${jsonPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));

  const staff = raw.staff || [];
  const manualProd = raw.manualProduction || [];
  const allocs = raw.allocationReleases || [];
  const confOrders = raw.confirmedCommercialOrders || [];
  const auditLogs = raw.auditLogs || [];
  const expensesObj = raw.expensesMonthlyPaise || {};
  const phys = raw.physicalInventory;

  await db.withTransaction(async (tx) => {
    for (const s of staff) {
      const legacyHash = s.passwordHash?.startsWith('$') ? s.passwordHash : `legacy_sha256:${s.passwordHash || ''}`;
      const totpSecret = s.mfaSecret || crypto.randomBytes(20).toString('hex');
      await tx.query(
        `INSERT INTO employees (id, email, full_name, plant_id, role, password_hash, mfa_enabled, mfa_secret, is_active, token_version)
         VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7,$8,$9) ON CONFLICT (email) DO NOTHING`,
        [
          s.id,
          String(s.email).toLowerCase(),
          s.fullName,
          s.plantId || 'CBG_001',
          s.role,
          legacyHash,
          totpSecret,
          Boolean(s.isActive ?? true),
          Number(s.tokenVersion || 1),
        ]
      );
    }

    for (const p of manualProd) {
      await tx.query(
        `INSERT INTO production_batches (id, batch_ref, plant_id, production_date, shift, source_type, cbg_output_kg, uptime_pct, planned_capacity_kg, approval_status, entered_by, approved_by, updated_at)
         VALUES ($1,$2,'CBG_001',$3,'FULL_DAY','MANUAL',$4,$5,10000,'APPROVED',$6,$6,$7)
         ON CONFLICT (plant_id, production_date, shift) DO NOTHING`,
        [
          deterministicId('bat', `CBG_001:${p.date}:FULL_DAY`),
          `BAT-${String(p.date).replace(/-/g, '')}-MIG`,
          p.date,
          Number(p.cbgOutputKg || 0),
          Number(p.uptimePct || 0),
          p.enteredBy || 'migrated@company-domain.in',
          p.updatedAt || new Date().toISOString(),
        ]
      );
    }

    if (phys) {
      const latestDate = manualProd[0]?.date || '2026-12-19';
      await tx.query(
        `INSERT INTO physical_gas_inventory (id, plant_id, ledger_date, opening_stock_kg, verified_production_kg, verified_receipts_kg, verified_dispatch_kg, approved_correction_kg, operational_reserve_kg, quality_hold_kg, committed_commercial_kg)
         VALUES ($1,$2,$3,$4,0,0,$5,$6,$7,$8,$9) ON CONFLICT (plant_id, ledger_date) DO NOTHING`,
        [
          deterministicId('inv', `${phys.plantId || 'CBG_001'}:${latestDate}`),
          phys.plantId || 'CBG_001',
          latestDate,
          Number(phys.openingStockKg || 0),
          Number(phys.verifiedDispatchKg || 0),
          Number(phys.approvedCorrectionKg || 0),
          Number(phys.operationalReserveKg || 1500),
          Number(phys.qualityHoldKg || 0),
          Number(phys.committedCommercialKg || 0),
        ]
      );
    }

    for (const a of allocs) {
      await tx.query(
        `INSERT INTO allocation_releases (id, plant_id, allocation_date, channel, product_sku, released_pool_kg, version, approved_by, telemetry_quality, telemetry_fresh_at_release, reason, created_at)
         VALUES ($1,'CBG_001',$2,$3,$4,$5,$6,$7,$8,TRUE,'Migrated release',$9) ON CONFLICT (id) DO NOTHING`,
        [
          a.id,
          a.allocationDate,
          a.channel || 'BOTH',
          a.productSku || 'CBG-IS16087',
          Number(a.releasedPoolKg || 0),
          Number(a.version || 1),
          a.approvedBy || 'owner@company-domain.in',
          a.telemetryQuality || 'GOOD',
          a.createdAt || new Date().toISOString(),
        ]
      );
    }

    for (const c of confOrders) {
      await tx.query(
        `INSERT INTO confirmed_commercial_orders (id, order_ref, commercial_order_id, organization_id, product_sku, committed_kg, delivery_date, delivery_mode, total_paise, dispatch_status, received_at)
         VALUES ($1,$2,$3,$4,'CBG-IS16087',$5,$6,$7,$8,$9,$10) ON CONFLICT (order_ref) DO NOTHING`,
        [
          deterministicId('cco', c.orderRef),
          c.orderRef,
          c.orderRef,
          'MIGRATED_ORG',
          Number(c.committedKg || 0),
          c.deliveryDate,
          c.deliveryMode || 'DELIVERY',
          Number(c.totalPaise || 0),
          c.dispatchStatus || 'QUEUED',
          c.receivedAt || new Date().toISOString(),
        ]
      );
    }

    const catMap: Record<string, string> = {
      feedstock: 'FEEDSTOCK',
      electricity: 'ELECTRICITY',
      water: 'WATER',
      salaries: 'SALARIES',
      maintenance: 'MAINTENANCE',
      transport: 'TRANSPORT',
    };
    const expenseDate = manualProd[0]?.date || '2026-12-19';
    for (const [key, val] of Object.entries(expensesObj)) {
      const cat = catMap[key] || 'OTHER';
      await tx.query(
        `INSERT INTO expenses (id, plant_id, category, amount_paise, expense_date, status, description)
         VALUES ($1,'CBG_001',$2,$3,$4,'APPROVED',$5) ON CONFLICT (id) DO NOTHING`,
        [deterministicId('exp', `migrated:${cat}`), cat, Number(val || 0), expenseDate, `Migrated ${key} operating expense`]
      );
    }

    for (const log of auditLogs) {
      await tx.query(
        `INSERT INTO audit_logs (id, actor_id, actor_role, action, target_resource, outcome, metadata, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) ON CONFLICT (id) DO NOTHING`,
        [
          log.id || deterministicId('aud', `${log.timestamp}:${log.action}:${log.resource}`),
          log.actorEmail || null,
          log.actorRole || 'SYSTEM',
          log.action,
          log.resource || 'legacy',
          log.outcome === 'DENY' ? 'DENY' : 'ALLOW',
          JSON.stringify({ migrated: true }),
          log.timestamp || new Date().toISOString(),
        ]
      );
    }
  });

  const empCnt = Number((await db.query<{ c: string }>('SELECT COUNT(*)::text AS c FROM employees')).rows[0].c);
  const prodCnt = Number((await db.query<{ c: string }>('SELECT COUNT(*)::text AS c FROM production_batches')).rows[0].c);
  const expSum = Number((await db.query<{ s: string }>('SELECT COALESCE(SUM(amount_paise),0)::text AS s FROM expenses')).rows[0].s);
  const srcExpSum = Object.values(expensesObj).reduce((acc: number, v) => acc + Number(v || 0), 0);

  return {
    zone: 'internal-erp',
    sourceFile: jsonPath,
    sourceDeleted: false,
    counts: {
      employees: { source: staff.length, migrated: empCnt, matched: empCnt >= staff.length },
      productionBatches: { source: manualProd.length, migrated: prodCnt, matched: prodCnt >= manualProd.length },
    },
    financialTotals: {
      expensesPaise: { sourcePaise: srcExpSum, migratedPaise: expSum, matched: expSum === srcExpSum },
    },
    verified: empCnt >= staff.length && prodCnt >= manualProd.length && expSum === srcExpSum,
  };
}
