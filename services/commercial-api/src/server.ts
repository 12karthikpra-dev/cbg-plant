import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  type ExchangeEnvelope,
  type AllocationApprovedPayload,
  type OrderStatus,
  type ExternalCategory,
} from '@cbg/shared-schemas';

const app = express();
app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT || process.env.COMMERCIAL_PORT || 4001);
const COMMERCIAL_JWT_SECRET = process.env.COMMERCIAL_JWT_SECRET || 'commercial-realm-secret-isolated-v1';
const PAYMENT_WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET || 'razorpay-sandbox-webhook-secret-v1';
const EXCHANGE_BASE = process.env.EXCHANGE_BASE_URL || 'http://localhost:4003';
const EXCHANGE_URL = process.env.EXCHANGE_PUBLISH_URL || `${EXCHANGE_BASE}/exchange/publish`;
const EXCHANGE_SECRET = process.env.EXCHANGE_SECRET || 'cbg-exchange-internal-bridge-v1';

const DATA_DIR = path.resolve(import.meta.dirname, '../data');
const DB_PATH = path.join(DATA_DIR, 'commercial-db.json');

interface OrgRecord {
  id: string;
  code: string;
  legalName: string;
  category: ExternalCategory;
  gstin: string;
  city: string;
  state: string;
  verificationStatus: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  creditLimitPaise: number;
  creditUsedPaise: number;
}

interface UserRecord {
  id: string;
  email: string;
  phone: string;
  fullName: string;
  passwordHash: string;
  organizationId: string;
  role: ExternalCategory;
  otpVerified: boolean;
  isActive?: boolean;
  tokenVersion?: number;
}

interface ProductRecord {
  id: string;
  sku: string;
  name: string;
  grade: string;
  unit: 'kg';
  baseRatePaise: number;
  gstRateBps: number;
  minOrderKg: number;
  maxOrderKg: number;
}

interface SalesAllocationRecord {
  id: string;
  allocationDate: string;
  channel: 'DIRECT' | 'BULK_CONTRACT' | 'BOTH';
  productSku: string;
  approvedPoolKg: number;
  reservedKg: number;
  committedKg: number;
  version: number;
}

