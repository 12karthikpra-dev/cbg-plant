# Deployment & Operations Guide

## 1. Environments Supported
- **Local Development (Zero-Install DB Mode)**: Runs on Windows/macOS/Linux using Node.js 20+, embedded PostgreSQL (`@electric-sql/pglite` persisted to `./data/pg-*`), and in-memory TTL cache fallback.
- **Local Full-Stack Containerized (`docker-compose.yml`)**: Spins up 4 separated PostgreSQL/TimescaleDB instances, Redis 7, all Node microservices, the Python 3.12 FastAPI ML service, and the Nginx-served React SPA.
- **Staging & Production (`render.yaml` / Cloud Containers)**: Connects each service to managed PostgreSQL/TimescaleDB + Redis instances via environment variables (`COMMERCIAL_DATABASE_URL`, `ERP_DATABASE_URL`, `HISTORIAN_DATABASE_URL`, `EXCHANGE_DATABASE_URL`, `REDIS_URL`).

## 2. Running Locally

```bash
# Install workspace dependencies
npm install

# Run database migrations (embedded PG or configured external PG URLs)
npx tsx packages/database/src/cli-migrate.ts up all

# Optionally migrate legacy JSON records non-destructively
npx tsx packages/database/src/cli-migrate.ts migrate-json all

# Start Exchange (4003), Commercial API (4001), Internal ERP (4002), and Web SPA (5173)
npm run dev
```

## 3. Docker Compose (PostgreSQL + TimescaleDB + Redis + Python ML)

```bash
docker compose up --build
```

## 4. Health & Readiness Endpoints
- Business Data Exchange: `GET /health`
- Commercial API: `GET /health` and `GET /api/health` (verifies DB + reports configured payment providers)
- Internal ERP API: `GET /health` (verifies DB + reports `industrialMode`)
- AI Analytics FastAPI: `GET /health`

## 5. Production Security Checklist
1. Set `NODE_ENV=production` and generate cryptographically random (>= 32 char) `COMMERCIAL_JWT_SECRET`, `INTERNAL_JWT_SECRET`, `EXCHANGE_SECRET`, and `CSRF_SECRET`.
2. Provision separate PostgreSQL databases per zone + Redis (`REDIS_URL`).
3. Set `ALLOW_DEMO_SEED=false` and ensure `INDUSTRIAL_DATA_MODE` points to your private read-only gateway (`WINCC_UNIFIED` / `OPC_UA` / `HISTORIAN` / `MQTT`).
4. Restrict `internal-erp-api`, `business-data-exchange`, and `ai-analytics` to private VPC/internal networking rather than public internet ingress.
