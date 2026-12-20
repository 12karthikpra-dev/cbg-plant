import crypto from 'node:crypto';
import { Router } from 'express';
import type { DbClient } from '@cbg/database';
import type { CacheClient } from '@cbg/cache';
import {
  createRateLimiter,
  generateRandomToken,
  hashPasswordArgon2id,
  hashToken,
  signZoneJwt,
  verifyPassword,
} from '@cbg/security';
import {
  loginSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerCommercialSchema,
} from '@cbg/validation';
import { createCommercialAuthMiddleware, recordCommercialAudit, type AuthenticatedCommercialRequest } from '../middleware/auth.js';
import type { NotificationService } from '../services/notifications.js';

export function createCommercialAuthRouter(opts: {
  db: DbClient;
  cache: CacheClient;
  jwtSecret: string;
  nodeEnv: string;
  notifications: NotificationService;
}): Router {
  const router = Router();
  const requireAuth = createCommercialAuthMiddleware(opts.db, opts.jwtSecret);
  const authLimiter = createRateLimiter(opts.cache, { prefix: 'com_auth', maxRequests: 25, windowSec: 60 });

  const INTERNAL_ONLY_ROLES = new Set([
    'OWNER_DIRECTOR',
    'PLANT_MANAGER',
    'PLANT_OPERATOR',
    'INVENTORY_MANAGER',
    'MAINTENANCE_ENGINEER',
    'FINANCE_MANAGER',
    'ACCESS_ADMIN',
    'INTERNAL_STAFF',
    'ADMIN',
    'STAFF',
  ]);

  router.post('/api/auth/register', authLimiter, async (req, res) => {
    const requested = req.body?.requestedRole ? String(req.body.requestedRole).toUpperCase() : '';
    if (requested && INTERNAL_ONLY_ROLES.has(requested)) {
      await recordCommercialAudit(opts.db, {
        actorRole: 'ANONYMOUS',
        action: 'REGISTER_ROLE_ESCALATION_ATTEMPT',
        targetResource: 'auth/register',
        outcome: 'DENY',
        metadata: { requestedRole: requested, email: req.body?.email },
      });
      return res.status(403).json({
        error: 'PRIVILEGE_ESCALATION_BLOCKED',
        message: 'Internal staff or director roles cannot be requested through public registration.',
      });
    }

    const parsed = registerCommercialSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid registration payload',
      });
    }

    const data = parsed.data;
    const email = data.email.toLowerCase();
    const existing = await opts.db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'EMAIL_EXISTS', message: 'An account with this email already exists.' });
    }

    const orgId = `org-${crypto.randomUUID().slice(0, 8)}`;
    const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
    const orgCodePrefix = data.category === 'CUSTOMER' ? 'CUS' : data.category === 'DEALER' ? 'DLR' : data.category === 'SUPPLIER' ? 'SUP' : 'TRN';
    const orgCode = `${orgCodePrefix}-${Math.floor(1000 + Math.random() * 9000)}`;
    const passwordHash = await hashPasswordArgon2id(data.password);
    const verifyToken = generateRandomToken(24);
    const verifyHash = hashToken(verifyToken);

    const verificationStatus = data.category === 'CUSTOMER' ? 'APPROVED' : 'PENDING_REVIEW';

    await opts.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO organizations (id, code, legal_name, category, gstin, city, state, verification_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [orgId, orgCode, data.companyName, data.category, data.gstin || null, data.city || null, data.state || null, verificationStatus]
      );
      await tx.query(
        `INSERT INTO users (id, email, phone, full_name, password_hash, organization_id, role, email_verified, email_verification_token_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, $8)`,
        [userId, email, data.phone || null, data.fullName, passwordHash, orgId, data.category, verifyHash]
      );
      await tx.query(
        `INSERT INTO memberships (id, user_id, organization_id, role, status) VALUES ($1, $2, $3, $4, 'ACTIVE')`,
        [crypto.randomUUID(), userId, orgId, data.category]
      );
      await tx.query(
        `INSERT INTO notification_preferences (user_id, email_enabled, sms_enabled, whatsapp_enabled, marketing_consent)
         VALUES ($1, TRUE, FALSE, FALSE, FALSE)`,
        [userId]
      );
    });

    await opts.notifications.notify({
      userId,
      organizationId: orgId,
      recipientEmail: email,
      eventType: 'EMAIL_VERIFICATION',
      title: 'Verify your GreenGrid BioEnergy account',
      body: `Use verification token ${verifyToken} to verify your business email address.`,
      dedupKey: `verify:${userId}`,
    });

    await recordCommercialAudit(opts.db, {
      actorId: userId,
      actorRole: data.category,
      action: 'REGISTER_COMMERCIAL_ACCOUNT',
      targetResource: orgId,
      outcome: 'ALLOW',
    });

    return res.status(201).json({
      message:
        verificationStatus === 'APPROVED'
          ? 'Account registered. Please verify your email and sign in.'
          : 'Vendor account registered and queued for compliance review.',
      user: { id: userId, email, fullName: data.fullName, role: data.category, emailVerified: false },
      organization: { id: orgId, code: orgCode, legalName: data.companyName, category: data.category, verificationStatus },
      ...(opts.nodeEnv !== 'production' ? { devVerificationToken: verifyToken } : {}),
    });
  });

  router.post('/api/auth/verify-email', async (req, res) => {
    const token = String(req.body?.token || '').trim();
    if (!token) return res.status(400).json({ error: 'TOKEN_REQUIRED' });
    const tokenHash = hashToken(token);
    const upd = await opts.db.query<{ id: string }>(
      `UPDATE users SET email_verified = TRUE, email_verified_at = NOW(), email_verification_token_hash = NULL
       WHERE email_verification_token_hash = $1 RETURNING id`,
      [tokenHash]
    );
    if (upd.rows.length === 0) {
      return res.status(400).json({ error: 'INVALID_VERIFICATION_TOKEN' });
    }
    return res.json({ status: 'VERIFIED' });
  });

  router.post('/api/auth/login', authLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Valid email and password required.' });
    }
    const email = parsed.data.email.toLowerCase();
    const userRes = await opts.db.query<{
      id: string;
      email: string;
      full_name: string;
      password_hash: string;
      organization_id: string;
      role: 'CUSTOMER' | 'DEALER' | 'SUPPLIER' | 'TRANSPORTER';
      email_verified: boolean;
      is_active: boolean;
      token_version: number;
    }>('SELECT * FROM users WHERE email = $1', [email]);

    const user = userRes.rows[0];
    if (!user) {
      await opts.db.query(
        `INSERT INTO login_history (id, email, ip_address, user_agent, outcome, reason) VALUES ($1,$2,$3,$4,'FAILED','UNKNOWN_EMAIL')`,
        [crypto.randomUUID(), email, req.ip || null, req.header('user-agent') || null]
      );
      return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
    }

    if (!user.is_active) {
      await opts.db.query(
        `INSERT INTO login_history (id, user_id, email, ip_address, outcome, reason) VALUES ($1,$2,$3,$4,'LOCKED','ACCOUNT_DEACTIVATED')`,
        [crypto.randomUUID(), user.id, email, req.ip || null]
      );
      return res.status(403).json({ error: 'ACCOUNT_DEACTIVATED', message: 'Account has been deactivated.' });
    }

    const check = await verifyPassword(parsed.data.password, user.password_hash);
    if (!check.valid) {
      await opts.db.query(
        `INSERT INTO login_history (id, user_id, email, ip_address, user_agent, outcome, reason) VALUES ($1,$2,$3,$4,$5,'FAILED','BAD_PASSWORD')`,
        [crypto.randomUUID(), user.id, email, req.ip || null, req.header('user-agent') || null]
      );
      return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
    }

    if (check.needsRehash) {
      const upgraded = await hashPasswordArgon2id(parsed.data.password);
      await opts.db.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [upgraded, user.id]);
    }

    const orgRes = await opts.db.query('SELECT * FROM organizations WHERE id = $1', [user.organization_id]);
    const org = orgRes.rows[0];
    if (!org || !org.is_active) {
      return res.status(403).json({ error: 'ORG_INACTIVE', message: 'Organization is inactive.' });
    }

    const jti = crypto.randomUUID();
    const ttlSec = 28800; // 8 hours
    const expiresAt = new Date(Date.now() + ttlSec * 1000).toISOString();

    await opts.db.query(
      `INSERT INTO user_sessions (id, user_id, token_jti, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [crypto.randomUUID(), user.id, jti, req.ip || null, req.header('user-agent') || null, expiresAt]
    );
    await opts.db.query(
      `INSERT INTO login_history (id, user_id, email, ip_address, user_agent, outcome) VALUES ($1,$2,$3,$4,$5,'SUCCESS')`,
      [crypto.randomUUID(), user.id, email, req.ip || null, req.header('user-agent') || null]
    );

    const token = signZoneJwt(
      {
        sub: user.id,
        orgId: user.organization_id,
        role: user.role,
        email: user.email,
        jti,
        tokenVersion: user.token_version,
        zone: 'COMMERCIAL' as const,
      },
      opts.jwtSecret,
      ttlSec
    );

    const csrfToken = crypto.randomBytes(24).toString('hex');
    const isProd = opts.nodeEnv === 'production';
    res.cookie('cbg_com_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      maxAge: ttlSec * 1000,
    });
    res.cookie('cbg_csrf', csrfToken, {
      httpOnly: false,
      sameSite: 'lax',
      secure: isProd,
      maxAge: ttlSec * 1000,
    });

    return res.json({
      token,
      csrfToken,
      expiresAt,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        emailVerified: user.email_verified,
      },
      organization: {
        id: org.id,
        code: org.code,
        legalName: org.legal_name,
        category: org.category,
        gstin: org.gstin,
        city: org.city,
        state: org.state,
        verificationStatus: org.verification_status,
        creditLimitPaise: Number(org.credit_limit_paise),
        creditUsedPaise: Number(org.credit_used_paise),
      },
    });
  });

  router.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
    const parsed = passwordResetRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_EMAIL' });
    const email = parsed.data.email.toLowerCase();
    const userRes = await opts.db.query<{ id: string; organization_id: string }>('SELECT id, organization_id FROM users WHERE email = $1', [email]);
    let devResetToken: string | undefined;
    if (userRes.rows[0]) {
      const resetToken = generateRandomToken(24);
      const resetHash = hashToken(resetToken);
      const exp = new Date(Date.now() + 3600_000).toISOString();
      await opts.db.query('UPDATE users SET password_reset_token_hash = $1, password_reset_expires_at = $2 WHERE id = $3', [
        resetHash,
        exp,
        userRes.rows[0].id,
      ]);
      await opts.notifications.notify({
        userId: userRes.rows[0].id,
        organizationId: userRes.rows[0].organization_id,
        recipientEmail: email,
        eventType: 'PASSWORD_RESET',
        title: 'Password reset requested',
        body: `Reset token: ${resetToken} (valid for 60 minutes).`,
        dedupKey: `pwreset:${userRes.rows[0].id}:${resetHash.slice(0, 12)}`,
      });
      if (opts.nodeEnv !== 'production') devResetToken = resetToken;
    }
    return res.json({
      message: 'If the email is registered, password reset instructions have been issued.',
      ...(devResetToken ? { devResetToken } : {}),
    });
  });

  router.post('/api/auth/reset-password', authLimiter, async (req, res) => {
    const parsed = passwordResetConfirmSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Valid reset token and strong password required.' });
    }
    const resetHash = hashToken(parsed.data.token);
    const userRes = await opts.db.query<{ id: string; password_reset_expires_at: string }>(
      'SELECT id, password_reset_expires_at FROM users WHERE password_reset_token_hash = $1',
      [resetHash]
    );
    const user = userRes.rows[0];
    if (!user || new Date(user.password_reset_expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'INVALID_OR_EXPIRED_TOKEN' });
    }
    const newHash = await hashPasswordArgon2id(parsed.data.newPassword);
    await opts.db.withTransaction(async (tx) => {
      await tx.query(
        `UPDATE users SET password_hash = $1, password_reset_token_hash = NULL, password_reset_expires_at = NULL, token_version = token_version + 1 WHERE id = $2`,
        [newHash, user.id]
      );
      await tx.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
    });
    return res.json({ status: 'PASSWORD_RESET_COMPLETE' });
  });

  router.post('/api/auth/change-password', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Current and strong new password (>= 8 chars) required.' });
    }
    const u = await opts.db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [
      req.commercialUser!.userId,
    ]);
    const check = await verifyPassword(String(currentPassword), u.rows[0]?.password_hash || '');
    if (!check.valid) return res.status(401).json({ error: 'INVALID_PASSWORD' });
    const nextHash = await hashPasswordArgon2id(String(newPassword));
    await opts.db.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
      nextHash,
      req.commercialUser!.userId,
    ]);
    return res.json({ status: 'PASSWORD_UPDATED' });
  });

  router.post('/api/auth/logout', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    await opts.db.query('UPDATE user_sessions SET revoked_at = NOW() WHERE token_jti = $1', [req.commercialUser!.jti]);
    res.clearCookie('cbg_com_session');
    res.clearCookie('cbg_csrf');
    return res.json({ status: 'LOGGED_OUT' });
  });

  router.post('/api/auth/logout-all', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    await opts.db.withTransaction(async (tx) => {
      await tx.query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [req.commercialUser!.userId]);
      await tx.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
        req.commercialUser!.userId,
      ]);
    });
    res.clearCookie('cbg_com_session');
    res.clearCookie('cbg_csrf');
    return res.json({ status: 'ALL_SESSIONS_REVOKED' });
  });

  router.post('/api/auth/deactivate', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    await opts.db.withTransaction(async (tx) => {
      await tx.query('UPDATE users SET is_active = FALSE, token_version = token_version + 1 WHERE id = $1', [
        req.commercialUser!.userId,
      ]);
      await tx.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
        req.commercialUser!.userId,
      ]);
    });
    res.clearCookie('cbg_com_session');
    return res.json({ status: 'ACCOUNT_DEACTIVATED' });
  });

  router.get('/api/auth/me', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    const u = await opts.db.query(
      'SELECT id, email, phone, full_name, role, email_verified, phone_verified, created_at FROM users WHERE id = $1',
      [req.commercialUser!.userId]
    );
    const org = await opts.db.query('SELECT * FROM organizations WHERE id = $1', [req.commercialUser!.organizationId]);
    return res.json({ user: u.rows[0], organization: org.rows[0] });
  });

  router.get('/api/auth/sessions', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    const sess = await opts.db.query(
      `SELECT id, ip_address, user_agent, expires_at, revoked_at, created_at
       FROM user_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [req.commercialUser!.userId]
    );
    const hist = await opts.db.query(
      `SELECT id, ip_address, outcome, reason, created_at
       FROM login_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [req.commercialUser!.userId]
    );
    return res.json({ sessions: sess.rows, loginHistory: hist.rows });
  });

  // Saved Delivery Addresses & GST Billing Details
  router.get('/api/addresses', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    const rows = await opts.db.query(
      'SELECT * FROM saved_addresses WHERE organization_id = $1 ORDER BY is_default DESC, created_at DESC',
      [req.commercialUser!.organizationId]
    );
    return res.json({ addresses: rows.rows });
  });

  router.post('/api/addresses', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    const { label, line1, line2, city, state, pincode, gstin, isDefault } = req.body || {};
    if (!label || !line1 || !city || !state || !pincode) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'label, line1, city, state, pincode required' });
    }
    const id = `addr-${crypto.randomUUID().slice(0, 8)}`;
    await opts.db.withTransaction(async (tx) => {
      if (isDefault) {
        await tx.query('UPDATE saved_addresses SET is_default = FALSE WHERE organization_id = $1', [
          req.commercialUser!.organizationId,
        ]);
      }
      await tx.query(
        `INSERT INTO saved_addresses (id, organization_id, label, line1, line2, city, state, pincode, gstin, is_default)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [id, req.commercialUser!.organizationId, label, line1, line2 || null, city, state, pincode, gstin || null, Boolean(isDefault)]
      );
    });
    return res.status(201).json({ id, label, line1, city, state, pincode });
  });

  router.delete('/api/addresses/:id', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    await opts.db.query('DELETE FROM saved_addresses WHERE id = $1 AND organization_id = $2', [
      req.params.id,
      req.commercialUser!.organizationId,
    ]);
    return res.json({ deleted: true });
  });

  // Notification Center & Preferences
  router.get('/api/notifications', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    const rows = await opts.db.query(
      `SELECT id, channel, event_type, title, body, status, read_at, created_at
       FROM notifications WHERE recipient_user_id = $1 AND channel = 'IN_APP' ORDER BY created_at DESC LIMIT 40`,
      [req.commercialUser!.userId]
    );
    return res.json({ notifications: rows.rows });
  });

  router.post('/api/notifications/:id/read', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    await opts.db.query(
      `UPDATE notifications SET status = 'READ', read_at = NOW() WHERE id = $1 AND recipient_user_id = $2`,
      [req.params.id, req.commercialUser!.userId]
    );
    return res.json({ status: 'READ' });
  });

  router.get('/api/notifications/preferences', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    const pref = await opts.db.query('SELECT * FROM notification_preferences WHERE user_id = $1', [
      req.commercialUser!.userId,
    ]);
    return res.json({
      preferences: pref.rows[0] || {
        email_enabled: true,
        sms_enabled: false,
        whatsapp_enabled: false,
        marketing_consent: false,
      },
    });
  });

  router.put('/api/notifications/preferences', requireAuth(), async (req: AuthenticatedCommercialRequest, res) => {
    const { emailEnabled, smsEnabled, whatsappEnabled, marketingConsent } = req.body || {};
    await opts.db.query(
      `INSERT INTO notification_preferences (user_id, email_enabled, sms_enabled, whatsapp_enabled, marketing_consent, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         email_enabled = EXCLUDED.email_enabled,
         sms_enabled = EXCLUDED.sms_enabled,
         whatsapp_enabled = EXCLUDED.whatsapp_enabled,
         marketing_consent = EXCLUDED.marketing_consent,
         updated_at = NOW()`,
      [
        req.commercialUser!.userId,
        Boolean(emailEnabled ?? true),
        Boolean(smsEnabled ?? false),
        Boolean(whatsappEnabled ?? false),
        Boolean(marketingConsent ?? false),
      ]
    );
    return res.json({ updated: true });
  });

  return router;
}
