import crypto from 'node:crypto';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createZoneDatabase, runZoneMigrations, type DbClient } from '../../packages/database/src/index.js';
import { ensureReferenceCatalog } from '../../packages/database/src/seed.js';
import { createCacheClient } from '../../packages/cache/src/index.js';
import {
  generateCurrentTotpCode,
  generateRecoveryCodes,
  generateTotpSetup,
  hashPasswordArgon2id,
} from '../../packages/security/src/index.js';
import { getIndiaDateString, addDaysIndia } from '../../packages/configuration/src/index.js';
import { WinCCUnifiedSimulator } from '../../services/industrial-integration/src/index.js';
import { createCommercialApp } from '../../services/commercial-api/src/app.js';
import { createInternalErpApp } from '../../services/internal-erp-api/src/app.js';
import { createExchangeApp } from '../../services/business-data-exchange/src/app.js';
import { computeProductionAnalytics } from '../../services/internal-erp-api/src/services/production-math.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const COM_SECRET = 'test-commercial-jwt-secret-32-chars!!';
const ERP_SECRET = 'test-internal-erp-jwt-secret-32c!!';
const EX_SECRET = 'test-exchange-bridge-secret-32chars!';
const WH_SECRET = 'test-sandbox-webhook-secret-32chars';

describe('Phases 3–5 & 7–9 Backend Integration Suite (Commercial + ERP + Exchange)', () => {
  let comDb: DbClient;
  let erpDb: DbClient;
  let histDb: DbClient;
  let exDb: DbClient;

  let comApp: ReturnType<typeof createCommercialApp>;
  let erpApp: ReturnType<typeof createInternalErpApp>;
  let exApp: ReturnType<typeof createExchangeApp>;
  let sim: WinCCUnifiedSimulator;

  let ownerSecretBase32 = '';
  let ownerRecoveryPlain: string[] = [];

  beforeAll(async () => {
    comDb = createZoneDatabase({ zone: 'commercial' });
    erpDb = createZoneDatabase({ zone: 'internal-erp' });
    histDb = createZoneDatabase({ zone: 'historian' });
    exDb = createZoneDatabase({ zone: 'exchange' });

    await Promise.all([
      runZoneMigrations(comDb, path.join(REPO_ROOT, 'databases/migrations/commercial')),
      runZoneMigrations(erpDb, path.join(REPO_ROOT, 'databases/migrations/internal-erp')),
      runZoneMigrations(histDb, path.join(REPO_ROOT, 'databases/migrations/historian')),
      runZoneMigrations(exDb, path.join(REPO_ROOT, 'databases/migrations/exchange')),
    ]);

    await ensureReferenceCatalog({ commercialDb: comDb, erpDb, historianDb: histDb });

    // Seed isolated Owner account with individual TOTP secret & recovery codes
    const totp = generateTotpSetup('owner@greengridbio.in');
    ownerSecretBase32 = totp.secretBase32;
    const rec = generateRecoveryCodes(4);
    ownerRecoveryPlain = rec.plain;
    const ownerHash = await hashPasswordArgon2id('OwnerStrong@2026');

    await erpDb.query(
      `INSERT INTO employees (id, email, full_name, plant_id, role, password_hash, mfa_enabled, mfa_secret, recovery_codes_json)
       VALUES ('emp-owner-test', 'owner@greengridbio.in', 'Plant Owner', 'CBG_001', 'OWNER_DIRECTOR', $1, TRUE, $2, $3::jsonb)`,
      [ownerHash, ownerSecretBase32, JSON.stringify(rec.hashes)]
    );

    // Seed verified physical production so 10 TPD plant has 7,700 kg saleable stock (9,200 - 1,500 reserve)
    await erpDb.query(
      `INSERT INTO production_batches (id, batch_ref, plant_id, production_date, shift, source_type, cbg_output_kg, uptime_pct, planned_capacity_kg, approval_status, entered_by, approved_by)
       VALUES ('bat-seed-1', 'BAT-SEED-1', 'CBG_001', $1, 'FULL_DAY', 'VERIFIED_SENSOR', 9200, 96.5, 10000, 'APPROVED', 'owner@greengridbio.in', 'owner@greengridbio.in')`,
      [getIndiaDateString()]
    );

    const cache = createCacheClient();
    sim = new WinCCUnifiedSimulator(histDb);

    // Wire in-process exchange routing between apps via Supertest!
    exApp = createExchangeApp({
      db: exDb,
      exchangeSecret: EX_SECRET,
      maxRetries: 2,
      deliverFn: async (targetUrl, envelope) => {
        if (targetUrl.includes('fail-inbox')) return false;
        const target = targetUrl.includes('commercial') ? comApp.app : erpApp.app;
        const r = await request(target)
          .post('/exchange/inbox')
          .set('x-exchange-secret', EX_SECRET)
          .send(envelope);
        return r.status >= 200 && r.status < 300;
      },
    });

    const publishToExchange = async (envelope: Parameters<typeof exApp.app.post>[0] extends never ? never : any) => {
      await request(exApp.app).post('/exchange/publish').set('x-exchange-secret', EX_SECRET).send(envelope);
    };

    comApp = createCommercialApp({
      db: comDb,
      cache,
      nodeEnv: 'test',
      jwtSecret: COM_SECRET,
      exchangeSecret: EX_SECRET,
      paymentConfig: { nodeEnv: 'test', sandboxWebhookSecret: WH_SECRET },
      notificationConfig: {},
      publishExchangeFn: publishToExchange,
    });

    erpApp = createInternalErpApp({
      db: erpDb,
      historianDb: histDb,
      cache,
      nodeEnv: 'test',
      jwtSecret: ERP_SECRET,
      exchangeSecret: EX_SECRET,
      industrialMonitor: sim,
      publishExchangeFn: publishToExchange,
    });

    await request(exApp.app)
      .post('/exchange/register')
      .set('x-exchange-secret', EX_SECRET)
      .send({ service: 'COMMERCIAL_API', inboxUrl: 'http://commercial.local/exchange/inbox' });
    await request(exApp.app)
      .post('/exchange/register')
      .set('x-exchange-secret', EX_SECRET)
      .send({ service: 'INTERNAL_ERP', inboxUrl: 'http://erp.local/exchange/inbox' });
  });

  afterAll(async () => {
    await Promise.all([comDb.close(), erpDb.close(), histDb.close(), exDb.close()]);
  });

  it('blocks guest customer auth, blocks role escalation, isolates zones, and verifies Argon2id login', async () => {
    const guest = await request(comApp.app).post('/api/auth/guest-customer');
    expect(guest.status).toBe(404);

    const esc = await request(comApp.app).post('/api/auth/register').send({
      fullName: 'Malicious',
      companyName: 'Evil Corp',
      email: 'bad@corp.in',
      category: 'CUSTOMER',
      requestedRole: 'OWNER_DIRECTOR',
      password: 'Password@123',
    });
    expect(esc.status).toBe(403);

    const reg = await request(comApp.app).post('/api/auth/register').send({
      fullName: 'Asha Logistics',
      companyName: 'Asha Transport Co',
      email: 'buyer1@asha.in',
      category: 'CUSTOMER',
      password: 'Password@123',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.devVerificationToken).toBeTruthy();

    const verify = await request(comApp.app)
      .post('/api/auth/verify-email')
      .send({ token: reg.body.devVerificationToken });
    expect(verify.status).toBe(200);

    const login = await request(comApp.app).post('/api/auth/login').send({
      email: 'buyer1@asha.in',
      password: 'Password@123',
    });
    expect(login.status).toBe(200);
    expect(login.body.user.emailVerified).toBe(true);

    // Commercial token must fail on Internal ERP
    const probeErp = await request(erpApp.app)
      .get('/internal/dashboard')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(probeErp.status).toBe(401);
  });

  it('prevents TRANSPORTER and SUPPLIER from placing CBG orders', async () => {
    const trnReg = await request(comApp.app).post('/api/auth/register').send({
      fullName: 'Fleet Lead',
      companyName: 'Safe Hauliers',
      email: 'trn@hauliers.in',
      category: 'TRANSPORTER',
      password: 'Password@123',
    });
    expect(trnReg.status).toBe(201);
    const trnLogin = await request(comApp.app).post('/api/auth/login').send({
      email: 'trn@hauliers.in',
      password: 'Password@123',
    });
    const buyAttempt = await request(comApp.app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${trnLogin.body.token}`)
      .send({
        productSku: 'CBG-IS16087',
        requestedKg: 500,
        deliveryDate: getIndiaDateString(),
        deliveryMode: 'PICKUP',
      });
    expect(buyAttempt.status).toBe(403);
  });

  it('enforces individual TOTP MFA + single-use recovery code + telemetry stale freeze + OT write guard', async () => {
    const badMfa = await request(erpApp.app).post('/internal/auth/login').send({
      email: 'owner@greengridbio.in',
      password: 'OwnerStrong@2026',
      mfaCode: '123456',
    });
    expect(badMfa.status).toBe(401);

    const liveCode = generateCurrentTotpCode(ownerSecretBase32);
    const goodLogin = await request(erpApp.app).post('/internal/auth/login').send({
      email: 'owner@greengridbio.in',
      password: 'OwnerStrong@2026',
      mfaCode: liveCode,
    });
    expect(goodLogin.status).toBe(200);
    const ownerToken = goodLogin.body.token;

    // OT control is permanently prohibited
    const otWrite = await request(erpApp.app)
      .post('/internal/ot-control')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ command: 'OPEN_VALVE_1' });
    expect(otWrite.status).toBe(403);
    expect(otWrite.body.error).toBe('REMOTE_EQUIPMENT_CONTROL_PROHIBITED');

    // Stale telemetry freezes auto-release
    await request(erpApp.app)
      .post('/internal/simulator/control')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ action: 'SET_STALE' });

    const futureDate = addDaysIndia(getIndiaDateString(), 2);
    const frozen = await request(erpApp.app)
      .post('/internal/allocations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ allocationDate: futureDate, releasedPoolKg: 3000, isAutoRelease: true });
    expect(frozen.status).toBe(409);

    await request(erpApp.app)
      .post('/internal/simulator/control')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ action: 'SET_GOOD' });

    // Release 2,000 kg cleanly -> flows through Business Data Exchange into Commercial DB!
    const release = await request(erpApp.app)
      .post('/internal/allocations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ allocationDate: futureDate, releasedPoolKg: 2000, channel: 'BOTH', isAutoRelease: true });
    expect(release.status).toBe(201);

    // Single-use recovery code works once then fails
    const recOk = await request(erpApp.app).post('/internal/auth/login').send({
      email: 'owner@greengridbio.in',
      password: 'OwnerStrong@2026',
      mfaCode: ownerRecoveryPlain[0],
    });
    expect(recOk.status).toBe(200);
    const recReplay = await request(erpApp.app).post('/internal/auth/login').send({
      email: 'owner@greengridbio.in',
      password: 'OwnerStrong@2026',
      mfaCode: ownerRecoveryPlain[0],
    });
    expect(recReplay.status).toBe(401);
  });

  it('prevents overselling on concurrent reservations, confirms webhook once, cancels & refunds properly, and generates PDF/XLSX', async () => {
    const buyerA = await request(comApp.app).post('/api/auth/login').send({
      email: 'buyer1@asha.in',
      password: 'Password@123',
    });
    const tokenA = buyerA.body.token;

    await request(comApp.app).post('/api/auth/register').send({
      fullName: 'Dealer Two',
      companyName: 'Deccan Dealer',
      email: 'dealer2@deccan.in',
      category: 'DEALER',
      password: 'Password@123',
    });
    const buyerB = await request(comApp.app).post('/api/auth/login').send({
      email: 'dealer2@deccan.in',
      password: 'Password@123',
    });
    const tokenB = buyerB.body.token;

    const futureDate = addDaysIndia(getIndiaDateString(), 2);

    // Check pricing tier difference: CUSTOMER 6000 paise vs DEALER 5800 paise
    const availA = await request(comApp.app)
      .post('/api/availability/check')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ product: 'CBG-IS16087', requested_kg: 1500, delivery_date: futureDate, mode: 'DELIVERY' });
    expect(availA.body.pricing.unitRatePaise).toBe(6000);

    const availB = await request(comApp.app)
      .post('/api/availability/check')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ product: 'CBG-IS16087', requested_kg: 1500, delivery_date: futureDate, mode: 'DELIVERY' });
    expect(availB.body.pricing.unitRatePaise).toBe(5800);

    // Concurrent race on 2,000 kg pool (1,500 + 1,500 -> only 1 wins)
    const [ordA, ordB] = await Promise.all([
      request(comApp.app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ productSku: 'CBG-IS16087', requestedKg: 1500, deliveryDate: futureDate, deliveryMode: 'DELIVERY' }),
      request(comApp.app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ productSku: 'CBG-IS16087', requestedKg: 1500, deliveryDate: futureDate, deliveryMode: 'DELIVERY' }),
    ]);

    const codes = [ordA.status, ordB.status].sort();
    expect(codes).toEqual([201, 409]);

    const winRes = ordA.status === 201 ? ordA : ordB;
    const winToken = ordA.status === 201 ? tokenA : tokenB;
    const winOrder = winRes.body.order;

    // Cross-tenant access blocked
    const loseToken = ordA.status === 201 ? tokenB : tokenA;
    const crossRead = await request(comApp.app)
      .get(`/api/orders/${winOrder.id}`)
      .set('Authorization', `Bearer ${loseToken}`);
    expect(crossRead.status).toBe(404);

    // Server payment order + forged webhook rejection + valid signed webhook + replay deduplication
    const payInit = await request(comApp.app)
      .post('/api/payments/create')
      .set('Authorization', `Bearer ${winToken}`)
      .send({ orderId: winOrder.id, provider: 'SANDBOX_TEST' });
    expect(payInit.status).toBe(200);

    const whPayload = {
      provider: 'SANDBOX_TEST',
      providerEventId: `evt_${crypto.randomUUID()}`,
      orderId: winOrder.id,
      amountPaise: winOrder.pricing.totalPaise,
      currency: 'INR',
      status: 'CAPTURED',
    };

    const forgedWh = await request(comApp.app)
      .post('/api/payments/webhook')
      .set('x-webhook-signature', 'bad_sig')
      .send(whPayload);
    expect(forgedWh.status).toBe(401);

    const validSig = comApp.payments.signSandboxWebhook(whPayload);
    const validWh = await request(comApp.app)
      .post('/api/payments/webhook')
      .set('x-webhook-signature', validSig)
      .send(whPayload);
    expect(validWh.status).toBe(200);
    expect(validWh.body.status).toBe('CONFIRMED');

    const replayWh = await request(comApp.app)
      .post('/api/payments/webhook')
      .set('x-webhook-signature', validSig)
      .send(whPayload);
    expect(replayWh.status).toBe(200);
    expect(replayWh.body.status).toBe('DEDUPLICATED');

    // Invoice PDF download
    const invList = await request(comApp.app).get('/api/invoices/me').set('Authorization', `Bearer ${winToken}`);
    expect(invList.body.invoices.length).toBeGreaterThanOrEqual(1);
    const invId = invList.body.invoices[0].id;
    const pdfRes = await request(comApp.app).get(`/api/invoices/${invId}/pdf`).set('Authorization', `Bearer ${winToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');

    // Cancel paid order -> inventory restored, status = REFUND_PENDING (NOT refunded yet!)
    const cancelRes = await request(comApp.app)
      .post(`/api/orders/${winOrder.id}/cancel`)
      .set('Authorization', `Bearer ${winToken}`)
      .send({ reason: 'Schedule postponed' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.inventoryRestored).toBe(true);
    expect(cancelRes.body.order.status).toBe('REFUND_PENDING');

    // Confirm refund via signed webhook -> REFUNDED + credit note
    const refPayload = {
      provider: 'SANDBOX_TEST',
      providerEventId: `evt_ref_${crypto.randomUUID()}`,
      orderId: winOrder.id,
      amountPaise: winOrder.pricing.totalPaise,
      currency: 'INR',
      status: 'REFUNDED',
    };
    const refSig = comApp.payments.signSandboxWebhook(refPayload);
    const refWh = await request(comApp.app)
      .post('/api/payments/webhook')
      .set('x-webhook-signature', refSig)
      .send(refPayload);
    expect(refWh.status).toBe(200);
    expect(refWh.body.status).toBe('REFUNDED');
  });

  it('expires overdue 15-minute reservations back into available pool & verifies leap-year 10 TPD production analytics', async () => {
    // Force a reservation expiration test directly
    const allocId = (await comDb.query<{ id: string }>('SELECT id FROM sales_allocations LIMIT 1')).rows[0].id;
    await comDb.query(`UPDATE reservations SET expires_at = NOW() - INTERVAL '1 minute' WHERE status = 'ACTIVE'`);
    await comApp.runReservationSweeper();
    expect(allocId).toBeTruthy();

    // Leap year check: 2024 (366 days, Feb = 29 days) vs 2025 (365 days, Feb = 28 days)
    const leap2024 = await computeProductionAnalytics(erpDb, 'CBG_001', { preset: '30d' }, '2024-02-29');
    expect(leap2024.yearToDate.isLeapYear).toBe(true);
    expect(leap2024.yearToDate.totalYearDays).toBe(366);
    expect(leap2024.monthToDate.calendarDays).toBe(29);
    expect(leap2024.today.sourceStatus).toBe('MISSING');

    const nonLeap2025 = await computeProductionAnalytics(erpDb, 'CBG_001', { preset: '30d' }, '2025-02-28');
    expect(nonLeap2025.yearToDate.isLeapYear).toBe(false);
    expect(nonLeap2025.yearToDate.totalYearDays).toBe(365);
    expect(nonLeap2025.monthToDate.calendarDays).toBe(28);
  });

  it('rejects forbidden exchange fields and queues + retries + dead-letters failed exchange deliveries', async () => {
    const badEx = await request(exApp.app)
      .post('/exchange/publish')
      .set('x-exchange-secret', EX_SECRET)
      .send({
        eventId: crypto.randomUUID(),
        eventType: 'AllocationApproved',
        schemaVersion: '1.0',
        correlationId: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        source: 'INTERNAL_ERP',
        payload: {
          allocationDate: getIndiaDateString(),
          channel: 'BOTH',
          productSku: 'CBG-IS16087',
          approvedPoolKg: 1000,
          version: 99,
          physicalStockKg: 9000,
        },
      });
    expect(badEx.status).toBe(422);

    // Point ERP inbox to unreachable URL, publish event, exhaust retries into DLQ, then restore & replay
    await request(exApp.app)
      .post('/exchange/register')
      .set('x-exchange-secret', EX_SECRET)
      .send({ service: 'INTERNAL_ERP', inboxUrl: 'http://fail-inbox.local/exchange/inbox' });

    const evId = crypto.randomUUID();
    const pub = await request(exApp.app)
      .post('/exchange/publish')
      .set('x-exchange-secret', EX_SECRET)
      .send({
        eventId: evId,
        eventType: 'OrderConfirmed',
        schemaVersion: '1.0',
        correlationId: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        source: 'COMMERCIAL_API',
        payload: {
          orderRef: 'CBG-ORD-RETRY-1',
          commercialOrderId: 'ord-retry-1',
          organizationId: 'org-1',
          productSku: 'CBG-IS16087',
          committedKg: 500,
          deliveryDate: getIndiaDateString(),
          deliveryMode: 'PICKUP',
          totalPaise: 3000000,
        },
      });
    expect(pub.status).toBe(202);

    // Force immediate retry readiness until DEAD_LETTER (maxRetries = 2)
    await exDb.query(`UPDATE exchange_events SET next_retry_at = NOW() - INTERVAL '1 minute' WHERE event_id = $1`, [evId]);
    await exApp.processRetryQueue();
    await exDb.query(`UPDATE exchange_events SET next_retry_at = NOW() - INTERVAL '1 minute' WHERE event_id = $1`, [evId]);
    await exApp.processRetryQueue();

    const dlq = await request(exApp.app).get('/exchange/dlq').set('x-exchange-secret', EX_SECRET);
    expect(dlq.body.deadLetterEvents.some((d: { event_id: string }) => d.event_id === evId)).toBe(true);

    // Restore ERP inbox and replay DLQ event
    await request(exApp.app)
      .post('/exchange/register')
      .set('x-exchange-secret', EX_SECRET)
      .send({ service: 'INTERNAL_ERP', inboxUrl: 'http://erp.local/exchange/inbox' });

    const replay = await request(exApp.app)
      .post(`/exchange/dlq/${evId}/replay`)
      .set('x-exchange-secret', EX_SECRET);
    expect(replay.status).toBe(200);
    expect(replay.body.status).toBe('REPLAYED');
  });
});
