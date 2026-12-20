-- 001_initial.down.sql — Historian Rollback
DROP TABLE IF EXISTS data_quality_records, alarm_events, production_readings, telemetry_metrics CASCADE;
