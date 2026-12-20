import crypto from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';
import jwt from 'jsonwebtoken';
import * as OTPAuth from 'otpauth';
import type { CacheClient } from '@cbg/cache';
import type { Request, Response, NextFunction } from 'express';

// ============================================================================
// Password Hashing — Argon2id with transparent upgrade path from legacy SHA-256
// ============================================================================

export async function hashPasswordArgon2id(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  return argon2id({
    password,
    salt,
    parallelism: 1,
    iterations: 3,
    memorySize: 65536, // 64 MiB
    hashLength: 32,
    outputType: 'encoded',
  });
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (!storedHash) return { valid: false, needsRehash: false };

  if (storedHash.startsWith('$argon2id$')) {
    const valid = await argon2Verify({ password, hash: storedHash });
    return { valid, needsRehash: false };
  }

  // Non-destructive legacy SHA-256 support for migrated accounts only
  if (storedHash.startsWith('legacy_sha256:')) {
    const expectedHex = storedHash.slice('legacy_sha256:'.length);
    const actualHex = crypto.createHash('sha256').update(password).digest('hex');
    const valid =
      expectedHex.length === actualHex.length &&
      crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(actualHex, 'hex'));
    return { valid, needsRehash: valid };
  }

  return { valid: false, needsRehash: false };
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateRandomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

// ============================================================================
// TOTP MFA & Recovery Codes for Internal Users
// ============================================================================

export function generateTotpSetup(email: string, issuer = 'GreenGrid BioEnergy ERP') {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer,
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });
  return {
    secretBase32: secret.base32,
    otpauthUri: totp.toString(),
  };
}

export function verifyTotpCode(secretBase32: string, code: string): boolean {
  if (!secretBase32 || !code) return false;
  try {
    const totp = new OTPAuth.TOTP({
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(secretBase32),
    });
    const delta = totp.validate({ token: code.trim(), window: 1 });
    return delta !== null;
  } catch {
    return false;
  }
}

export function generateCurrentTotpCode(secretBase32: string): string {
  const totp = new OTPAuth.TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
  return totp.generate();
}

