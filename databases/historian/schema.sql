-- Private Historian TimescaleDB Schema (Read-Only WinCC Unified Telemetry)
-- Stores raw validated samples with source timestamp, ingestion timestamp, quality flag, and SIMULATED/LIVE origin.

CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE TABLE telemetry_metrics (
  metric_id TEXT PRIMARY KEY,
  subsystem TEXT NOT NULL,
  unit TEXT NOT NULL,
  is_cumulative BOOLEAN NOT NULL DEFAULT FALSE,
  freshness_limit_sec INTEGER NOT NULL DEFAULT 60
);

CREATE TABLE production_readings (
  event_id UUID NOT NULL,
  plant_id TEXT NOT NULL,
  metric_id TEXT NOT NULL REFERENCES telemetry_metrics(metric_id),
  source_ts TIMESTAMPTZ NOT NULL,
  ingested_ts TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  value NUMERIC(14, 4),
  quality TEXT NOT NULL CHECK (quality IN ('GOOD', 'STALE', 'BAD', 'UNCERTAIN')),
  source_system TEXT NOT NULL DEFAULT 'WINCC_UNIFIED' CHECK (source_system = 'WINCC_UNIFIED'),
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (plant_id, metric_id, source_ts, event_id)
);

SELECT create_hypertable('production_readings', 'source_ts', if_not_exists => TRUE);

CREATE TABLE alarm_events (
  id UUID PRIMARY KEY,
  plant_id TEXT NOT NULL,
  tag_code TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
  message TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  cleared_at TIMESTAMPTZ,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE data_quality_records (
  id UUID PRIMARY KEY,
  plant_id TEXT NOT NULL,
  event_id UUID NOT NULL,
  reason TEXT NOT NULL,
  raw_payload JSONB NOT NULL,
  quarantined_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