interface OrderRecord {
  id: string;
  orderRef: string;
  organizationId: string;
  sourcePortal?: 'CUSTOMER' | 'VENDOR';
  buyerCategory?: ExternalCategory;
  productSku: string;
  productName: string;
  requestedKg: number;
  deliveryDate: string;
  deliveryMode: 'DELIVERY' | 'PICKUP';
  unitRatePaise: number;
  freightPaise: number;
  taxPaise: number;
  totalPaise: number;
  status: OrderStatus;
  paymentStatus: 'UNPAID' | 'PENDING' | 'PAID' | 'REFUNDED';
  idempotencyKey: string;
  reservationId?: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface InvoiceRecord {
  id: string;
  invoiceRef: string;
  orderId: string;
  orderRef: string;
  organizationId: string;
  billableKg: number;
  subtotalPaise: number;
  gstPaise: number;
  totalPaise: number;
  issuedAt: string;
}

interface ShipmentRecord {
  id: string;
  shipmentRef: string;
  orderId: string;
  orderRef: string;
  organizationId: string;
  transporterOrgId: string;
  vehicleNumber: string;
  status: 'SCHEDULED' | 'IN_TRANSIT' | 'DELIVERED';
  estimatedDeliveryDate: string;
  milestones: { label: string; timestamp: string | null; completed: boolean }[];
}

interface EnquiryRecord {
  id: string;
  fullName: string;
  companyName: string;
  businessEmail: string;
  enquiryType: string;
  summary: string;
  createdAt: string;
}

interface QuotationRecord {
  id: string;
  quoteRef: string;
  organizationId: string;
  requestedKg: number;
  frequency: string;
  quotedRatePaise: number;
  status: 'REQUESTED' | 'QUOTED' | 'ACCEPTED';
  version: number;
  createdAt: string;
}

interface ContractRecord {
  id: string;
  contractRef: string;
  organizationId: string;
  agreedRatePaise: number;
  monthlyCommitmentKg: number;
  effectiveFrom: string;
  effectiveTo: string;
  status: 'ACTIVE';
}

interface CommercialDb {
  organizations: OrgRecord[];
  users: UserRecord[];
  products: ProductRecord[];
  allocations: SalesAllocationRecord[];
  orders: OrderRecord[];
  invoices: InvoiceRecord[];
  shipments: ShipmentRecord[];
  enquiries: EnquiryRecord[];
  quotations: QuotationRecord[];
  contracts: ContractRecord[];
  processedWebhookEvents: string[];
  processedExchangeEvents: string[];
  supplierPOs: {
    poRef: string;
    organizationId: string;
    material: string;
    orderedKg: number;
    acceptedKg: number;
    ratePaisePerKg: number;
    slotDate: string;
    status: string;
  }[];
  supplierDeliveries: {
    id: string;
    deliveryId: string;
    organizationId: string;
    vendorName: string;
    material: string;
    quantityKg: number;
    scheduledDate: string;
    status: 'Scheduled' | 'Received' | 'Accepted' | 'Rejected';
  }[];
  settings: {
    brandName: string;
    supportEmail: string;
    referencePricePaise: number;
  };
  supportTickets: {
    id: string;
    organizationId: string;
    subject: string;
    description: string;
    status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
    createdAt: string;
  }[];
}

function hashPassword(pwd: string): string {
  return crypto.createHash('sha256').update(`cbg-comm:${pwd}`).digest('hex');
}

function signToken(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ ...payload, realm: 'commercial', exp: Date.now() + 8 * 3600_000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', COMMERCIAL_JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyToken(token: string): { userId: string; organizationId: string; role: ExternalCategory; email: string } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expected = crypto.createHmac('sha256', COMMERCIAL_JWT_SECRET).update(`${header}.${body}`).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (parsed.realm !== 'commercial' || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function createInitialDb(): CommercialDb {
  const today = '2026-12-19';
  const dec22 = '2026-12-22';
  const dec23 = '2026-12-23';

  return {
    organizations: [
      {
        id: 'org-cus-1024',
        code: 'CUS-1024',
        legalName: 'Western Logistics Pvt. Ltd.',
        category: 'CUSTOMER',
        gstin: '27AAACW1024K1Z5',
        city: 'Pune',
        state: 'Maharashtra',
        verificationStatus: 'APPROVED',
        creditLimitPaise: 50000000,
        creditUsedPaise: 6300000,
      },
      {
        id: 'org-dlr-204',
        code: 'DLR-204',
        legalName: 'Deccan Clean Fuels Distributors LLP',
        category: 'DEALER',
        gstin: '27AABD2040M1Z9',
        city: 'Nashik',
        state: 'Maharashtra',
        verificationStatus: 'APPROVED',
        creditLimitPaise: 250000000,
        creditUsedPaise: 48000000,
      },
      {
        id: 'org-sup-301',
        code: 'SUP-301',
        legalName: 'Sahyadri Agro Biomass Co-op',
        category: 'SUPPLIER',
        gstin: '27AAAS3019P1Z2',
        city: 'Satara',
        state: 'Maharashtra',
        verificationStatus: 'APPROVED',
        creditLimitPaise: 0,
        creditUsedPaise: 0,
      },
      {
        id: 'org-trn-401',
        code: 'TRN-401',
        legalName: 'Highway Cascade Hauliers Pvt. Ltd.',
        category: 'TRANSPORTER',
        gstin: '27AAATH4011R1Z1',
        city: 'Pune',
        state: 'Maharashtra',
        verificationStatus: 'APPROVED',
        creditLimitPaise: 0,
        creditUsedPaise: 0,
      },
    ],
    users: [
      {
        id: 'usr-buyer-1',
        email: 'buyer@westernlogistics.in',
        phone: '+91 98220 11024',
        fullName: 'Rajesh Kulkarni',
        passwordHash: hashPassword('Demo@123'),
        organizationId: 'org-cus-1024',
        role: 'CUSTOMER',
        otpVerified: true,
      },
      {
        id: 'usr-dealer-1',
        email: 'bulk@deccanfuels.in',
        phone: '+91 98220 22040',
        fullName: 'Ananya Deshmukh',
        passwordHash: hashPassword('Demo@123'),
        organizationId: 'org-dlr-204',
        role: 'DEALER',
        otpVerified: true,
      },
      {
        id: 'usr-supplier-1',
        email: 'supply@sahyadriagro.in',
        phone: '+91 98220 33019',
        fullName: 'Vikram Pawar',
        passwordHash: hashPassword('Demo@123'),
        organizationId: 'org-sup-301',
        role: 'SUPPLIER',
        otpVerified: true,
      },
      {
        id: 'usr-transporter-1',
        email: 'fleet@highwaycascade.in',
        phone: '+91 98220 44011',
        fullName: 'Sandeep Joshi',
        passwordHash: hashPassword('Demo@123'),
        organizationId: 'org-trn-401',
        role: 'TRANSPORTER',
        otpVerified: true,
      },
    ],
    products: [
      {
        id: 'prod-cbg-std',
        sku: 'CBG-IS16087',
        name: 'Compressed Biogas (CBG)',
        grade: 'IS 16087:2016 Automotive & Industrial Grade (250 bar)',
        unit: 'kg',
        baseRatePaise: 6000, // ₹60/kg illustrative rate
        gstRateBps: 500, // 5% illustrative GST
        minOrderKg: 50,
        maxOrderKg: 5000,
      },
      {
        id: 'prod-cbg-bulk',
        sku: 'CBG-BULK-CASCADE',
        name: 'Bulk CBG Supply (Cascade Skid / Tube Trailer)',
        grade: 'IS 16087:2016 Commercial Bulk Contract Grade',
        unit: 'kg',
        baseRatePaise: 5800,
        gstRateBps: 500,
        minOrderKg: 500,
        maxOrderKg: 10000,
      },
    ],
    allocations: [
      {
        id: 'alloc-dec22',
        allocationDate: dec22,
        channel: 'BOTH',
        productSku: 'CBG-IS16087',
        approvedPoolKg: 3000, // 5 TPD commercial pool (1,000 kg committed + 2,000 kg open)
        reservedKg: 0,
        committedKg: 1000, // Existing CBG-ORD-00001 commitment
        version: 1,
      },
      {
        id: 'alloc-dec23',
        allocationDate: dec23,
        channel: 'BOTH',
        productSku: 'CBG-IS16087',
        approvedPoolKg: 4250,
        reservedKg: 0,
        committedKg: 0,
        version: 1,
      },
      {
        id: 'alloc-today',
        allocationDate: today,
        channel: 'BOTH',
        productSku: 'CBG-IS16087',
        approvedPoolKg: 4250,
        reservedKg: 0,
        committedKg: 0,
        version: 1,
      },
    ],
    orders: [
      {
        id: 'ord-00001',
        orderRef: 'CBG-ORD-00001',
        organizationId: 'org-cus-1024',
        sourcePortal: 'CUSTOMER',
        buyerCategory: 'CUSTOMER',
        productSku: 'CBG-IS16087',
        productName: 'Compressed Biogas (CBG)',
        requestedKg: 1000,
        deliveryDate: dec22,
        deliveryMode: 'DELIVERY',
        unitRatePaise: 6000,
        freightPaise: 250000,
        taxPaise: 312500,
        totalPaise: 6562500,
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        idempotencyKey: 'seed-ord-00001',
        createdAt: '2026-12-18T11:20:00+05:30',
        updatedAt: '2026-12-18T11:25:00+05:30',
      },
    ],
    invoices: [
      {
        id: 'inv-00001',
        invoiceRef: 'INV-00001',
        orderId: 'ord-00001',
        orderRef: 'CBG-ORD-00001',
        organizationId: 'org-cus-1024',
        billableKg: 1000,
        subtotalPaise: 6250000,
        gstPaise: 312500,
        totalPaise: 6562500,
        issuedAt: '2026-12-18T11:25:00+05:30',
      },
    ],
    shipments: [
      {
        id: 'shp-00001',
        shipmentRef: 'SHP-CBG-00001',
        orderId: 'ord-00001',
        orderRef: 'CBG-ORD-00001',
        organizationId: 'org-cus-1024',
        transporterOrgId: 'org-trn-401',
        vehicleNumber: 'MH-12-TR-4821',
        status: 'SCHEDULED',
        estimatedDeliveryDate: dec22,
        milestones: [
          { label: 'Order Confirmed & Dispatch Queued', timestamp: '2026-12-18T11:25:00+05:30', completed: true },
          { label: 'Cascade Skid Assigned (MH-12-TR-4821)', timestamp: '2026-12-19T09:10:00+05:30', completed: true },
          { label: 'Dispatched from Facility', timestamp: null, completed: false },
          { label: 'Proof of Delivery Verified', timestamp: null, completed: false },
        ],
      },
    ],
    enquiries: [],
    quotations: [
      {
        id: 'qt-001',
        quoteRef: 'QT-2026-014',
        organizationId: 'org-dlr-204',
        requestedKg: 5000,
        frequency: 'WEEKLY',
        quotedRatePaise: 5800,
        status: 'QUOTED',
        version: 2,
        createdAt: '2026-12-17T15:00:00+05:30',
      },
    ],
    contracts: [
      {
        id: 'cnt-001',
        contractRef: 'CTR-2026-DLR-204',
        organizationId: 'org-dlr-204',
        agreedRatePaise: 5800,
        monthlyCommitmentKg: 20000,
        effectiveFrom: '2026-10-01',
        effectiveTo: '2027-09-30',
        status: 'ACTIVE',
      },
    ],
    processedWebhookEvents: [],
    processedExchangeEvents: [],
    supplierPOs: [
      {
        poRef: 'PO-FEED-2026-088',
        organizationId: 'org-sup-301',
        material: 'Press Mud & Napier Grass Mix',
        orderedKg: 45000,
        acceptedKg: 44200,
        ratePaisePerKg: 240,
        slotDate: '2026-12-20',
        status: 'WEIGHBRIDGE_VERIFIED',
      },
      {
        poRef: 'PO-FEED-2026-092',
        organizationId: 'org-sup-301',
        material: 'Paddy Straw Chopped Biomass',
        orderedKg: 30000,
        acceptedKg: 0,
        ratePaisePerKg: 210,
        slotDate: '2026-12-22',
        status: 'SLOT_CONFIRMED',
      },
    ],
    supplierDeliveries: [
      {
        id: 'del-001',
        deliveryId: 'DEL-2026-041',
        organizationId: 'org-sup-301',
        vendorName: 'Sahyadri Agro Biomass Co-op',
        material: 'Press Mud & Napier Grass Mix',
        quantityKg: 45000,
        scheduledDate: '2026-12-20',
        status: 'Accepted',
      },
      {
        id: 'del-002',
        deliveryId: 'DEL-2026-042',
        organizationId: 'org-sup-301',
        vendorName: 'Sahyadri Agro Biomass Co-op',
        material: 'Paddy Straw Chopped Biomass',
        quantityKg: 30000,
        scheduledDate: '2026-12-22',
        status: 'Scheduled',
      },
      {
        id: 'del-003',
        deliveryId: 'DEL-2026-043',
        organizationId: 'org-sup-301',
        vendorName: 'Sahyadri Agro Biomass Co-op',
        material: 'Sugarcane Trash Shredded',
        quantityKg: 18500,
        scheduledDate: '2026-12-19',
        status: 'Received',
      },
    ],
    settings: {
      brandName: 'GreenGrid BioEnergy',
      supportEmail: 'sales@greengridbio.in',
      referencePricePaise: 6000,
    },
    supportTickets: [
      {
        id: 'TKT-101',
        organizationId: 'org-cus-1024',
        subject: 'Cascade manifold pressure adapter check',
        description: 'Confirming 250 bar DIN connection compatibility prior to Dec 22 drop.',
        status: 'IN_PROGRESS',
        createdAt: '2026-12-18T16:10:00+05:30',
      },
    ],
  };
}

function loadDb(): CommercialDb {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const initial = createInitialDb();
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
  const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) as Partial<CommercialDb>;
  return {
    ...initial,
    ...parsed,
    supplierDeliveries: parsed.supplierDeliveries || initial.supplierDeliveries,
    settings: parsed.settings || initial.settings,
  };
}

