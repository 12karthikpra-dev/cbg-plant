-- Commercial Zone PostgreSQL Schema (Strictly Isolated from Internal ERP & Historian)
-- Enforces tenant isolation via organization_id, idempotency, and non-negative constraints.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('CUSTOMER', 'DEALER', 'SUPPLIER', 'TRANSPORTER')),
  gstin TEXT,
  city TEXT,
  state TEXT,
  verification_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (verification_status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'INFO_REQUESTED')),
  credit_limit_paise BIGINT NOT NULL DEFAULT 0 CHECK (credit_limit_paise >= 0),
  credit_used_paise BIGINT NOT NULL DEFAULT 0 CHECK (credit_used_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  otp_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('CUSTOMER', 'DEALER', 'SUPPLIER', 'TRANSPORTER')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, organization_id, role)
);

CREATE TABLE verification_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  malware_scan_status TEXT NOT NULL DEFAULT 'CLEAN' CHECK (malware_scan_status IN ('PENDING', 'CLEAN', 'QUARANTINED')),
  reviewed_by_ref UUID,
  review_reason TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  grade TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'kg',
  base_rate_paise BIGINT NOT NULL CHECK (base_rate_paise > 0),
  gst_rate_bps INTEGER NOT NULL DEFAULT 500,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sales_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  allocation_date DATE NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('DIRECT', 'BULK_CONTRACT', 'BOTH')),
  product_id UUID NOT NULL REFERENCES products(id),
  approved_pool_kg INTEGER NOT NULL CHECK (approved_pool_kg >= 0),
  reserved_kg INTEGER NOT NULL DEFAULT 0 CHECK (reserved_kg >= 0),
  committed_kg INTEGER NOT NULL DEFAULT 0 CHECK (committed_kg >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  exchange_event_id UUID UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (reserved_kg + committed_kg <= approved_pool_kg)
);

CREATE TABLE delivery_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_date DATE NOT NULL,
  window_label TEXT NOT NULL,
  max_capacity_kg INTEGER NOT NULL CHECK (max_capacity_kg > 0),
  booked_kg INTEGER NOT NULL DEFAULT 0 CHECK (booked_kg >= 0),
  CHECK (booked_kg <= max_capacity_kg)
);

CREATE TABLE quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  requested_kg INTEGER NOT NULL CHECK (requested_kg > 0),
  frequency TEXT NOT NULL,
  quoted_rate_paise BIGINT,
  status TEXT NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'QUOTED', 'COUNTERED', 'ACCEPTED', 'REJECTED', 'EXPIRED')),
  version INTEGER NOT NULL DEFAULT 1,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  contract_ref TEXT UNIQUE NOT NULL,
  agreed_rate_paise BIGINT NOT NULL CHECK (agreed_rate_paise > 0),
  monthly_commitment_kg INTEGER NOT NULL CHECK (monthly_commitment_kg > 0),
  effective_from DATE NOT NULL,
  effective_to DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'EXPIRED', 'TERMINATED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_ref TEXT UNIQUE NOT NULL,
  organization_id UUID NOT NULL REFERENCES organizations(id),
  product_id UUID NOT NULL REFERENCES products(id),
  delivery_slot_id UUID REFERENCES delivery_slots(id),
  delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('DELIVERY', 'PICKUP')),
  requested_kg INTEGER NOT NULL CHECK (requested_kg > 0),
  unit_rate_paise BIGINT NOT NULL CHECK (unit_rate_paise > 0),
  freight_paise BIGINT NOT NULL DEFAULT 0 CHECK (freight_paise >= 0),
  tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise > 0),
  status TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, idempotency_key)
);

CREATE TABLE reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  allocation_id UUID NOT NULL REFERENCES sales_allocations(id),
  reserved_kg INTEGER NOT NULL CHECK (reserved_kg > 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CONVERTED', 'EXPIRED', 'RELEASED')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id),
  provider TEXT NOT NULL,
  provider_event_id TEXT UNIQUE NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  signature_verified BOOLEAN NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_ref TEXT UNIQUE NOT NULL,
  order_id UUID NOT NULL REFERENCES orders(id),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  billable_kg INTEGER NOT NULL CHECK (billable_kg > 0),
  subtotal_paise BIGINT NOT NULL,
  gst_paise BIGINT NOT NULL,
  total_paise BIGINT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_ref TEXT UNIQUE NOT NULL,
  order_id UUID NOT NULL REFERENCES orders(id),
  transporter_org_id UUID REFERENCES organizations(id),
  status TEXT NOT NULL,
  estimated_delivery_date DATE,
  proof_reference TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  company_name TEXT NOT NULL,
  business_email TEXT NOT NULL,
  enquiry_type TEXT NOT NULL,
  summary TEXT,
  consent_accepted BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID UNIQUE NOT NULL,
  event_type TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  correlation_id UUID NOT NULL,
  payload JSONB NOT NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE inbox (
  event_id UUID PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_orders_org_status ON orders (organization_id, status, created_at DESC);
CREATE INDEX idx_reservations_expiry ON reservations (status, expires_at);
CREATE INDEX idx_allocations_date ON sales_allocations (allocation_date, product_id);
