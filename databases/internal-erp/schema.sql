-- Internal ERP Zone PostgreSQL Schema (Strictly Private Network Only)
-- Supports multi-plant architecture via plant_id from day one.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE plants (
  id TEXT PRIMARY KEY, -- e.g., 'CBG_001' (internal only; never published externally)
  name TEXT NOT NULL,
  nominal_capacity_kg_day INTEGER NOT NULL DEFAULT 10000,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  commissioning_stage TEXT NOT NULL DEFAULT 'ENGINEERING_SIMULATED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  role TEXT NOT NULL CHECK (role IN (
    'OWNER_DIRECTOR', 'PLANT_MANAGER', 'ENGINEER',
    'FINANCE', 'SALES', 'PROCUREMENT_DISPATCH', 'ACCESS_ADMIN'
  )),
  mfa_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE physical_gas_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id TEXT NOT NULL REFERENCES plants(id),
  ledger_date DATE NOT NULL,
  opening_stock_kg INTEGER NOT NULL CHECK (opening_stock_kg >= 0),
  verified_production_kg INTEGER NOT NULL DEFAULT 0 CHECK (verified_production_kg >= 0),
  verified_dispatch_kg INTEGER NOT NULL DEFAULT 0 CHECK (verified_dispatch_kg >= 0),
  approved_correction_kg INTEGER NOT NULL DEFAULT 0,
  operational_reserve_kg INTEGER NOT NULL DEFAULT 1500 CHECK (operational_reserve_kg >= 0),
  quality_hold_kg INTEGER NOT NULL DEFAULT 0 CHECK (quality_hold_kg >= 0),
  committed_commercial_kg INTEGER NOT NULL DEFAULT 0 CHECK (committed_commercial_kg >= 0),
  UNIQUE (plant_id, ledger_date)
);

CREATE TABLE allocation_releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id TEXT NOT NULL REFERENCES plants(id),
  allocation_date DATE NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('DIRECT', 'BULK_CONTRACT', 'BOTH')),
  released_pool_kg INTEGER NOT NULL CHECK (released_pool_kg >= 0),
  approved_by UUID NOT NULL REFERENCES employees(id),
  telemetry_fresh_at_release BOOLEAN NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commercial_org_ref UUID UNIQUE NOT NULL,
  legal_name TEXT NOT NULL,
  material_category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'APPROVED'
);

CREATE TABLE purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_ref TEXT UNIQUE NOT NULL,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  material TEXT NOT NULL,
  ordered_kg INTEGER NOT NULL CHECK (ordered_kg > 0),
  rate_paise_per_kg BIGINT NOT NULL CHECK (rate_paise_per_kg > 0),
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE weighbridge_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_ref TEXT UNIQUE NOT NULL,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  direction TEXT NOT NULL CHECK (direction IN ('INBOUND_FEEDSTOCK', 'OUTBOUND_CBG')),
  vehicle_reg TEXT NOT NULL,
  gross_kg INTEGER NOT NULL,
  tare_kg INTEGER NOT NULL,
  net_kg INTEGER GENERATED ALWAYS AS (gross_kg - tare_kg) STORED,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE equipment (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id TEXT NOT NULL REFERENCES plants(id),
  asset_code TEXT NOT NULL,
  name TEXT NOT NULL,
  subsystem TEXT NOT NULL CHECK (subsystem IN ('DIGESTER', 'PURIFICATION', 'COMPRESSION', 'STORAGE', 'UTILITY')),
  status TEXT NOT NULL DEFAULT 'ONLINE',
  runtime_hours NUMERIC(10, 2) NOT NULL DEFAULT 0,
  UNIQUE (plant_id, asset_code)
);

CREATE TABLE maintenance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id TEXT NOT NULL REFERENCES plants(id),
  equipment_id UUID NOT NULL REFERENCES equipment(id),
  work_order_ref TEXT UNIQUE NOT NULL,
  priority TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  cost_paise BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE dispatch_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commercial_order_ref UUID NOT NULL,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  vehicle_reg TEXT NOT NULL,
  cascade_id TEXT,
  custody_transfer_kg INTEGER CHECK (custody_transfer_kg >= 0),
  status TEXT NOT NULL,
  dispatched_at TIMESTAMPTZ
);

CREATE TABLE expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id TEXT NOT NULL REFERENCES plants(id),
  category TEXT NOT NULL CHECK (category IN ('FEEDSTOCK', 'ELECTRICITY', 'WATER', 'SALARIES', 'TRANSPORT', 'MAINTENANCE', 'CONSUMABLES', 'FINANCING')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise >= 0),
  expense_date DATE NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_resource TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ALLOW', 'DENY')),
  metadata JSONB NOT NULL DEFAULT '{}',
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
