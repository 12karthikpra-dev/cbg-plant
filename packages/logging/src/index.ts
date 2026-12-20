import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const REDACT_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'token',
  'authorization',
  'mfacode',
  'totpsecret',
  'secret',
  'apikey',
  'x-exchange-secret',
  'x-webhook-signature',
]);

function sanitizeLogMeta(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.slice(0, 25).map((v) => sanitizeLogMeta(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACT_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeLogMeta(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export class StructuredLogger {
  constructor(private readonly service: string) {}

  private emit(level: LogLevel, message: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV === 'test' && level === 'debug') return;
    const entry = {
      ts: new Date().toISOString(),
      level,
      service: this.service,
      message,
      ...(meta ? { meta: sanitizeLogMeta(meta) } : {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  }

  debug(msg: string, meta?: Record<string, unknown>) { this.emit('debug', msg, meta); }
  info(msg: string, meta?: Record<string, unknown>) { this.emit('info', msg, meta); }
  warn(msg: string, meta?: Record<string, unknown>) { this.emit('warn', msg, meta); }
  error(msg: string, meta?: Record<string, unknown>) { this.emit('error', msg, meta); }
}

export function createCorrelationMiddleware(logger: StructuredLogger) {
  return (req: Request, res: Response, next: NextFunction) => {
    const incoming = req.header('x-correlation-id');
    const correlationId = incoming && incoming.length <= 128 ? incoming : crypto.randomUUID();
    (req as Request & { correlationId: string }).correlationId = correlationId;
    res.setHeader('x-correlation-id', correlationId);

    const start = Date.now();
    res.on('finish', () => {
      if (req.path === '/health' || req.path === '/api/health') return;
      logger.info('http_request', {
        correlationId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  };
}
