import crypto from 'node:crypto';
import { Router } from 'express';
import type { DbClient } from '@cbg/database';
import { getIndiaDateString } from '@cbg/configuration';
import type { ExchangeEnvelope } from '@cbg/shared-schemas';
import {
  allocationReleaseSchema,
  inventoryCorrectionSchema,
  productionEntrySchema,
} from '@cbg/validation';
import {
  assertReadOnlyOperation,
  type IndustrialMonitor,
} from '@cbg/industrial-integration';
import {
  createInternalAuthMiddleware,
  recordErpAudit,
  type AuthenticatedInternalRequest,
} from '../middleware/auth.js';
import {
  computeProductionAnalytics,
  resolveIndiaDateRange,
  type DateRangeFilter,
} from '../services/production-math.js';
import { getAuthoritativeInventory, recordLedgerMovement } from '../services/inventory-ledger.js';
import { streamCsvReport, streamExcelReport, streamSummaryPdf } from '../services/reports.js';

export interface OperationsRouterDeps {
  db: DbClient;
  historianDb?: DbClient;
  jwtSecret: string;
  nodeEnv: string;
  industrialMonitor: IndustrialMonitor;
  commercialBaseUrl?: string;
  exchangeSecret: string;
  mlServiceUrl?: string;
  publishExchange: (envelope: ExchangeEnvelope) => Promise<void>;
}

