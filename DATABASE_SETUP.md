# Database Setup & Operations Guide

## 1. Separated Database Boundaries

The platform enforces database-level isolation across four zones:

| Zone | Env Variable | Migrations Directory | Purpose |
| :--- | :--- | :--- | :--- |
| **Commercial** | `COMMERCIAL_DATABASE_URL` | `databases/migrations/commercial` | Organizations, users, memberships, sessions, pricing, allocations, reservations, orders, payments, refunds, credit notes, invoices, shipments, fleet, supplier deliveries, tickets, notifications, commercial outbox/inbox |
| **Internal ERP** | `ERP_DATABASE_URL` | `databases/migrations/internal-erp` | Plants, employees (MFA/recovery), production batches, planned shutdowns, physical inventory ledger, allocation releases, feedstock POs, weighbridge, dispatch, equipment, maintenance, tasks, handovers, expenses, audit logs, ERP outbox/inbox |
| **Industrial Historian** | `HISTORIAN_DATABASE_URL` | `databases/migrations/historian` | TimescaleDB hypertable `production_readings` (with automatic fallback for standard PostgreSQL), `telemetry_metrics`, `alarm_events`, `data_quality_records` |
| **Business Exchange** | `EXCHANGE_DATABASE_URL` | `databases/migrations/exchange` | Registered zone endpoints, durable `exchange_events` retry queue, `exchange_dead_letter`, `exchange_reconciliation_runs` |

## 2. Running Local vs External PostgreSQL

- **External PostgreSQL / TimescaleDB (Staging / Production / Docker)**: Set the `*_DATABASE_URL` variables in `.env` (see `docker-compose.yml`). `@cbg/database` automatically connects via `pg.Pool`.
- **Zero-Config Local Mode (Windows/Dev without local `psql`)**: Leave `*_DATABASE_URL` unset. `@cbg/database` automatically runs embedded PostgreSQL 16 (`@electric-sql/pglite`) persisted on disk under `./data/pg-<zone>`. The exact same SQL migrations and parameterized queries run in both modes.

## 3. Running Migrations & Rollbacks

```bash
# Apply all pending migrations across all 4 databases
npx tsx packages/database/src/cli-migrate.ts up all

# Rollback the latest migration on a specific database
npx tsx packages/database/src/cli-migrate.ts rollback commercial
```

## 4. Non-Destructive JSON Migration Utility

Existing legacy JSON files (`services/commercial-api/data/commercial-db.json` and `services/internal-erp-api/data/internal-erp-db.json`) can be migrated without modifying or deleting the original files:

```bash
npx tsx packages/database/src/cli-migrate.ts migrate-json all
```

The utility verifies row counts and financial totals (order totals, invoice totals, expense totals) before reporting success.

## 5. Backups & Restore Procedures

### PostgreSQL (`pg_dump` / `pg_restore`)

```bash
# Backup each zone independently
pg_dump "$COMMERCIAL_DATABASE_URL" --format=custom --file="backup-commercial-$(date +%F).dump"
pg_dump "$ERP_DATABASE_URL" --format=custom --file="backup-erp-$(date +%F).dump"
pg_dump "$HISTORIAN_DATABASE_URL" --format=custom --file="backup-historian-$(date +%F).dump"
pg_dump "$EXCHANGE_DATABASE_URL" --format=custom --file="backup-exchange-$(date +%F).dump"

# Restore example
pg_restore --clean --if-exists --dbname="$COMMERCIAL_DATABASE_URL" backup-commercial-YYYY-MM-DD.dump
```
