import crypto from 'node:crypto';
import type { DbClient } from '@cbg/database';
import { getIndiaDateString } from '@cbg/configuration';
import { computeInventoryPosition } from '@cbg/shared-schemas';

export async function getAuthoritativeInventory(db: DbClient, plantId = 'CBG_001') {
  const [ledgerRes, snapshotRes, prodRes, ordersRes, releasesRes] = await Promise.all([
    db.query<{ entry_type: string; total_delta: string }>(
      `SELECT entry_type, COALESCE(SUM(delta_kg), 0)::text AS total_delta
       FROM inventory_ledger_entries
       WHERE plant_id = $1 AND approval_status = 'APPROVED'
       GROUP BY entry_type`,
      [plantId]
    ),
    db.query(
      `SELECT * FROM physical_gas_inventory WHERE plant_id = $1 ORDER BY ledger_date DESC LIMIT 1`,
      [plantId]
    ),
    db.query<{ total_prod: string }>(
      `SELECT COALESCE(SUM(cbg_output_kg), 0)::text AS total_prod
       FROM production_batches WHERE plant_id = $1 AND approval_status = 'APPROVED'`,
      [plantId]
    ),
    db.query<{ committed: string }>(
      `SELECT COALESCE(SUM(committed_kg), 0)::text AS committed
       FROM confirmed_commercial_orders WHERE dispatch_status != 'DELIVERED'`
    ),
    db.query<{ released: string }>(
      `SELECT COALESCE(SUM(released_pool_kg), 0)::text AS released
       FROM allocation_releases WHERE plant_id = $1 AND allocation_date >= $2`,
      [plantId, getIndiaDateString()]
    ),
  ]);

  const byType = new Map(ledgerRes.rows.map((r) => [r.entry_type, Number(r.total_delta)]));
  const snap = snapshotRes.rows[0];

  const openingStockKg = (byType.get('OPENING') || 0) + Number(snap?.opening_stock_kg || 0);
  const verifiedProductionKg = (byType.get('PRODUCTION') || 0) + Number(prodRes.rows[0]?.total_prod || 0);
  const verifiedReceiptsKg = (byType.get('RECEIPT') || 0) + Number(snap?.verified_receipts_kg || 0);
  const verifiedDispatchesKg = Math.abs(byType.get('DISPATCH') || 0) + Number(snap?.verified_dispatch_kg || 0);
  const approvedCorrectionsKg = (byType.get('CORRECTION') || 0) + Number(snap?.approved_correction_kg || 0);
  const operationalReserveKg = Math.max(
    0,
    Number(snap?.operational_reserve_kg ?? 1500) + (byType.get('RESERVE_CHANGE') || 0)
  );
  const qualityHoldKg = Math.max(0, Number(snap?.quality_hold_kg || 0) + (byType.get('QUALITY_HOLD_CHANGE') || 0));
  const undispatchedCommittedKg = Math.max(
    Number(ordersRes.rows[0]?.committed || 0),
    Number(snap?.committed_commercial_kg || 0)
  );

  const computed = computeInventoryPosition({
    openingStockKg,
    verifiedProductionKg,
    verifiedReceiptsKg,
    verifiedDispatchesKg,
    approvedCorrectionsKg,
    operationalReserveKg,
    qualityHoldKg,
    activeReservationsKg: 0,
    undispatchedCommittedKg,
  });

  const entries = await db.query(
    `SELECT * FROM inventory_ledger_entries WHERE plant_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [plantId]
  );

  return {
    plantId,
    openingStockKg,
    verifiedProductionKg,
    verifiedReceiptsKg,
    verifiedDispatchesKg,
    approvedCorrectionsKg,
    operationalReserveKg,
    qualityHoldKg,
    undispatchedCommittedKg,
    futureAllocatedCommercialKg: Number(releasesRes.rows[0]?.released || 0),
    ...computed,
    movements: entries.rows,
  };
}

export async function recordLedgerMovement(
  db: DbClient,
  params: {
    plantId: string;
    ledgerDate: string;
    entryType: 'OPENING' | 'PRODUCTION' | 'RECEIPT' | 'DISPATCH' | 'CORRECTION' | 'RESERVE_CHANGE' | 'QUALITY_HOLD_CHANGE' | 'COMMITMENT' | 'RELEASE';
    deltaKg: number;
    referenceType?: string;
    referenceId?: string;
    createdBy: string;
    approvedBy?: string | null;
    approvalStatus?: 'PENDING' | 'APPROVED';
    reason: string;
  }
) {
  const id = `led-${crypto.randomUUID().slice(0, 8)}`;
  await db.query(
    `INSERT INTO inventory_ledger_entries (id, plant_id, ledger_date, entry_type, delta_kg, reference_type, reference_id, approval_status, created_by, approved_by, reason)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      id,
      params.plantId,
      params.ledgerDate,
      params.entryType,
      params.deltaKg,
      params.referenceType || null,
      params.referenceId || null,
      params.approvalStatus || 'APPROVED',
      params.createdBy,
      params.approvedBy || params.createdBy,
      params.reason,
    ]
  );
  return { id, status: params.approvalStatus || 'APPROVED' };
}