export function createErpOperationsRouter(deps: OperationsRouterDeps): Router {
  const router = Router();
  const requireStaff = createInternalAuthMiddleware(deps.db, deps.jwtSecret);

  async function fetchCommercialAdminData(): Promise<Record<string, unknown> | null> {
    if (!deps.commercialBaseUrl) return null;
    try {
      const res = await fetch(`${deps.commercialBaseUrl}/exchange/admin/data`, {
        headers: { 'x-exchange-secret': deps.exchangeSecret },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return null;
      return (await res.json()) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  async function proxyCommercialAdmin(method: string, path: string, body?: unknown) {
    if (!deps.commercialBaseUrl) {
      throw new Error('COMMERCIAL_BASE_URL not configured');
    }
    const res = await fetch(`${deps.commercialBaseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-exchange-secret': deps.exchangeSecret,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Commercial exchange error (${res.status})`);
    return data;
  }

  // =========================================================================
  // Executive / Dashboard / Staff Workspaces
  // =========================================================================

  router.get('/internal/dashboard', requireStaff(), async (req: AuthenticatedInternalRequest, res) => {
    const preset = (req.query.preset as DateRangeFilter['preset']) || '30d';
    const filter: DateRangeFilter = {
      preset,
      from: req.query.from as string | undefined,
      to: req.query.to as string | undefined,
    };
    const today = getIndiaDateString();
    const resolved = resolveIndiaDateRange(filter, today);

    const [production, inventory, ordersRes, expensesRes, maintRes, commData] = await Promise.all([
      computeProductionAnalytics(deps.db, 'CBG_001', filter, today),
      getAuthoritativeInventory(deps.db, 'CBG_001'),
      deps.db.query(
        'SELECT * FROM confirmed_commercial_orders WHERE delivery_date >= $1 AND delivery_date <= $2 ORDER BY delivery_date DESC',
        [resolved.from, resolved.to]
      ),
      deps.db.query<{ category: string; total_paise: string }>(
        `SELECT category, COALESCE(SUM(amount_paise), 0)::text AS total_paise
         FROM expenses WHERE plant_id = 'CBG_001' AND expense_date >= $1 AND expense_date <= $2
         GROUP BY category`,
        [resolved.from, resolved.to]
      ),
      deps.db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM maintenance_records WHERE plant_id = 'CBG_001' AND status IN ('OPEN', 'IN_PROGRESS')`
      ),
      fetchCommercialAdminData(),
    ]);

    const commercialOrders = (commData?.orders as Array<Record<string, unknown>>) || [];
    const collectedRevenuePaise = commercialOrders
      .filter((o) => o.payment_status === 'PAID' || o.payment_status === 'PARTIALLY_PAID')
      .reduce((acc, o) => acc + Number(o.total_paise || 0), 0);
    const outstandingReceivablesPaise = commercialOrders
      .filter((o) => !['PAID', 'REFUNDED'].includes(String(o.payment_status)) && !['CANCELLED', 'RESERVATION_EXPIRED'].includes(String(o.status)))
      .reduce((acc, o) => acc + Number(o.total_paise || 0), 0);
    const erpConfirmedRevenuePaise = ordersRes.rows.reduce((acc, r) => acc + Number(r.total_paise || 0), 0);
    const totalExpensesPaise = expensesRes.rows.reduce((acc, e) => acc + Number(e.total_paise || 0), 0);
    const actualOrRecordedRevenue = commercialOrders.length > 0 ? collectedRevenuePaise : erpConfirmedRevenuePaise;
    const estimatedOperatingProfitPaise = actualOrRecordedRevenue - totalExpensesPaise;

    const totalProducedRangeKg = production.dailySeries.reduce((acc, d) => acc + (d.actualKg ?? 0), 0);
    const costPerKgPaise = totalProducedRangeKg > 0 ? Math.round(totalExpensesPaise / totalProducedRangeKg) : null;

    return res.json({
      dateRange: resolved,
      preset,
      timezone: 'Asia/Kolkata',
      telemetry: deps.industrialMonitor.getSnapshot(),
      summaryMetrics: {
        todaysProductionKg: production.today.actualKg,
        todaysProductionStatus: production.today.sourceStatus,
        plantUtilizationPct: production.today.utilizationPct,
        nominalCapacityKgDay: production.nominalCapacityKgPerDay,
        saleableInventoryKg: inventory.saleableStockKg,
        availableUncommittedKg: inventory.availableUncommittedStockKg,
        confirmedOrdersCount: ordersRes.rows.length,
        todaysDispatchKg: ordersRes.rows
          .filter((r) => String(r.delivery_date).slice(0, 10) === today)
          .reduce((acc, r) => acc + Number(r.committed_kg || 0), 0),
        collectedRevenuePaise: actualOrRecordedRevenue,
        outstandingPaymentsPaise: outstandingReceivablesPaise,
        operatingExpensesPaise: totalExpensesPaise,
        estimatedOperatingProfitPaise,
        costPerKgPaise,
        activeMaintenanceIssues: Number(maintRes.rows[0]?.cnt || 0),
      },
      production,
      inventory,
      expensesByCategory: expensesRes.rows.map((e) => ({ category: e.category, totalPaise: Number(e.total_paise) })),
    });
  });

  router.get('/internal/staff/workspace', requireStaff(), async (req: AuthenticatedInternalRequest, res) => {
    const role = req.staffUser!.canonicalRole;
    const [production, inventory, equipment, maint, tasks, handovers, pos, weighbridge, expenses, notifications] =
      await Promise.all([
        computeProductionAnalytics(deps.db, 'CBG_001', { preset: '30d' }),
        getAuthoritativeInventory(deps.db, 'CBG_001'),
        deps.db.query('SELECT * FROM equipment WHERE plant_id = $1 ORDER BY asset_code', ['CBG_001']),
        deps.db.query(
          `SELECT m.*, e.asset_code, e.name AS equipment_name
           FROM maintenance_records m JOIN equipment e ON e.id = m.equipment_id
           ORDER BY m.created_at DESC LIMIT 40`
        ),
        deps.db.query(
          role === 'OWNER_DIRECTOR' || role === 'PLANT_MANAGER'
            ? 'SELECT * FROM staff_tasks ORDER BY created_at DESC LIMIT 50'
            : 'SELECT * FROM staff_tasks WHERE assigned_role = $1 OR assigned_employee_id = $2 ORDER BY created_at DESC LIMIT 50',
          role === 'OWNER_DIRECTOR' || role === 'PLANT_MANAGER' ? [] : [role, req.staffUser!.employeeId]
        ),
        deps.db.query('SELECT * FROM shift_handovers ORDER BY created_at DESC LIMIT 20'),
        deps.db.query(
          `SELECT p.*, s.legal_name AS supplier_name FROM purchase_orders p LEFT JOIN suppliers s ON s.id = p.supplier_id ORDER BY p.created_at DESC LIMIT 30`
        ),
        deps.db.query('SELECT * FROM weighbridge_records ORDER BY recorded_at DESC LIMIT 30'),
        deps.db.query('SELECT * FROM expenses ORDER BY expense_date DESC LIMIT 50'),
        deps.db.query('SELECT * FROM erp_notifications ORDER BY created_at DESC LIMIT 25'),
      ]);

    const commData = ['OWNER_DIRECTOR', 'PLANT_MANAGER', 'FINANCE_MANAGER', 'INVENTORY_MANAGER'].includes(role)
      ? await fetchCommercialAdminData()
      : null;

    return res.json({
      employeeRole: role,
      telemetry: deps.industrialMonitor.getSnapshot(),
      production,
      inventory,
      equipment: equipment.rows,
      maintenanceWorkOrders: maint.rows,
      tasks: tasks.rows,
      shiftHandovers: handovers.rows,
      purchaseOrders: pos.rows,
      weighbridgeRecords: weighbridge.rows,
      expenses: role === 'FINANCE_MANAGER' || role === 'OWNER_DIRECTOR' || role === 'PLANT_MANAGER' ? expenses.rows : [],
      notifications: notifications.rows,
      commercialOrders: commData?.orders || [],
    });
  });

  router.get(
    '/internal/admin/workspace',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'FINANCE_MANAGER'], 'erp:view_executive_dashboard'),
    async (req: AuthenticatedInternalRequest, res) => {
      const preset = (req.query.preset as DateRangeFilter['preset']) || '30d';
      const filter: DateRangeFilter = {
        preset,
        from: req.query.from as string | undefined,
        to: req.query.to as string | undefined,
      };
      const [production, inventory, commData, releases, expenses, maint, equipment, pos, weighbridge, dispatches, auditLogs, notifications] =
        await Promise.all([
          computeProductionAnalytics(deps.db, 'CBG_001', filter),
          getAuthoritativeInventory(deps.db, 'CBG_001'),
          fetchCommercialAdminData(),
          deps.db.query('SELECT * FROM allocation_releases ORDER BY created_at DESC LIMIT 30'),
          deps.db.query('SELECT * FROM expenses ORDER BY expense_date DESC LIMIT 100'),
          deps.db.query(
            `SELECT m.*, e.asset_code, e.name AS equipment_name FROM maintenance_records m JOIN equipment e ON e.id = m.equipment_id ORDER BY m.created_at DESC LIMIT 50`
          ),
          deps.db.query('SELECT * FROM equipment ORDER BY asset_code'),
          deps.db.query('SELECT p.*, s.legal_name AS supplier_name FROM purchase_orders p LEFT JOIN suppliers s ON s.id = p.supplier_id ORDER BY p.created_at DESC'),
          deps.db.query('SELECT * FROM weighbridge_records ORDER BY recorded_at DESC LIMIT 50'),
          deps.db.query('SELECT * FROM dispatch_records ORDER BY dispatched_at DESC NULLS LAST LIMIT 50'),
          deps.db.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 60'),
          deps.db.query('SELECT * FROM erp_notifications ORDER BY created_at DESC LIMIT 30'),
        ]);

      return res.json({
        telemetry: deps.industrialMonitor.getSnapshot(),
        production,
        inventory,
        allocationReleases: releases.rows,
        expenses: expenses.rows,
        maintenanceRecords: maint.rows,
        equipment: equipment.rows,
        purchaseOrders: pos.rows,
        weighbridgeRecords: weighbridge.rows,
        dispatchRecords: dispatches.rows,
        auditLogs: auditLogs.rows,
        notifications: notifications.rows,
        commercial: commData,
      });
    }
  );

  // =========================================================================
  // Production Logging, Approval, Shutdowns & Shift Handovers
  // =========================================================================

  router.post(
    '/internal/production',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'PLANT_OPERATOR'], 'erp:log_production'),
    async (req: AuthenticatedInternalRequest, res) => {
      const parsed = productionEntrySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
      }
      const d = parsed.data;
      const approvalStatus =
        req.staffUser!.canonicalRole === 'OWNER_DIRECTOR' || req.staffUser!.canonicalRole === 'PLANT_MANAGER'
          ? 'APPROVED'
          : 'PENDING';
      const batchRef = `BAT-${d.date.replace(/-/g, '')}-${d.shift}`;
      const id = `bat-${crypto.randomUUID().slice(0, 8)}`;

      await deps.db.query(
        `INSERT INTO production_batches (id, batch_ref, plant_id, production_date, shift, source_type, cbg_output_kg, raw_biogas_nm3, ch4_purity_pct, uptime_pct, planned_capacity_kg, approval_status, entered_by, approved_by, notes, updated_at)
         VALUES ($1,$2,'CBG_001',$3,$4,$5,$6,$7,$8,$9,10000,$10,$11,$12,$13,NOW())
         ON CONFLICT (plant_id, production_date, shift) DO UPDATE SET
           source_type = EXCLUDED.source_type,
           cbg_output_kg = EXCLUDED.cbg_output_kg,
           raw_biogas_nm3 = EXCLUDED.raw_biogas_nm3,
           ch4_purity_pct = EXCLUDED.ch4_purity_pct,
           uptime_pct = EXCLUDED.uptime_pct,
           approval_status = EXCLUDED.approval_status,
           entered_by = EXCLUDED.entered_by,
           approved_by = EXCLUDED.approved_by,
           notes = EXCLUDED.notes,
           updated_at = NOW()`,
        [
          id,
          batchRef,
          d.date,
          d.shift,
          d.sourceType,
          d.cbgOutputKg,
          d.rawBiogasNm3 ?? null,
          d.ch4PurityPct ?? null,
          d.uptimePct,
          approvalStatus,
          req.staffUser!.email,
          approvalStatus === 'APPROVED' ? req.staffUser!.email : null,
          d.notes || null,
        ]
      );

      await recordErpAudit(deps.db, {
        actorId: req.staffUser!.employeeId,
        actorRole: req.staffUser!.canonicalRole,
        action: 'LOG_PRODUCTION',
        targetResource: batchRef,
        outcome: 'ALLOW',
        metadata: { cbgOutputKg: d.cbgOutputKg, sourceType: d.sourceType, approvalStatus },
      });

      const analytics = await computeProductionAnalytics(deps.db, 'CBG_001');
      return res.status(201).json({ batchRef, approvalStatus, analytics });
    }
  );

  router.post(
    '/internal/production/:id/approve',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER'], 'erp:approve_production'),
    async (req: AuthenticatedInternalRequest, res) => {
      const { decision = 'APPROVED' } = req.body || {};
      if (!['APPROVED', 'REJECTED'].includes(decision)) return res.status(400).json({ error: 'INVALID_DECISION' });
      await deps.db.query(
        'UPDATE production_batches SET approval_status = $1, approved_by = $2, updated_at = NOW() WHERE id = $3',
        [decision, req.staffUser!.email, req.params.id]
      );
      return res.json({ id: req.params.id, decision });
    }
  );

  router.post(
    '/internal/shutdowns',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER'], 'erp:approve_production'),
    async (req: AuthenticatedInternalRequest, res) => {
      const { shutdownDate, plannedCapacityKg = 0, reason } = req.body || {};
      if (!shutdownDate || !reason) return res.status(400).json({ error: 'SHUTDOWN_DATE_AND_REASON_REQUIRED' });
      await deps.db.query(
        `INSERT INTO planned_shutdowns (id, plant_id, shutdown_date, planned_capacity_kg, reason, created_by)
         VALUES ($1,'CBG_001',$2,$3,$4,$5)
         ON CONFLICT (plant_id, shutdown_date) DO UPDATE SET planned_capacity_kg = EXCLUDED.planned_capacity_kg, reason = EXCLUDED.reason`,
        [crypto.randomUUID(), shutdownDate, Number(plannedCapacityKg), reason, req.staffUser!.email]
      );
      return res.status(201).json({ recorded: true, shutdownDate, plannedCapacityKg });
    }
  );

  router.post('/internal/handovers', requireStaff(), async (req: AuthenticatedInternalRequest, res) => {
    const { shiftDate, shiftName = 'SHIFT_A', checklist = {}, observations, incidentReported = false } = req.body || {};
    if (!shiftDate || !observations) return res.status(400).json({ error: 'SHIFT_FIELDS_REQUIRED' });
    const id = `hov-${crypto.randomUUID().slice(0, 8)}`;
    await deps.db.query(
      `INSERT INTO shift_handovers (id, plant_id, shift_date, shift_name, operator_email, checklist_json, observations, incident_reported)
       VALUES ($1,'CBG_001',$2,$3,$4,$5::jsonb,$6,$7)`,
      [id, shiftDate, shiftName, req.staffUser!.email, JSON.stringify(checklist), observations, Boolean(incidentReported)]
    );
    return res.status(201).json({ id });
  });

  // =========================================================================
  // Authoritative Inventory Ledger & Commercial Allocation Releases
  // =========================================================================

  router.get(
    '/internal/inventory',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'INVENTORY_MANAGER', 'FINANCE_MANAGER'], 'erp:manage_inventory'),
    async (_req, res) => {
      const inv = await getAuthoritativeInventory(deps.db, 'CBG_001');
      return res.json(inv);
    }
  );

  router.post(
    '/internal/inventory/entries',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'INVENTORY_MANAGER'], 'erp:manage_inventory'),
    async (req: AuthenticatedInternalRequest, res) => {
      const parsed = inventoryCorrectionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
      }
      const needsApproval = req.staffUser!.canonicalRole === 'INVENTORY_MANAGER' && parsed.data.entryType === 'CORRECTION';
      const created = await recordLedgerMovement(deps.db, {
        plantId: 'CBG_001',
        ledgerDate: parsed.data.ledgerDate,
        entryType: parsed.data.entryType,
        deltaKg: parsed.data.deltaKg,
        createdBy: req.staffUser!.email,
        approvedBy: needsApproval ? null : req.staffUser!.email,
        approvalStatus: needsApproval ? 'PENDING' : 'APPROVED',
        reason: parsed.data.reason,
      });
      await recordErpAudit(deps.db, {
        actorId: req.staffUser!.employeeId,
        actorRole: req.staffUser!.canonicalRole,
        action: `INVENTORY_${parsed.data.entryType}`,
        targetResource: created.id,
        outcome: 'ALLOW',
        metadata: parsed.data,
      });
      const updated = await getAuthoritativeInventory(deps.db, 'CBG_001');
      return res.status(201).json({ entry: created, inventory: updated });
    }
  );

  router.post(
    '/internal/allocations',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER'], 'erp:release_allocations'),
    async (req: AuthenticatedInternalRequest, res) => {
      const parsed = allocationReleaseSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
      }
      const snap = deps.industrialMonitor.getSnapshot();
      if (parsed.data.isAutoRelease && snap.freezeAutoAllocation) {
        await recordErpAudit(deps.db, {
          actorId: req.staffUser!.employeeId,
          actorRole: req.staffUser!.canonicalRole,
          action: 'AUTO_ALLOCATION_RELEASE',
          targetResource: parsed.data.allocationDate,
          outcome: 'DENY',
          metadata: { reason: 'TELEMETRY_UNRELIABLE', dataState: snap.dataState },
        });
        return res.status(409).json({
          error: 'ALLOCATION_FROZEN_TELEMETRY_STALE',
          message: snap.staleReason || 'Automatic allocation release frozen because plant telemetry is stale or disconnected.',
        });
      }

      const inv = await getAuthoritativeInventory(deps.db, 'CBG_001');
      if (inv.isNegativeDiscrepancy) {
        return res.status(409).json({
          error: 'INVENTORY_RECONCILIATION_REQUIRED',
          message: inv.reconciliationWarning,
        });
      }

      const prevVer = await deps.db.query<{ max_ver: number }>(
        'SELECT COALESCE(MAX(version), 0) AS max_ver FROM allocation_releases WHERE plant_id = $1 AND allocation_date = $2',
        ['CBG_001', parsed.data.allocationDate]
      );
      const nextVersion = Number(prevVer.rows[0]?.max_ver || 0) + 1;
      const releaseId = `rel-${crypto.randomUUID().slice(0, 8)}`;

      await deps.db.query(
        `INSERT INTO allocation_releases (id, plant_id, allocation_date, channel, product_sku, released_pool_kg, version, approved_by, telemetry_quality, telemetry_fresh_at_release, reason)
         VALUES ($1,'CBG_001',$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          releaseId,
          parsed.data.allocationDate,
          parsed.data.channel,
          parsed.data.productSku,
          parsed.data.releasedPoolKg,
          nextVersion,
          req.staffUser!.email,
          snap.quality,
          !snap.freezeAutoAllocation,
          parsed.data.reason || 'Approved commercial pool release',
        ]
      );

      await deps.publishExchange({
        eventId: crypto.randomUUID(),
        eventType: 'AllocationApproved',
        schemaVersion: '1.0',
        correlationId: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        source: 'INTERNAL_ERP',
        payload: {
          allocationDate: parsed.data.allocationDate,
          channel: parsed.data.channel,
          productSku: parsed.data.productSku,
          approvedPoolKg: parsed.data.releasedPoolKg,
          version: nextVersion,
        },
      });

      return res.status(201).json({
        release: { id: releaseId, allocationDate: parsed.data.allocationDate, version: nextVersion, releasedPoolKg: parsed.data.releasedPoolKg },
      });
    }
  );

  // =========================================================================
  // Equipment, Maintenance, Weighbridge, POs, Tasks, Finance & Exports
  // =========================================================================

  router.get('/internal/equipment', requireStaff(), async (_req, res) => {
    const rows = await deps.db.query('SELECT * FROM equipment ORDER BY asset_code');
    return res.json({ equipment: rows.rows });
  });

  router.post(
    '/internal/maintenance',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'MAINTENANCE_ENGINEER'], 'erp:manage_maintenance'),
    async (req: AuthenticatedInternalRequest, res) => {
      const { equipmentId, workType = 'PREVENTIVE', priority = 'MEDIUM', description, sparePartsUsed, downtimeMinutes = 0, costPaise = 0, scheduledDate } = req.body || {};
      if (!equipmentId || !description) return res.status(400).json({ error: 'EQUIPMENT_AND_DESCRIPTION_REQUIRED' });
      const id = `wo-${crypto.randomUUID().slice(0, 8)}`;
      const ref = `WO-${Date.now().toString().slice(-6)}`;
      await deps.db.query(
        `INSERT INTO maintenance_records (id, plant_id, equipment_id, work_order_ref, work_type, priority, assigned_to, description, spare_parts_used, downtime_minutes, cost_paise, scheduled_date)
         VALUES ($1,'CBG_001',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [id, equipmentId, ref, workType, priority, req.staffUser!.email, description, sparePartsUsed || null, Number(downtimeMinutes), Number(costPaise), scheduledDate || getIndiaDateString()]
      );
      return res.status(201).json({ id, workOrderRef: ref, status: 'OPEN' });
    }
  );

  router.patch(
    '/internal/maintenance/:id',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'MAINTENANCE_ENGINEER'], 'erp:manage_maintenance'),
    async (req, res) => {
      const { status, downtimeMinutes, costPaise, sparePartsUsed } = req.body || {};
      await deps.db.query(
        `UPDATE maintenance_records SET
           status = COALESCE($1, status),
           downtime_minutes = COALESCE($2, downtime_minutes),
           cost_paise = COALESCE($3, cost_paise),
           spare_parts_used = COALESCE($4, spare_parts_used),
           completed_at = CASE WHEN $1 = 'COMPLETED' THEN NOW() ELSE completed_at END
         WHERE id = $5`,
        [status || null, downtimeMinutes ?? null, costPaise ?? null, sparePartsUsed || null, req.params.id]
      );
      return res.json({ updated: true });
    }
  );

  router.post(
    '/internal/weighbridge',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'INVENTORY_MANAGER'], 'erp:manage_inventory'),
    async (req: AuthenticatedInternalRequest, res) => {
      const { direction = 'INBOUND_FEEDSTOCK', referenceRef, vehicleReg, grossKg, tareKg, moisturePct, qualityDecision = 'ACCEPTED' } = req.body || {};
      if (!vehicleReg || grossKg === undefined || tareKg === undefined) {
        return res.status(400).json({ error: 'WEIGHBRIDGE_FIELDS_REQUIRED' });
      }
      const id = `wb-${crypto.randomUUID().slice(0, 8)}`;
      const ticketRef = `WB-${Date.now().toString().slice(-6)}`;
      await deps.db.query(
        `INSERT INTO weighbridge_records (id, ticket_ref, plant_id, direction, reference_ref, vehicle_reg, gross_kg, tare_kg, moisture_pct, quality_decision, recorded_by)
         VALUES ($1,$2,'CBG_001',$3,$4,$5,$6,$7,$8,$9,$10)`,
        [id, ticketRef, direction, referenceRef || null, vehicleReg.toUpperCase(), Number(grossKg), Number(tareKg), moisturePct ?? null, qualityDecision, req.staffUser!.email]
      );
      return res.status(201).json({ id, ticketRef, netKg: Number(grossKg) - Number(tareKg) });
    }
  );

  router.post(
    '/internal/tasks',
    requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER'], 'erp:approve_production'),
    async (req, res) => {
      const { assignedRole, title, description, priority = 'NORMAL', dueDate } = req.body || {};
      if (!assignedRole || !title || !description) return res.status(400).json({ error: 'MISSING_TASK_FIELDS' });
      const id = `tsk-${crypto.randomUUID().slice(0, 8)}`;
      await deps.db.query(
        `INSERT INTO staff_tasks (id, plant_id, assigned_role, title, description, priority, due_date)
         VALUES ($1,'CBG_001',$2,$3,$4,$5,$6)`,
        [id, assignedRole, title, description, priority, dueDate || getIndiaDateString()]
      );
      return res.status(201).json({ id, status: 'PENDING' });
    }
  );

  router.patch('/internal/tasks/:id', requireStaff(), async (req: AuthenticatedInternalRequest, res) => {
    const { status, attachmentRef } = req.body || {};
    await deps.db.query(
      `UPDATE staff_tasks SET
         status = COALESCE($1, status),
         attachment_ref = COALESCE($2, attachment_ref),
         completed_by = CASE WHEN $1 = 'COMPLETED' THEN $3 ELSE completed_by END,
         completed_at = CASE WHEN $1 = 'COMPLETED' THEN NOW() ELSE completed_at END
       WHERE id = $4`,
      [status || null, attachmentRef || null, req.staffUser!.email, req.params.id]
    );
    return res.json({ updated: true });
  });

  // Finance & Accounting
  router.get('/internal/finance', requireStaff(['OWNER_DIRECTOR', 'FINANCE_MANAGER'], 'erp:manage_finance'), async (_req, res) => {
    const [expenses, commData, pos] = await Promise.all([
      deps.db.query('SELECT * FROM expenses ORDER BY expense_date DESC LIMIT 200'),
      fetchCommercialAdminData(),
      deps.db.query('SELECT * FROM purchase_orders ORDER BY created_at DESC'),
    ]);
    const orders = (commData?.orders as Array<Record<string, unknown>>) || [];
    const collectedPaise = orders
      .filter((o) => o.payment_status === 'PAID')
      .reduce((acc, o) => acc + Number(o.total_paise || 0), 0);
    const pendingReceivablesPaise = orders
      .filter((o) => o.payment_status !== 'PAID' && o.status !== 'CANCELLED' && o.status !== 'RESERVATION_EXPIRED')
      .reduce((acc, o) => acc + Number(o.total_paise || 0), 0);
    const payablesPaise = pos.rows
      .filter((p) => p.settlement_status !== 'PAID')
      .reduce((acc, p) => acc + Number(p.ordered_kg) * Number(p.rate_paise_per_kg), 0);

    return res.json({
      collectedRevenuePaise: collectedPaise,
      pendingReceivablesPaise,
      supplierPayablesPaise: payablesPaise,
      expenses: expenses.rows,
      invoices: commData?.invoices || [],
    });
  });

  router.post('/internal/expenses', requireStaff(['OWNER_DIRECTOR', 'FINANCE_MANAGER', 'PLANT_MANAGER'], 'erp:manage_finance'), async (req: AuthenticatedInternalRequest, res) => {
    const { category, amountPaise, expenseDate, vendorName, invoiceRef, description } = req.body || {};
    if (!category || !amountPaise || !expenseDate || !description) {
      return res.status(400).json({ error: 'MISSING_EXPENSE_FIELDS' });
    }
    const id = `exp-${crypto.randomUUID().slice(0, 8)}`;
    await deps.db.query(
      `INSERT INTO expenses (id, plant_id, category, amount_paise, expense_date, vendor_name, invoice_ref, status, approved_by, description)
       VALUES ($1,'CBG_001',$2,$3,$4,$5,$6,'APPROVED',$7,$8)`,
      [id, category, Number(amountPaise), expenseDate, vendorName || null, invoiceRef || null, req.staffUser!.email, description]
    );
    return res.status(201).json({ id });
  });

  router.get('/internal/reports/export', requireStaff(['OWNER_DIRECTOR', 'FINANCE_MANAGER', 'PLANT_MANAGER']), async (req, res) => {
    const reportType = String(req.query.type || 'production');
    const format = String(req.query.format || 'csv').toLowerCase();

    if (reportType === 'finance') {
      const exps = await deps.db.query<{ expense_date: string; category: string; amount_paise: string; description: string }>(
        'SELECT TO_CHAR(expense_date, \'YYYY-MM-DD\') AS expense_date, category, amount_paise::text, description FROM expenses ORDER BY expense_date DESC'
      );
      if (format === 'xlsx') {
        return streamExcelReport(res, {
          filename: 'cbg-finance-report',
          sheetName: 'Operating Expenses',
          columns: [
            { header: 'Date', key: 'expense_date', width: 14 },
            { header: 'Category', key: 'category', width: 18 },
            { header: 'Amount (INR)', key: 'inr', width: 16 },
            { header: 'Description', key: 'description', width: 40 },
          ],
          rows: exps.rows.map((r) => ({ ...r, inr: Number(r.amount_paise) / 100 })),
        });
      }
      if (format === 'pdf') {
        return streamSummaryPdf(res, {
          filename: 'cbg-finance-report',
          title: 'Operating Expenses Statement',
          subtitle: `Generated ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
          sections: [
            {
              heading: 'Recorded Expenses',
              lines: exps.rows.slice(0, 35).map((r) => `${r.expense_date} | ${r.category} | INR ${(Number(r.amount_paise) / 100).toLocaleString('en-IN')} | ${r.description}`),
            },
          ],
        });
      }
      return streamCsvReport(res, {
        filename: 'cbg-finance-report',
        headers: ['Date', 'Category', 'Amount INR', 'Description'],
        rows: exps.rows.map((r) => [r.expense_date, r.category, Number(r.amount_paise) / 100, r.description]),
      });
    }

    const analytics = await computeProductionAnalytics(deps.db, 'CBG_001', { preset: '30d' });
    if (format === 'xlsx') {
      return streamExcelReport(res, {
        filename: 'cbg-production-report',
        sheetName: 'Daily Production',
        columns: [
          { header: 'Date', key: 'date', width: 14 },
          { header: 'Actual Output (kg)', key: 'actualKg', width: 18 },
          { header: 'Planned Capacity (kg)', key: 'plannedCapacityKg', width: 20 },
          { header: 'Utilization (%)', key: 'utilizationPct', width: 16 },
          { header: 'Source Status', key: 'sourceStatus', width: 18 },
        ],
        rows: analytics.dailySeries as unknown as Array<Record<string, unknown>>,
      });
    }
    if (format === 'pdf') {
      return streamSummaryPdf(res, {
        filename: 'cbg-production-report',
        title: '10 TPD Plant Production Summary',
        subtitle: `Timezone: Asia/Kolkata | Today: ${analytics.todayDate}`,
        sections: [
          {
            heading: 'Month-to-Date & Year-to-Date Summary',
            lines: [
              `MTD Production: ${analytics.monthToDate.actualKg} kg (${analytics.monthToDate.reportedDays}/${analytics.monthToDate.elapsedDays} days reported)`,
              `YTD Production: ${analytics.yearToDate.actualKg} kg / Target ${analytics.yearToDate.yearlyTargetKg} kg`,
            ],
          },
          {
            heading: 'Recent Daily Logs',
            lines: analytics.dailySeries.slice(-14).map((d) => `${d.date}: ${d.actualKg ?? 'MISSING'} kg (${d.sourceStatus})`),
          },
        ],
      });
    }
    return streamCsvReport(res, {
      filename: 'cbg-production-report',
      headers: ['Date', 'Actual Output (kg)', 'Planned Capacity (kg)', 'Utilization (%)', 'Status'],
      rows: analytics.dailySeries.map((d) => [d.date, d.actualKg, d.plannedCapacityKg, d.utilizationPct, d.sourceStatus]),
    });
  });

  // =========================================================================
  // Admin Cross-Zone Commercial Synchronization
  // =========================================================================

  router.put('/internal/admin/orders/:id/status', requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER']), async (req, res) => {
    try {
      const data = await proxyCommercialAdmin('PUT', `/exchange/admin/orders/${req.params.id}/status`, req.body);
      return res.json(data);
    } catch (err) {
      return res.status(502).json({ error: (err as Error).message });
    }
  });

  router.post('/internal/admin/deliveries', requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'INVENTORY_MANAGER']), async (req, res) => {
    try {
      const data = await proxyCommercialAdmin('POST', '/exchange/admin/deliveries', req.body);
      return res.json(data);
    } catch (err) {
      return res.status(502).json({ error: (err as Error).message });
    }
  });

  router.post('/internal/admin/accounts', requireStaff(['OWNER_DIRECTOR', 'ACCESS_ADMIN']), async (req, res) => {
    try {
      const data = await proxyCommercialAdmin('POST', '/exchange/admin/accounts', req.body);
      return res.json(data);
    } catch (err) {
      return res.status(502).json({ error: (err as Error).message });
    }
  });

  router.put('/internal/admin/accounts/:id', requireStaff(['OWNER_DIRECTOR', 'ACCESS_ADMIN']), async (req, res) => {
    try {
      const data = await proxyCommercialAdmin('PUT', `/exchange/admin/accounts/${req.params.id}`, req.body);
      return res.json(data);
    } catch (err) {
      return res.status(502).json({ error: (err as Error).message });
    }
  });

  router.put('/internal/admin/pricing', requireStaff(['OWNER_DIRECTOR', 'FINANCE_MANAGER']), async (req, res) => {
    try {
      const data = await proxyCommercialAdmin('PUT', '/exchange/admin/pricing', req.body);
      return res.json(data);
    } catch (err) {
      return res.status(502).json({ error: (err as Error).message });
    }
  });

  router.put('/internal/admin/settings', requireStaff(['OWNER_DIRECTOR']), async (req, res) => {
    try {
      const data = await proxyCommercialAdmin('PUT', '/exchange/admin/settings', req.body);
      return res.json(data);
    } catch (err) {
      return res.status(502).json({ error: (err as Error).message });
    }
  });

  // =========================================================================
  // Read-Only Telemetry, SSE, Explicit OT Write Guard & Audit Logs
  // =========================================================================

  router.get('/internal/telemetry', requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'PLANT_OPERATOR', 'MAINTENANCE_ENGINEER']), (_req, res) => {
    res.json(deps.industrialMonitor.getSnapshot());
  });

  router.get('/internal/telemetry/stream', requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'PLANT_OPERATOR', 'MAINTENANCE_ENGINEER']), (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify(deps.industrialMonitor.getSnapshot())}\n\n`);
    const unsub = deps.industrialMonitor.subscribe((snap) => {
      res.write(`data: ${JSON.stringify(snap)}\n\n`);
    });
    req.on('close', unsub);
  });

  router.get('/internal/alarms', requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'PLANT_OPERATOR', 'MAINTENANCE_ENGINEER']), (_req, res) => {
    res.json({ alarms: deps.industrialMonitor.getSnapshot().alarms });
  });

  router.post('/internal/ot-control', requireStaff(), async (req: AuthenticatedInternalRequest, res) => {
    try {
      assertReadOnlyOperation(String(req.body?.command || 'PLC_WRITE'));
    } catch (err) {
      await recordErpAudit(deps.db, {
        actorId: req.staffUser!.employeeId,
        actorRole: req.staffUser!.canonicalRole,
        action: 'BLOCKED_OT_WRITE_ATTEMPT',
        targetResource: 'ot-control',
        outcome: 'DENY',
        metadata: { message: (err as Error).message },
      });
      return res.status(403).json({ error: 'REMOTE_EQUIPMENT_CONTROL_PROHIBITED', message: (err as Error).message });
    }
  });

  router.post('/internal/simulator/control', requireStaff(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'MAINTENANCE_ENGINEER']), async (req, res) => {
    if (deps.industrialMonitor.mode !== 'SIMULATED') {
      return res.status(409).json({ error: 'SIMULATOR_NOT_ACTIVE', message: 'Live industrial gateway active; simulator disabled.' });
    }
    const action = req.body?.action;
    if (action === 'SET_STALE' && deps.industrialMonitor.setStaleMode) {
      deps.industrialMonitor.setStaleMode(true);
      return res.json({ status: 'STALE_TRIGGERED', snapshot: deps.industrialMonitor.getSnapshot() });
    }
    if (action === 'SET_GOOD' && deps.industrialMonitor.setStaleMode) {
      deps.industrialMonitor.setStaleMode(false);
      return res.json({ status: 'RECOVERED', snapshot: deps.industrialMonitor.getSnapshot() });
    }
    if (action === 'TEST_REPLAY' && deps.industrialMonitor.simulateReplayAttack) {
      const replayResult = await deps.industrialMonitor.simulateReplayAttack();
      return res.json({ replayResult, snapshot: deps.industrialMonitor.getSnapshot() });
    }
    return res.status(400).json({ error: 'UNKNOWN_SIMULATOR_ACTION' });
  });

  router.get('/internal/audit-logs', requireStaff(['OWNER_DIRECTOR', 'ACCESS_ADMIN', 'PLANT_MANAGER'], 'erp:view_audit_logs'), async (_req, res) => {
    const rows = await deps.db.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100');
    return res.json({ logs: rows.rows });
  });

  // =========================================================================
  // AI Analytics Proxy (Strict RBAC + Honest Data Sufficiency)
  // =========================================================================

  router.get('/internal/ai/insights', requireStaff(), async (_req, res) => {
    const [production, inventory, maint] = await Promise.all([
      computeProductionAnalytics(deps.db, 'CBG_001', { preset: '30d' }),
      getAuthoritativeInventory(deps.db, 'CBG_001'),
      deps.db.query('SELECT * FROM maintenance_records'),
    ]);

    const reportedPoints = production.dailySeries.filter((d) => d.actualKg !== null);
    if (deps.mlServiceUrl) {
      try {
        const mlRes = await fetch(`${deps.mlServiceUrl.replace(/\/+$/, '')}/api/v1/insights`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productionSeries: reportedPoints,
            inventory,
            maintenanceRecords: maint.rows,
          }),
          signal: AbortSignal.timeout(4000),
        });
        if (mlRes.ok) {
          const mlData = await mlRes.json();
          return res.json({ source: 'FASTAPI_ML_SERVICE', ...mlData });
        }
      } catch {
        // Fall through cleanly to honest status
      }
    }

    return res.json({
      source: 'ML_SERVICE_OFFLINE_BASELINE',
      mlServiceReachable: false,
      status: reportedPoints.length < 14 ? 'Insufficient historical data' : 'ML_SERVICE_UNAVAILABLE',
      minimumRequiredDays: 14,
      availableReportedDays: reportedPoints.length,
      message:
        reportedPoints.length < 14
          ? `Insufficient historical data (${reportedPoints.length}/14 verified daily records). Statistical ML forecasting requires at least 14 days of production records.`
          : 'FastAPI ML service (ML_SERVICE_URL) is not running locally; predictions withheld rather than fabricated.',
    });
  });

  router.post('/internal/ai/assistant', requireStaff(), async (req: AuthenticatedInternalRequest, res) => {
    const question = String(req.body?.question || '').trim().toLowerCase();
    if (!question) return res.status(400).json({ error: 'QUESTION_REQUIRED' });
    const role = req.staffUser!.canonicalRole;

    if (question.includes('plc') || question.includes('valve') || question.includes('compressor set') || question.includes('override')) {
      return res.status(403).json({
        answer: 'Blocked: The AI assistant is strictly read-only and cannot issue equipment or PLC control commands.',
        citations: [],
      });
    }

    const today = getIndiaDateString();
    const production = await computeProductionAnalytics(deps.db, 'CBG_001', { preset: '30d' }, today);
    const inventory = await getAuthoritativeInventory(deps.db, 'CBG_001');

    if (question.includes('yesterday') || question.includes('production') || question.includes('month')) {
      const yesterday = production.dailySeries[production.dailySeries.length - 2];
      return res.json({
        answer: `Today (${today}): ${production.today.actualKg ?? 'No data'} kg (${production.today.sourceStatus}). Yesterday (${yesterday?.date || 'N/A'}): ${yesterday?.actualKg ?? 'No data'} kg (${yesterday?.sourceStatus || 'MISSING'}). Month-to-date: ${production.monthToDate.actualKg} kg across ${production.monthToDate.reportedDays} reported days.`,
        dataTimestamp: new Date().toISOString(),
        citations: ['production_batches', `plant:CBG_001`, `tz:Asia/Kolkata`],
      });
    }

    if (question.includes('inventory') || question.includes('stock')) {
      return res.json({
        answer: `Physical Closing Stock: ${inventory.physicalClosingStockKg} kg | Saleable Stock: ${inventory.saleableStockKg} kg | Available Uncommitted: ${inventory.availableUncommittedStockKg} kg.`,
        dataTimestamp: new Date().toISOString(),
        citations: ['inventory_ledger_entries', 'physical_gas_inventory'],
      });
    }

    if (question.includes('maintenance') || question.includes('equipment')) {
      const maint = await deps.db.query<{ work_order_ref: string; priority: string; status: string; description: string }>(
        `SELECT work_order_ref, priority, status, description FROM maintenance_records WHERE status IN ('OPEN', 'IN_PROGRESS') LIMIT 5`
      );
      return res.json({
        answer:
          maint.rows.length > 0
            ? `Active work orders (${maint.rows.length}): ${maint.rows.map((m) => `${m.work_order_ref} [${m.priority}] - ${m.description}`).join('; ')}`
            : 'Zero open or in-progress maintenance work orders recorded.',
        dataTimestamp: new Date().toISOString(),
        citations: maint.rows.map((m) => `work_order:${m.work_order_ref}`),
      });
    }

    if (question.includes('cost') || question.includes('overdue') || question.includes('payment') || question.includes('finance')) {
      if (!['OWNER_DIRECTOR', 'FINANCE_MANAGER', 'PLANT_MANAGER'].includes(role)) {
        return res.status(403).json({
          answer: `Access denied: Role ${role} is not authorized to query financial or receivables data.`,
          citations: [],
        });
      }
      const expRes = await deps.db.query<{ total: string }>('SELECT COALESCE(SUM(amount_paise), 0)::text AS total FROM expenses');
      const totalExp = Number(expRes.rows[0]?.total || 0);
      const ytdKg = production.yearToDate.actualKg;
      const costPerKg = ytdKg > 0 ? `₹${(totalExp / 100 / ytdKg).toFixed(2)}/kg` : 'Insufficient production volume recorded';
      return res.json({
        answer: `Recorded total expenses: ₹${(totalExp / 100).toLocaleString('en-IN')}. Calculated unit cost against recorded YTD output (${ytdKg} kg): ${costPerKg}.`,
        dataTimestamp: new Date().toISOString(),
        citations: ['expenses', 'production_batches'],
      });
    }

    return res.json({
      answer: 'I can answer read-only questions about daily/monthly production, inventory ledger balances, maintenance work orders, and (for Finance/Management roles) recorded operating costs.',
      dataTimestamp: new Date().toISOString(),
      citations: ['production_batches', 'inventory_ledger_entries'],
    });
  });

  return router;
}
