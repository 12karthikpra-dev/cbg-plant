// Section 18 & Milestone 1 Automated Security & Acceptance Gate Verification
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const COMMERCIAL = 'http://localhost:4001';
const ERP = 'http://localhost:4002';
const EXCHANGE = 'http://localhost:4003';
const EXCHANGE_SECRET = process.env.EXCHANGE_SECRET || 'cbg-exchange-internal-bridge-v1';

async function jsonPost(url: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function jsonGet(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function run() {
  console.log('Running Section 18 & Milestone 1 Security & Acceptance Gates...\n');

  // 1. Vendor/Customer registration requesting OWNER_DIRECTOR/ADMIN must fail (403)
  const regEscalation = await jsonPost(`${COMMERCIAL}/api/auth/register`, {
    fullName: 'Attacker',
    companyName: 'Test Co',
    email: `esc-${Date.now()}@example.in`,
    category: 'CUSTOMER',
    requestedRole: 'OWNER_DIRECTOR',
    password: 'Password@123',
  });
  assert.equal(regEscalation.status, 403, 'Privilege escalation during registration must return 403');
  console.log('PASS [Gate 1]: Registration role escalation blocked (403)');

  // 2. Customer login & Internal API isolation check
  const buyerLogin = await jsonPost(`${COMMERCIAL}/api/auth/login`, {
    email: 'buyer@westernlogistics.in',
    password: 'Demo@123',
  });
  assert.equal(buyerLogin.status, 200, 'Demo buyer login should succeed');
  const buyerToken = buyerLogin.data.token;

  const probeInternalFromBuyer = await jsonGet(`${ERP}/internal/dashboard`, {
    Authorization: `Bearer ${buyerToken}`,
  });
  assert.equal(probeInternalFromBuyer.status, 401, 'Commercial token must be rejected by Internal ERP gateway');

  const probeInternalOnCommercial = await jsonGet(`${COMMERCIAL}/internal/dashboard`, {
    Authorization: `Bearer ${buyerToken}`,
  });
  assert.equal(probeInternalOnCommercial.status, 404, 'Commercial server must not expose /internal routes');
  console.log('PASS [Gate 2]: Commercial token & external surface completely isolated from Internal ERP');

  // 3. Cross-tenant order lookup denied
  const dealerLogin = await jsonPost(`${COMMERCIAL}/api/auth/login`, {
    email: 'bulk@deccanfuels.in',
    password: 'Demo@123',
  });
  const crossTenantOrder = await jsonGet(`${COMMERCIAL}/api/orders/ord-00001`, {
    Authorization: `Bearer ${dealerLogin.data.token}`,
  });
  assert.equal(crossTenantOrder.status, 404, 'Cross-tenant order ID substitution must not disclose existence');
  console.log('PASS [Gate 3]: Cross-tenant order ID lookup blocked (404)');

  // 4. Availability check follows external data contract (no stock counts or plant_id)
  const avail = await jsonPost(
    `${COMMERCIAL}/api/availability/check`,
    { product: 'CBG-IS16087', requested_kg: 500, delivery_date: '2026-12-22', mode: 'DELIVERY' },
    { Authorization: `Bearer ${buyerToken}` }
  );
  assert.equal(avail.status, 200);
  assert.equal(avail.data.decision, 'OFFER_AVAILABLE');
  const rawAvail = JSON.stringify(avail.data);
  assert.ok(!rawAvail.includes('approvedPoolKg') && !rawAvail.includes('physical') && !rawAvail.includes('CBG_001'));
  console.log('PASS [Gate 4]: External availability response omits stock counts and plant IDs');

  // 5. Business Data Exchange rejects unapproved outbound fields
  const badExchange = await jsonPost(
    `${EXCHANGE}/exchange/publish`,
    {
      eventId: crypto.randomUUID(),
      eventType: 'AllocationApproved',
      schemaVersion: '1.0',
      correlationId: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      source: 'INTERNAL_ERP',
      payload: {
        allocationDate: '2026-12-22',
        channel: 'BOTH',
        productSku: 'CBG-IS16087',
        approvedPoolKg: 1000,
        version: 99,
        physicalStockKg: 8000,
      },
    },
    { 'x-exchange-secret': EXCHANGE_SECRET }
  );
  assert.equal(badExchange.status, 422, 'Unapproved outbound schema field must be rejected by Business Data Exchange');
  console.log('PASS [Gate 5]: Unapproved outbound field blocked by Business Data Exchange (422)');

  // 6. Concurrency test: two simultaneous orders for remaining 2,000 kg on 2026-12-22 (3000 pool - 1000 committed = 2000 left)
  const [reqA, reqB] = await Promise.all([
    jsonPost(
      `${COMMERCIAL}/api/orders`,
      {
        productSku: 'CBG-IS16087',
        requestedKg: 1500,
        deliveryDate: '2026-12-22',
        deliveryMode: 'DELIVERY',
        idempotencyKey: `conc-a-${Date.now()}`,
      },
      { Authorization: `Bearer ${buyerToken}` }
    ),
    jsonPost(
      `${COMMERCIAL}/api/orders`,
      {
        productSku: 'CBG-IS16087',
        requestedKg: 1500,
        deliveryDate: '2026-12-22',
        deliveryMode: 'DELIVERY',
        idempotencyKey: `conc-b-${Date.now()}`,
      },
      { Authorization: `Bearer ${dealerLogin.data.token}` }
    ),
  ]);
  const statuses = [reqA.status, reqB.status].sort();
  assert.deepEqual(statuses, [201, 409], 'At most one concurrent request for last remaining allocation can succeed');
  const winningOrder = reqA.status === 201 ? reqA.data.order : reqB.data.order;
  const winnerToken = reqA.status === 201 ? buyerToken : dealerLogin.data.token;
  console.log('PASS [Gate 6]: Concurrent last-stock reservations prevented overselling (201 vs 409)');

  // 7. Forged payment webhook rejected; valid signed webhook confirms once and deduplicates replay
  const forged = await jsonPost(
    `${COMMERCIAL}/api/payments/webhook`,
    { providerEventId: 'evt_forged', orderId: winningOrder.id, amountPaise: winningOrder.totalPaise, currency: 'INR', status: 'CAPTURED' },
    { 'x-webhook-signature': 'deadbeef' }
  );
  assert.equal(forged.status, 401, 'Forged webhook signature must fail');

  const intent = await jsonPost(`${COMMERCIAL}/api/payments/create`, { orderId: winningOrder.id }, { Authorization: `Bearer ${winnerToken}` });
  assert.equal(intent.status, 200);
  const validPay = await jsonPost(`${COMMERCIAL}/api/payments/webhook`, intent.data.sandboxWebhookDemo.payload, {
    'x-webhook-signature': intent.data.sandboxWebhookDemo.signature,
  });
  assert.equal(validPay.status, 200);
  assert.equal(validPay.data.status, 'CONFIRMED');
  const replayPay = await jsonPost(`${COMMERCIAL}/api/payments/webhook`, intent.data.sandboxWebhookDemo.payload, {
    'x-webhook-signature': intent.data.sandboxWebhookDemo.signature,
  });
  assert.equal(replayPay.data.status, 'DEDUPLICATED');
  console.log('PASS [Gate 7]: Forged webhook rejected (401) & valid payment deduplicated');

  // 8. Staff MFA login, Stale Telemetry Freeze, Replay Guard & Session Revocation
  const staffLogin = await jsonPost(`${ERP}/internal/auth/login`, {
    email: 'owner@company-domain.in',
    password: 'Staff@123',
    mfaCode: '123456',
  });
  assert.equal(staffLogin.status, 200);
  const staffToken = staffLogin.data.token;

  await jsonPost(`${ERP}/internal/simulator/control`, { action: 'SET_STALE' }, { Authorization: `Bearer ${staffToken}` });
  const frozenAlloc = await jsonPost(
    `${ERP}/internal/allocations`,
    { allocationDate: '2026-12-25', releasedPoolKg: 1000, isAutoRelease: true },
    { Authorization: `Bearer ${staffToken}` }
  );
  assert.equal(frozenAlloc.status, 409, 'Automatic allocation release must freeze on stale telemetry');

  const replayTest = await jsonPost(`${ERP}/internal/simulator/control`, { action: 'TEST_REPLAY' }, { Authorization: `Bearer ${staffToken}` });
  assert.equal(replayTest.data.replayResult.accepted, false);

  await jsonPost(`${ERP}/internal/simulator/control`, { action: 'SET_GOOD' }, { Authorization: `Bearer ${staffToken}` });
  console.log('PASS [Gate 8]: Stale telemetry froze auto-release (409) & WinCC replay quarantined');

  // 9. Staff session revocation immediately stops access
  await jsonPost(`${ERP}/internal/auth/revoke`, {}, { Authorization: `Bearer ${staffToken}` });
  const afterRevoke = await jsonGet(`${ERP}/internal/dashboard`, { Authorization: `Bearer ${staffToken}` });
  assert.equal(afterRevoke.status, 401, 'Revoked staff token must immediately lose access');
  console.log('PASS [Gate 9]: Revoked staff session immediately denied (401)');

  console.log('\nALL 9 SECURITY & ACCEPTANCE GATES PASSED.');
}

run().catch((err) => {
  console.error('\nACCEPTANCE GATE FAILED:', err);
  process.exit(1);
});
