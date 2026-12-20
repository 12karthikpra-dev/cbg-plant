import crypto from 'node:crypto';
import { Router } from 'express';
import type { DbClient } from '@cbg/database';
import { createCommercialAuthMiddleware, type AuthenticatedCommercialRequest } from '../middleware/auth.js';

export function createCommercialVendorsRouter(opts: { db: DbClient; jwtSecret: string }): Router {
  const router = Router();
  const requireAuth = createCommercialAuthMiddleware(opts.db, opts.jwtSecret);

  // =========================================================================
  // A. BULK DEALER WORKSPACE (DEALER only)
  // =========================================================================
  router.get('/api/dealer/summary', requireAuth(['DEALER'], 'commercial:bulk_contracts'), async (req: AuthenticatedCommercialRequest, res) => {
    const orgId = req.commercialUser!.organizationId;
    const org = await opts.db.query('SELECT * FROM organizations WHERE id = $1', [orgId]);
    const contracts = await opts.db.query('SELECT * FROM contracts WHERE organization_id = $1', [orgId]);
    const orders = await opts.db.query(
      `SELECT DATE_TRUNC('month', created_at) AS month, SUM(requested_kg)::int AS total_kg, SUM(total_paise)::bigint AS total_paise
       FROM orders WHERE organization_id = $1 AND status NOT IN ('CANCELLED', 'RESERVATION_EXPIRED')
       GROUP BY 1 ORDER BY 1 DESC LIMIT 12`,
      [orgId]
    );
    return res.json({
      organization: org.rows[0],
      contracts: contracts.rows,
      monthlyAnalytics: orders.rows,
    });
  });

  // =========================================================================
  // B. FEEDSTOCK SUPPLIER WORKSPACE (SUPPLIER only — NO CBG purchasing)
  // =========================================================================
  router.get('/api/supplier/deliveries', requireAuth(['SUPPLIER'], 'supplier:manage_deliveries'), async (req: AuthenticatedCommercialRequest, res) => {
    const deliveries = await opts.db.query(
      'SELECT * FROM feedstock_supplier_deliveries WHERE organization_id = $1 ORDER BY scheduled_date DESC',
      [req.commercialUser!.organizationId]
    );
    return res.json({ deliveries: deliveries.rows });
  });

  router.post('/api/supplier/deliveries', requireAuth(['SUPPLIER'], 'supplier:manage_deliveries'), async (req: AuthenticatedCommercialRequest, res) => {
    const { poRef, materialCategory, expectedKg, scheduledDate, vehicleReg } = req.body || {};
    if (!materialCategory || !expectedKg || !scheduledDate) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'materialCategory, expectedKg, and scheduledDate required' });
    }
    const id = `fdel-${crypto.randomUUID().slice(0, 8)}`;
    const deliveryRef = `FD-${Date.now().toString().slice(-6)}`;
    await opts.db.query(
      `INSERT INTO feedstock_supplier_deliveries (id, delivery_ref, po_ref, organization_id, material_category, expected_kg, scheduled_date, status, document_refs)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'SCHEDULED',$8::jsonb)`,
      [
        id,
        deliveryRef,
        poRef || 'PO-OPEN',
        req.commercialUser!.organizationId,
        materialCategory,
        Number(expectedKg),
        scheduledDate,
        JSON.stringify(vehicleReg ? [{ vehicleReg }] : []),
      ]
    );
    return res.status(201).json({ id, deliveryRef, status: 'SCHEDULED' });
  });

  // =========================================================================
  // C. TRANSPORTER WORKSPACE (TRANSPORTER only — NO CBG purchasing)
  // =========================================================================
  router.get('/api/transporter/trips', requireAuth(['TRANSPORTER'], 'transporter:manage_trips'), async (req: AuthenticatedCommercialRequest, res) => {
    const rows = await opts.db.query(
      `SELECT s.*, o.order_ref, o.requested_kg, o.delivery_date, o.delivery_mode, o.delivery_address_json, org.legal_name AS buyer_name, org.city AS destination_city
       FROM shipments s
       JOIN orders o ON o.id = s.order_id
       JOIN organizations org ON org.id = o.organization_id
       WHERE s.transporter_org_id = $1 OR s.transporter_org_id IS NULL
       ORDER BY s.updated_at DESC`,
      [req.commercialUser!.organizationId]
    );
    return res.json({ trips: rows.rows });
  });

  router.post('/api/transporter/trips/:shipmentRef/respond', requireAuth(['TRANSPORTER'], 'transporter:manage_trips'), async (req: AuthenticatedCommercialRequest, res) => {
    const { decision, vehicleReg, driverName } = req.body || {};
    if (!['ACCEPT', 'DECLINE'].includes(decision)) return res.status(400).json({ error: 'INVALID_DECISION' });
    const nextStatus = decision === 'ACCEPT' ? 'ASSIGNED' : 'DECLINED';
    const upd = await opts.db.query(
      `UPDATE shipments SET transporter_org_id = $1, status = $2, vehicle_reg = COALESCE($3, vehicle_reg), driver_name = COALESCE($4, driver_name), updated_at = NOW()
       WHERE shipment_ref = $5 RETURNING *`,
      [decision === 'ACCEPT' ? req.commercialUser!.organizationId : null, nextStatus, vehicleReg || null, driverName || null, req.params.shipmentRef]
    );
    if (!upd.rows[0]) return res.status(404).json({ error: 'TRIP_NOT_FOUND' });
    return res.json({ trip: upd.rows[0] });
  });

  router.post('/api/transporter/trips/:shipmentRef/deliver', requireAuth(['TRANSPORTER'], 'transporter:manage_trips'), async (req: AuthenticatedCommercialRequest, res) => {
    const { proofReference, status = 'DELIVERED', podNotes } = req.body || {};
    const allowed = new Set(['LOADING', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED']);
    if (!allowed.has(status)) return res.status(400).json({ error: 'INVALID_TRIP_STATUS' });
    const upd = await opts.db.query<{ id: string; order_id: string }>(
      `UPDATE shipments SET status = $1, proof_reference = COALESCE($2, proof_reference), pod_notes = COALESCE($3, pod_notes),
         actual_delivery_at = CASE WHEN $1 = 'DELIVERED' THEN NOW() ELSE actual_delivery_at END, updated_at = NOW()
       WHERE shipment_ref = $4 AND (transporter_org_id = $5 OR transporter_org_id IS NULL) RETURNING id, order_id`,
      [status, proofReference || null, podNotes || null, req.params.shipmentRef, req.commercialUser!.organizationId]
    );
    if (!upd.rows[0]) return res.status(404).json({ error: 'TRIP_NOT_FOUND' });
    if (status === 'DELIVERED') {
      await opts.db.query(`UPDATE orders SET status = 'DELIVERED', updated_at = NOW() WHERE id = $1`, [upd.rows[0].order_id]);
    }
    return res.json({ updated: true, status });
  });

  router.get('/api/transporter/fleet', requireAuth(['TRANSPORTER'], 'transporter:manage_trips'), async (req: AuthenticatedCommercialRequest, res) => {
    const orgId = req.commercialUser!.organizationId;
    const vehicles = await opts.db.query('SELECT * FROM transporter_vehicles WHERE organization_id = $1 ORDER BY created_at DESC', [orgId]);
    const drivers = await opts.db.query('SELECT * FROM transporter_drivers WHERE organization_id = $1 ORDER BY created_at DESC', [orgId]);
    return res.json({ vehicles: vehicles.rows, drivers: drivers.rows });
  });

  router.post('/api/transporter/vehicles', requireAuth(['TRANSPORTER'], 'transporter:manage_trips'), async (req: AuthenticatedCommercialRequest, res) => {
    const { registrationNo, capacityKg, cascadeCount, insuranceExpiry, fitnessExpiry, permitExpiry } = req.body || {};
    if (!registrationNo || !capacityKg || !insuranceExpiry || !fitnessExpiry || !permitExpiry) {
      return res.status(400).json({ error: 'MISSING_VEHICLE_FIELDS' });
    }
    const id = `veh-${crypto.randomUUID().slice(0, 8)}`;
    await opts.db.query(
      `INSERT INTO transporter_vehicles (id, organization_id, registration_no, capacity_kg, cascade_count, insurance_expiry, fitness_expiry, permit_expiry)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, req.commercialUser!.organizationId, registrationNo.toUpperCase(), Number(capacityKg), Number(cascadeCount || 1), insuranceExpiry, fitnessExpiry, permitExpiry]
    );
    return res.status(201).json({ id, registrationNo: registrationNo.toUpperCase() });
  });

  router.post('/api/transporter/drivers', requireAuth(['TRANSPORTER'], 'transporter:manage_trips'), async (req: AuthenticatedCommercialRequest, res) => {
    const { fullName, phone, licenseNo, licenseExpiry, hazmatCertified } = req.body || {};
    if (!fullName || !phone || !licenseNo || !licenseExpiry) {
      return res.status(400).json({ error: 'MISSING_DRIVER_FIELDS' });
    }
    const id = `drv-${crypto.randomUUID().slice(0, 8)}`;
    await opts.db.query(
      `INSERT INTO transporter_drivers (id, organization_id, full_name, phone, license_no, license_expiry, hazmat_certified)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, req.commercialUser!.organizationId, fullName, phone, licenseNo.toUpperCase(), licenseExpiry, Boolean(hazmatCertified ?? true)]
    );
    return res.status(201).json({ id, fullName });
  });

  return router;
}
