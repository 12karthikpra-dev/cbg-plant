import express from 'express';
import cors from 'cors';
import {
  EXCHANGE_ALLOWLIST,
  FORBIDDEN_EXTERNAL_FIELDS,
  type ExchangeEnvelope,
  type ExchangeEventType,
} from '@cbg/shared-schemas';

const app = express();
app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT || process.env.EXCHANGE_PORT || 4003);
const EXCHANGE_SHARED_SECRET = process.env.EXCHANGE_SECRET || 'cbg-exchange-internal-bridge-v1';
let commercialInboxUrl = process.env.COMMERCIAL_INBOX_URL || 'http://localhost:4001/exchange/inbox';
let erpInboxUrl = process.env.ERP_INBOX_URL || 'http://localhost:4002/exchange/inbox';

interface StoredExchangeRecord {
  envelope: ExchangeEnvelope;
  receivedAt: string;
  deliveryStatus: 'DELIVERED' | 'QUEUED_RETRY' | 'QUARANTINED';
  error?: string;
}

const processedEventIds = new Set<string>();
const queueLog: StoredExchangeRecord[] = [];
const quarantineLog: StoredExchangeRecord[] = [];

export function validateExchangeEnvelope(envelope: ExchangeEnvelope): { valid: boolean; reason?: string } {
  if (!envelope || !envelope.eventId || !envelope.eventType || !envelope.schemaVersion || !envelope.correlationId) {
    return { valid: false, reason: 'Missing required envelope headers (eventId, eventType, schemaVersion, correlationId)' };
  }
  const allowlist = EXCHANGE_ALLOWLIST[envelope.eventType as ExchangeEventType];
  if (!allowlist) {
    return { valid: false, reason: `Unsupported eventType: ${envelope.eventType}` };
  }
  if (!envelope.payload || typeof envelope.payload !== 'object' || Array.isArray(envelope.payload)) {
    return { valid: false, reason: 'Invalid payload object' };
  }

  const keys = Object.keys(envelope.payload);
  for (const key of keys) {
    if ((FORBIDDEN_EXTERNAL_FIELDS as readonly string[]).includes(key)) {
      return { valid: false, reason: `Forbidden industrial/internal field blocked by data contract: ${key}` };
    }
    if (!allowlist.includes(key)) {
      return { valid: false, reason: `Unapproved outbound schema field rejected: ${key}` };
    }
  }

  // Deep scan stringified payload for accidental leakage of SCADA / internal identifiers
  const serialized = JSON.stringify(envelope.payload);
  for (const forbidden of FORBIDDEN_EXTERNAL_FIELDS) {
    if (serialized.includes(`"${forbidden}"`)) {
      return { valid: false, reason: `Nested forbidden field detected: ${forbidden}` };
    }
  }

  return { valid: true };
}

async function forwardWithRetry(targetUrl: string, envelope: ExchangeEnvelope): Promise<boolean> {
  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-exchange-secret': EXCHANGE_SHARED_SECRET,
      },
      body: JSON.stringify(envelope),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Background retry loop for queued messages when a consumer is temporarily unavailable
setInterval(async () => {
  for (const item of queueLog) {
    if (item.deliveryStatus !== 'QUEUED_RETRY') continue;
    const target =
      item.envelope.source === 'INTERNAL_ERP' ? commercialInboxUrl : erpInboxUrl;
    const ok = await forwardWithRetry(target, item.envelope);
    if (ok) {
      item.deliveryStatus = 'DELIVERED';
      delete item.error;
    }
  }
}, 4000);

app.get('/health', (_req, res) => {
  res.json({ status: 'OK', service: 'business-data-exchange' });
});

app.post('/exchange/register', (req, res) => {
  if (req.header('x-exchange-secret') !== EXCHANGE_SHARED_SECRET) {
    return res.status(401).json({ error: 'Unauthorized exchange registrar' });
  }
  const { role, inboxUrl } = req.body || {};
  if (!inboxUrl || typeof inboxUrl !== 'string') {
    return res.status(422).json({ error: 'inboxUrl is required' });
  }
  if (role === 'COMMERCIAL_API') commercialInboxUrl = inboxUrl;
  else if (role === 'INTERNAL_ERP') erpInboxUrl = inboxUrl;
  else return res.status(422).json({ error: 'Invalid consumer role' });
  return res.json({ registered: true, role, inboxUrl });
});

app.post('/exchange/publish', async (req, res) => {
  const secret = req.header('x-exchange-secret');
  if (secret !== EXCHANGE_SHARED_SECRET) {
    return res.status(401).json({ error: 'Unauthorized exchange publisher' });
  }

  const envelope = req.body as ExchangeEnvelope;
  const validation = validateExchangeEnvelope(envelope);
  if (!validation.valid) {
    quarantineLog.unshift({
      envelope,
      receivedAt: new Date().toISOString(),
      deliveryStatus: 'QUARANTINED',
      error: validation.reason,
    });
    return res.status(422).json({
      error: 'SCHEMA_VALIDATION_REJECTED',
      reason: validation.reason,
    });
  }

  // Deduplicate replays by eventId
  if (processedEventIds.has(envelope.eventId)) {
    return res.status(200).json({ status: 'DEDUPLICATED', eventId: envelope.eventId });
  }
  processedEventIds.add(envelope.eventId);

  const targetUrl =
    envelope.source === 'INTERNAL_ERP' ? commercialInboxUrl : erpInboxUrl;
  const ok = await forwardWithRetry(targetUrl, envelope);

  const record: StoredExchangeRecord = {
    envelope,
    receivedAt: new Date().toISOString(),
    deliveryStatus: ok ? 'DELIVERED' : 'QUEUED_RETRY',
    ...(ok ? {} : { error: 'Consumer unreachable; queued for durable retry' }),
  };
  queueLog.unshift(record);
  if (queueLog.length > 200) queueLog.pop();

  return res.status(202).json({
    status: record.deliveryStatus,
    eventId: envelope.eventId,
  });
});

app.get('/exchange/status', (_req, res) => {
  res.json({
    service: 'business-data-exchange',
    deliveredCount: queueLog.filter((r) => r.deliveryStatus === 'DELIVERED').length,
    queuedRetryCount: queueLog.filter((r) => r.deliveryStatus === 'QUEUED_RETRY').length,
    quarantinedCount: quarantineLog.length,
    recentEvents: queueLog.slice(0, 20).map((r) => ({
      eventId: r.envelope.eventId,
      eventType: r.envelope.eventType,
      source: r.envelope.source,
      deliveryStatus: r.deliveryStatus,
      receivedAt: r.receivedAt,
    })),
    quarantined: quarantineLog.slice(0, 10),
  });
});

app.listen(PORT, () => {
  console.log(`[business-data-exchange] Isolated bridge listening on http://localhost:${PORT}`);
});
