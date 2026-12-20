# GreenGrid BioEnergy — System Architecture

> **Status:** Phase 1 Baseline Documented → Target Enterprise Architecture (10 TPD CBG Manufacturing & Management Platform)

---

## 1. System Overview

GreenGrid BioEnergy operates a **10 TPD (10,000 kg/day nominal capacity)** Compressed Biogas (CBG) manufacturing and distribution platform (`CBG_001`). The architecture enforces strict separation between three security zones:

1. **Zone A — Commercial & Public Web Zone (`commercial-api`, `apps/web`)**: Public marketing pages, B2B enquiries, Customer Portal, Bulk Dealer Portal, Feedstock Supplier Portal, and Transporter Portal. Zero direct access to internal plant stock, SCADA tags, or equipment telemetry.
2. **Zone B — Business Data Exchange (`business-data-exchange`)**: Schema-validating, allowlist-enforcing bridge (`AllocationApproved`, `OrderConfirmed`, `DispatchUpdated`, `DeliveryVerified`, `PaymentSettled`) with persistent transactional outbox/inbox, retry queues, dead-letter queue, and version guards.
3. **Zone C — Internal ERP & Read-Only Industrial DMZ (`internal-erp-api`, `industrial-integration`, `ai-analytics`)**: Internal operations, staff workflows, authoritative physical inventory ledger, production accounting (`Asia/Kolkata`), financial management, owner executive analytics, read-only industrial adapters (Siemens WinCC Unified / OPC UA / Historian / MQTT), and optional read-only AI forecasting/assistant.

---

## 2. Current Baseline Findings (Pre-Upgrade Audit)

Inspection of the existing codebase identified the following architectural and functional gaps:

| Domain | Observed Baseline Gap | Target Enterprise Resolution |
| :--- | :--- | :--- |
| **Database Persistence** | `services/commercial-api/data/commercial-db.json` and `services/internal-erp-api/data/internal-erp-db.json` store operational data in JSON files despite SQL schemas existing in `databases/`. `business-data-exchange` stores events in memory. | Separated PostgreSQL databases (`commercial`, `internal_erp`, `historian`, `exchange`) managed via `packages/database` with versioned SQL migrations, `pg` connection pooling for external PostgreSQL/TimescaleDB, embedded PostgreSQL (`@electric-sql/pglite`) fallback for local Windows development without Docker/psql, Redis (`ioredis` + local fallback), and a non-destructive JSON-to-DB migration utility. |
| **Authentication & Security** | Shared passwordless `/api/auth/guest-customer`, plain SHA-256 password hashing, hardcoded demo credentials (`Demo@123`, `Staff@123`), fixed MFA (`123456`), browser-triggered webhook payment confirmation. | Argon2id password hashing, individual customer/vendor registration with email verification, forgot/reset password, HTTP-only session cookies + CSRF protection, individual TOTP MFA + recovery codes for internal staff, 11-role RBAC permission matrix, rate limiting, and audit logs. |
| **Inventory & Pricing** | Dual inventory representations (`physicalInventory` vs unlinked ledger); inconsistent pricing (`₹60/kg` vs `₹58/kg`); vendor orders immediately marked `PAID`. | Authoritative ledger (`Physical Closing Stock`, `Saleable Stock`, `Available Uncommitted Stock`), centralized pricing engine, backend-enforced order state machine, and server-side Razorpay/Cashfree payment adapters with webhook verification & refund state tracking. |
| **Production & Scale** | Temporarily set to 5 TPD (`5000 kg/day`) with hardcoded `2026-12-19`..`2026-12-01` arrays and `MONTHLY_BASELINE_2026`. | 10 TPD (`10,000 kg/day`) nominal capacity, `Asia/Kolkata` timezone, real calendar/leap-year calculations derived strictly from DB records, distinguishing `MISSING`, `ZERO`, `ESTIMATED`, `MANUAL`, and `VERIFIED_SENSOR` states. |
| **Vendor Separation** | Transporters and Suppliers could hit `/api/vendor/orders` to purchase CBG. | Three separated workspaces: Bulk Dealer (CBG ordering & contracts), Feedstock Supplier (POs, weighbridge & moisture quality), and Transporter (trips, fleet, POD — no CBG buying unless separately authorized). |
| **Service Structure** | Monolithic `server.ts` files (`1433` lines commercial, `956` lines internal ERP) and large page files (`1346` lines `AdminPortalPage.tsx`). | Modular `packages/*` (`shared-schemas`, `configuration`, `validation`, `logging`, `database`, `cache`), modular service routers/domains, reusable React UI primitives (`apps/web/src/components/ui`), and internal dark mode. |
| **Industrial & AI** | Simulator always active alongside ERP; no dedicated ML service. | Read-only industrial adapter interfaces (`WINCC_UNIFIED`, `OPC_UA`, `HISTORIAN`, `MQTT`) isolated from dev/test simulator; Python FastAPI `services/ai-analytics` forecasting/anomaly/assistant module with strict permission checks and `"Insufficient historical data"` honesty. |

---

## 3. Target Workspace Topology

```text
cbg-platform/
├── apps/
│   └── web/                    # React 18 + Vite + Tailwind + TanStack Query + Recharts SPA
├── packages/
│   ├── configuration/          # Validated env config & service boundaries (Zod)
│   ├── validation/             # Centralized Zod request/domain schemas
│   ├── logging/                # Structured JSON logger + correlation ID middleware
│   ├── shared-schemas/         # Cross-zone contracts, state machine, pricing engine
│   ├── database/               # PostgreSQL (pg + PGlite) pools, migrations, JSON migrator
│   └── cache/                  # Redis (ioredis) + single-instance fallback cache
├── services/
│   ├── business-data-exchange/ # Port 4003 — Durable outbox/inbox bridge, DLQ, retries
│   ├── commercial-api/         # Port 4001 — Public/Customer/Dealer/Supplier/Transporter API
│   ├── internal-erp-api/       # Port 4002 — Staff, Production, Ledger, Finance, Owner API
│   ├── industrial-integration/ # Read-only WinCC Unified / OPC UA / MQTT / Simulator adapters
│   └── ai-analytics/           # Port 4004 — Python FastAPI ML forecasting & assistant
├── databases/                  # Reference schemas & versioned SQL migrations per zone
├── tests/                      # Unit, DB integration, security, API, and Playwright E2E tests
└── docs/                       # Supporting technical assets & OpenAPI specifications
```

---

## 4. Network & Security Boundaries

- **Public/Commercial (`apps/web` ↔ `commercial-api`)**: Never receives `plantId`, raw SCADA tags, tank pressures, internal cost structures, or total physical closing stock. Availability queries return bounded offer decisions only.
- **Business Exchange (`commercial-api` ↔ `business-data-exchange` ↔ `internal-erp-api`)**: Authenticated via `x-exchange-secret` HMAC/shared secret, schema-validated via `EXCHANGE_ALLOWLIST`, rejecting any field in `FORBIDDEN_EXTERNAL_FIELDS`.
- **Internal OT DMZ (`internal-erp-api` ← `industrial-integration`)**: Strictly unidirectional read-only ingestion (`WRITE_PROHIBITED`). Zero routes accept PLC setpoints, valve commands, or compressor overrides.
- **AI Analytics (`internal-erp-api` → `ai-analytics`)**: Read-only analytical endpoint proxied through internal RBAC; never exposed directly to unauthenticated or external users.
