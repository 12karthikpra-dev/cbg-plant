# External API & Provider Setup Guide

All external integrations are implemented behind provider adapters in `@cbg/configuration`, `services/commercial-api/src/services/`, `services/internal-erp-api/`, and `services/industrial-integration/`. No fake successes are returned when credentials are absent; adapters honestly report disabled or unavailable status.

## 1. Payment Providers (Commercial Zone)

### Razorpay (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`)
1. Generate API keys in the Razorpay Dashboard (Test Mode for staging, Live Mode for production).
2. Configure a Webhook pointing to `https://<commercial-api>/api/payments/webhook` with header `x-payment-provider: RAZORPAY` and signature header `x-razorpay-signature`.
3. Subscribe to `payment.captured`, `payment.failed`, and `refund.processed`.

### Cashfree (`CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`)
1. Obtain App ID and Secret Key from Cashfree Merchant Dashboard.
2. Configure webhook notifications to `/api/payments/webhook` with `x-payment-provider: CASHFREE`.

## 2. Notifications & Communications

- **Resend (`RESEND_API_KEY`, `EMAIL_FROM`)**: Enables transactional email delivery for email verification, password reset, order confirmations, reservation expiry, and invoice alerts. When omitted, `notifications` records persist with status `DISABLED_NO_CREDS` and in-app notifications continue working.
- **MSG91 (`MSG91_AUTH_KEY`) & Meta WhatsApp (`WHATSAPP_ACCESS_TOKEN`)**: Optional SMS and WhatsApp alerts gated by per-user consent in `notification_preferences`.

## 3. Industrial OT Read-Only Integration (`INDUSTRIAL_DATA_MODE`)

- Set `INDUSTRIAL_DATA_MODE` to `WINCC_UNIFIED`, `OPC_UA`, `HISTORIAN`, or `MQTT` in staging/production.
- Set `INDUSTRIAL_GATEWAY_URL` to the read-only DMZ collector endpoint (`GET /readonly/telemetry`).
- Keep `INDUSTRIAL_DATA_MODE=SIMULATED` and `ALLOW_SANDBOX_SIMULATOR=true` strictly for local development or labeled demonstrations.

## 4. AI & ML Service (`ML_SERVICE_URL`)

- Run `services/ai-analytics` (`uvicorn app.main:app --port 4004`) via Docker Compose or standalone Python 3.12 container.
- Point `ML_SERVICE_URL=http://localhost:4004` (or internal private service URL) in `internal-erp-api`.
- Optional LLM enrichment (`OPENAI_API_KEY`) is never exposed to the frontend bundle.

## 5. Observability, Storage & Maps

- **Redis (`REDIS_URL`)**: Recommended for multi-instance distributed rate limiting and caching; single-instance TTL memory fallback runs automatically locally.
- **S3 Object Storage (`S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`)**: Stores compliance PDFs and POD attachments outside ephemeral container filesystems.
- **Maps (`MAPBOX_ACCESS_TOKEN` / `GOOGLE_MAPS_API_KEY`)** and **Error Tracking (`SENTRY_DSN`)**: Optional environment flags.
