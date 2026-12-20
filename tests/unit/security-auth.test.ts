import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  generateCurrentTotpCode,
  generateRecoveryCodes,
  generateTotpSetup,
  hasPermission,
  hashPasswordArgon2id,
  hashToken,
  normalizeRole,
  signZoneJwt,
  verifyPassword,
  verifyTotpCode,
  verifyZoneJwt,
} from '../../packages/security/src/index.js';
import { calculateOrderPricing, canTransitionOrder, computeInventoryPosition } from '../../packages/shared-schemas/src/index.js';

describe('Phase 3 & 4 Unit Contracts: Argon2id, TOTP MFA, 11-Role RBAC, Pricing & Inventory Formulas', () => {
  it('hashes and verifies passwords with Argon2id and detects legacy SHA-256 for transparent rehash', async () => {
    const hash = await hashPasswordArgon2id('StrongPass@2026');
    expect(hash.startsWith('$argon2id$')).toBe(true);

    const ok = await verifyPassword('StrongPass@2026', hash);
    expect(ok).toEqual({ valid: true, needsRehash: false });

    const bad = await verifyPassword('WrongPass', hash);
    expect(bad).toEqual({ valid: false, needsRehash: false });

    const legacySha = `legacy_sha256:${crypto.createHash('sha256').update('LegacyPass1').digest('hex')}`;
    const legOk = await verifyPassword('LegacyPass1', legacySha);
    expect(legOk).toEqual({ valid: true, needsRehash: true });
  });

  it('validates individual TOTP MFA codes and rejects hardcoded fallback codes', () => {
    const setup = generateTotpSetup('operator@greengridbio.in');
    const liveCode = generateCurrentTotpCode(setup.secretBase32);
    expect(verifyTotpCode(setup.secretBase32, liveCode)).toBe(true);
    expect(verifyTotpCode(setup.secretBase32, '000000')).toBe(false);

    const recovery = generateRecoveryCodes(4);
    expect(recovery.plain).toHaveLength(4);
    expect(hashToken(recovery.plain[0])).toBe(recovery.hashes[0]);
  });

  it('isolates Commercial vs Internal JWT signing secrets and enforces 11-role RBAC permissions', () => {
    const token = signZoneJwt({ sub: 'u1', zone: 'COMMERCIAL' }, 'com-secret-1234567890');
    expect(verifyZoneJwt(token, 'com-secret-1234567890')).not.toBeNull();
    expect(verifyZoneJwt(token, 'erp-secret-1234567890')).toBeNull();

    expect(hasPermission('CUSTOMER', 'commercial:buy_cbg')).toBe(true);
    expect(hasPermission('DEALER', 'commercial:bulk_contracts')).toBe(true);
    expect(hasPermission('TRANSPORTER', 'commercial:buy_cbg')).toBe(false);
    expect(hasPermission('SUPPLIER', 'commercial:buy_cbg')).toBe(false);
    expect(hasPermission('TRANSPORTER', 'transporter:manage_trips')).toBe(true);
    expect(hasPermission('ACCESS_ADMIN', 'erp:manage_users')).toBe(true);
    expect(hasPermission('ACCESS_ADMIN', 'erp:manage_finance')).toBe(false);
    expect(normalizeRole('INTERNAL_STAFF')).toBe('PLANT_OPERATOR');
    expect(hasPermission('OWNER_DIRECTOR', 'erp:view_executive_dashboard')).toBe(true);
  });

  it('computes centralized pricing consistently across channels and contract overrides', () => {
    const rule = {
      standardRatePaise: 6000,
      dealerRatePaise: 5800,
      freightFlatPaise: 250000,
      bulkDiscountBps: 200,
      gstRateBps: 500,
    };

    const cust = calculateOrderPricing({ rule, buyerRole: 'CUSTOMER', quantityKg: 1000, deliveryMode: 'DELIVERY' });
    expect(cust.unitRatePaise).toBe(6000);
    expect(cust.subtotalPaise).toBe(6000000);
    expect(cust.freightPaise).toBe(250000);
    expect(cust.taxPaise).toBe(312500);
    expect(cust.totalPaise).toBe(6562500);

    const dealer = calculateOrderPricing({ rule, buyerRole: 'DEALER', quantityKg: 1000, deliveryMode: 'PICKUP' });
    expect(dealer.unitRatePaise).toBe(5800);
    expect(dealer.freightPaise).toBe(0);
    expect(dealer.rateSource).toBe('DEALER_TIER');
  });

  it('computes authoritative physical, saleable, and uncommitted inventory and enforces order transitions', () => {
    const pos = computeInventoryPosition({
      openingStockKg: 2500,
      verifiedProductionKg: 9200,
      verifiedReceiptsKg: 0,
      verifiedDispatchesKg: 3200,
      approvedCorrectionsKg: 0,
      operationalReserveKg: 1500,
      qualityHoldKg: 500,
      activeReservationsKg: 1000,
      undispatchedCommittedKg: 2000,
    });
    expect(pos.physicalClosingStockKg).toBe(8500);
    expect(pos.saleableStockKg).toBe(6500);
    expect(pos.availableUncommittedStockKg).toBe(3500);
    expect(pos.isNegativeDiscrepancy).toBe(false);

    expect(canTransitionOrder('RESERVED', 'PAYMENT_PENDING')).toBe(true);
    expect(canTransitionOrder('RESERVED', 'DELIVERED')).toBe(false);
    expect(canTransitionOrder('CANCELLED', 'CONFIRMED')).toBe(false);
  });
});
