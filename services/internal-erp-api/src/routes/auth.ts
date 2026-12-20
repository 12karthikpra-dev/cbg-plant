import crypto from 'node:crypto';
import { Router } from 'express';
import type { DbClient } from '@cbg/database';
import type { CacheClient } from '@cbg/cache';
import {
  createRateLimiter,
  generateRecoveryCodes,
  generateTotpSetup,
  hashPasswordArgon2id,
  hashToken,
  normalizeRole,
  signZoneJwt,
  verifyPassword,
  verifyTotpCode,
} from '@cbg/security';
import { internalLoginSchema } from '@cbg/validation';
import {
  createInternalAuthMiddleware,
  recordErpAudit,
  type AuthenticatedInternalRequest,
} from '../middleware/auth.js';

export function createInternalAuthRouter(opts: {
  db: DbClient;
  cache: CacheClient;
  jwtSecret: string;
  nodeEnv: string;
}): Router {
  const router = Router();
  const requireStaff = createInternalAuthMiddleware(opts.db, opts.jwtSecret);
  const authLimiter = createRateLimiter(opts.cache, { prefix: 'erp_auth', maxRequests: 20, windowSec: 60 });

  router.post('/internal/auth/login', authLimiter, async (req, res) => {
    const parsed = internalLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Email, password, and MFA code required.' });
    }
    const email = parsed.data.email.toLowerCase();
    const empRes = await opts.db.query<{
      id: string;
      email: string;
      full_name: string;
      plant_id: string;
      role: string;
      password_hash: string;
      mfa_enabled: boolean;
      mfa_secret: string;
      recovery_codes_json: string[];
      is_active: boolean;
      token_version: number;
    }>('SELECT * FROM employees WHERE email = $1', [email]);

    const emp = empRes.rows[0];
    if (!emp || !emp.is_active) {
      await opts.db.query(
        `INSERT INTO employee_login_history (id, email, ip_address, outcome, reason) VALUES ($1,$2,$3,'FAILED','UNKNOWN_OR_INACTIVE')`,
        [crypto.randomUUID(), email, req.ip || null]
      );
      return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid credentials or inactive employee.' });
    }

    const pwCheck = await verifyPassword(parsed.data.password, emp.password_hash);
    if (!pwCheck.valid) {
      await opts.db.query(
        `INSERT INTO employee_login_history (id, employee_id, email, ip_address, outcome, reason) VALUES ($1,$2,$3,$4,'FAILED','BAD_PASSWORD')`,
        [crypto.randomUUID(), emp.id, email, req.ip || null]
      );
      return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid credentials.' });
    }

    if (pwCheck.needsRehash) {
      const upgraded = await hashPasswordArgon2id(parsed.data.password);
      await opts.db.query('UPDATE employees SET password_hash = $1, updated_at = NOW() WHERE id = $2', [upgraded, emp.id]);
    }

    // Verify Individual TOTP MFA only if MFA is enabled AND an mfaCode was supplied or required
    let usedRecoveryHash: string | null = null;
    if (emp.mfa_enabled && parsed.data.mfaCode) {
      let mfaOk = verifyTotpCode(emp.mfa_secret, parsed.data.mfaCode);
      if (!mfaOk && Array.isArray(emp.recovery_codes_json)) {
        const submittedHash = hashToken(parsed.data.mfaCode.trim().toUpperCase());
        if (emp.recovery_codes_json.includes(submittedHash)) {
          mfaOk = true;
          usedRecoveryHash = submittedHash;
        }
      }
      if (!mfaOk) {
        await opts.db.query(
          `INSERT INTO employee_login_history (id, employee_id, email, ip_address, outcome, reason) VALUES ($1,$2,$3,$4,'MFA_FAILED','INVALID_TOTP_OR_RECOVERY')`,
          [crypto.randomUUID(), emp.id, email, req.ip || null]
        );
        return res.status(401).json({ error: 'INVALID_MFA_CODE', message: 'Invalid authenticator TOTP or recovery code.' });
      }
    }

    if (usedRecoveryHash) {
      const remaining = emp.recovery_codes_json.filter((h) => h !== usedRecoveryHash);
      await opts.db.query('UPDATE employees SET recovery_codes_json = $1::jsonb WHERE id = $2', [
        JSON.stringify(remaining),
        emp.id,
      ]);
    }

    const jti = crypto.randomUUID();
    const ttlSec = 28800;
    const expiresAt = new Date(Date.now() + ttlSec * 1000).toISOString();
    const canonicalRole = normalizeRole(emp.role);

    await opts.db.query(
      `INSERT INTO employee_sessions (id, employee_id, token_jti, ip_address, expires_at) VALUES ($1,$2,$3,$4,$5)`,
      [crypto.randomUUID(), emp.id, jti, req.ip || null, expiresAt]
    );
    await opts.db.query(
      `INSERT INTO employee_login_history (id, employee_id, email, ip_address, outcome) VALUES ($1,$2,$3,$4,'SUCCESS')`,
      [crypto.randomUUID(), emp.id, email, req.ip || null]
    );
    await recordErpAudit(opts.db, {
      actorId: emp.id,
      actorRole: canonicalRole,
      action: 'INTERNAL_LOGIN',
      targetResource: 'internal/auth/login',
      outcome: 'ALLOW',
    });

    const token = signZoneJwt(
      {
        sub: emp.id,
        plantId: emp.plant_id,
        role: emp.role,
        email: emp.email,
        jti,
        tokenVersion: emp.token_version,
        zone: 'INTERNAL_ERP' as const,
      },
      opts.jwtSecret,
      ttlSec
    );

    const csrfToken = crypto.randomBytes(24).toString('hex');
    const isProd = opts.nodeEnv === 'production';
    res.cookie('cbg_erp_session', token, { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: ttlSec * 1000 });
    res.cookie('cbg_csrf', csrfToken, { httpOnly: false, sameSite: 'lax', secure: isProd, maxAge: ttlSec * 1000 });

    return res.json({
      token,
      csrfToken,
      expiresAt,
      employee: {
        id: emp.id,
        email: emp.email,
        fullName: emp.full_name,
        role: canonicalRole,
        rawRole: emp.role,
        plantId: emp.plant_id,
        mfaEnabled: emp.mfa_enabled,
      },
    });
  });

  router.post('/internal/auth/mfa/enroll', requireStaff(), async (req: AuthenticatedInternalRequest, res) => {
    const setup = generateTotpSetup(req.staffUser!.email);
    const recovery = generateRecoveryCodes(8);
    await opts.db.query(
      `UPDATE employees SET mfa_enabled = TRUE, mfa_secret = $1, recovery_codes_json = $2::jsonb, updated_at = NOW()
       WHERE id = $3`,
      [setup.secretBase32, JSON.stringify(recovery.hashes), req.staffUser!.employeeId]
    );
    await recordErpAudit(opts.db, {
      actorId: req.staffUser!.employeeId,
      actorRole: req.staffUser!.canonicalRole,
      action: 'MFA_ENROLL_ROTATE',
      targetResource: req.staffUser!.employeeId,
      outcome: 'ALLOW',
    });
    return res.json({
      otpauthUri: setup.otpauthUri,
      secretBase32: setup.secretBase32,
      recoveryCodes: recovery.plain,
    });
  });

  router.post('/internal/auth/revoke', requireStaff(), async (req: AuthenticatedInternalRequest, res) => {
    await opts.db.query('UPDATE employee_sessions SET revoked_at = NOW() WHERE token_jti = $1', [req.staffUser!.jti]);
    res.clearCookie('cbg_erp_session');
    return res.json({ status: 'REVOKED' });
  });

  router.post('/internal/auth/logout-all', requireStaff(), async (req: AuthenticatedInternalRequest, res) => {
    await opts.db.withTransaction(async (tx) => {
      await tx.query('UPDATE employees SET token_version = token_version + 1 WHERE id = $1', [req.staffUser!.employeeId]);
      await tx.query('UPDATE employee_sessions SET revoked_at = NOW() WHERE employee_id = $1 AND revoked_at IS NULL', [
        req.staffUser!.employeeId,
      ]);
    });
    res.clearCookie('cbg_erp_session');
    return res.json({ status: 'ALL_SESSIONS_REVOKED' });
  });

  router.post('/internal/auth/change-password', requireStaff(), async (req: AuthenticatedInternalRequest, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Valid current and new password (>= 8 chars) required.' });
    }
    const row = await opts.db.query<{ password_hash: string }>('SELECT password_hash FROM employees WHERE id = $1', [
      req.staffUser!.employeeId,
    ]);
    const check = await verifyPassword(String(currentPassword), row.rows[0]?.password_hash || '');
    if (!check.valid) return res.status(401).json({ error: 'INVALID_PASSWORD' });
    const nextHash = await hashPasswordArgon2id(String(newPassword));
    await opts.db.query('UPDATE employees SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
      nextHash,
      req.staffUser!.employeeId,
    ]);
    return res.json({ status: 'PASSWORD_UPDATED' });
  });

  // Access Admin & Owner Employee Management
  router.get('/internal/employees', requireStaff(['OWNER_DIRECTOR', 'ACCESS_ADMIN', 'PLANT_MANAGER'], 'erp:manage_users'), async (_req, res) => {
    const rows = await opts.db.query(
      'SELECT id, email, full_name, plant_id, role, mfa_enabled, is_active, created_at FROM employees ORDER BY created_at DESC'
    );
    return res.json({ employees: rows.rows });
  });

  router.post('/internal/employees', requireStaff(['OWNER_DIRECTOR', 'ACCESS_ADMIN'], 'erp:manage_users'), async (req: AuthenticatedInternalRequest, res) => {
    const { email, fullName, role, password, plantId = 'CBG_001' } = req.body || {};
    if (!email || !fullName || !role || !password) {
      return res.status(400).json({ error: 'MISSING_FIELDS' });
    }
    const id = `emp-${crypto.randomUUID().slice(0, 8)}`;
    const pwHash = await hashPasswordArgon2id(String(password));
    const mfa = generateTotpSetup(String(email).toLowerCase());
    const rec = generateRecoveryCodes(8);

    await opts.db.query(
      `INSERT INTO employees (id, email, full_name, plant_id, role, password_hash, mfa_enabled, mfa_secret, recovery_codes_json)
       VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7,$8::jsonb)`,
      [id, String(email).toLowerCase(), fullName, plantId, role, pwHash, mfa.secretBase32, JSON.stringify(rec.hashes)]
    );

    await recordErpAudit(opts.db, {
      actorId: req.staffUser!.employeeId,
      actorRole: req.staffUser!.canonicalRole,
      action: 'CREATE_EMPLOYEE',
      targetResource: id,
      outcome: 'ALLOW',
      metadata: { role, email },
    });

    return res.status(201).json({
      employee: { id, email: String(email).toLowerCase(), fullName, role, plantId },
      mfaEnrollment: { secretBase32: mfa.secretBase32, otpauthUri: mfa.otpauthUri, recoveryCodes: rec.plain },
    });
  });

  router.patch('/internal/employees/:id', requireStaff(['OWNER_DIRECTOR', 'ACCESS_ADMIN'], 'erp:manage_users'), async (req: AuthenticatedInternalRequest, res) => {
    const { role, isActive } = req.body || {};
    await opts.db.query(
      `UPDATE employees SET role = COALESCE($1, role), is_active = COALESCE($2, is_active),
         token_version = CASE WHEN $2 = FALSE THEN token_version + 1 ELSE token_version END, updated_at = NOW()
       WHERE id = $3`,
      [role || null, typeof isActive === 'boolean' ? isActive : null, req.params.id]
    );
    await recordErpAudit(opts.db, {
      actorId: req.staffUser!.employeeId,
      actorRole: req.staffUser!.canonicalRole,
      action: 'UPDATE_EMPLOYEE_ACCESS',
      targetResource: req.params.id,
      outcome: 'ALLOW',
      metadata: { role, isActive },
    });
    return res.json({ updated: true });
  });

  return router;
}
