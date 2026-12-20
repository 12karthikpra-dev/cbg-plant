import { z } from 'zod';

export const EXTERNAL_CATEGORIES = ['CUSTOMER', 'DEALER', 'SUPPLIER', 'TRANSPORTER'] as const;

export const INTERNAL_ROLES = [
  'PLANT_OPERATOR',
  'INVENTORY_MANAGER',
  'MAINTENANCE_ENGINEER',
  'FINANCE_MANAGER',
  'PLANT_MANAGER',
  'ACCESS_ADMIN',
  'OWNER_DIRECTOR',
  // Legacy aliases retained strictly for non-breaking token mapping
  'INTERNAL_STAFF',
  'ENGINEER',
  'FINANCE',
  'SALES',
  'PROCUREMENT_DISPATCH',
] as const;

export const registerCommercialSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  companyName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().min(8).max(20).optional(),
  category: z.enum(EXTERNAL_CATEGORIES),
  gstin: z.string().trim().max(20).optional(),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must contain an uppercase letter')
    .regex(/[a-z]/, 'Password must contain a lowercase letter')
    .regex(/[0-9]/, 'Password must contain a digit'),
  requestedRole: z.string().optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const internalLoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  mfaCode: z.string().trim().optional(),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email(),
});

export const passwordResetConfirmSchema = z.object({
  token: z.string().min(16),
  newPassword: z
    .string()
    .min(8)
    .max(128)
    .regex(/[A-Z]/)
    .regex(/[a-z]/)
    .regex(/[0-9]/),
});

export const availabilityCheckSchema = z.object({
  product: z.string().trim().min(2).default('CBG-IS16087'),
  requested_kg: z.coerce.number().int().min(50).max(50000),
  delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mode: z.enum(['DELIVERY', 'PICKUP']).default('DELIVERY'),
});

export const createOrderSchema = z.object({
  productSku: z.string().trim().min(2).default('CBG-IS16087'),
  requestedKg: z.coerce.number().int().min(50).max(50000),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deliveryMode: z.enum(['DELIVERY', 'PICKUP']).default('DELIVERY'),
  addressId: z.string().optional(),
  deliveryAddress: z
    .object({
      label: z.string().optional(),
      line1: z.string().min(3),
      city: z.string().min(2),
      state: z.string().min(2),
      pincode: z.string().min(4).max(12),
    })
    .optional(),
  useCredit: z.boolean().optional().default(false),
  isRecurring: z.boolean().optional().default(false),
  recurrenceInterval: z.enum(['WEEKLY', 'BIWEEKLY', 'MONTHLY']).optional(),
  idempotencyKey: z.string().trim().min(4).max(128).optional(),
});

export const quotationRequestSchema = z.object({
  productSku: z.string().trim().min(2).default('CBG-IS16087'),
  requestedKg: z.coerce.number().int().min(100).max(100000),
  frequency: z.enum(['ONE_TIME', 'WEEKLY', 'MONTHLY', 'ANNUAL_CONTRACT']).default('MONTHLY'),
  notes: z.string().max(500).optional(),
});

export const enquirySchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  companyName: z.string().trim().min(2).max(160),
  businessEmail: z.string().trim().email().max(160),
  enquiryType: z.string().trim().min(2).max(120),
  summary: z.string().trim().max(2000).optional().default(''),
  consentAccepted: z.boolean().optional().default(true),
});

export const productionEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shift: z.enum(['SHIFT_A', 'SHIFT_B', 'SHIFT_C', 'FULL_DAY']).default('FULL_DAY'),
  cbgOutputKg: z.coerce.number().int().min(0).max(20000),
  rawBiogasNm3: z.coerce.number().min(0).max(50000).optional(),
  ch4PurityPct: z.coerce.number().min(0).max(100).optional(),
  uptimePct: z.coerce.number().min(0).max(100),
  sourceType: z.enum(['VERIFIED_SENSOR', 'MANUAL', 'ESTIMATED', 'ZERO']).default('MANUAL'),
  notes: z.string().max(500).optional(),
});

export const inventoryCorrectionSchema = z.object({
  ledgerDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  entryType: z.enum(['RECEIPT', 'DISPATCH', 'CORRECTION', 'RESERVE_CHANGE', 'QUALITY_HOLD_CHANGE']),
  deltaKg: z.coerce.number().int().min(-50000).max(50000),
  reason: z.string().trim().min(5).max(300),
});

export const allocationReleaseSchema = z.object({
  allocationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  channel: z.enum(['DIRECT', 'BULK_CONTRACT', 'BOTH']).default('BOTH'),
  productSku: z.string().default('CBG-IS16087'),
  releasedPoolKg: z.coerce.number().int().min(0).max(100000),
  isAutoRelease: z.boolean().optional().default(false),
  reason: z.string().trim().min(3).max(300).optional(),
});

export const exchangeEnvelopeSchema = z.object({
  eventId: z.string().uuid(),
  eventType: z.enum([
    'AllocationApproved',
    'OrderConfirmed',
    'DispatchUpdated',
    'DeliveryVerified',
    'PaymentSettled',
  ]),
  schemaVersion: z.literal('1.0'),
  correlationId: z.string().min(8).max(128),
  timestamp: z.string(),
  source: z.enum(['INTERNAL_ERP', 'COMMERCIAL_API']),
  payload: z.record(z.unknown()),
});
