# Security Architecture & Access Controls

## 1. Zone & Secret Isolation
- **Zone A (`commercial-api`)** signs user JWTs using `COMMERCIAL_JWT_SECRET` (`zone: 'COMMERCIAL'`).
- **Zone C (`internal-erp-api`)** signs employee JWTs using `INTERNAL_JWT_SECRET` (`zone: 'INTERNAL_ERP'`). Cross-zone token replay fails verification (`401`).
- **Zone B (`business-data-exchange`)** authenticates service-to-service traffic with `x-exchange-secret` and filters payloads against `EXCHANGE_ALLOWLIST` and `FORBIDDEN_EXTERNAL_FIELDS`.
- **Startup Guard**: In `NODE_ENV=production`, `loadConfig()` refuses to start if secrets are unset or shorter than 16 characters, or if `SIMULATED` telemetry is active without `ALLOW_SANDBOX_SIMULATOR=true`.

## 2. Authentication & Session Security
- **Argon2id Password Hashing** (`hash-wasm`, 64 MiB memory cost, 3 iterations). Legacy SHA-256 hashes from migrated accounts are transparently re-hashed to Argon2id on first successful login.
- **Individual TOTP MFA & Single-Use Recovery Codes**: Every internal staff/executive login validates a time-based RFC 6238 TOTP code or a one-time SHA-256 hashed recovery code (`recovery_codes_json`). Static fallback MFA codes and shared guest customer logins have been eliminated.
- **HTTP-Only Cookies & CSRF**: Auth endpoints issue HTTP-only `SameSite=Lax` cookies alongside double-submit `cbg_csrf` validation on cookie-authenticated mutations.
- **Session Revocation**: Both `user_sessions` and `employee_sessions` track `token_jti` and `token_version`, enabling instant single-session logout and logout-all-devices.

## 3. 11-Role Enterprise RBAC Matrix

| Role | Commercial Access | Internal ERP / OT Scope |
| :--- | :--- | :--- |
| `CUSTOMER` | Own org orders, reservations, invoices, tickets | None |
| `DEALER` | Bulk CBG orders, contracts, credit line, analytics | None |
| `SUPPLIER` | Feedstock schedules, weighbridge & settlements (No CBG purchase) | None |
| `TRANSPORTER` | Dispatch trips, fleet/drivers, POD capture (No CBG purchase) | None |
| `PLANT_OPERATOR` | None | Read-only telemetry, log shift production, handovers |
| `INVENTORY_MANAGER` | None | Authoritative stock ledger, weighbridge, feedstock POs, dispatch |
| `MAINTENANCE_ENGINEER` | None | Read-only telemetry, equipment & maintenance work orders |
| `FINANCE_MANAGER` | None | Expenses, collected revenue vs receivables, XLSX/CSV/PDF exports |
| `PLANT_MANAGER` | None | Production approvals, allocations, maintenance & task dispatch |
| `ACCESS_ADMIN` | None | Employee onboarding, MFA provisioning, role assignment, audit logs |
| `OWNER_DIRECTOR` | Cross-zone commercial sync oversight | Full executive analytics, pricing governance & approvals |

## 4. Read-Only Industrial OT Guard
`assertReadOnlyOperation()` permanently rejects any equipment control write request (`403 REMOTE_EQUIPMENT_CONTROL_PROHIBITED`), and the attempt is written to `audit_logs`.