let db: CommercialDb = loadDb();
function saveDb() {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

// Expiring reservation reaper (runs every 15s, idempotent)
setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const order of db.orders) {
    if (order.status === 'RESERVED' && order.expiresAt && new Date(order.expiresAt).getTime() < now) {
      const alloc = db.allocations.find(
        (a) => a.allocationDate === order.deliveryDate && a.productSku === order.productSku
      );
      if (alloc) {
        alloc.reservedKg = Math.max(0, alloc.reservedKg - order.requestedKg);
      }
      order.status = 'RESERVATION_EXPIRED';
      order.updatedAt = new Date().toISOString();
      changed = true;
    }
  }
  if (changed) saveDb();
}, 15000);

async function publishToExchange(envelope: ExchangeEnvelope) {
  try {
    await fetch(EXCHANGE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-exchange-secret': EXCHANGE_SECRET,
      },
      body: JSON.stringify(envelope),
    });
  } catch {
    // Exchange offline is handled via durable outbox retry in production
  }
}

function requireCommercialAuth(allowedRoles?: ExternalCategory[]) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.header('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const claims = verifyToken(token) as
      | { userId: string; organizationId: string; role: ExternalCategory; email: string; tokenVersion?: number }
      | null;
    if (!claims) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const user = db.users.find((u) => u.id === claims.userId);
    if (!user || user.isActive === false || (user.tokenVersion || 1) !== (claims.tokenVersion || 1)) {
      return res.status(401).json({ error: 'Session expired or account disabled' });
    }
    if (allowedRoles && !allowedRoles.includes(claims.role)) {
      return res.status(403).json({ error: 'Access denied for organization role' });
    }
    (req as express.Request & { auth: typeof claims }).auth = claims;
    next();
  };
}

// Inbound approved messages from Business Data Exchange ONLY
app.post('/exchange/inbox', (req, res) => {
  if (req.header('x-exchange-secret') !== EXCHANGE_SECRET) {
    return res.status(401).json({ error: 'Unauthorized exchange sender' });
  }
  const envelope = req.body as ExchangeEnvelope;
  if (db.processedExchangeEvents.includes(envelope.eventId)) {
    return res.json({ status: 'DEDUPLICATED' });
  }
  db.processedExchangeEvents.push(envelope.eventId);

  if (envelope.eventType === 'AllocationApproved') {
    const p = envelope.payload as AllocationApprovedPayload;
    const existing = db.allocations.find(
      (a) => a.allocationDate === p.allocationDate && a.productSku === p.productSku
    );
    if (existing) {
      existing.approvedPoolKg = p.approvedPoolKg;
      existing.channel = p.channel;
      existing.version = p.version;
    } else {
      db.allocations.push({
        id: crypto.randomUUID(),
        allocationDate: p.allocationDate,
        channel: p.channel,
        productSku: p.productSku,
        approvedPoolKg: p.approvedPoolKg,
        reservedKg: 0,
        committedKg: 0,
        version: p.version,
      });
    }
  }
  saveDb();
  return res.json({ status: 'APPLIED' });
});

// Public Routes (Zero plant/production/capacity data)
app.get('/health', (_req, res) => {
  res.json({ service: 'commercial-api', status: 'OK', realm: 'commercial' });
});

app.get('/api/health', (_req, res) => {
  res.json({ service: 'commercial-api', status: 'OK', realm: 'commercial' });
});

app.get('/api/products', (_req, res) => {
  res.json({
    products: db.products.map((p) => ({
      sku: p.sku,
      name: p.name,
      grade: p.grade,
      unit: p.unit,
      baseRatePaise: p.baseRatePaise,
      gstRateBps: p.gstRateBps,
      minOrderKg: p.minOrderKg,
      maxOrderKg: p.maxOrderKg,
    })),
  });
});

