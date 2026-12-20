import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  TZ: z.string().default('Asia/Kolkata'),

  COMMERCIAL_PORT: z.coerce.number().int().positive().default(4001),
  ERP_PORT: z.coerce.number().int().positive().default(4002),
  EXCHANGE_PORT: z.coerce.number().int().positive().default(4003),
  AI_ANALYTICS_PORT: z.coerce.number().int().positive().default(4004),

  COMMERCIAL_DATABASE_URL: z.string().optional().default(''),
  ERP_DATABASE_URL: z.string().optional().default(''),
  HISTORIAN_DATABASE_URL: z.string().optional().default(''),
  EXCHANGE_DATABASE_URL: z.string().optional().default(''),
  REDIS_URL: z.string().optional().default(''),

  COMMERCIAL_JWT_SECRET: z.string().optional().default(''),
  INTERNAL_JWT_SECRET: z.string().optional().default(''),
  EXCHANGE_SECRET: z.string().optional().default(''),
  PAYMENT_WEBHOOK_SECRET: z.string().optional().default(''),
  CSRF_SECRET: z.string().optional().default(''),

  COMMERCIAL_BASE_URL: z.string().default('http://localhost:4001'),
  INTERNAL_ERP_BASE_URL: z.string().default('http://localhost:4002'),
  EXCHANGE_BASE_URL: z.string().default('http://localhost:4003'),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  ML_SERVICE_URL: z.string().optional().default(''),

  // Payment Providers
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  CASHFREE_APP_ID: z.string().optional().default(''),
  CASHFREE_SECRET_KEY: z.string().optional().default(''),

  // Communications
  RESEND_API_KEY: z.string().optional().default(''),
  EMAIL_FROM: z.string().default('noreply@greengridbio.in'),
  MSG91_AUTH_KEY: z.string().optional().default(''),
  WHATSAPP_ACCESS_TOKEN: z.string().optional().default(''),

  // Maps & Monitoring
  MAPBOX_ACCESS_TOKEN: z.string().optional().default(''),
  GOOGLE_MAPS_API_KEY: z.string().optional().default(''),
  OPENAI_API_KEY: z.string().optional().default(''),
  SENTRY_DSN: z.string().optional().default(''),

  // Industrial OT Read-Only Boundary
  INDUSTRIAL_DATA_MODE: z
    .enum(['SIMULATED', 'WINCC_UNIFIED', 'OPC_UA', 'HISTORIAN', 'MQTT'])
    .default('SIMULATED'),
  INDUSTRIAL_GATEWAY_URL: z.string().optional().default(''),
  INDUSTRIAL_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).default(15000),
  ALLOW_SANDBOX_SIMULATOR: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  // Seeding / Demo guard
  ALLOW_DEMO_SEED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
});

export type AppEnvironment = z.infer<typeof envSchema>;

export function loadConfig(overrides: Partial<Record<keyof AppEnvironment, string>> = {}): AppEnvironment {
  const merged = { ...process.env, ...overrides };
  const parsed = envSchema.parse(merged);

  if (parsed.NODE_ENV === 'production') {
    const requiredSecrets: Array<[keyof AppEnvironment, string]> = [
      ['COMMERCIAL_JWT_SECRET', parsed.COMMERCIAL_JWT_SECRET],
      ['INTERNAL_JWT_SECRET', parsed.INTERNAL_JWT_SECRET],
      ['EXCHANGE_SECRET', parsed.EXCHANGE_SECRET],
    ];
    for (const [name, value] of requiredSecrets) {
      if (!value || value.length < 16) {
        throw new Error(`FATAL SECURITY CONFIG: ${String(name)} must be set (>= 16 chars) in production.`);
      }
    }
    if (parsed.INDUSTRIAL_DATA_MODE === 'SIMULATED' && !parsed.ALLOW_SANDBOX_SIMULATOR) {
      throw new Error('FATAL INDUSTRIAL CONFIG: SIMULATED telemetry cannot run in production without ALLOW_SANDBOX_SIMULATOR=true.');
    }
  }

  return parsed;
}

export interface IntegrationStatus {
  databaseMode: 'POSTGRES' | 'EMBEDDED_PGLITE';
  redisConfigured: boolean;
  razorpayConfigured: boolean;
  cashfreeConfigured: boolean;
  emailConfigured: boolean;
  smsConfigured: boolean;
  whatsappConfigured: boolean;
  mapsConfigured: boolean;
  mlServiceConfigured: boolean;
  industrialMode: AppEnvironment['INDUSTRIAL_DATA_MODE'];
  industrialGatewayConfigured: boolean;
  sentryConfigured: boolean;
}

export function getIntegrationStatus(cfg: AppEnvironment): IntegrationStatus {
  const hasPg =
    cfg.COMMERCIAL_DATABASE_URL.startsWith('postgres') ||
    cfg.ERP_DATABASE_URL.startsWith('postgres');
  return {
    databaseMode: hasPg ? 'POSTGRES' : 'EMBEDDED_PGLITE',
    redisConfigured: Boolean(cfg.REDIS_URL),
    razorpayConfigured: Boolean(cfg.RAZORPAY_KEY_ID && cfg.RAZORPAY_KEY_SECRET),
    cashfreeConfigured: Boolean(cfg.CASHFREE_APP_ID && cfg.CASHFREE_SECRET_KEY),
    emailConfigured: Boolean(cfg.RESEND_API_KEY),
    smsConfigured: Boolean(cfg.MSG91_AUTH_KEY),
    whatsappConfigured: Boolean(cfg.WHATSAPP_ACCESS_TOKEN),
    mapsConfigured: Boolean(cfg.MAPBOX_ACCESS_TOKEN || cfg.GOOGLE_MAPS_API_KEY),
    mlServiceConfigured: Boolean(cfg.ML_SERVICE_URL),
    industrialMode: cfg.INDUSTRIAL_DATA_MODE,
    industrialGatewayConfigured: Boolean(cfg.INDUSTRIAL_GATEWAY_URL),
    sentryConfigured: Boolean(cfg.SENTRY_DSN),
  };
}

/**
 * Returns YYYY-MM-DD in India business timezone (Asia/Kolkata).
 */
export function getIndiaDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function addDaysIndia(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return utc.toISOString().slice(0, 10);
}

export function getDaysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}
