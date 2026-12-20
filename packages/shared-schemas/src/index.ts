// Shared commercial, pricing, state-machine, inventory & exchange contracts.
// Strictly NO internal SCADA credentials or PLC control commands.

export type ExternalCategory = 'CUSTOMER' | 'DEALER' | 'SUPPLIER' | 'TRANSPORTER';

export type StaffRole =
  | 'OWNER_DIRECTOR'
  | 'PLANT_MANAGER'
  | 'PLANT_OPERATOR'
  | 'INVENTORY_MANAGER'
  | 'MAINTENANCE_ENGINEER'
  | 'FINANCE_MANAGER'
  | 'ACCESS_ADMIN'
  // Legacy compatibility aliases
  | 'INTERNAL_STAFF'
  | 'ENGINEER'
  | 'FINANCE'
  | 'SALES'
  | 'PROCUREMENT_DISPATCH';

export type OrderStatus =
  | 'DRAFT'
  | 'RESERVED'
  | 'PAYMENT_PENDING'
  | 'CONFIRMED'
  | 'DISPATCH_SCHEDULED'
  | 'LOADING'
  | 'DISPATCHED'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'RESERVATION_EXPIRED'
  | 'PAYMENT_FAILED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  // Legacy aliases retained for migrated historical orders
  | 'CREDIT_APPROVED'
  | 'READY_FOR_DISPATCH'
  | 'INVOICED'
  | 'SETTLED';

export type PaymentStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'AUTHORIZED'
  | 'PAID'
  | 'PARTIALLY_PAID'
  | 'FAILED'
  | 'REFUND_PENDING'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

// ============================================================================
// Backend-Enforced Order State Machine
// ============================================================================

export const ORDER_TRANSITIONS: Record<string, readonly OrderStatus[]> = {
  DRAFT: ['RESERVED', 'CANCELLED'],
  RESERVED: ['PAYMENT_PENDING', 'CONFIRMED', 'RESERVATION_EXPIRED', 'CANCELLED', 'REJECTED'],
  PAYMENT_PENDING: ['CONFIRMED', 'PAYMENT_FAILED', 'RESERVATION_EXPIRED', 'CANCELLED'],
  PAYMENT_FAILED: ['PAYMENT_PENDING', 'CANCELLED', 'RESERVATION_EXPIRED'],
  CONFIRMED: ['DISPATCH_SCHEDULED', 'CANCELLED', 'REFUND_PENDING', 'REJECTED'],
  CREDIT_APPROVED: ['DISPATCH_SCHEDULED', 'CONFIRMED', 'CANCELLED'],
  DISPATCH_SCHEDULED: ['LOADING', 'DISPATCHED', 'CANCELLED', 'REFUND_PENDING'],
  READY_FOR_DISPATCH: ['LOADING', 'DISPATCHED', 'CANCELLED'],
  LOADING: ['DISPATCHED', 'CANCELLED'],
  DISPATCHED: ['IN_TRANSIT', 'DELIVERED'],
  IN_TRANSIT: ['DELIVERED'],
  DELIVERED: ['COMPLETED', 'INVOICED', 'REFUND_PENDING'],
  INVOICED: ['SETTLED', 'COMPLETED'],
  SETTLED: ['COMPLETED'],
  COMPLETED: ['REFUND_PENDING'],
  REFUND_PENDING: ['REFUNDED'],
  RESERVATION_EXPIRED: [],
  REJECTED: ['REFUND_PENDING'],
  CANCELLED: ['REFUND_PENDING'],
  REFUNDED: [],
};

export function canTransitionOrder(fromStatus: string, toStatus: OrderStatus): boolean {
  const allowed = ORDER_TRANSITIONS[fromStatus];
  return Boolean(allowed && allowed.includes(toStatus));
}

// ============================================================================
// Centralized Pricing Engine (Single Source of Truth across UI, Orders, Invoices)
// ============================================================================

export interface PricingRuleInput {
  standardRatePaise: number;
  dealerRatePaise: number;
  freightFlatPaise: number;
  bulkDiscountBps?: number;
  gstRateBps: number;
}

export interface OrderPricingBreakdown {
  unitRatePaise: number;
  quantityKg: number;
  subtotalPaise: number;
  freightPaise: number;
  discountPaise: number;
  taxableValuePaise: number;
  gstRateBps: number;
  taxPaise: number;
  totalPaise: number;
  rateSource: 'CONTRACT' | 'DEALER_TIER' | 'STANDARD';
}

export function calculateOrderPricing(params: {
  rule: PricingRuleInput;
  buyerRole: 'CUSTOMER' | 'DEALER';
  quantityKg: number;
  deliveryMode: 'DELIVERY' | 'PICKUP';
  contractRatePaise?: number | null;
}): OrderPricingBreakdown {
  let unitRatePaise = params.rule.standardRatePaise;
  let rateSource: OrderPricingBreakdown['rateSource'] = 'STANDARD';

  if (params.contractRatePaise && params.contractRatePaise > 0) {
    unitRatePaise = params.contractRatePaise;
    rateSource = 'CONTRACT';
  } else if (params.buyerRole === 'DEALER') {
    unitRatePaise = params.rule.dealerRatePaise;
    rateSource = 'DEALER_TIER';
  }

  const subtotalPaise = Math.round(params.quantityKg * unitRatePaise);
  const freightPaise = params.deliveryMode === 'DELIVERY' ? params.rule.freightFlatPaise : 0;
  const bulkBps = params.rule.bulkDiscountBps ?? 0;
  const discountPaise =
    params.quantityKg >= 2000 && bulkBps > 0 ? Math.round((subtotalPaise * bulkBps) / 10000) : 0;
  const taxableValuePaise = Math.max(0, subtotalPaise - discountPaise + freightPaise);
  const taxPaise = Math.round((taxableValuePaise * params.rule.gstRateBps) / 10000);
  const totalPaise = taxableValuePaise + taxPaise;

  return {
    unitRatePaise,
    quantityKg: params.quantityKg,
    subtotalPaise,
    freightPaise,
    discountPaise,
    taxableValuePaise,
    gstRateBps: params.rule.gstRateBps,
    taxPaise,
    totalPaise,
    rateSource,
  };
}

