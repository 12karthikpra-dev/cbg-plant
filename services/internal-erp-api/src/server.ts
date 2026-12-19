import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { WinCCUnifiedSimulator } from '@cbg/industrial-integration';
import { type ExchangeEnvelope, type OrderConfirmedPayload, type StaffRole } from '@cbg/shared-schemas';

const app = express();
app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT || process.env.ERP_PORT || 4002);
// Completely separate JWT realm & secret from Commercial API
const INTERNAL_JWT_SECRET = process.env.INTERNAL_JWT_SECRET || 'internal-erp-zero-trust-secret-v1';
const EXCHANGE_BASE = process.env.EXCHANGE_BASE_URL || 'http://localhost:4003';
const EXCHANGE_URL = process.env.EXCHANGE_PUBLISH_URL || `${EXCHANGE_BASE}/exchange/publish`;
const EXCHANGE_SECRET = process.env.EXCHANGE_SECRET || 'cbg-exchange-internal-bridge-v1';

const DATA_DIR = path.resolve(import.meta.dirname, '../data');
const DB_PATH = path.join(DATA_DIR, 'internal-erp-db.json');

const wincc = new WinCCUnifiedSimulator();
wincc.startTicker(10000);

const COMMERCIAL_ADMIN_BASE =
  process.env.COMMERCIAL_ADMIN_BASE ||
  (process.env.COMMERCIAL_BASE_URL ? `${process.env.COMMERCIAL_BASE_URL}/exchange/admin` : 'http://localhost:4001/exchange/admin');

interface StaffUser {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  role: StaffRole;
  plantId: string;
  mfaCode: string;
  isActive: boolean;
  tokenVersion?: number;
}

interface InternalErpDb {
  staff: StaffUser[];
  revokedTokens: string[];
  physicalInventory: {
    plantId: string;
    openingStockKg: number;
    verifiedDispatchKg: number;
    approvedCorrectionKg: number;
    operationalReserveKg: number;
    qualityHoldKg: number;
    committedCommercialKg: number;
  };
  allocationReleases: {
    id: string;
    allocationDate: string;
    channel: 'DIRECT' | 'BULK_CONTRACT' | 'BOTH';
    productSku: string;
    releasedPoolKg: number;
    approvedBy: string;
    telemetryQuality: string;
    version: number;
    createdAt: string;
  }[];
  confirmedCommercialOrders: {
    orderRef: string;
    committedKg: number;
    deliveryDate: string;
    deliveryMode: string;
    totalPaise: number;
    dispatchStatus: 'QUEUED' | 'DISPATCHED';
    receivedAt: string;
  }[];
  expensesMonthlyPaise: {
    feedstock: number;
    electricity: number;
    water: number;
    salaries: number;
    maintenance: number;
    transport: number;
  };
  auditLogs: {
    id: string;
    actorEmail: string;
    actorRole: string;
    action: string;
    resource: string;
    outcome: 'ALLOW' | 'DENY';
    timestamp: string;
  }[];
  pilotInventory: {
    designCapacityTpd: number;
    saleableKg: number;
    allocatedKg: number;
  };
  manualProduction: {
    date: string;
    cbgOutputKg: number;
    uptimePct: number;
    enteredBy: string;
    updatedAt: string;
  }[];
  processedExchangeEvents: string[];
}

function hashPassword(pwd: string): string {
  return crypto.createHash('sha256').update(`cbg-erp:${pwd}`).digest('hex');
}

