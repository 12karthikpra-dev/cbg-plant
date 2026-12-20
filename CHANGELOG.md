# Changelog

## [2.0.0] — Enterprise 10 TPD CBG Platform Upgrade
### Security & Authentication
- Removed passwordless `/api/auth/guest-customer` shared guest login and hardcoded demo credentials/MFA (`123456`) from production paths.
- Implemented Argon2id password hashing (`hash-wasm`) with transparent legacy SHA-256 rehash on login.
- Added email verification, forgot/reset password, HTTP-only session cookies, CSRF double-submit protection, individual TOTP MFA + single-use recovery codes (`otpauth`), rate limiting, and session revocation.
- Implemented 11-role RBAC permission matrix across Commercial and Internal ERP zones.

### Database & Persistence
- Replaced runtime JSON file storage and in-memory exchange queues with separated PostgreSQL zones (`commercial`, `internal-erp`, `historian`, `exchange`) via `@cbg/database` (`pg` pool + embedded `@electric-sql/pglite` local mode).
- Added versioned SQL migrations + down rollbacks and a non-destructive JSON-to-PostgreSQL migration utility (`migrateCommercialJsonToDb`, `migrateErpJsonToDb`).

### Inventory, Pricing, Orders & Payments
- Built authoritative inventory ledger (`Physical Closing Stock`, `Saleable Stock`, `Available Uncommitted Stock`) with reconciliation discrepancy detection.
- Built centralized pricing engine (`calculateOrderPricing`) unifying standard, dealer, contract, freight, discount, and GST calculations.
- Enforced backend order state machine (`ORDER_TRANSITIONS`), atomic 15-minute reservation holds with automatic expiry sweeper, and Razorpay/Cashfree/isolated-test payment adapters with webhook signature verification and refund credit notes.

### Production (10 TPD), Portals & UI
- Restored 10 TPD (`10,000 kg/day`) nominal capacity, removed hardcoded December 2026 baselines, and added `Asia/Kolkata` calendar/leap-year production analytics distinguishing `VERIFIED_SENSOR`, `MANUAL`, `ESTIMATED`, `ZERO`, and `MISSING` states.
- Separated Customer, Bulk Dealer, Feedstock Supplier, and Transporter portals (blocking CBG ordering for Suppliers and Transporters).
- Upgraded Staff and Executive Owner portals with dark mode, Recharts analytics, date presets, XLSX/CSV/PDF exports, and an interactive 7-stage CBG manufacturing process on the landing page.

### Industrial OT & AI Analytics
- Added production-ready read-only gateway adapters (`WINCC_UNIFIED`, `OPC_UA`, `HISTORIAN`, `MQTT`) alongside dev/test `WinCCUnifiedSimulator`, enforcing `assertReadOnlyOperation()`.
- Added Python FastAPI `services/ai-analytics` forecasting, anomaly detection, and RBAC-enforced read-only assistant with `"Insufficient historical data"` honesty.
