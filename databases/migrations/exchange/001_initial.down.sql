-- 001_initial.down.sql — Exchange Rollback
DROP TABLE IF EXISTS exchange_reconciliation_runs, exchange_dead_letter, exchange_events, exchange_endpoints CASCADE;