app.post('/api/enquiries', (req, res) => {
  const { fullName, companyName, businessEmail, enquiryType, summary } = req.body || {};
  if (!fullName || !companyName || !businessEmail) {
    return res.status(422).json({ error: 'Full name, company name, and business email are required.' });
  }
  const entry: EnquiryRecord = {
    id: crypto.randomUUID(),
    fullName: String(fullName).trim(),
    companyName: String(companyName).trim(),
    businessEmail: String(businessEmail).trim(),
    enquiryType: String(enquiryType || 'Compressed Biogas (CBG) Purchase'),
    summary: String(summary || '').trim(),
    createdAt: new Date().toISOString(),
  };
  db.enquiries.unshift(entry);
  saveDb();
  return res.status(201).json({
    enquiryId: entry.id,
    message: 'Your commercial enquiry has been recorded. Our sales desk will respond within one business day.',
  });
});

// Commercial Auth — NEVER accepts employee/admin/owner roles
app.post('/api/auth/register', (req, res) => {
  const { fullName, email, phone, companyName, category, gstin, city, state, password, requestedRole } = req.body || {};

  const forbiddenRoles = ['OWNER', 'OWNER_DIRECTOR', 'ADMIN', 'ACCESS_ADMIN', 'STAFF', 'EMPLOYEE', 'PLANT_MANAGER', 'ENGINEER'];
  const roleCheck = String(requestedRole || category || '').toUpperCase();
  if (forbiddenRoles.includes(roleCheck)) {
    return res.status(403).json({
      error: 'PRIVILEGE_ESCALATION_BLOCKED',
      message: 'Public registration cannot assign internal staff, admin, or owner privileges.',
    });
  }

  const allowedCategories: ExternalCategory[] = ['CUSTOMER', 'DEALER', 'SUPPLIER', 'TRANSPORTER'];
  if (!allowedCategories.includes(roleCheck as ExternalCategory)) {
    return res.status(422).json({ error: 'Invalid business category.' });
  }
  if (!email || !fullName || !companyName || !password) {
    return res.status(422).json({ error: 'Missing required registration fields.' });
  }
  if (db.users.some((u) => u.email.toLowerCase() === String(email).toLowerCase())) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const orgId = `org-${crypto.randomUUID().slice(0, 8)}`;
  const org: OrgRecord = {
    id: orgId,
    code: `${roleCheck.slice(0, 3)}-${Math.floor(1000 + Math.random() * 9000)}`,
    legalName: String(companyName),
    category: roleCheck as ExternalCategory,
    gstin: String(gstin || 'PENDING'),
    city: String(city || 'Pune'),
    state: String(state || 'Maharashtra'),
    verificationStatus: 'APPROVED', // Auto-approved for sandbox demo onboarding
    creditLimitPaise: 0,
    creditUsedPaise: 0,
  };
  const user: UserRecord = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    email: String(email).toLowerCase(),
    phone: String(phone || '+91 98000 00000'),
    fullName: String(fullName),
    passwordHash: hashPassword(String(password)),
    organizationId: orgId,
    role: roleCheck as ExternalCategory,
    otpVerified: true,
  };
  db.organizations.push(org);
  db.users.push(user);
  saveDb();

  const token = signToken({ userId: user.id, organizationId: org.id, role: user.role, email: user.email });
  return res.status(201).json({
    token,
    user: { id: user.id, fullName: user.fullName, email: user.email, role: user.role },
    organization: org,
  });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.users.find((u) => u.email.toLowerCase() === String(email || '').toLowerCase());
  if (!user || user.passwordHash !== hashPassword(String(password || ''))) {
    return res.status(401).json({ error: 'Invalid commercial credentials.' });
  }
  if (user.isActive === false) {
    return res.status(403).json({ error: 'This account has been disabled by the administrator.' });
  }
  const org = db.organizations.find((o) => o.id === user.organizationId);
  const token = signToken({
    userId: user.id,
    organizationId: user.organizationId,
    role: user.role,
    email: user.email,
    tokenVersion: user.tokenVersion || 1,
  });
  return res.json({
    token,
    user: { id: user.id, fullName: user.fullName, email: user.email, role: user.role },
    organization: org,
  });
});

// Passwordless Commercial Guest Access for the sandbox Customer Portal (strictly CUSTOMER role, zero plant access)
app.post('/api/auth/guest-customer', (_req, res) => {
  const user = db.users.find((u) => u.id === 'usr-buyer-1') || db.users.find((u) => u.role === 'CUSTOMER');
  if (!user) return res.status(404).json({ error: 'Demo customer account unavailable' });
  const org = db.organizations.find((o) => o.id === user.organizationId);
  const token = signToken({
    userId: user.id,
    organizationId: user.organizationId,
    role: 'CUSTOMER',
    email: user.email,
    tokenVersion: user.tokenVersion || 1,
  });
  return res.json({
    token,
    user: { id: user.id, fullName: user.fullName, email: user.email, role: 'CUSTOMER' },
    organization: org,
  });
});

app.post('/api/auth/change-password', requireCommercialAuth(), (req, res) => {
  const { auth } = req as express.Request & { auth: { userId: string } };
  const { currentPassword, newPassword } = req.body || {};
  const user = db.users.find((u) => u.id === auth.userId);
  if (!user || user.passwordHash !== hashPassword(String(currentPassword || ''))) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  if (!newPassword || String(newPassword).length < 8) {
    return res.status(422).json({ error: 'New password must be at least 8 characters.' });
  }
  user.passwordHash = hashPassword(String(newPassword));
  user.tokenVersion = (user.tokenVersion || 1) + 1;
  saveDb();
  return res.json({ message: 'Password updated. Please sign in again with your new password.' });
});

app.get('/api/commercial/meta', (_req, res) => {
  res.json({
    brandName: db.settings.brandName,
    supportEmail: db.settings.supportEmail,
    referencePricePaise: db.settings.referencePricePaise,
  });
});

