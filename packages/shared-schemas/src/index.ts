// Shared commercial & exchange contracts — strictly NO internal SCADA schemas or credentials.

export type ExternalCategory = 'CUSTOMER' | 'DEALER' | 'SUPPLIER' | 'TRANSPORTER';

export type StaffRole =
  | 'OWNER_DIRECTOR'
  | 'INTERNAL_STAFF'
  | 'PLANT_MANAGER'
  | 'ENGINEER'
  | 'FINANCE'
  | 'SALES'
  | 'PROCUREMENT_DISPATCH'
  | 'ACCESS_ADMIN';

export type OrderStatus =
  | 'DRAFT'
  | 'PENDING_VERIFICATION'
  | 'QUOTED'
  | 'RESERVED'
  | 'PAYMENT_PENDING'
  | 'CREDIT_APPROVED'
  | 'CONFIRMED'
  | 'DISPATCH_SCHEDULED'
  | 'READY_FOR_DISPATCH'
  | 'DISPATCHED'
  | 'DELIVERED'
  | 'QUANTITY_RECONCILED'
  | 'INVOICED'
  | 'SETTLED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'RESERVATION_EXPIRED'
  | 'PAYMENT_FAILED'
  | 'ON_HOLD'
  | 'DISPUTED'
  | 'REFUNDED';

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

// Allowlisted keys per event type — any extra or internal field (e.g. physical_stock, scada_tags, daily_output) is rejected.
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
