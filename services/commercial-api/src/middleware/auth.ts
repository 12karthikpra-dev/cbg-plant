import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DbClient } from '@cbg/database';
import { hasPermission, verifyZoneJwt, type CommercialTokenClaims, type Permission } from '@cbg/security';

export interface AuthenticatedCommercialRequest extends Request {
  commercialUser?: {
    userId: string;
    organizationId: string;
    role: 'CUSTOMER' | 'DEALER' | 'SUPPLIER' | 'TRANSPORTER';
    email: string;
    jti: string;
  };
}

export async function recordCommercialAudit(
  db: DbClient,
  params: {
    actorId?: string | null;
    actorRole: string;
    action: string;
    targetResource: string;
    outcome: 'ALLOW' | 'DENY';
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await db
    .query(
      `INSERT INTO commercial_audit_logs (id, actor_id, actor_role, action, target_resource, outcome, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        crypto.randomUUID(),
        params.actorId || null,
        params.actorRole,
        params.action,
        params.targetResource,
        params.outcome,
        JSON.stringify(params.metadata || {}),
      ]
    )
    .catch(() => {});
}

export function createCommercialAuthMiddleware(db: DbClient, jwtSecret: string) {
  return function requireCommercialAuth(
    allowedRoles?: ReadonlyArray<'CUSTOMER' | 'DEALER' | 'SUPPLIER' | 'TRANSPORTER'>,
    requiredPermission?: Permission
  ) {
    return async (req: AuthenticatedCommercialRequest, res: Response, next: NextFunction) => {
      const authHeader = req.header('authorization');
      const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
      const cookieToken = (req as Request & { cookies?: Record<string, string> }).cookies?.['cbg_com_session'];
      const token = bearer || cookieToken;

      if (!token) {
        return res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Authentication required.' });
      }

      const claims = verifyZoneJwt<CommercialTokenClaims>(token, jwtSecret);
      if (!claims || claims.zone !== 'COMMERCIAL') {
        return res.status(401).json({ error: 'INVALID_TOKEN', message: 'Invalid or expired commercial session.' });
      }

      const sessionRes = await db.query<{
        revoked_at: string | null;
        expires_at: string;
        is_active: boolean;
        token_version: number;
      }>(
        `SELECT s.revoked_at, s.expires_at, u.is_active, u.token_version
         FROM user_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_jti = $1 AND s.user_id = $2`,
        [claims.jti, claims.sub]
      );

      const sess = sessionRes.rows[0];
      if (!sess || sess.revoked_at || !sess.is_active || sess.token_version !== claims.tokenVersion) {
        return res.status(401).json({ error: 'SESSION_REVOKED', message: 'Session has been revoked or deactivated.' });
      }
      if (new Date(sess.expires_at).getTime() < Date.now()) {
        return res.status(401).json({ error: 'SESSION_EXPIRED', message: 'Session expired. Please sign in again.' });
      }

      if (allowedRoles && !allowedRoles.includes(claims.role)) {
        await recordCommercialAudit(db, {
          actorId: claims.sub,
          actorRole: claims.role,
          action: `${req.method} ${req.path}`,
          targetResource: req.originalUrl,
          outcome: 'DENY',
          metadata: { reason: 'ROLE_FORBIDDEN', allowedRoles },
        });
        return res.status(403).json({
          error: 'FORBIDDEN_ROLE',
          message: `Role ${claims.role} is not permitted for this operation.`,
        });
      }

      if (requiredPermission && !hasPermission(claims.role, requiredPermission)) {
        await recordCommercialAudit(db, {
          actorId: claims.sub,
          actorRole: claims.role,
          action: `${req.method} ${req.path}`,
          targetResource: req.originalUrl,
          outcome: 'DENY',
          metadata: { reason: 'MISSING_PERMISSION', requiredPermission },
        });
        return res.status(403).json({
          error: 'FORBIDDEN_PERMISSION',
          message: `Missing required permission: ${requiredPermission}`,
        });
      }

      req.commercialUser = {
        userId: claims.sub,
        organizationId: claims.orgId,
        role: claims.role,
        email: claims.email,
        jti: claims.jti,
      };
      return next();
    };
  };
}