export function generateRecoveryCodes(count = 8): { plain: string[]; hashes: string[] } {
  const plain: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = `${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    plain.push(raw);
    hashes.push(hashToken(raw));
  }
  return { plain, hashes };
}

// ============================================================================
// JWT Signing & Verification (Strictly separated Commercial vs Internal secrets)
// ============================================================================

export interface CommercialTokenClaims {
  sub: string;
  orgId: string;
  role: 'CUSTOMER' | 'DEALER' | 'SUPPLIER' | 'TRANSPORTER';
  email: string;
  jti: string;
  tokenVersion: number;
  zone: 'COMMERCIAL';
}

export interface InternalTokenClaims {
  sub: string;
  plantId: string;
  role: string;
  email: string;
  jti: string;
  tokenVersion: number;
  zone: 'INTERNAL_ERP';
}

export function signZoneJwt<T extends object>(payload: T, secret: string, expiresInSec = 28800): string {
  return jwt.sign(payload, secret, { algorithm: 'HS256', expiresIn: expiresInSec });
}

export function verifyZoneJwt<T>(token: string, secret: string): T | null {
  try {
    return jwt.verify(token, secret, { algorithms: ['HS256'] }) as T;
  } catch {
    return null;
  }
}

// ============================================================================
// 11-Role Enterprise Permission Matrix
// ============================================================================

export type CanonicalRole =
  | 'CUSTOMER'
  | 'DEALER'
  | 'SUPPLIER'
  | 'TRANSPORTER'
  | 'PLANT_OPERATOR'
  | 'INVENTORY_MANAGER'
  | 'MAINTENANCE_ENGINEER'
  | 'FINANCE_MANAGER'
  | 'PLANT_MANAGER'
  | 'ACCESS_ADMIN'
  | 'OWNER_DIRECTOR';

export function normalizeRole(role: string): CanonicalRole {
  const aliases: Record<string, CanonicalRole> = {
    INTERNAL_STAFF: 'PLANT_OPERATOR',
    ENGINEER: 'MAINTENANCE_ENGINEER',
    FINANCE: 'FINANCE_MANAGER',
    SALES: 'PLANT_MANAGER',
    PROCUREMENT_DISPATCH: 'INVENTORY_MANAGER',
  };
  return (aliases[role] || role) as CanonicalRole;
}

export type Permission =
  | 'commercial:browse'
  | 'commercial:buy_cbg'
  | 'commercial:view_own_orders'
  | 'commercial:bulk_contracts'
  | 'supplier:manage_deliveries'
  | 'transporter:manage_trips'
  | 'erp:view_telemetry'
  | 'erp:log_production'
  | 'erp:approve_production'
  | 'erp:manage_inventory'
  | 'erp:release_allocations'
  | 'erp:manage_maintenance'
  | 'erp:manage_finance'
  | 'erp:manage_procurement'
  | 'erp:manage_dispatch'
  | 'erp:manage_users'
  | 'erp:view_audit_logs'
  | 'erp:view_executive_dashboard'
  | 'erp:use_ai_assistant';

export const ROLE_PERMISSIONS: Record<CanonicalRole, readonly Permission[]> = {
  CUSTOMER: ['commercial:browse', 'commercial:buy_cbg', 'commercial:view_own_orders'],
  DEALER: [
    'commercial:browse',
    'commercial:buy_cbg',
    'commercial:view_own_orders',
    'commercial:bulk_contracts',
  ],
  SUPPLIER: ['commercial:browse', 'supplier:manage_deliveries'],
  TRANSPORTER: ['commercial:browse', 'transporter:manage_trips'],
  PLANT_OPERATOR: [
    'erp:view_telemetry',
    'erp:log_production',
    'erp:use_ai_assistant',
  ],
  INVENTORY_MANAGER: [
    'erp:manage_inventory',
    'erp:manage_procurement',
    'erp:manage_dispatch',
    'erp:use_ai_assistant',
  ],
  MAINTENANCE_ENGINEER: [
    'erp:view_telemetry',
    'erp:manage_maintenance',
    'erp:use_ai_assistant',
  ],
  FINANCE_MANAGER: [
    'erp:manage_finance',
    'erp:manage_procurement',
    'erp:view_executive_dashboard',
    'erp:use_ai_assistant',
  ],
  PLANT_MANAGER: [
    'erp:view_telemetry',
    'erp:log_production',
    'erp:approve_production',
    'erp:manage_inventory',
    'erp:release_allocations',
    'erp:manage_maintenance',
    'erp:manage_procurement',
    'erp:manage_dispatch',
    'erp:view_audit_logs',
    'erp:view_executive_dashboard',
    'erp:use_ai_assistant',
  ],
  ACCESS_ADMIN: ['erp:manage_users', 'erp:view_audit_logs'],
  OWNER_DIRECTOR: [
    'erp:view_telemetry',
    'erp:log_production',
    'erp:approve_production',
    'erp:manage_inventory',
    'erp:release_allocations',
    'erp:manage_maintenance',
    'erp:manage_finance',
    'erp:manage_procurement',
    'erp:manage_dispatch',
    'erp:manage_users',
    'erp:view_audit_logs',
    'erp:view_executive_dashboard',
    'erp:use_ai_assistant',
  ],
};

export function hasPermission(role: string, permission: Permission): boolean {
  const canonical = normalizeRole(role);
  const perms = ROLE_PERMISSIONS[canonical];
  return Boolean(perms && perms.includes(permission));
}

// ============================================================================
// Rate Limiting & CSRF Protection Middleware
// ============================================================================

export function createRateLimiter(
  cache: CacheClient,
  opts: { prefix: string; maxRequests: number; windowSec: number }
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `rl:${opts.prefix}:${ip}`;
    const count = await cache.incrWithExpiry(key, opts.windowSec);
    res.setHeader('X-RateLimit-Limit', String(opts.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, opts.maxRequests - count)));
    if (count > opts.maxRequests) {
      return res.status(429).json({
        error: 'RATE_LIMITED',
        message: 'Too many requests. Please wait before retrying.',
      });
    }
    return next();
  };
}

/**
 * Enforces double-submit CSRF validation ONLY when authentication arrives via HTTP-only cookie
 * instead of an explicit Authorization: Bearer header.
 */
export function csrfProtection(cookieName: string) {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  return (req: Request, res: Response, next: NextFunction) => {
    if (safeMethods.has(req.method)) return next();
    const hasBearer = req.header('authorization')?.startsWith('Bearer ');
    const hasCookie = Boolean((req as Request & { cookies?: Record<string, string> }).cookies?.[cookieName]);
    if (!hasCookie || hasBearer) return next();

    const csrfCookie = (req as Request & { cookies?: Record<string, string> }).cookies?.['cbg_csrf'];
    const csrfHeader = req.header('x-csrf-token');
    if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
      return res.status(403).json({ error: 'CSRF_INVALID', message: 'Invalid or missing CSRF token.' });
    }
    return next();
  };
}
