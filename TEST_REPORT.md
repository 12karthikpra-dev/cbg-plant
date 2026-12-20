# Automated Test & Build Report

## 1. Vitest Unit & Integration Suite (`npm test`)

Executed `vitest run tests/unit tests/integration --testTimeout=30000 --hookTimeout=30000`:
- **Test Files**: **3 passed (3)**
- **Tests**: **14 passed (14)**, 0 failed, 0 skipped
- **Duration**: `20.10s`

### Breakdown by Suite
1. `tests/unit/security-auth.test.ts` (**5 passed**, `826ms`)
   - Argon2id password hashing + verification + legacy SHA-256 rehash detection
   - Individual TOTP MFA validation + recovery code hashing
   - Cross-zone JWT isolation (`COMMERCIAL` vs `INTERNAL_ERP`) + 11-role RBAC permission matrix (blocking `TRANSPORTER` / `SUPPLIER` CBG orders)
   - Centralized pricing engine (`CUSTOMER` ₹60/kg vs `DEALER` ₹58/kg + freight + GST)
   - Authoritative inventory accounting (`Physical Closing Stock`, `Saleable Stock`, `Available Uncommitted`) & order state machine transitions
2. `tests/integration/database-migrations.test.ts` (**3 passed**, `12745ms`)
   - Idempotent SQL migrations + down-rollback across all 4 isolated zones (`commercial`, `internal-erp`, `historian`, `exchange`)
   - Persistent disk storage across DB close & reopen restarts
   - Non-destructive JSON-to-PostgreSQL migration preserving source files and verifying record counts + financial totals
3. `tests/integration/backend-workflows.test.ts` (**6 passed**, `8787ms`)
   - Retired `/api/auth/guest-customer` (`404`), registration role escalation blocked (`403`), email verification + Argon2id login, commercial token rejected by Internal ERP (`401`)
   - `TRANSPORTER` / `SUPPLIER` blocked from placing CBG orders (`403`)
   - Individual TOTP MFA + single-use recovery code + stale telemetry auto-release freeze (`409`) + OT remote write guard (`403 REMOTE_EQUIPMENT_CONTROL_PROHIBITED`)
   - Concurrent reservation race (`201` vs `409` overselling prevention), cross-tenant order access blocked (`404`), forged webhook rejected (`401`), signed webhook confirmation + replay deduplication, invoice PDF generation, order cancellation inventory restoration + `REFUND_PENDING` -> `REFUNDED` webhook confirmation
   - 15-minute reservation expiry sweeper + 10 TPD leap-year (`366` vs `365` days) & `MISSING` production math
   - Business Data Exchange forbidden field rejection (`422`) + durable retry exhaustion into Dead-Letter Queue + DLQ replay (`200`)

## 2. Frontend TypeScript & Vite Production Build (`npm --workspace=apps/web run build`)

- **Command**: `tsc -b && vite build`
- **Status**: **Exited with code 0** (`24.21s`, 2253 modules transformed)
- **Route-split chunks produced**: `HomePage` (`index`), `AboutPage`, `ProductsPage`, `PortalHubPage`, `CommercialAuthPage`, `CustomerPortalPage`, `VendorPortalPage`, `StaffPortalPage`, `AdminPortalPage`, `TelemetryChart`.

## 3. Not Executed Locally (Environment Constraints)
- **Python `pytest` (`services/ai-analytics/tests/test_analytics.py`)**: Python runtime is not installed on this Windows host; configured to run automatically in GitHub Actions (`.github/workflows/ci.yml`) and Docker (`services/ai-analytics/Dockerfile`).
- **Playwright E2E & Lighthouse Performance Audits**: Not executed in this run; Lighthouse scores (Performance/Accessibility/SEO) and live multi-container Postgres/Redis Docker runs remain pending execution in an environment with Chromium and Docker/Postgres installed.
