-- 001_initial.sql — Private Historian Database Schema (Read-Only Telemetry)
-- Compatible with TimescaleDB (hypertables enabled automatically if available) and standard PostgreSQL / PGlite.

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS timescaledb;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

CREATE TABLE IF NOT EXISTS telemetry_metrics (
  metric_id TEXT PRIMARY KEY,
  subsystem TEXT NOT NULL,
  unit TEXT NOT NULL,
  is_cumulative BOOLEAN NOT NULL DEFAULT FALSE,
  freshness_limit_sec INTEGER NOT NULL DEFAULT 60
);

CREATE TABLE IF NOT EXISTS production_readings (
  event_id TEXT NOT NULL,
  plant_id TEXT NOT NULL,
  metric_id TEXT NOT NULL REFERENCES telemetry_metrics(metric_id),
  source_ts TIMESTAMPTZ NOT NULL,
  ingested_ts TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  value NUMERIC(14,4),
  quality TEXT NOT NULL CHECK (quality IN ('GOOD', 'STALE', 'BAD', 'UNCERTAIN')),
  source_system TEXT NOT NULL CHECK (source_system IN ('WINCC_UNIFIED', 'OPC_UA', 'HISTORIAN', 'MQTT')),
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (plant_id, metric_id, source_ts, event_id)
);

DO $$
BEGIN
  PERFORM create_hypertable('production_readings', 'source_ts', if_not_exists => TRUE);
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

CREATE TABLE IF NOT EXISTS alarm_events (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL,
  tag_code TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
  message TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  cleared_at TIMESTAMPTZ,
  source_system TEXT NOT NULL DEFAULT 'WINCC_UNIFIED',
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS data_quality_records (
  id TEXT PRIMARY KEY,
  plant_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  raw_payload JSONB NOT NULL,
  quarantined_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_readings_plant_ts ON production_readings(plant_id, source_ts DESC);
CREATE INDEX IF NOT EXISTS idx_alarms_plant ON alarm_events(plant_id, occurred_at DESC);
