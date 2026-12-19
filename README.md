# CBG Enterprise Platform (`cbg-platform`)

10 TPD Compressed Biogas (CBG) multi-surface web platform and isolated backend services, combining the Stitch Industrial Design System (`#124734` Deep Forest Green, `#142D3D` Industrial Navy, `#F7F8F6` Warm White, IBM Plex Sans/Mono) with the backend trust-boundary specification.

## Repository Layout

- `apps/web`: React + TypeScript + Tailwind + Lucide frontend covering all four surfaces:
  - Public Corporate Website (`/`, `/about`, `/products`, `/login`) — **zero** production totals, stock counts, or plant telemetry.
  - Customer Portal (`/portal/customer`) — commercial availability check, atomic 15-min reservation hold, signed payment webhook checkout, invoices, and shipment tracking.
  - Vendor Portal (`/portal/vendor`) — separated workspaces for Bulk Dealers, Feedstock Suppliers, and Transporters.
  - Private Management Portal (`/management`) — separate staff auth realm + mandatory MFA, optional internal dark mode, live simulated WinCC Unified SSE telemetry, physical ledger vs. commercial allocation publisher, and audit logs.
- `services/commercial-api` (`http://localhost:4001`): Isolated commercial gateway & data store (`commercial_db`).
- `services/internal-erp-api` (`http://localhost:4002`): Isolated staff ERP & read-only monitoring gateway (`internal_erp_db`).
- `services/business-data-exchange` (`http://localhost:4003`): Allowlisted schema-enforced outbox/inbox bridge (`AllocationApproved`, `OrderConfirmed`, etc.).
- `services/industrial-integration`: Read-only Siemens WinCC Unified simulator & data-quality validator (stale freeze + replay deduplication).
- `databases/`: PostgreSQL (`commercial`, `internal-erp`) and TimescaleDB (`historian`) SQL schemas.
- `tests/security/acceptance-gates.test.ts`: Section 18 & Milestone 1 automated security/concurrency verification suite.

## Deploy on Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/12karthikpra-dev/cbg-plant)

Uses [`render.yaml`](./render.yaml) to deploy all four isolated services (`cbg-web`, `cbg-commercial-api`, `cbg-internal-erp-api`, `cbg-exchange`) with auto-generated secrets and SPA rewrite routing.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

### Demo Credentials
- **Customer (`CUS-1024`):** `buyer@westernlogistics.in` / `Demo@123`
- **Bulk Dealer (`DLR-204`):** `bulk@deccanfuels.in` / `Demo@123`
- **Supplier (`SUP-301`):** `supply@sahyadriagro.in` / `Demo@123`
- **Transporter (`TRN-401`):** `fleet@highwaycascade.in` / `Demo@123`
- **Owner / Director (Internal ERP):** `owner@company-domain.in` / `Staff@123` / MFA `123456`
