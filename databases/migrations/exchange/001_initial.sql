-- 001_initial.sql — Business Data Exchange Durable Store Schema

CREATE TABLE IF NOT EXISTS exchange_endpoints (
  zone_name TEXT PRIMARY KEY CHECK (zone_name IN ('COMMERCIAL_API', 'INTERNAL_ERP')),
  inbox_url TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exchange_events (
  id TEXT PRIMARY KEY,
  event_id TEXT UNIQUE NOT NULL,
  event_type TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('INTERNAL_ERP', 'COMMERCIAL_API')),
  target_zone TEXT NOT NULL CHECK (target_zone IN ('COMMERCIAL_API', 'INTERNAL_ERP')),
  payload JSONB NOT NULL,
  delivery_status TEXT NOT NULL CHECK (delivery_status IN ('DELIVERED', 'QUEUED_RETRY', 'DEAD_LETTER')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 8,
  next_retry_at TIMESTAMPTZ,
  last_error TEXT,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exchange_dead_letter (
  id TEXT PRIMARY KEY,
  event_id TEXT UNIQUE NOT NULL,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL,
  payload JSONB NOT NULL,
  failure_reason TEXT NOT NULL,
  quarantined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  replayed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS exchange_reconciliation_runs (
  id TEXT PRIMARY KEY,
  run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  commercial_orders_count INTEGER NOT NULL DEFAULT 0,
  erp_orders_count INTEGER NOT NULL DEFAULT 0,
  discrepancies_json JSONB NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK (status IN ('MATCHED', 'DISCREPANCIES_FOUND', 'PARTIAL_UNREACHABLE'))
);

CREATE INDEX IF NOT EXISTS idx_exchange_retry ON exchange_events(delivery_status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_exchange_created ON exchange_events(created_at DESC);