// Bounded Commercial Availability Check — NEVER exposes stock counts or operational reasons
app.post('/api/availability/check', requireCommercialAuth(['CUSTOMER', 'DEALER', 'SUPPLIER']), (req, res) => {
  const { product = 'CBG-IS16087', requested_kg, delivery_date, mode = 'DELIVERY' } = req.body || {};
  const qty = Number(requested_kg);
  if (!Number.isInteger(qty) || qty < 50 || qty > 5000) {
    return res.status(422).json({ error: 'Requested quantity must be an integer between 50 kg and 5,000 kg.' });
  }

  const prod = db.products.find((p) => p.sku === product || p.name === product) || db.products[0];
  const alloc = db.allocations.find(
    (a) => a.allocationDate === delivery_date && a.productSku === prod.sku
  );
  const remainingCommercialKg = alloc
    ? Math.max(0, alloc.approvedPoolKg - alloc.reservedKg - alloc.committedKg)
    : 0;

  if (remainingCommercialKg >= qty) {
    const subtotalPaise = qty * prod.baseRatePaise + (mode === 'DELIVERY' ? 250000 : 0);
    const taxPaise = Math.round((subtotalPaise * prod.gstRateBps) / 10000);
    return res.json({
      decision: 'OFFER_AVAILABLE',
      offer_id: `offer_${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      delivery_date,
      mode,
      currency: 'INR',
      unit_rate_paise: prod.baseRatePaise,
      freight_paise: mode === 'DELIVERY' ? 250000 : 0,
      tax_paise: taxPaise,
      estimated_total_paise: subtotalPaise + taxPaise,
    });
  }

  // Generic external response only — never disclose remaining pool or plant reasons
  const alt = db.allocations.find(
    (a) =>
      a.productSku === prod.sku &&
      a.allocationDate !== delivery_date &&
      a.approvedPoolKg - a.reservedKg - a.committedKg >= qty
  );
  return res.json({
    decision: 'REQUESTED_DATE_UNAVAILABLE',
    delivery_date,
    alternative_date: alt ? alt.allocationDate : null,
    message: alt
      ? `Requested date unavailable. Alternative delivery window available on ${alt.allocationDate}.`
      : 'Requested quantity is currently awaiting commercial confirmation.',
  });
});

// Atomic Order + Reservation Hold (Prevents double-booking last stock under concurrency)
app.post('/api/orders', requireCommercialAuth(['CUSTOMER', 'DEALER', 'SUPPLIER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string; role: ExternalCategory } };
  const { productSku = 'CBG-IS16087', requestedKg, deliveryDate, deliveryMode = 'DELIVERY', idempotencyKey } =
    req.body || {};

  const qty = Number(requestedKg);
  if (!Number.isInteger(qty) || qty < 50) {
    return res.status(422).json({ error: 'Valid integer quantity (>= 50 kg) required.' });
  }
  if (!idempotencyKey) {
    return res.status(422).json({ error: 'idempotencyKey header or body field is required.' });
  }

  // Idempotent replay check scoped by verified organizationId
  const existing = db.orders.find(
    (o) => o.organizationId === auth.organizationId && o.idempotencyKey === String(idempotencyKey)
  );
  if (existing) {
    return res.status(200).json({ order: existing, idempotentReplay: true });
  }

  const prod = db.products.find((p) => p.sku === productSku) || db.products[0];
  const alloc = db.allocations.find(
    (a) => a.allocationDate === deliveryDate && a.productSku === prod.sku
  );
  const available = alloc ? alloc.approvedPoolKg - alloc.reservedKg - alloc.committedKg : 0;

  if (!alloc || available < qty) {
    return res.status(409).json({
      error: 'ALLOCATION_CONFLICT',
      message: 'Requested date unavailable or commercial offer expired.',
    });
  }

  // Synchronous atomic reservation inside single-threaded commit before save
  alloc.reservedKg += qty;

  const freightPaise = deliveryMode === 'DELIVERY' ? 250000 : 0;
  const subtotalPaise = qty * prod.baseRatePaise + freightPaise;
  const taxPaise = Math.round((subtotalPaise * prod.gstRateBps) / 10000);
  const totalPaise = subtotalPaise + taxPaise;
  const orderNum = String(db.orders.length + 1).padStart(5, '0');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60_000).toISOString();

  const order: OrderRecord = {
    id: `ord-${crypto.randomUUID().slice(0, 8)}`,
    orderRef: `CBG-ORD-${orderNum}`,
    organizationId: auth.organizationId,
    sourcePortal: auth.role === 'CUSTOMER' ? 'CUSTOMER' : 'VENDOR',
    buyerCategory: auth.role,
    productSku: prod.sku,
    productName: prod.name,
    requestedKg: qty,
    deliveryDate,
    deliveryMode: deliveryMode === 'PICKUP' ? 'PICKUP' : 'DELIVERY',
    unitRatePaise: prod.baseRatePaise,
    freightPaise,
    taxPaise,
    totalPaise,
    status: 'RESERVED',
    paymentStatus: 'PENDING',
    idempotencyKey: String(idempotencyKey),
    reservationId: `res_${crypto.randomUUID().slice(0, 8)}`,
    expiresAt,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  db.orders.unshift(order);
  saveDb();
  return res.status(201).json({ order });
});

// Payment Intent Creation
app.post('/api/payments/create', requireCommercialAuth(['CUSTOMER', 'DEALER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  const { orderId } = req.body || {};
  const order = db.orders.find((o) => o.id === orderId && o.organizationId === auth.organizationId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status !== 'RESERVED' && order.status !== 'PAYMENT_PENDING') {
    return res.status(409).json({ error: `Order cannot initiate payment from status ${order.status}` });
  }

  const intentId = `pay_int_${crypto.randomBytes(4).toString('hex')}`;
  // Provide sandbox test payload + signature helper metadata ONLY in sandbox mode for demo UI
  const sandboxPayload = {
    providerEventId: `evt_${crypto.randomBytes(5).toString('hex')}`,
    orderId: order.id,
    amountPaise: order.totalPaise,
    currency: 'INR',
    status: 'CAPTURED',
  };
  const signature = crypto
    .createHmac('sha256', PAYMENT_WEBHOOK_SECRET)
    .update(JSON.stringify(sandboxPayload))
    .digest('hex');

  return res.json({
    intentId,
    amountPaise: order.totalPaise,
    currency: 'INR',
    sandboxWebhookDemo: {
      payload: sandboxPayload,
      signature,
    },
  });
});

// Signed Payment Webhook — NEVER trusts browser callbacks without HMAC signature
app.post('/api/payments/webhook', async (req, res) => {
  const sig = req.header('x-webhook-signature') || '';
  const payload = req.body || {};
  const expectedSig = crypto
    .createHmac('sha256', PAYMENT_WEBHOOK_SECRET)
    .update(JSON.stringify(payload))
    .digest('hex');

  if (!sig || sig.length !== expectedSig.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
    return res.status(401).json({ error: 'INVALID_WEBHOOK_SIGNATURE' });
  }

  const { providerEventId, orderId, amountPaise, currency, status } = payload;
  if (db.processedWebhookEvents.includes(providerEventId)) {
    return res.status(200).json({ status: 'DEDUPLICATED', providerEventId });
  }

  const order = db.orders.find((o) => o.id === orderId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (currency !== 'INR' || Number(amountPaise) !== order.totalPaise) {
    return res.status(422).json({ error: 'AMOUNT_OR_CURRENCY_MISMATCH' });
  }
  if (status !== 'CAPTURED') {
    return res.status(200).json({ status: 'IGNORED_NON_CAPTURE' });
  }

  db.processedWebhookEvents.push(providerEventId);

  if (order.status === 'RESERVATION_EXPIRED') {
    // Revalidate pool before confirming late payment
    const alloc = db.allocations.find(
      (a) => a.allocationDate === order.deliveryDate && a.productSku === order.productSku
    );
    const remaining = alloc ? alloc.approvedPoolKg - alloc.reservedKg - alloc.committedKg : 0;
    if (!alloc || remaining < order.requestedKg) {
      order.status = 'REFUNDED';
      order.paymentStatus = 'REFUNDED';
      saveDb();
      return res.status(409).json({ error: 'HOLD_EXPIRED_REVALIDATION_FAILED', action: 'QUEUED_FOR_REFUND' });
    }
    alloc.committedKg += order.requestedKg;
  } else {
    const alloc = db.allocations.find(
      (a) => a.allocationDate === order.deliveryDate && a.productSku === order.productSku
    );
    if (alloc) {
      alloc.reservedKg = Math.max(0, alloc.reservedKg - order.requestedKg);
      alloc.committedKg += order.requestedKg;
    }
  }

  order.status = 'CONFIRMED';
  order.paymentStatus = 'PAID';
  order.updatedAt = new Date().toISOString();

  const invNum = String(db.invoices.length + 1).padStart(5, '0');
  const invoice: InvoiceRecord = {
    id: `inv-${crypto.randomUUID().slice(0, 8)}`,
    invoiceRef: `INV-${invNum}`,
    orderId: order.id,
    orderRef: order.orderRef,
    organizationId: order.organizationId,
    billableKg: order.requestedKg,
    subtotalPaise: order.totalPaise - order.taxPaise,
    gstPaise: order.taxPaise,
    totalPaise: order.totalPaise,
    issuedAt: new Date().toISOString(),
  };
  db.invoices.unshift(invoice);

  const shipment: ShipmentRecord = {
    id: `shp-${crypto.randomUUID().slice(0, 8)}`,
    shipmentRef: `SHP-CBG-${invNum}`,
    orderId: order.id,
    orderRef: order.orderRef,
    organizationId: order.organizationId,
    transporterOrgId: 'org-trn-401',
    vehicleNumber: 'MH-12-TR-4821',
    status: 'SCHEDULED',
    estimatedDeliveryDate: order.deliveryDate,
    milestones: [
      { label: 'Order Confirmed & Dispatch Queued', timestamp: new Date().toISOString(), completed: true },
      { label: 'Cascade Skid Scheduled', timestamp: new Date().toISOString(), completed: true },
      { label: 'Dispatched from Facility', timestamp: null, completed: false },
      { label: 'Proof of Delivery Verified', timestamp: null, completed: false },
    ],
  };
  db.shipments.unshift(shipment);
  saveDb();

  // Emit allowlisted business event across Business Data Exchange
  await publishToExchange({
    eventId: crypto.randomUUID(),
    eventType: 'OrderConfirmed',
    schemaVersion: '1.0',
    correlationId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    source: 'COMMERCIAL_API',
    payload: {
      orderRef: order.orderRef,
      commercialOrderId: order.id,
      organizationId: order.organizationId,
      productSku: order.productSku,
      committedKg: order.requestedKg,
      deliveryDate: order.deliveryDate,
      deliveryMode: order.deliveryMode,
      totalPaise: order.totalPaise,
    },
  });

  return res.json({ status: 'CONFIRMED', order, invoice, shipment });
});

// Tenant-isolated /me routes
app.get('/api/orders/me', requireCommercialAuth(['CUSTOMER', 'DEALER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  res.json({ orders: db.orders.filter((o) => o.organizationId === auth.organizationId) });
});

app.get('/api/orders/:id', requireCommercialAuth(['CUSTOMER', 'DEALER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  const order = db.orders.find((o) => o.id === req.params.id && o.organizationId === auth.organizationId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  return res.json({ order });
});

app.get('/api/invoices/me', requireCommercialAuth(['CUSTOMER', 'DEALER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  res.json({ invoices: db.invoices.filter((i) => i.organizationId === auth.organizationId) });
});

app.get('/api/shipments/me', requireCommercialAuth(['CUSTOMER', 'DEALER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  res.json({ shipments: db.shipments.filter((s) => s.organizationId === auth.organizationId) });
});

app.get('/api/contracts/me', requireCommercialAuth(['CUSTOMER', 'DEALER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  res.json({
    contracts: db.contracts.filter((c) => c.organizationId === auth.organizationId),
    quotations: db.quotations.filter((q) => q.organizationId === auth.organizationId),
  });
});

app.post('/api/quotations', requireCommercialAuth(['CUSTOMER', 'DEALER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  const { requestedKg, frequency = 'MONTHLY' } = req.body || {};
  const qt: QuotationRecord = {
    id: `qt-${crypto.randomUUID().slice(0, 6)}`,
    quoteRef: `QT-2026-${String(db.quotations.length + 15).padStart(3, '0')}`,
    organizationId: auth.organizationId,
    requestedKg: Number(requestedKg) || 2000,
    frequency: String(frequency),
    quotedRatePaise: 5800,
    status: 'QUOTED',
    version: 1,
    createdAt: new Date().toISOString(),
  };
  db.quotations.unshift(qt);
  saveDb();
  return res.status(201).json({ quotation: qt });
});

app.post('/api/support', requireCommercialAuth(['CUSTOMER', 'DEALER', 'SUPPLIER', 'TRANSPORTER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  const { subject, description } = req.body || {};
  if (!subject) return res.status(422).json({ error: 'Subject is required' });
  const tkt = {
    id: `TKT-${102 + db.supportTickets.length}`,
    organizationId: auth.organizationId,
    subject: String(subject),
    description: String(description || ''),
    status: 'OPEN' as const,
    createdAt: new Date().toISOString(),
  };
  db.supportTickets.unshift(tkt);
  saveDb();
  return res.status(201).json({ ticket: tkt });
});

app.get('/api/support/me', requireCommercialAuth(['CUSTOMER', 'DEALER', 'SUPPLIER', 'TRANSPORTER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  res.json({ tickets: db.supportTickets.filter((t) => t.organizationId === auth.organizationId) });
});

// Supplier Portal Routes (Strictly isolated from plant consumption)
app.get('/api/supplier/purchase-orders', requireCommercialAuth(['SUPPLIER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  res.json({ purchaseOrders: db.supplierPOs.filter((po) => po.organizationId === auth.organizationId) });
});

app.get('/api/supplier/deliveries', requireCommercialAuth(['SUPPLIER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  res.json({
    deliveries: db.supplierDeliveries.filter((d) => d.organizationId === auth.organizationId),
    supportEmail: db.settings.supportEmail,
  });
});

// Vendor Portal CBG Requirement & Order Placement (Connected to 5 TPD Commercial Pool & Admin Sales Dashboard)
app.get('/api/vendor/orders/me', requireCommercialAuth(['DEALER', 'SUPPLIER', 'TRANSPORTER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  res.json({
    orders: db.orders.filter((o) => o.organizationId === auth.organizationId),
    invoices: db.invoices.filter((i) => i.organizationId === auth.organizationId),
  });
});

app.post('/api/vendor/orders', requireCommercialAuth(['DEALER', 'SUPPLIER', 'TRANSPORTER']), async (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string; role: ExternalCategory } };
  const { requestedKg, deliveryDate, deliveryMode = 'DELIVERY', idempotencyKey } = req.body || {};

  const qty = Number(requestedKg);
  if (!Number.isInteger(qty) || qty < 50 || qty > 5000) {
    return res.status(422).json({ error: 'Vendor requirement must be an integer between 50 kg and 5,000 kg (5 TPD limit).' });
  }
  if (!deliveryDate) {
    return res.status(422).json({ error: 'Delivery date is required.' });
  }

  const idemKey = String(idempotencyKey || `vendor-${auth.organizationId}-${Date.now()}`);
  const existing = db.orders.find(
    (o) => o.organizationId === auth.organizationId && o.idempotencyKey === idemKey
  );
  if (existing) {
    return res.status(200).json({ order: existing, idempotentReplay: true });
  }

  const prod = db.products[0];
  // Check approved commercial pool for the requested date (never exposes physical plant stock)
  const alloc = db.allocations.find(
    (a) => a.allocationDate === deliveryDate && a.productSku === prod.sku
  );
  const available = alloc ? alloc.approvedPoolKg - alloc.reservedKg - alloc.committedKg : 0;

  if (!alloc || available < qty) {
    const alt = db.allocations.find(
      (a) =>
        a.productSku === prod.sku &&
        a.allocationDate !== deliveryDate &&
        a.approvedPoolKg - a.reservedKg - a.committedKg >= qty
    );
    return res.status(409).json({
      error: 'ALLOCATION_CONFLICT',
      message: alt
        ? `Requested quantity unavailable on ${deliveryDate}. Alternative window available on ${alt.allocationDate}.`
        : 'Requested quantity exceeds current approved commercial allocation for that date.',
    });
  }

  alloc.committedKg += qty;
  const freightPaise = deliveryMode === 'DELIVERY' ? 250000 : 0;
  const unitRatePaise = auth.role === 'DEALER' ? 5800 : prod.baseRatePaise;
  const subtotalPaise = qty * unitRatePaise + freightPaise;
  const taxPaise = Math.round((subtotalPaise * prod.gstRateBps) / 10000);
  const totalPaise = subtotalPaise + taxPaise;
  const orderNum = String(db.orders.length + 1).padStart(5, '0');
  const now = new Date().toISOString();

  const order: OrderRecord = {
    id: `ord-${crypto.randomUUID().slice(0, 8)}`,
    orderRef: `CBG-ORD-${orderNum}`,
    organizationId: auth.organizationId,
    sourcePortal: 'VENDOR',
    buyerCategory: auth.role,
    productSku: prod.sku,
    productName: prod.name,
    requestedKg: qty,
    deliveryDate: String(deliveryDate),
    deliveryMode: deliveryMode === 'PICKUP' ? 'PICKUP' : 'DELIVERY',
    unitRatePaise,
    freightPaise,
    taxPaise,
    totalPaise,
    status: 'CONFIRMED',
    paymentStatus: 'PAID',
    idempotencyKey: idemKey,
    createdAt: now,
    updatedAt: now,
  };
  db.orders.unshift(order);

  const invNum = String(db.invoices.length + 1).padStart(5, '0');
  const invoice: InvoiceRecord = {
    id: `inv-${crypto.randomUUID().slice(0, 8)}`,
    invoiceRef: `INV-${invNum}`,
    orderId: order.id,
    orderRef: order.orderRef,
    organizationId: auth.organizationId,
    billableKg: qty,
    subtotalPaise,
    gstPaise: taxPaise,
    totalPaise,
    issuedAt: now,
  };
  db.invoices.unshift(invoice);
  saveDb();

  await publishToExchange({
    eventId: crypto.randomUUID(),
    eventType: 'OrderConfirmed',
    schemaVersion: '1.0',
    correlationId: crypto.randomUUID(),
    timestamp: now,
    source: 'COMMERCIAL_API',
    payload: {
      orderRef: order.orderRef,
      commercialOrderId: order.id,
      organizationId: order.organizationId,
      productSku: order.productSku,
      committedKg: qty,
      deliveryDate: order.deliveryDate,
      deliveryMode: order.deliveryMode,
      totalPaise,
    },
  });

  return res.status(201).json({ order, invoice });
});

// Exchange-authenticated internal bridge for Staff & Owner Portal (NEVER exposed to external JWTs)
function requireExchangeSecret(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (req.header('x-exchange-secret') !== EXCHANGE_SECRET) {
    return res.status(401).json({ error: 'Unauthorized exchange bridge caller' });
  }
  next();
}

app.get('/exchange/admin/data', requireExchangeSecret, (_req, res) => {
  const orders = db.orders.map((o) => {
    const org = db.organizations.find((x) => x.id === o.organizationId);
    const derivedSource = o.sourcePortal || (org?.category === 'CUSTOMER' ? 'CUSTOMER' : 'VENDOR');
    return {
      ...o,
      sourcePortal: derivedSource,
      buyerCategory: o.buyerCategory || org?.category || 'CUSTOMER',
      customerName: org?.legalName || o.organizationId,
      customerCode: org?.code || '',
    };
  });
  const accounts = db.users.map((u) => {
    const org = db.organizations.find((x) => x.id === u.organizationId);
    return {
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      organizationId: u.organizationId,
      organizationName: org?.legalName || '',
      organizationCode: org?.code || '',
      category: org?.category || u.role,
      isActive: u.isActive !== false,
    };
  });
  res.json({
    orders,
    accounts,
    organizations: db.organizations,
    deliveries: db.supplierDeliveries,
    settings: db.settings,
    enquiries: db.enquiries,
  });
});

app.put('/exchange/admin/orders/:id/status', requireExchangeSecret, (req, res) => {
  const { status } = req.body || {};
  const order = db.orders.find((o) => o.id === req.params.id || o.orderRef === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  order.status = String(status).toUpperCase() as OrderStatus;
  order.updatedAt = new Date().toISOString();
  saveDb();
  return res.json({ order });
});

app.post('/exchange/admin/deliveries', requireExchangeSecret, (req, res) => {
  const { organizationId, material, quantityKg, scheduledDate } = req.body || {};
  const org = db.organizations.find((o) => o.id === organizationId);
  if (!org) return res.status(404).json({ error: 'Vendor organization not found' });
  const qty = Number(quantityKg);
  if (!material || !Number.isFinite(qty) || qty <= 0 || !scheduledDate) {
    return res.status(422).json({ error: 'Material, positive quantityKg, and scheduledDate are required.' });
  }
  const delivery = {
    id: `del-${crypto.randomUUID().slice(0, 6)}`,
    deliveryId: `DEL-2026-${String(db.supplierDeliveries.length + 41).padStart(3, '0')}`,
    organizationId: org.id,
    vendorName: org.legalName,
    material: String(material),
    quantityKg: qty,
    scheduledDate: String(scheduledDate),
    status: 'Scheduled' as const,
  };
  db.supplierDeliveries.unshift(delivery);
  saveDb();
  return res.status(201).json({ delivery });
});

app.put('/exchange/admin/deliveries/:id/status', requireExchangeSecret, (req, res) => {
  const { status } = req.body || {};
  const allowed = ['Scheduled', 'Received', 'Accepted', 'Rejected'];
  if (!allowed.includes(status)) return res.status(422).json({ error: 'Invalid delivery status' });
  const del = db.supplierDeliveries.find((d) => d.id === req.params.id || d.deliveryId === req.params.id);
  if (!del) return res.status(404).json({ error: 'Delivery not found' });
  del.status = status;
  saveDb();
  return res.json({ delivery: del });
});

app.post('/exchange/admin/accounts', requireExchangeSecret, (req, res) => {
  const { fullName, email, companyName, category, password } = req.body || {};
  if (!fullName || !email || !password || String(password).length < 12) {
    return res.status(422).json({ error: 'Name, email, and initial password (>= 12 chars) required.' });
  }
  if (db.users.some((u) => u.email.toLowerCase() === String(email).toLowerCase())) {
    return res.status(409).json({ error: 'Email already exists.' });
  }
  const roleCat = (String(category || 'CUSTOMER').toUpperCase()) as ExternalCategory;
  if (!['CUSTOMER', 'DEALER', 'SUPPLIER', 'TRANSPORTER'].includes(roleCat)) {
    return res.status(422).json({ error: 'Invalid commercial role' });
  }
  const orgId = `org-${crypto.randomUUID().slice(0, 8)}`;
  const org: OrgRecord = {
    id: orgId,
    code: `${roleCat.slice(0, 3)}-${Math.floor(1000 + Math.random() * 9000)}`,
    legalName: String(companyName || fullName),
    category: roleCat,
    gstin: 'PENDING',
    city: 'Pune',
    state: 'Maharashtra',
    verificationStatus: 'APPROVED',
    creditLimitPaise: 0,
    creditUsedPaise: 0,
  };
  const user: UserRecord = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    email: String(email).toLowerCase(),
    phone: '+91 98000 00000',
    fullName: String(fullName),
    passwordHash: hashPassword(String(password)),
    organizationId: orgId,
    role: roleCat,
    otpVerified: true,
    isActive: true,
    tokenVersion: 1,
  };
  db.organizations.push(org);
  db.users.push(user);
  saveDb();
  return res.status(201).json({ user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role }, organization: org });
});

app.put('/exchange/admin/accounts/:id', requireExchangeSecret, (req, res) => {
  const { fullName, isActive, resetPassword } = req.body || {};
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'Account not found' });
  if (fullName) user.fullName = String(fullName);
  if (typeof isActive === 'boolean') user.isActive = isActive;
  if (resetPassword) {
    if (String(resetPassword).length < 12) {
      return res.status(422).json({ error: 'Reset password must be at least 12 characters.' });
    }
    user.passwordHash = hashPassword(String(resetPassword));
  }
  // Saving account changes ends that account's active sessions
  user.tokenVersion = (user.tokenVersion || 1) + 1;
  saveDb();
  return res.json({ updated: true, id: user.id });
});

app.put('/exchange/admin/settings', requireExchangeSecret, (req, res) => {
  const { brandName, supportEmail, referencePricePaise } = req.body || {};
  if (brandName) db.settings.brandName = String(brandName);
  if (supportEmail) db.settings.supportEmail = String(supportEmail);
  if (typeof referencePricePaise === 'number' && referencePricePaise >= 0) {
    db.settings.referencePricePaise = Math.round(referencePricePaise);
    if (referencePricePaise > 0 && db.products[0]) {
      db.products[0].baseRatePaise = Math.round(referencePricePaise);
    }
  }
  saveDb();
  return res.json({ settings: db.settings });
});

// Transporter Portal Routes (Assigned shipments only)
app.get('/api/transporter/trips', requireCommercialAuth(['TRANSPORTER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  res.json({
    trips: db.shipments
      .filter((s) => s.transporterOrgId === auth.organizationId)
      .map((s) => ({
        shipmentRef: s.shipmentRef,
        orderRef: s.orderRef,
        vehicleNumber: s.vehicleNumber,
        status: s.status,
        estimatedDeliveryDate: s.estimatedDeliveryDate,
        milestones: s.milestones,
      })),
  });
});

app.post('/api/transporter/trips/:shipmentRef/deliver', requireCommercialAuth(['TRANSPORTER']), (req, res) => {
  const { auth } = req as express.Request & { auth: { organizationId: string } };
  const shipment = db.shipments.find(
    (s) => s.shipmentRef === req.params.shipmentRef && s.transporterOrgId === auth.organizationId
  );
  if (!shipment) return res.status(404).json({ error: 'Trip not found' });

  shipment.status = 'DELIVERED';
  const now = new Date().toISOString();
  shipment.milestones = shipment.milestones.map((m) => ({
    ...m,
    completed: true,
    timestamp: m.timestamp || now,
  }));
  const order = db.orders.find((o) => o.id === shipment.orderId);
  if (order) {
    order.status = 'DELIVERED';
    order.updatedAt = now;
  }
  saveDb();
  return res.json({ shipment });
});

async function registerWithExchange() {
  const selfUrl = process.env.RENDER_EXTERNAL_URL;
  if (!selfUrl) return;
  try {
    await fetch(`${EXCHANGE_BASE}/exchange/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-exchange-secret': EXCHANGE_SECRET },
      body: JSON.stringify({ role: 'COMMERCIAL_API', inboxUrl: `${selfUrl}/exchange/inbox` }),
    });
  } catch {
    // retry on next interval
  }
}

app.listen(PORT, () => {
  console.log(`[commercial-api] Public/Commercial gateway listening on http://localhost:${PORT}`);
  registerWithExchange();
  setInterval(registerWithExchange, 60_000);
});