// ============================================================================
// Authoritative Physical & Commercial Inventory Accounting Formula
// ============================================================================

export interface InventoryLedgerInputs {
  openingStockKg: number;
  verifiedProductionKg: number;
  verifiedReceiptsKg: number;
  verifiedDispatchesKg: number;
  approvedCorrectionsKg: number;
  operationalReserveKg: number;
  qualityHoldKg: number;
  activeReservationsKg: number;
  undispatchedCommittedKg: number;
}

export interface ComputedInventoryPosition {
  physicalClosingStockKg: number;
  saleableStockKg: number;
  availableUncommittedStockKg: number;
  isNegativeDiscrepancy: boolean;
  reconciliationWarning: string | null;
}

export function computeInventoryPosition(input: InventoryLedgerInputs): ComputedInventoryPosition {
  const physicalClosingStockKg =
    input.openingStockKg +
    input.verifiedProductionKg +
    input.verifiedReceiptsKg -
    input.verifiedDispatchesKg +
    input.approvedCorrectionsKg;

  const rawSaleable =
    physicalClosingStockKg - input.operationalReserveKg - input.qualityHoldKg;
  const saleableStockKg = Math.max(0, rawSaleable);

  const rawUncommitted =
    saleableStockKg - input.activeReservationsKg - input.undispatchedCommittedKg;

  const isNegativeDiscrepancy = physicalClosingStockKg < 0 || rawUncommitted < 0;
  const availableUncommittedStockKg = Math.max(0, rawUncommitted);

  let reconciliationWarning: string | null = null;
  if (physicalClosingStockKg < 0) {
    reconciliationWarning = `Physical closing stock discrepancy (${physicalClosingStockKg} kg). Immediate ledger reconciliation required.`;
  } else if (rawUncommitted < 0) {
    reconciliationWarning = `Commercial commitments exceed saleable stock by ${Math.abs(rawUncommitted)} kg. Release paused pending reconciliation.`;
  }

  return {
    physicalClosingStockKg,
    saleableStockKg,
    availableUncommittedStockKg,
    isNegativeDiscrepancy,
    reconciliationWarning,
  };
}

// ============================================================================
// Business Data Exchange Contracts
// ============================================================================

export type ExchangeEventType =
  | 'AllocationApproved'
  | 'OrderConfirmed'
  | 'DispatchUpdated'
  | 'DeliveryVerified'
  | 'PaymentSettled';

export interface ExchangeEnvelope<T = Record<string, unknown>> {
  eventId: string;
  eventType: ExchangeEventType;
  schemaVersion: '1.0';
  correlationId: string;
  timestamp: string;
  source: 'INTERNAL_ERP' | 'COMMERCIAL_API';
  payload: T;
}

export interface AllocationApprovedPayload {
  allocationDate: string;
  channel: 'DIRECT' | 'BULK_CONTRACT' | 'BOTH';
  productSku: string;
  approvedPoolKg: number;
  version: number;
}

export interface OrderConfirmedPayload {
  orderRef: string;
  commercialOrderId: string;
  organizationId: string;
  productSku: string;
  committedKg: number;
  deliveryDate: string;
  deliveryMode: 'DELIVERY' | 'PICKUP';
  totalPaise: number;
}

export interface DispatchUpdatedPayload {
  orderRef: string;
  shipmentRef: string;
  status: string;
  estimatedDeliveryDate: string;
}

export const EXCHANGE_ALLOWLIST: Record<ExchangeEventType, readonly string[]> = {
  AllocationApproved: ['allocationDate', 'channel', 'productSku', 'approvedPoolKg', 'version'],
  OrderConfirmed: [
    'orderRef',
    'commercialOrderId',
    'organizationId',
    'productSku',
    'committedKg',
    'deliveryDate',
    'deliveryMode',
    'totalPaise',
  ],
  DispatchUpdated: ['orderRef', 'shipmentRef', 'status', 'estimatedDeliveryDate'],
  DeliveryVerified: ['orderRef', 'shipmentRef', 'deliveredKg', 'proofReference'],
  PaymentSettled: ['orderRef', 'invoiceRef', 'settledPaise', 'currency'],
};

export const FORBIDDEN_EXTERNAL_FIELDS = [
  'physical_stock',
  'physicalStockKg',
  'daily_output',
  'dailyOutputKg',
  'nameplate_capacity',
  'utilization',
  'scada_tags',
  'scadaReadings',
  'cost_per_kg',
  'productionCostPerKg',
  'operational_reserve',
  'quality_hold',
  'alarms',
  'plant_id',
  'plantId',
] as const;

export function formatINR(paise: number): string {
  const rupees = Math.round(paise / 100);
  return '₹' + rupees.toLocaleString('en-IN');
}

export function formatIndianDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}
