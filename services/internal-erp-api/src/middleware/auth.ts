import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DbClient } from '@cbg/database';
import { hasPermission, normalizeRole, verifyZoneJwt, type InternalTokenClaims, type Permission } from '@cbg/security';

export interface AuthenticatedInternalRequest extends Request {
  staffUser?: {
    employeeId: string;
    plantId: string;
    role: string;
    canonicalRole: string;
    email: string;
    jti: string;
  };
}

export async function recordErpAudit(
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
      `INSERT INTO audit_logs (id, actor_id, actor_role, action, target_resource, outcome, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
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

export function createInternalAuthMiddleware(db: DbClient, jwtSecret: string) {
  return function requireStaffAuth(
    allowedRoles?: ReadonlyArray<string>,
    requiredPermission?: Permission
  ) {
    return async (req: AuthenticatedInternalRequest, res: Response, next: NextFunction) => {
      const authHeader = req.header('authorization');
      const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
      const cookieToken = (req as Request & { cookies?: Record<string, string> }).cookies?.['cbg_erp_session'];
      const token = bearer || cookieToken;

      if (!token) {
        return res.status(401).json({ error: 'INTERNAL_AUTH_REQUIRED', message: 'Internal authentication required.' });
      }

      const claims = verifyZoneJwt<InternalTokenClaims>(token, jwtSecret);
      if (!claims || claims.zone !== 'INTERNAL_ERP') {
        return res.status(401).json({ error: 'INVALID_INTERNAL_TOKEN', message: 'Token rejected by Internal ERP gateway.' });
      }

      const sessRes = await db.query<{
        revoked_at: string | null;
        expires_at: string;
        is_active: boolean;
        token_version: number;
      }>(
        `SELECT s.revoked_at, s.expires_at, e.is_active, e.token_version
         FROM employee_sessions s
         JOIN employees e ON e.id = s.employee_id
         WHERE s.token_jti = $1 AND s.employee_id = $2`,
        [claims.jti, claims.sub]
      );

      const sess = sessRes.rows[0];
      if (!sess || sess.revoked_at || !sess.is_active || sess.token_version !== claims.tokenVersion) {
        return res.status(401).json({ error: 'SESSION_REVOKED', message: 'Internal session has been revoked.' });
      }
      if (new Date(sess.expires_at).getTime() < Date.now()) {
        return res.status(401).json({ error: 'SESSION_EXPIRED', message: 'Internal session expired.' });
      }

      const canonical = normalizeRole(claims.role);
      if (allowedRoles) {
        const normalizedAllowed = new Set(allowedRoles.map(normalizeRole));
        if (!allowedRoles.includes(claims.role) && !normalizedAllowed.has(canonical)) {
          await recordErpAudit(db, {
            actorId: claims.sub,
            actorRole: canonical,
            action: `${req.method} ${req.path}`,
            targetResource: req.originalUrl,
            outcome: 'DENY',
            metadata: { reason: 'ROLE_FORBIDDEN' },
          });
          return res.status(403).json({ error: 'FORBIDDEN_ROLE', message: 'Role is not authorized for this action.' });
        }
      }

      if (requiredPermission && !hasPermission(canonical, requiredPermission)) {
        await recordErpAudit(db, {
          actorId: claims.sub,
          actorRole: canonical,
          action: `${req.method} ${req.path}`,
          targetResource: req.originalUrl,
          outcome: 'DENY',
          metadata: { reason: 'MISSING_PERMISSION', requiredPermission },
        });
        return res.status(403).json({ error: 'FORBIDDEN_PERMISSION', message: `Missing permission: ${requiredPermission}` });
      }

      req.staffUser = {
        employeeId: claims.sub,
        plantId: claims.plantId,
        role: claims.role,
        canonicalRole: canonical,
        email: claims.email,
        jti: claims.jti,
      };
      return next();
    };
  };
}