function signInternalToken(staff: StaffUser): string {
  const jti = crypto.randomUUID();
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({
      jti,
      userId: staff.id,
      email: staff.email,
      fullName: staff.fullName,
      role: staff.role,
      plantId: staff.plantId,
      tokenVersion: staff.tokenVersion || 1,
      realm: 'internal_staff',
      mfaVerified: true,
      exp: Date.now() + 4 * 3600_000,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', INTERNAL_JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyInternalToken(token: string) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expected = crypto.createHmac('sha256', INTERNAL_JWT_SECRET).update(`${header}.${body}`).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (parsed.realm !== 'internal_staff' || !parsed.mfaVerified || parsed.exp < Date.now()) return null;
    if (db.revokedTokens.includes(parsed.jti)) return null;
    return parsed as { jti: string; userId: string; email: string; fullName: string; role: StaffRole; plantId: string; tokenVersion?: number };
  } catch {
    return null;
  }
}

function createInitialErpDb(): InternalErpDb {
  return {
    staff: [
      {
        id: 'stf-owner-1',
        email: 'owner@company-domain.in',
        fullName: 'Arvind Deshpande (Owner / Director)',
        passwordHash: hashPassword('Staff@123'),
        role: 'OWNER_DIRECTOR',
        plantId: 'CBG_001',
        mfaCode: '123456',
        isActive: true,
      },
      {
        id: 'stf-staff-1',
        email: 'staff@company-domain.in',
        fullName: 'Rohan Patil (Internal Shift Staff)',
        passwordHash: hashPassword('Staff@123'),
        role: 'INTERNAL_STAFF',
        plantId: 'CBG_001',
        mfaCode: '123456',
        isActive: true,
        tokenVersion: 1,
      },
      {
        id: 'stf-pm-1',
        email: 'plant.mgr@company-domain.in',
        fullName: 'Meera Nair (Plant Manager)',
        passwordHash: hashPassword('Staff@123'),
        role: 'PLANT_MANAGER',
        plantId: 'CBG_001',
        mfaCode: '123456',
        isActive: true,
      },
      {
        id: 'stf-fin-1',
        email: 'finance@company-domain.in',
        fullName: 'Siddharth Rao (Finance Lead)',
        passwordHash: hashPassword('Staff@123'),
        role: 'FINANCE',
        plantId: 'CBG_001',
        mfaCode: '123456',
        isActive: true,
      },
      {
        id: 'stf-sales-1',
        email: 'sales.mgr@company-domain.in',
        fullName: 'Kavita Menon (Commercial Sales)',
        passwordHash: hashPassword('Staff@123'),
        role: 'SALES',
        plantId: 'CBG_001',
        mfaCode: '123456',
        isActive: true,
      },
    ],
    revokedTokens: [],
    physicalInventory: {
      plantId: 'CBG_001',
      openingStockKg: 2500,
      verifiedDispatchKg: 3250,
      approvedCorrectionKg: 0,
      operationalReserveKg: 1500,
      qualityHoldKg: 500,
      committedCommercialKg: 2500,
    },
    allocationReleases: [
      {
        id: 'rel-001',
        allocationDate: '2026-12-22',
        channel: 'BOTH',
        productSku: 'CBG-IS16087',
        releasedPoolKg: 3000,
        approvedBy: 'owner@company-domain.in',
        telemetryQuality: 'GOOD',
        version: 1,
        createdAt: '2026-12-19T08:00:00+05:30',
      },
    ],
    confirmedCommercialOrders: [
      {
        orderRef: 'CBG-ORD-00001',
        committedKg: 1000,
        deliveryDate: '2026-12-22',
        deliveryMode: 'DELIVERY',
        totalPaise: 6562500,
        dispatchStatus: 'QUEUED',
        receivedAt: '2026-12-18T11:25:00+05:30',
      },
    ],
    expensesMonthlyPaise: {
      feedstock: 42000000,
      electricity: 9800000,
      water: 1400000,
      salaries: 18500000,
      maintenance: 4600000,
      transport: 6200000,
    },
    auditLogs: [
      {
        id: 'aud-001',
        actorEmail: 'owner@company-domain.in',
        actorRole: 'OWNER_DIRECTOR',
        action: 'RELEASE_ALLOCATION',
        resource: 'allocation:2026-12-22',
        outcome: 'ALLOW',
        timestamp: '2026-12-19T08:00:00Z',
      },
    ],
    pilotInventory: {
      designCapacityTpd: 5,
      saleableKg: 4250,
      allocatedKg: 2000,
    },
    manualProduction: [
      { date: '2026-12-19', cbgOutputKg: 4350, uptimePct: 96.4, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-19T14:30:00Z' },
      { date: '2026-12-18', cbgOutputKg: 4280, uptimePct: 95.0, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-18T18:00:00Z' },
      { date: '2026-12-17', cbgOutputKg: 4510, uptimePct: 98.2, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-17T18:00:00Z' },
      { date: '2026-12-16', cbgOutputKg: 4420, uptimePct: 97.1, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-16T18:00:00Z' },
      { date: '2026-12-15', cbgOutputKg: 4190, uptimePct: 93.5, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-15T18:00:00Z' },
      { date: '2026-12-14', cbgOutputKg: 4390, uptimePct: 96.0, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-14T18:00:00Z' },
      { date: '2026-12-13', cbgOutputKg: 4460, uptimePct: 97.4, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-13T18:00:00Z' },
      { date: '2026-12-12', cbgOutputKg: 4310, uptimePct: 95.8, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-12T18:00:00Z' },
      { date: '2026-12-11', cbgOutputKg: 4120, uptimePct: 92.4, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-11T18:00:00Z' },
      { date: '2026-12-10', cbgOutputKg: 4480, uptimePct: 97.9, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-10T18:00:00Z' },
      { date: '2026-12-09', cbgOutputKg: 4360, uptimePct: 96.2, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-09T18:00:00Z' },
      { date: '2026-12-08', cbgOutputKg: 4250, uptimePct: 94.8, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-08T18:00:00Z' },
      { date: '2026-12-07', cbgOutputKg: 4410, uptimePct: 96.9, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-07T18:00:00Z' },
      { date: '2026-12-06', cbgOutputKg: 4340, uptimePct: 95.5, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-06T18:00:00Z' },
      { date: '2026-12-05', cbgOutputKg: 4290, uptimePct: 94.9, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-05T18:00:00Z' },
      { date: '2026-12-04', cbgOutputKg: 4440, uptimePct: 97.2, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-04T18:00:00Z' },
      { date: '2026-12-03', cbgOutputKg: 4180, uptimePct: 93.1, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-03T18:00:00Z' },
      { date: '2026-12-02', cbgOutputKg: 4320, uptimePct: 95.7, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-02T18:00:00Z' },
      { date: '2026-12-01', cbgOutputKg: 4270, uptimePct: 95.0, enteredBy: 'owner@company-domain.in', updatedAt: '2026-12-01T18:00:00Z' },
    ],
    processedExchangeEvents: [],
  };
}

function loadDb(): InternalErpDb {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const initial = createInitialErpDb();
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
  const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) as Partial<InternalErpDb>;
  const staff = parsed.staff ? [...parsed.staff] : [...initial.staff];
  if (!staff.some((s) => s.email === 'staff@company-domain.in')) {
    staff.push(initial.staff.find((s) => s.email === 'staff@company-domain.in')!);
  }
  return {
    ...initial,
    ...parsed,
    staff,
    pilotInventory: parsed.pilotInventory || initial.pilotInventory,
    manualProduction: parsed.manualProduction || initial.manualProduction,
  };
}

let db: InternalErpDb = loadDb();
function saveDb() {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

function addAudit(actorEmail: string, actorRole: string, action: string, resource: string, outcome: 'ALLOW' | 'DENY') {
  db.auditLogs.unshift({
    id: `aud-${crypto.randomUUID().slice(0, 6)}`,
    actorEmail,
    actorRole,
    action,
    resource,
    outcome,
    timestamp: new Date().toISOString(),
  });
  if (db.auditLogs.length > 200) db.auditLogs.pop();
  saveDb();
}

function requireStaffAuth(allowedRoles?: StaffRole[]) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.header('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : (req.query.token as string) || '';
    const claims = verifyInternalToken(token);
    if (!claims) {
      return res.status(401).json({ error: 'PRIVATE_GATEWAY_AUTH_REQUIRED' });
    }
    const staffMember = db.staff.find((s) => s.id === claims.userId);
    if (!staffMember || !staffMember.isActive || (staffMember.tokenVersion || 1) !== (claims.tokenVersion || 1)) {
      return res.status(401).json({ error: 'STAFF_ACCESS_REVOKED' });
    }
    if (allowedRoles && !allowedRoles.includes(claims.role)) {
      addAudit(claims.email, claims.role, req.method + ' ' + req.path, req.path, 'DENY');
      return res.status(403).json({ error: 'INSUFFICIENT_INTERNAL_ROLE' });
    }
    (req as express.Request & { staff: typeof claims }).staff = claims;
    next();
  };
}

app.get('/health', (_req, res) => {
  res.json({ status: 'OK', service: 'internal-erp-api' });
});

// Inbound business exchange consumer
app.post('/exchange/inbox', (req, res) => {
  if (req.header('x-exchange-secret') !== EXCHANGE_SECRET) {
    return res.status(401).json({ error: 'Unauthorized exchange sender' });
  }
  const envelope = req.body as ExchangeEnvelope;
  if (db.processedExchangeEvents.includes(envelope.eventId)) {
    return res.json({ status: 'DEDUPLICATED' });
  }
  db.processedExchangeEvents.push(envelope.eventId);

  if (envelope.eventType === 'OrderConfirmed') {
    const p = envelope.payload as OrderConfirmedPayload;
    db.physicalInventory.committedCommercialKg += p.committedKg;
    db.pilotInventory.allocatedKg = Math.min(
      db.pilotInventory.saleableKg,
      db.pilotInventory.allocatedKg + p.committedKg
    );
    db.confirmedCommercialOrders.unshift({
      orderRef: p.orderRef,
      committedKg: p.committedKg,
      deliveryDate: p.deliveryDate,
      deliveryMode: p.deliveryMode,
      totalPaise: p.totalPaise,
      dispatchStatus: 'QUEUED',
      receivedAt: new Date().toISOString(),
    });
    addAudit('exchange-bridge', 'SYSTEM', 'ORDER_CONFIRMED_SYNC', `order:${p.orderRef}:${p.committedKg}kg`, 'ALLOW');
  }
  saveDb();
  return res.json({ status: 'PROCESSED' });
});

// Staff Login + Mandatory MFA
app.post('/internal/auth/login', (req, res) => {
  const { email, password, mfaCode } = req.body || {};
  const staff = db.staff.find((s) => s.email.toLowerCase() === String(email || '').toLowerCase());
  if (!staff || staff.passwordHash !== hashPassword(String(password || ''))) {
    addAudit(String(email || 'unknown'), 'UNKNOWN', 'INTERNAL_LOGIN', 'auth', 'DENY');
    return res.status(401).json({ error: 'Invalid staff credentials' });
  }
  if (!staff.isActive) {
    return res.status(403).json({ error: 'Staff account is deactivated' });
  }
  if (String(mfaCode || '') !== staff.mfaCode) {
    addAudit(staff.email, staff.role, 'MFA_CHALLENGE', 'auth', 'DENY');
    return res.status(401).json({ error: 'Invalid MFA verification code (demo code: 123456)' });
  }
  const token = signInternalToken(staff);
  addAudit(staff.email, staff.role, 'INTERNAL_LOGIN', 'auth', 'ALLOW');
  return res.json({
    token,
    staff: { id: staff.id, email: staff.email, fullName: staff.fullName, role: staff.role, plantId: staff.plantId },
  });
});

app.post('/internal/auth/revoke', requireStaffAuth(), (req, res) => {
  const { staff } = req as express.Request & { staff: { jti: string; email: string; role: StaffRole } };
  db.revokedTokens.push(staff.jti);
  addAudit(staff.email, staff.role, 'SESSION_REVOKE', 'auth', 'ALLOW');
  return res.json({ revoked: true });
});

app.post('/internal/auth/change-password', requireStaffAuth(), (req, res) => {
  const { staff } = req as express.Request & { staff: { userId: string; email: string; role: StaffRole } };
  const { currentPassword, newPassword } = req.body || {};
  const member = db.staff.find((s) => s.id === staff.userId);
  if (!member || member.passwordHash !== hashPassword(String(currentPassword || ''))) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  if (!newPassword || String(newPassword).length < 8) {
    return res.status(422).json({ error: 'New password must be at least 8 characters.' });
  }
  member.passwordHash = hashPassword(String(newPassword));
  member.tokenVersion = (member.tokenVersion || 1) + 1;
  addAudit(staff.email, staff.role, 'CHANGE_OWN_PASSWORD', `staff:${member.id}`, 'ALLOW');
  saveDb();
  return res.json({ message: 'Password updated. Please sign in again.' });
});

async function fetchCommercialAdmin(subpath: string, method = 'GET', body?: unknown) {
  const res = await fetch(`${COMMERCIAL_ADMIN_BASE}${subpath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-exchange-secret': EXCHANGE_SECRET,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Commercial bridge error (${res.status})`);
  return data;
}

// --- Internal Staff Portal (Read-Only Across Orders, Deliveries, Inventory, Production) ---
app.get('/internal/staff/workspace', requireStaffAuth(['INTERNAL_STAFF', 'OWNER_DIRECTOR', 'PLANT_MANAGER']), async (_req, res) => {
  try {
    const comm = await fetchCommercialAdmin('/data');
    const unallocatedKg = Math.max(0, db.pilotInventory.saleableKg - db.pilotInventory.allocatedKg);
    const pendingOrdersCount = (comm.orders || []).filter((o: any) =>
      ['DRAFT', 'PENDING_VERIFICATION', 'RESERVED', 'PAYMENT_PENDING'].includes(o.status)
    ).length;
    const scheduledDeliveriesCount = (comm.deliveries || []).filter((d: any) => d.status === 'Scheduled').length;
    res.json({
      overview: {
        designCapacityTpd: db.pilotInventory.designCapacityTpd,
        pendingRequestsCount: pendingOrdersCount,
        scheduledDeliveriesCount,
        unallocatedKg,
      },
      orders: comm.orders || [],
      deliveries: comm.deliveries || [],
      inventory: {
        ...db.pilotInventory,
        unallocatedKg,
      },
      production: db.manualProduction,
      productionSummary: computeProductionSummary(),
      winccTelemetry: wincc.getSnapshot(),
    });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

const MONTHLY_BASELINE_2026: { month: string; label: string; days: number; actualKg: number; avgUptimePct: number }[] = [
  { month: '2026-01', label: 'Jan 2026', days: 31, actualKg: 121400, avgUptimePct: 91.2 },
  { month: '2026-02', label: 'Feb 2026', days: 28, actualKg: 114800, avgUptimePct: 92.8 },
  { month: '2026-03', label: 'Mar 2026', days: 31, actualKg: 130900, avgUptimePct: 94.5 },
  { month: '2026-04', label: 'Apr 2026', days: 30, actualKg: 128100, avgUptimePct: 94.1 },
  { month: '2026-05', label: 'May 2026', days: 31, actualKg: 133600, avgUptimePct: 95.3 },
  { month: '2026-06', label: 'Jun 2026', days: 30, actualKg: 125400, avgUptimePct: 93.0 },
  { month: '2026-07', label: 'Jul 2026', days: 31, actualKg: 129200, avgUptimePct: 93.8 },
  { month: '2026-08', label: 'Aug 2026', days: 31, actualKg: 134100, avgUptimePct: 95.6 },
  { month: '2026-09', label: 'Sep 2026', days: 30, actualKg: 131700, avgUptimePct: 95.9 },
  { month: '2026-10', label: 'Oct 2026', days: 31, actualKg: 137800, avgUptimePct: 96.4 },
  { month: '2026-11', label: 'Nov 2026', days: 30, actualKg: 132500, avgUptimePct: 95.8 },
];

function computeProductionSummary() {
  const dailyNominalKg = db.pilotInventory.designCapacityTpd * 1000;
  const sorted = [...db.manualProduction].sort((a, b) => b.date.localeCompare(a.date));
  const latest = sorted[0] || { date: '2026-12-19', cbgOutputKg: 0, uptimePct: 0 };
  const activeMonth = latest.date.slice(0, 7);
  const monthEntries = sorted.filter((p) => p.date.startsWith(activeMonth));
  const monthActualKg = monthEntries.reduce((s, p) => s + p.cbgOutputKg, 0);
  const monthTargetKg = 30 * dailyNominalKg;
  const monthAvgUptime = monthEntries.length
    ? Number((monthEntries.reduce((s, p) => s + p.uptimePct, 0) / monthEntries.length).toFixed(1))
    : 0;

  const monthlyBreakdown = [
    ...MONTHLY_BASELINE_2026.map((m) => {
      const overrides = sorted.filter((p) => p.date.startsWith(m.month));
      const actualKg = overrides.length ? overrides.reduce((s, p) => s + p.cbgOutputKg, 0) : m.actualKg;
      const targetKg = m.days * dailyNominalKg;
      return {
        month: m.month,
        label: m.label,
        daysRecorded: overrides.length || m.days,
        actualKg,
        targetKg,
        utilizationPct: Number(((actualKg / Math.max(1, targetKg)) * 100).toFixed(1)),
        avgUptimePct: m.avgUptimePct,
      };
    }),
    {
      month: activeMonth,
      label: 'Dec 2026 (MTD)',
      daysRecorded: monthEntries.length,
      actualKg: monthActualKg,
      targetKg: 31 * dailyNominalKg,
      utilizationPct: Number(((monthActualKg / Math.max(1, monthEntries.length * dailyNominalKg)) * 100).toFixed(1)),
      avgUptimePct: monthAvgUptime,
    },
  ];

  const yearActualKg = monthlyBreakdown.reduce((s, m) => s + m.actualKg, 0);
  const yearNominalKg = 365 * dailyNominalKg;
  const yearRecordedDays = monthlyBreakdown.reduce((s, m) => s + m.daysRecorded, 0);

  return {
    plantCapacityTpd: db.pilotInventory.designCapacityTpd,
    dailyNominalKg,
    daily: {
      date: latest.date,
      actualKg: latest.cbgOutputKg,
      targetKg: dailyNominalKg,
      utilizationPct: Number(((latest.cbgOutputKg / Math.max(1, dailyNominalKg)) * 100).toFixed(1)),
      uptimePct: latest.uptimePct,
    },
    monthly: {
      month: activeMonth,
      daysRecorded: monthEntries.length,
      actualKg: monthActualKg,
      targetKg: monthTargetKg,
      dailyAvgKg: monthEntries.length ? Math.round(monthActualKg / monthEntries.length) : 0,
      utilizationPct: Number(((monthActualKg / Math.max(1, monthTargetKg)) * 100).toFixed(1)),
      avgUptimePct: monthAvgUptime,
    },
    yearly: {
      year: activeMonth.slice(0, 4),
      daysRecorded: yearRecordedDays,
      actualKg: yearActualKg,
      targetKg: yearNominalKg,
      utilizationPct: Number(((yearActualKg / Math.max(1, yearNominalKg)) * 100).toFixed(1)),
    },
    monthlyBreakdown,
  };
}

// --- Admin & Owner Portal (Sales Dashboard, Approvals, Accounts, Inventory, Production, Settings) ---
app.get('/internal/admin/workspace', requireStaffAuth(['OWNER_DIRECTOR']), async (_req, res) => {
  try {
    const comm = await fetchCommercialAdmin('/data');
    const orders = comm.orders || [];
    const activeOrders = orders.filter((o: any) => !['CANCELLED', 'REJECTED', 'RESERVATION_EXPIRED'].includes(o.status));
    const vendorOrders = activeOrders.filter((o: any) => o.sourcePortal === 'VENDOR');
    const customerOrders = activeOrders.filter((o: any) => o.sourcePortal !== 'VENDOR');

    const totalSalesPaise = activeOrders.reduce((sum: number, o: any) => sum + (o.totalPaise || 0), 0);
    const paidSalesPaise = orders
      .filter((o: any) => o.paymentStatus === 'PAID')
      .reduce((sum: number, o: any) => sum + (o.totalPaise || 0), 0);
    const totalVolumeKg = activeOrders.reduce((sum: number, o: any) => sum + (o.requestedKg || 0), 0);

    const vendorSalesPaise = vendorOrders.reduce((sum: number, o: any) => sum + (o.totalPaise || 0), 0);
    const vendorVolumeKg = vendorOrders.reduce((sum: number, o: any) => sum + (o.requestedKg || 0), 0);
    const customerSalesPaise = customerOrders.reduce((sum: number, o: any) => sum + (o.totalPaise || 0), 0);
    const customerVolumeKg = customerOrders.reduce((sum: number, o: any) => sum + (o.requestedKg || 0), 0);

    const unallocatedKg = Math.max(0, db.pilotInventory.saleableKg - db.pilotInventory.allocatedKg);

    res.json({
      salesSummary: {
        totalSalesPaise,
        paidSalesPaise,
        totalVolumeKg,
        vendorSalesPaise,
        vendorVolumeKg,
        vendorOrdersCount: vendorOrders.length,
        customerSalesPaise,
        customerVolumeKg,
        customerOrdersCount: customerOrders.length,
        totalOrdersCount: orders.length,
        pendingOrdersCount: orders.filter((o: any) =>
          ['DRAFT', 'PENDING_VERIFICATION', 'RESERVED', 'PAYMENT_PENDING'].includes(o.status)
        ).length,
        confirmedOrdersCount: orders.filter((o: any) => ['CONFIRMED', 'DISPATCH_SCHEDULED', 'DISPATCHED', 'DELIVERED'].includes(o.status)).length,
        scheduledDeliveriesCount: (comm.deliveries || []).filter((d: any) => d.status === 'Scheduled').length,
      },
      orders,
      deliveries: comm.deliveries || [],
      vendors: (comm.organizations || []).filter((o: any) => o.category === 'SUPPLIER'),
      commercialAccounts: comm.accounts || [],
      staffAccounts: db.staff.map((s) => ({
        id: s.id,
        email: s.email,
        fullName: s.fullName,
        role: s.role,
        plantId: s.plantId,
        isActive: s.isActive,
      })),
      inventory: {
        ...db.pilotInventory,
        unallocatedKg,
      },
      production: db.manualProduction,
      productionSummary: computeProductionSummary(),
      settings: comm.settings,
      enquiries: comm.enquiries || [],
      activity: db.auditLogs.slice(0, 200),
      winccTelemetry: wincc.getSnapshot(),
    });
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

app.put('/internal/admin/orders/:id/status', requireStaffAuth(['OWNER_DIRECTOR']), async (req, res) => {
  const { staff } = req as express.Request & { staff: { email: string; role: StaffRole } };
  const { status } = req.body || {};
  try {
    const out = await fetchCommercialAdmin(`/orders/${req.params.id}/status`, 'PUT', { status });
    addAudit(staff.email, staff.role, `ORDER_STATUS_${String(status).toUpperCase()}`, `order:${req.params.id}`, 'ALLOW');
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/internal/admin/deliveries', requireStaffAuth(['OWNER_DIRECTOR']), async (req, res) => {
  const { staff } = req as express.Request & { staff: { email: string; role: StaffRole } };
  try {
    const out = await fetchCommercialAdmin('/deliveries', 'POST', req.body);
    addAudit(staff.email, staff.role, 'SCHEDULE_VENDOR_DELIVERY', `delivery:${out.delivery?.deliveryId}`, 'ALLOW');
    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.put('/internal/admin/deliveries/:id/status', requireStaffAuth(['OWNER_DIRECTOR']), async (req, res) => {
  const { staff } = req as express.Request & { staff: { email: string; role: StaffRole } };
  const { status } = req.body || {};
  try {
    const out = await fetchCommercialAdmin(`/deliveries/${req.params.id}/status`, 'PUT', { status });
    addAudit(staff.email, staff.role, `DELIVERY_STATUS_${status}`, `delivery:${req.params.id}`, 'ALLOW');
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.put('/internal/admin/inventory', requireStaffAuth(['OWNER_DIRECTOR']), (req, res) => {
  const { staff } = req as express.Request & { staff: { email: string; role: StaffRole } };
  const { designCapacityTpd, saleableKg, allocatedKg } = req.body || {};
  const cap = Number(designCapacityTpd);
  const saleable = Number(saleableKg);
  const allocated = Number(allocatedKg);
  if (!Number.isFinite(cap) || cap <= 0 || !Number.isFinite(saleable) || saleable < 0 || !Number.isFinite(allocated) || allocated < 0) {
    return res.status(422).json({ error: 'Capacity, saleable kg, and allocated kg must be valid non-negative numbers.' });
  }
  if (allocated > saleable) {
    return res.status(422).json({ error: 'Allocated kg cannot exceed saleable kg.' });
  }
  db.pilotInventory = { designCapacityTpd: cap, saleableKg: saleable, allocatedKg: allocated };
  addAudit(staff.email, staff.role, 'UPDATE_INVENTORY', `saleable:${saleable}kg,allocated:${allocated}kg`, 'ALLOW');
  saveDb();
  return res.json({ inventory: { ...db.pilotInventory, unallocatedKg: saleable - allocated } });
});

app.post('/internal/admin/production', requireStaffAuth(['OWNER_DIRECTOR']), (req, res) => {
  const { staff } = req as express.Request & { staff: { email: string; role: StaffRole } };
  const { date, cbgOutputKg, uptimePct } = req.body || {};
  const output = Number(cbgOutputKg);
  const uptime = Number(uptimePct);
  if (!date || !Number.isFinite(output) || output < 0 || !Number.isFinite(uptime) || uptime < 0 || uptime > 100) {
    return res.status(422).json({ error: 'Valid date, non-negative CBG output kg, and uptime (0-100%) are required.' });
  }
  const entry = {
    date: String(date),
    cbgOutputKg: output,
    uptimePct: uptime,
    enteredBy: staff.email,
    updatedAt: new Date().toISOString(),
  };
  const idx = db.manualProduction.findIndex((p) => p.date === entry.date);
  if (idx >= 0) db.manualProduction[idx] = entry;
  else db.manualProduction.unshift(entry);
  db.manualProduction.sort((a, b) => b.date.localeCompare(a.date));
  addAudit(staff.email, staff.role, 'RECORD_DAILY_PRODUCTION', `production:${entry.date}:${output}kg`, 'ALLOW');
  saveDb();
  return res.status(201).json({ entry, production: db.manualProduction });
});

app.post('/internal/admin/accounts', requireStaffAuth(['OWNER_DIRECTOR']), async (req, res) => {
  const { staff } = req as express.Request & { staff: { email: string; role: StaffRole } };
  const { accountType, fullName, email, companyName, category, role, password } = req.body || {};
  if (!fullName || !email || !password || String(password).length < 12) {
    return res.status(422).json({ error: 'Name, email, and initial password (>= 12 chars) are required.' });
  }

  if (accountType === 'STAFF') {
    if (db.staff.some((s) => s.email.toLowerCase() === String(email).toLowerCase())) {
      return res.status(409).json({ error: 'Staff email already exists.' });
    }
    const newStaff: StaffUser = {
      id: `stf-${crypto.randomUUID().slice(0, 6)}`,
      email: String(email).toLowerCase(),
      fullName: String(fullName),
      passwordHash: hashPassword(String(password)),
      role: (role || 'INTERNAL_STAFF') as StaffRole,
      plantId: 'CBG_001',
      mfaCode: '123456',
      isActive: true,
      tokenVersion: 1,
    };
    db.staff.push(newStaff);
    addAudit(staff.email, staff.role, 'CREATE_STAFF_ACCOUNT', `staff:${newStaff.email}`, 'ALLOW');
    saveDb();
    return res.status(201).json({ staff: { id: newStaff.id, email: newStaff.email, fullName: newStaff.fullName, role: newStaff.role } });
  }

  try {
    const out = await fetchCommercialAdmin('/accounts', 'POST', {
      fullName,
      email,
      companyName: companyName || fullName,
      category: category || (accountType === 'VENDOR' ? 'SUPPLIER' : 'CUSTOMER'),
      password,
    });
    addAudit(staff.email, staff.role, `CREATE_${accountType || 'COMMERCIAL'}_ACCOUNT`, `account:${email}`, 'ALLOW');
    return res.status(201).json(out);
  } catch (err) {
    return res.status(400).json({ error: (err as Error).message });
  }
});

app.put('/internal/admin/accounts/:id', requireStaffAuth(['OWNER_DIRECTOR']), async (req, res) => {
  const { staff } = req as express.Request & { staff: { email: string; role: StaffRole } };
  const { accountType, fullName, isActive, resetPassword } = req.body || {};

  if (accountType === 'STAFF') {
    const target = db.staff.find((s) => s.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Staff account not found' });
    if (fullName) target.fullName = String(fullName);
    if (typeof isActive === 'boolean') target.isActive = isActive;
    if (resetPassword) {
      if (String(resetPassword).length < 12) {
        return res.status(422).json({ error: 'Reset password must be at least 12 characters.' });
      }
      target.passwordHash = hashPassword(String(resetPassword));
    }
    target.tokenVersion = (target.tokenVersion || 1) + 1;
    addAudit(staff.email, staff.role, 'UPDATE_STAFF_ACCOUNT', `staff:${target.email}`, 'ALLOW');
    saveDb();
    return res.json({ updated: true });
  }

  try {
    const out = await fetchCommercialAdmin(`/accounts/${req.params.id}`, 'PUT', { fullName, isActive, resetPassword });
    addAudit(staff.email, staff.role, 'UPDATE_COMMERCIAL_ACCOUNT', `account:${req.params.id}`, 'ALLOW');
    return res.json(out);
  } catch (err) {
    return res.status(400).json({ error: (err as Error).message });
  }
});

app.put('/internal/admin/settings', requireStaffAuth(['OWNER_DIRECTOR']), async (req, res) => {
  const { staff } = req as express.Request & { staff: { email: string; role: StaffRole } };
  try {
    const out = await fetchCommercialAdmin('/settings', 'PUT', req.body);
    addAudit(staff.email, staff.role, 'UPDATE_COMPANY_SETTINGS', `refPrice:${req.body?.referencePricePaise}`, 'ALLOW');
    return res.json(out);
  } catch (err) {
    return res.status(400).json({ error: (err as Error).message });
  }
});

// Executive Overview Dashboard (10 TPD nominal arithmetic + simulated WinCC snapshot)
app.get(
  '/internal/dashboard',
  requireStaffAuth(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'FINANCE', 'SALES']),
  (_req, res) => {
    const telemetry = wincc.getSnapshot();
    const inv = db.physicalInventory;
    const physicalStockKg =
      inv.openingStockKg + telemetry.dailyOutputKg - inv.verifiedDispatchKg + inv.approvedCorrectionKg;
    const uncommittedMaxKg = Math.max(
      0,
      physicalStockKg - inv.operationalReserveKg - inv.qualityHoldKg - inv.committedCommercialKg
    );

    res.json({
      isSimulated: true,
      plantId: telemetry.plantId,
      nominalDailyKg: telemetry.nominalDailyKg,
      nominalHourlyAvgKg: 208.33,
      telemetry,
      inventorySummary: {
        openingStockKg: inv.openingStockKg,
        verifiedProductionKg: telemetry.dailyOutputKg,
        verifiedDispatchKg: inv.verifiedDispatchKg,
        closingPhysicalStockKg: physicalStockKg,
        operationalReserveKg: inv.operationalReserveKg,
        qualityHoldKg: inv.qualityHoldKg,
        committedCommercialKg: inv.committedCommercialKg,
        uncommittedMaxKg,
      },
      commercialSummary: {
        pendingDispatchCount: db.confirmedCommercialOrders.filter((o) => o.dispatchStatus === 'QUEUED').length,
        confirmedOrders: db.confirmedCommercialOrders.slice(0, 10),
        activeAllocations: db.allocationReleases.slice(0, 5),
      },
    });
  }
);

app.get('/internal/telemetry', requireStaffAuth(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'ENGINEER']), (_req, res) => {
  res.json(wincc.getSnapshot());
});

app.get('/internal/telemetry/stream', requireStaffAuth(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'ENGINEER']), (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  res.write(`data: ${JSON.stringify(wincc.getSnapshot())}\n\n`);
  const unsub = wincc.subscribe((snap) => {
    res.write(`data: ${JSON.stringify(snap)}\n\n`);
  });
  req.on('close', unsub);
});

app.get('/internal/equipment', requireStaffAuth(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'ENGINEER']), (_req, res) => {
  const snap = wincc.getSnapshot();
  res.json({ isSimulated: true, equipment: snap.equipment });
});

app.get('/internal/alarms', requireStaffAuth(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'ENGINEER']), (_req, res) => {
  const snap = wincc.getSnapshot();
  res.json({
    isSimulated: true,
    readOnlyNotice: 'Industrial alarm acknowledgement must be performed on WinCC Unified HMI only.',
    alarms: snap.alarms,
  });
});

app.get('/internal/inventory', requireStaffAuth(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'FINANCE']), (_req, res) => {
  const snap = wincc.getSnapshot();
  const inv = db.physicalInventory;
  const closingStockKg = inv.openingStockKg + snap.dailyOutputKg - inv.verifiedDispatchKg + inv.approvedCorrectionKg;
  const maxUncommittedKg = Math.max(
    0,
    closingStockKg - inv.operationalReserveKg - inv.qualityHoldKg - inv.committedCommercialKg
  );
  res.json({
    isSimulated: true,
    ledger: {
      ...inv,
      verifiedProductionKg: snap.dailyOutputKg,
      closingStockKg,
      maxUncommittedKg,
    },
    releases: db.allocationReleases,
  });
});

// Management releases bounded commercial allocation pool via Business Data Exchange
app.post('/internal/allocations', requireStaffAuth(['OWNER_DIRECTOR', 'PLANT_MANAGER']), async (req, res) => {
  const { staff } = req as express.Request & { staff: { email: string; role: StaffRole } };
  const { allocationDate, channel = 'BOTH', productSku = 'CBG-IS16087', releasedPoolKg, isAutoRelease = false } =
    req.body || {};

  const qty = Number(releasedPoolKg);
  if (!allocationDate || !Number.isInteger(qty) || qty < 0) {
    return res.status(422).json({ error: 'Valid allocationDate and non-negative integer releasedPoolKg required.' });
  }

  const snap = wincc.getSnapshot();
  if (isAutoRelease && snap.freezeAutoAllocation) {
    addAudit(staff.email, staff.role, 'AUTO_ALLOCATION_BLOCKED_STALE', `allocation:${allocationDate}`, 'DENY');
    return res.status(409).json({
      error: 'STALE_TELEMETRY_FREEZE',
      message: 'Automatic allocation releases are frozen while WinCC Unified telemetry is STALE.',
    });
  }

  const inv = db.physicalInventory;
  const physicalClosing = inv.openingStockKg + snap.dailyOutputKg - inv.verifiedDispatchKg + inv.approvedCorrectionKg;
  const maxAllowedPool = Math.max(0, physicalClosing - inv.operationalReserveKg - inv.qualityHoldKg);

  if (qty > maxAllowedPool) {
    return res.status(422).json({
      error: 'EXCEEDS_PHYSICAL_CEILING',
      message: `Cannot release ${qty} kg; maximum uncommitted physical ceiling after reserves & holds is ${maxAllowedPool} kg.`,
    });
  }

  const version =
    db.allocationReleases.filter((r) => r.allocationDate === allocationDate).length + 1;

  const release = {
    id: `rel-${crypto.randomUUID().slice(0, 6)}`,
    allocationDate,
    channel: channel as 'DIRECT' | 'BULK_CONTRACT' | 'BOTH',
    productSku,
    releasedPoolKg: qty,
    approvedBy: staff.email,
    telemetryQuality: snap.quality,
    version,
    createdAt: new Date().toISOString(),
  };
  db.allocationReleases.unshift(release);
  saveDb();
  addAudit(staff.email, staff.role, 'RELEASE_ALLOCATION', `allocation:${allocationDate}:${qty}kg`, 'ALLOW');

  // Publish allowlisted AllocationApproved event (NEVER sends physicalStockKg, reserves, or SCADA tags!)
  let exchangeResult: unknown = null;
  try {
    const exRes = await fetch(EXCHANGE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-exchange-secret': EXCHANGE_SECRET,
      },
      body: JSON.stringify({
        eventId: crypto.randomUUID(),
        eventType: 'AllocationApproved',
        schemaVersion: '1.0',
        correlationId: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        source: 'INTERNAL_ERP',
        payload: {
          allocationDate,
          channel,
          productSku,
          approvedPoolKg: qty,
          version,
        },
      }),
    });
    exchangeResult = await exRes.json();
  } catch {
    exchangeResult = { status: 'EXCHANGE_OFFLINE_QUEUED' };
  }

  return res.status(201).json({ release, exchangeResult });
});

app.get('/internal/finance', requireStaffAuth(['OWNER_DIRECTOR', 'FINANCE']), (_req, res) => {
  const snap = wincc.getSnapshot();
  const totalRevenuePaise = db.confirmedCommercialOrders.reduce((acc, o) => acc + o.totalPaise, 0);
  const exp = db.expensesMonthlyPaise;
  const totalOpExPaise = exp.feedstock + exp.electricity + exp.water + exp.salaries + exp.maintenance + exp.transport;
  const saleableProductionKg = Math.max(1, snap.dailyOutputKg);
  const dailyManufacturingCostPaise = Math.round(totalOpExPaise / 30);
  const costPerKgPaise = Math.round(dailyManufacturingCostPaise / saleableProductionKg);

  res.json({
    isSimulated: true,
    currency: 'INR',
    confirmedRevenuePaise: totalRevenuePaise,
    monthlyExpensesPaise: exp,
    totalMonthlyOpExPaise: totalOpExPaise,
    estimatedCostPerKgPaise: costPerKgPaise,
  });
});

app.get('/internal/audit-logs', requireStaffAuth(['OWNER_DIRECTOR', 'ACCESS_ADMIN', 'PLANT_MANAGER']), (_req, res) => {
  res.json({ logs: db.auditLogs });
});

// Simulator control endpoint (strictly labeled SIMULATED, for testing Section 8 & 18 acceptance gates)
app.post('/internal/simulator/control', requireStaffAuth(['OWNER_DIRECTOR', 'PLANT_MANAGER', 'ENGINEER']), (req, res) => {
  const { staff } = req as express.Request & { staff: { email: string; role: StaffRole } };
  const { action } = req.body || {};
  if (action === 'SET_STALE') {
    wincc.setStaleMode(true);
    addAudit(staff.email, staff.role, 'SIMULATOR_SET_STALE', 'wincc-sim', 'ALLOW');
    return res.json({ status: 'STALE_ENABLED', snapshot: wincc.getSnapshot() });
  }
  if (action === 'SET_GOOD') {
    wincc.setStaleMode(false);
    addAudit(staff.email, staff.role, 'SIMULATOR_SET_GOOD', 'wincc-sim', 'ALLOW');
    return res.json({ status: 'GOOD_RESTORED', snapshot: wincc.getSnapshot() });
  }
  if (action === 'TEST_REPLAY') {
    const result = wincc.simulateReplayAttack();
    return res.json({ replayResult: result, snapshot: wincc.getSnapshot() });
  }
  return res.status(422).json({ error: 'Unknown simulator action' });
});

async function registerWithExchange() {
  const selfUrl = process.env.RENDER_EXTERNAL_URL;
  if (!selfUrl) return;
  try {
    await fetch(`${EXCHANGE_BASE}/exchange/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-exchange-secret': EXCHANGE_SECRET },
      body: JSON.stringify({ role: 'INTERNAL_ERP', inboxUrl: `${selfUrl}/exchange/inbox` }),
    });
  } catch {
    // retry on next interval
  }
}

app.listen(PORT, () => {
  console.log(`[internal-erp-api] Private ERP & WinCC Read-Only gateway listening on http://localhost:${PORT}`);
  registerWithExchange();
  setInterval(registerWithExchange, 60_000);
});
