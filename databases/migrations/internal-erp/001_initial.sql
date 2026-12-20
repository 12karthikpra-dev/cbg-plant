-- 001_initial.sql — Internal ERP Zone PostgreSQL Schema
-- Strictly private network only. Separated from Commercial DB and Historian DB.

CREATE TABLE IF NOT EXISTS plants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  nominal_capacity_kg_day INTEGER NOT NULL DEFAULT 10000 CHECK (nominal_capacity_kg_day > 0),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  commissioning_stage TEXT NOT NULL DEFAULT 'ENGINEERING_SIMULATED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  role TEXT NOT NULL CHECK (role IN (
    'OWNER_DIRECTOR', 'PLANT_MANAGER', 'PLANT_OPERATOR', 'INVENTORY_MANAGER',
    'MAINTENANCE_ENGINEER', 'FINANCE_MANAGER', 'ACCESS_ADMIN',
    'INTERNAL_STAFF', 'ENGINEER', 'FINANCE', 'SALES', 'PROCUREMENT_DISPATCH'
  )),
  password_hash TEXT NOT NULL,
  mfa_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  mfa_secret TEXT NOT NULL,
  recovery_codes_json JSONB NOT NULL DEFAULT '[]',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employee_sessions (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  token_jti TEXT UNIQUE NOT NULL,
  ip_address TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employee_login_history (
  id TEXT PRIMARY KEY,
  employee_id TEXT REFERENCES employees(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  ip_address TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('SUCCESS', 'FAILED', 'MFA_FAILED', 'LOCKED')),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_batches (
  id TEXT PRIMARY KEY,
  batch_ref TEXT UNIQUE NOT NULL,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  production_date DATE NOT NULL,
  shift TEXT NOT NULL DEFAULT 'FULL_DAY' CHECK (shift IN ('SHIFT_A', 'SHIFT_B', 'SHIFT_C', 'FULL_DAY')),
  source_type TEXT NOT NULL CHECK (source_type IN ('VERIFIED_SENSOR', 'MANUAL', 'ESTIMATED', 'ZERO', 'MISSING')),
  cbg_output_kg INTEGER NOT NULL CHECK (cbg_output_kg >= 0),
  raw_biogas_nm3 NUMERIC(12,2),
  ch4_purity_pct NUMERIC(5,2),
  uptime_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (uptime_pct >= 0 AND uptime_pct <= 100),
  planned_capacity_kg INTEGER NOT NULL DEFAULT 10000 CHECK (planned_capacity_kg >= 0),
  approval_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
  entered_by TEXT NOT NULL,
  approved_by TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (plant_id, production_date, shift)
);

CREATE TABLE IF NOT EXISTS planned_shutdowns (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  shutdown_date DATE NOT NULL,
  planned_capacity_kg INTEGER NOT NULL DEFAULT 0 CHECK (planned_capacity_kg >= 0),
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL,
  UNIQUE (plant_id, shutdown_date)
);

CREATE TABLE IF NOT EXISTS inventory_ledger_entries (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  ledger_date DATE NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN (
    'OPENING', 'PRODUCTION', 'RECEIPT', 'DISPATCH', 'CORRECTION',
    'RESERVE_CHANGE', 'QUALITY_HOLD_CHANGE', 'COMMITMENT', 'RELEASE'
  )),
  delta_kg INTEGER NOT NULL,
  reference_type TEXT,
  reference_id TEXT,
  approval_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
  created_by TEXT NOT NULL,
  approved_by TEXT,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS physical_gas_inventory (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  ledger_date DATE NOT NULL,
  opening_stock_kg INTEGER NOT NULL CHECK (opening_stock_kg >= 0),
  verified_production_kg INTEGER NOT NULL DEFAULT 0 CHECK (verified_production_kg >= 0),
  verified_receipts_kg INTEGER NOT NULL DEFAULT 0 CHECK (verified_receipts_kg >= 0),
  verified_dispatch_kg INTEGER NOT NULL DEFAULT 0 CHECK (verified_dispatch_kg >= 0),
  approved_correction_kg INTEGER NOT NULL DEFAULT 0,
  operational_reserve_kg INTEGER NOT NULL DEFAULT 1500 CHECK (operational_reserve_kg >= 0),
  quality_hold_kg INTEGER NOT NULL DEFAULT 0 CHECK (quality_hold_kg >= 0),
  committed_commercial_kg INTEGER NOT NULL DEFAULT 0 CHECK (committed_commercial_kg >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (plant_id, ledger_date)
);

CREATE TABLE IF NOT EXISTS allocation_releases (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  allocation_date DATE NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('DIRECT', 'BULK_CONTRACT', 'BOTH')),
  product_sku TEXT NOT NULL DEFAULT 'CBG-IS16087',
  released_pool_kg INTEGER NOT NULL CHECK (released_pool_kg >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  approved_by TEXT NOT NULL,
  telemetry_quality TEXT NOT NULL,
  telemetry_fresh_at_release BOOLEAN NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS confirmed_commercial_orders (
  id TEXT PRIMARY KEY,
  order_ref TEXT UNIQUE NOT NULL,
  commercial_order_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  product_sku TEXT NOT NULL,
  committed_kg INTEGER NOT NULL CHECK (committed_kg > 0),
  delivery_date DATE NOT NULL,
  delivery_mode TEXT NOT NULL,
  total_paise BIGINT NOT NULL CHECK (total_paise >= 0),
  dispatch_status TEXT NOT NULL DEFAULT 'QUEUED',
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  commercial_org_ref TEXT UNIQUE NOT NULL,
  legal_name TEXT NOT NULL,
  material_category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'APPROVED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY,
  po_ref TEXT UNIQUE NOT NULL,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  supplier_id TEXT NOT NULL REFERENCES suppliers(id),
  material TEXT NOT NULL,
  ordered_kg INTEGER NOT NULL CHECK (ordered_kg > 0),
  received_kg INTEGER NOT NULL DEFAULT 0 CHECK (received_kg >= 0),
  moisture_pct NUMERIC(5,2),
  rate_paise_per_kg BIGINT NOT NULL CHECK (rate_paise_per_kg > 0),
  scheduled_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'ISSUED',
  settlement_status TEXT NOT NULL DEFAULT 'UNPAID',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS weighbridge_records (
  id TEXT PRIMARY KEY,
  ticket_ref TEXT UNIQUE NOT NULL,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  direction TEXT NOT NULL CHECK (direction IN ('INBOUND_FEEDSTOCK', 'OUTBOUND_CBG')),
  reference_ref TEXT,
  vehicle_reg TEXT NOT NULL,
  gross_kg INTEGER NOT NULL CHECK (gross_kg >= 0),
  tare_kg INTEGER NOT NULL CHECK (tare_kg >= 0),
  net_kg INTEGER GENERATED ALWAYS AS (gross_kg - tare_kg) STORED,
  moisture_pct NUMERIC(5,2),
  quality_decision TEXT DEFAULT 'ACCEPTED' CHECK (quality_decision IN ('ACCEPTED', 'HOLD', 'REJECTED')),
  recorded_by TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS equipment (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  asset_code TEXT NOT NULL,
  name TEXT NOT NULL,
  subsystem TEXT NOT NULL CHECK (subsystem IN ('DIGESTER', 'PURIFICATION', 'COMPRESSION', 'STORAGE', 'UTILITY')),
  status TEXT NOT NULL DEFAULT 'ONLINE' CHECK (status IN ('ONLINE', 'STANDBY', 'MAINTENANCE', 'FAULT')),
  runtime_hours NUMERIC(10,2) NOT NULL DEFAULT 0,
  last_service_date DATE,
  next_service_date DATE,
  UNIQUE (plant_id, asset_code)
);

CREATE TABLE IF NOT EXISTS maintenance_records (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  equipment_id TEXT NOT NULL REFERENCES equipment(id),
  work_order_ref TEXT UNIQUE NOT NULL,
  work_type TEXT NOT NULL DEFAULT 'PREVENTIVE' CHECK (work_type IN ('PREVENTIVE', 'CORRECTIVE', 'PREDICTIVE', 'INSPECTION')),
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  assigned_to TEXT,
  description TEXT NOT NULL,
  spare_parts_used TEXT,
  downtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (downtime_minutes >= 0),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  cost_paise BIGINT NOT NULL DEFAULT 0 CHECK (cost_paise >= 0),
  scheduled_date DATE,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dispatch_records (
  id TEXT PRIMARY KEY,
  dispatch_ref TEXT UNIQUE NOT NULL,
  commercial_order_ref TEXT NOT NULL,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  transporter_org_ref TEXT,
  vehicle_reg TEXT NOT NULL,
  driver_name TEXT,
  cascade_id TEXT,
  custody_transfer_kg INTEGER CHECK (custody_transfer_kg >= 0),
  status TEXT NOT NULL DEFAULT 'SCHEDULED',
  scheduled_date DATE,
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  proof_reference TEXT
);

CREATE TABLE IF NOT EXISTS staff_tasks (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  assigned_role TEXT NOT NULL,
  assigned_employee_id TEXT REFERENCES employees(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  attachment_ref TEXT,
  completed_by TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shift_handovers (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  shift_date DATE NOT NULL,
  shift_name TEXT NOT NULL CHECK (shift_name IN ('SHIFT_A', 'SHIFT_B', 'SHIFT_C')),
  operator_email TEXT NOT NULL,
  checklist_json JSONB NOT NULL DEFAULT '{}',
  observations TEXT NOT NULL,
  incident_reported BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL REFERENCES plants(id),
  category TEXT NOT NULL CHECK (category IN ('FEEDSTOCK', 'ELECTRICITY', 'WATER', 'SALARIES', 'TRANSPORT', 'MAINTENANCE', 'CONSUMABLES', 'FINANCING', 'OTHER')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise >= 0),
  expense_date DATE NOT NULL,
  vendor_name TEXT,
  invoice_ref TEXT,
  status TEXT NOT NULL DEFAULT 'RECORDED' CHECK (status IN ('RECORDED', 'APPROVED', 'PAID')),
  approved_by TEXT,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_resource TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ALLOW', 'DENY')),
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS erp_notifications (
  id TEXT PRIMARY KEY,
  recipient_role TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
  dedup_key TEXT UNIQUE NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  event_id TEXT UNIQUE NOT NULL,
  event_type TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  published_at TIMESTAMPTZ,
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inbox (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prod_date ON production_batches(plant_id, production_date DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_date ON inventory_ledger_entries(plant_id, ledger_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(plant_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
