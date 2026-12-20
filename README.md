# GreenGrid BioEnergy — 10 TPD Compressed Biogas (CBG) Enterprise Platform

Enterprise manufacturing, commercial B2B ordering, logistics, financial management, read-only industrial OT historian integration, and predictive analytics platform for a **10 TPD (10,000 kg/day)** Compressed Biogas facility.

## Zone-Isolated Architecture

| Zone | Service / App | Port | Database |
| :--- | :--- | :--- | :--- |
| **Zone A (Commercial)** | `apps/web`, `services/commercial-api` | `5173`, `4001` | PostgreSQL (`COMMERCIAL_DATABASE_URL`) |
| **Zone B (Exchange Bridge)** | `services/business-data-exchange` | `4003` | PostgreSQL (`EXCHANGE_DATABASE_URL`) |
| **Zone C (Internal ERP & OT DMZ)** | `services/internal-erp-api`, `services/industrial-integration` | `4002` | PostgreSQL (`ERP_DATABASE_URL`) + TimescaleDB (`HISTORIAN_DATABASE_URL`) |
| **AI & ML Service (Internal)** | `services/ai-analytics` (Python FastAPI) | `4004` | Read-only analytics fed by Internal ERP |

## Quick Start (Local Development)

```bash
npm install
npx tsx packages/database/src/cli-migrate.ts up all
npm run dev
```

## Automated Tests

```bash
npx vitest run tests/unit tests/integration
npm --workspace=apps/web run build
```

## Documentation Index
- [ARCHITECTURE.md](./ARCHITECTURE.md) — System topology, zone boundaries, and baseline gap resolution
- [DATABASE_SETUP.md](./DATABASE_SETUP.md) — Separated PostgreSQL/TimescaleDB schemas, migrations, and backup/restore
- [API_SETUP.md](./API_SETUP.md) — Razorpay, Cashfree, Resend, MSG91, WhatsApp, S3, and OT gateway configuration
- [SECURITY.md](./SECURITY.md) — Argon2id, individual TOTP MFA, 11-role RBAC matrix, CSRF, and OT write guard
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Local, Docker Compose, and production deployment checklists
- [AI_INTEGRATION.md](./AI_INTEGRATION.md) — FastAPI ML forecasting, anomaly detection, and RBAC-enforced assistant
- [TEST_REPORT.md](./TEST_REPORT.md) — Verified automated test results and coverage summary
- [CHANGELOG.md](./CHANGELOG.md) — Release notes
- [.env.example](./.env.example) — Environment variable template
