// Read-Only Industrial Integration & OT DMZ Data Quality Validator
// Enforces Section 14: Strictly read-only monitoring (WINCC_UNIFIED, OPC_UA, HISTORIAN, MQTT)
// with dev/test-only WinCCUnifiedSimulator, zero remote equipment control, no zero-filling on missing samples,
// replay/out-of-order protection, historian persistence, and automatic allocation freeze on stale/disconnected telemetry.

import crypto from 'node:crypto';
import type { DbClient } from '@cbg/database';

export type TelemetryQuality = 'GOOD' | 'STALE' | 'BAD' | 'UNCERTAIN';
export type IndustrialSourceSystem = 'WINCC_UNIFIED' | 'OPC_UA' | 'HISTORIAN' | 'MQTT';
export type IndustrialDataState = 'LIVE' | 'MANUAL' | 'SIMULATED' | 'STALE' | 'DISCONNECTED';

export interface TelemetrySampleInput {
  eventId: string;
  plant_id: string;
  metric: string;
  value: number | null;
  unit: string;
  timestamp: string;
  ingestedAt: string;
  quality: TelemetryQuality;
  source: IndustrialSourceSystem;
  isSimulated: boolean;
}

export interface EquipmentAsset {
  assetCode: string;
  name: string;
  subsystem: 'DIGESTER' | 'PURIFICATION' | 'COMPRESSION' | 'STORAGE' | 'UTILITY';
  status: 'ONLINE' | 'MAINTENANCE' | 'STANDBY' | 'FAULT';
  runtimeHours: number;
}

export interface AlarmHistoryEvent {
  id: string;
  plantId: string;
  tagCode: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  message: string;
  occurredAt: string;
  clearedAt: string | null;
  sourceSystem: IndustrialSourceSystem;
  isSimulated: boolean;
}

export interface PlantSnapshot {
  plantId: string;
  nominalDailyKg: number;
  dailyOutputKg: number | null;
  utilizationPct: number | null;
  ch4PurityPct: number | null;
  storagePressureBar: number | null;
  gasFlowNm3Hr: number | null;
  digesterTempC: number | null;
  electricityKwhToday: number | null;
  waterLitresToday: number | null;
  feedstockFedKgToday: number | null;
  quality: TelemetryQuality;
  dataState: IndustrialDataState;
  sourceSystem: IndustrialSourceSystem;
  staleReason: string | null;
  lastGoodSampleAt: string | null;
  freezeAutoAllocation: boolean;
  isSimulated: boolean;
  equipmentOnline: number;
  equipmentTotal: number;
  equipment: EquipmentAsset[];
  alarms: AlarmHistoryEvent[];
  recentSamples: TelemetrySampleInput[];
  quarantinedReplays: number;
}

export function assertReadOnlyOperation(operation: string): never {
  throw new Error(
    `REMOTE_EQUIPMENT_CONTROL_PROHIBITED: Attempted prohibited OT write operation "${operation}". Web/ERP requests cannot control PLCs, valves, pumps, compressors, or safety interlocks.`
  );
}

export interface IndustrialMonitor {
  readonly mode: 'SIMULATED' | IndustrialSourceSystem;
  getSnapshot(): PlantSnapshot;
  ingestSample(sample: TelemetrySampleInput): Promise<{ accepted: boolean; reason?: string }>;
  subscribe(listener: (snapshot: PlantSnapshot) => void): () => void;
  startTicker(intervalMs?: number): NodeJS.Timeout | null;
  // Simulator-only helpers (undefined/rejected on live adapters)
  setStaleMode?(enabled: boolean): void;
  simulateReplayAttack?(): Promise<{ accepted: boolean; reason?: string }>;
}

const APPROVED_SOURCES = new Set<IndustrialSourceSystem>(['WINCC_UNIFIED', 'OPC_UA', 'HISTORIAN', 'MQTT']);

export class BaseTelemetryValidator {
  protected seenEventIds = new Set<string>();
  protected lastCumulativeByKey = new Map<string, { value: number; ts: number }>();
  public quarantinedReplays = 0;
  public recentSamples: TelemetrySampleInput[] = [];

  constructor(protected readonly historianDb?: DbClient) {}

  async validateAndPersist(sample: TelemetrySampleInput): Promise<{ accepted: boolean; reason?: string }> {
    if (!APPROVED_SOURCES.has(sample.source)) {
      this.quarantinedReplays += 1;
      await this.quarantine(sample, 'UNAPPROVED_SCADA_SOURCE');
      return { accepted: false, reason: 'UNAPPROVED_SCADA_SOURCE' };
    }

    const tsMs = Date.parse(sample.timestamp);
    if (Number.isNaN(tsMs)) {
      this.quarantinedReplays += 1;
      await this.quarantine(sample, 'INVALID_SOURCE_TIMESTAMP');
      return { accepted: false, reason: 'INVALID_SOURCE_TIMESTAMP' };
    }

    if (tsMs > Date.now() + 120_000) {
      this.quarantinedReplays += 1;
      await this.quarantine(sample, 'FUTURE_TIMESTAMP_REJECTED');
      return { accepted: false, reason: 'FUTURE_TIMESTAMP_REJECTED' };
    }

    if (this.seenEventIds.has(sample.eventId)) {
      this.quarantinedReplays += 1;
      await this.quarantine(sample, 'DUPLICATE_EVENT_ID_REPLAY');
      return { accepted: false, reason: 'DUPLICATE_EVENT_ID_REPLAY' };
    }

    if ((sample.metric === 'daily_cbg_production' || sample.metric === 'cbg_daily_output_kg') && sample.value !== null) {
      const key = `${sample.plant_id}:${sample.metric}`;
      const prev = this.lastCumulativeByKey.get(key);
      if (prev && tsMs < prev.ts) {
        this.quarantinedReplays += 1;
        await this.quarantine(sample, 'OUT_OF_ORDER_CUMULATIVE_SAMPLE');
        return { accepted: false, reason: 'OUT_OF_ORDER_CUMULATIVE_SAMPLE' };
      }
      if (prev && sample.value < prev.value) {
        this.quarantinedReplays += 1;
        await this.quarantine(sample, 'CUMULATIVE_RESET_QUARANTINED');
        return { accepted: false, reason: 'CUMULATIVE_RESET_QUARANTINED' };
      }
      this.lastCumulativeByKey.set(key, { value: sample.value, ts: tsMs });
    }

    this.seenEventIds.add(sample.eventId);
    this.recentSamples.unshift(sample);
    if (this.recentSamples.length > 50) this.recentSamples.pop();

    if (this.historianDb) {
      const metricId = sample.metric === 'daily_cbg_production' ? 'cbg_daily_output_kg' : sample.metric;
      await this.historianDb
        .query(
          `INSERT INTO telemetry_metrics (metric_id, subsystem, unit, is_cumulative, freshness_limit_sec)
           VALUES ($1, 'GENERAL', $2, FALSE, 60) ON CONFLICT (metric_id) DO NOTHING`,
          [metricId, sample.unit || 'unit']
        )
        .catch(() => {});

      await this.historianDb
        .query(
          `INSERT INTO production_readings (event_id, plant_id, metric_id, source_ts, ingested_ts, value, quality, source_system, is_simulated)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT DO NOTHING`,
          [
            sample.eventId,
            sample.plant_id,
            metricId,
            sample.timestamp,
            sample.ingestedAt,
            sample.value,
            sample.quality,
            sample.source,
            sample.isSimulated,
          ]
        )
        .catch(() => {});
    }

    return { accepted: true };
  }

  private async quarantine(sample: TelemetrySampleInput, reason: string): Promise<void> {
    if (!this.historianDb) return;
    await this.historianDb
      .query(
        `INSERT INTO data_quality_records (id, plant_id, event_id, reason, raw_payload)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [crypto.randomUUID(), sample.plant_id || 'CBG_001', sample.eventId || crypto.randomUUID(), reason, JSON.stringify(sample)]
      )
      .catch(() => {});
  }
}

/**
 * Production Read-Only Industrial Gateway Adapter (WinCC Unified / OPC UA / Historian / MQTT).
 * Never synthesizes fake readings: reports DISCONNECTED or STALE when gateway is unreachable or silent.
 */
export class ReadOnlyGatewayMonitor implements IndustrialMonitor {
  private validator: BaseTelemetryValidator;
  private listeners = new Set<(snapshot: PlantSnapshot) => void>();
  private lastGoodSampleAt: string | null = null;
  private connected = false;
  private lastError: string | null = null;
  private metrics: Record<string, number | null> = {
    dailyOutputKg: null,
    ch4PurityPct: null,
    storagePressureBar: null,
    gasFlowNm3Hr: null,
    digesterTempC: null,
    electricityKwhToday: null,
    waterLitresToday: null,
    feedstockFedKgToday: null,
  };
  private equipment: EquipmentAsset[] = [];
  private alarms: AlarmHistoryEvent[] = [];

  constructor(
    readonly mode: IndustrialSourceSystem,
    private readonly gatewayUrl: string,
    historianDb?: DbClient,
    private readonly plantId = 'CBG_001',
    private readonly nominalDailyKg = 10000
  ) {
    this.validator = new BaseTelemetryValidator(historianDb);
  }

  async pollGateway(): Promise<void> {
    if (!this.gatewayUrl) {
      this.connected = false;
      this.lastError = `${this.mode} gateway URL not configured (INDUSTRIAL_GATEWAY_URL).`;
      this.notify();
      return;
    }

    try {
      const res = await fetch(`${this.gatewayUrl.replace(/\/+$/, '')}/readonly/telemetry`, {
        method: 'GET',
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        this.connected = false;
        this.lastError = `${this.mode} gateway returned HTTP ${res.status}.`;
        this.notify();
        return;
      }
      const data = (await res.json()) as {
        samples?: TelemetrySampleInput[];
        equipment?: EquipmentAsset[];
        alarms?: AlarmHistoryEvent[];
      };
      this.connected = true;
      this.lastError = null;
      if (Array.isArray(data.equipment)) this.equipment = data.equipment;
      if (Array.isArray(data.alarms)) this.alarms = data.alarms;
      for (const s of data.samples || []) {
        await this.ingestSample({ ...s, isSimulated: false });
      }
    } catch (err) {
      this.connected = false;
      this.lastError = `${this.mode} read-only gateway unreachable: ${(err as Error).message}`;
      this.notify();
    }
  }

  async ingestSample(sample: TelemetrySampleInput): Promise<{ accepted: boolean; reason?: string }> {
    const result = await this.validator.validateAndPersist(sample);
    if (!result.accepted) return result;

    if (sample.quality === 'GOOD' && sample.value !== null) {
      this.lastGoodSampleAt = sample.timestamp;
      if (sample.metric === 'cbg_daily_output_kg' || sample.metric === 'daily_cbg_production') {
        this.metrics.dailyOutputKg = sample.value;
      } else if (sample.metric === 'ch4_purity_pct') {
        this.metrics.ch4PurityPct = sample.value;
      } else if (sample.metric === 'storage_pressure_bar') {
        this.metrics.storagePressureBar = sample.value;
      } else if (sample.metric === 'raw_biogas_flow_nm3_hr') {
        this.metrics.gasFlowNm3Hr = sample.value;
      } else if (sample.metric === 'electricity_kwh_today') {
        this.metrics.electricityKwhToday = sample.value;
      } else if (sample.metric === 'water_litres_today') {
        this.metrics.waterLitresToday = sample.value;
      } else if (sample.metric === 'feedstock_fed_kg_today') {
        this.metrics.feedstockFedKgToday = sample.value;
      }
    }
    this.notify();
    return result;
  }

  startTicker(intervalMs = 15000): NodeJS.Timeout {
    this.pollGateway().catch(() => {});
    return setInterval(() => {
      this.pollGateway().catch(() => {});
    }, intervalMs);
  }

  getSnapshot(): PlantSnapshot {
    const ageSec = this.lastGoodSampleAt
      ? (Date.now() - new Date(this.lastGoodSampleAt).getTime()) / 1000
      : Infinity;
    const isDisconnected = !this.connected && !this.lastGoodSampleAt;
    const isStale = !isDisconnected && ageSec > 60;
    const dataState: IndustrialDataState = isDisconnected
      ? 'DISCONNECTED'
      : isStale
        ? 'STALE'
        : 'LIVE';
    const quality: TelemetryQuality = dataState === 'LIVE' ? 'GOOD' : dataState === 'DISCONNECTED' ? 'BAD' : 'STALE';
    const online = this.equipment.filter((e) => e.status === 'ONLINE').length;

    return {
      plantId: this.plantId,
      nominalDailyKg: this.nominalDailyKg,
      dailyOutputKg: this.metrics.dailyOutputKg,
      utilizationPct:
        this.metrics.dailyOutputKg !== null
          ? Number(((this.metrics.dailyOutputKg / this.nominalDailyKg) * 100).toFixed(1))
          : null,
      ch4PurityPct: this.metrics.ch4PurityPct,
      storagePressureBar: this.metrics.storagePressureBar,
      gasFlowNm3Hr: this.metrics.gasFlowNm3Hr,
      digesterTempC: this.metrics.digesterTempC,
      electricityKwhToday: this.metrics.electricityKwhToday,
      waterLitresToday: this.metrics.waterLitresToday,
      feedstockFedKgToday: this.metrics.feedstockFedKgToday,
      quality,
      dataState,
      sourceSystem: this.mode,
      staleReason:
        dataState === 'LIVE'
          ? null
          : this.lastError || `${this.mode} gateway telemetry stale (>60s). Automatic commercial releases frozen.`,
      lastGoodSampleAt: this.lastGoodSampleAt,
      freezeAutoAllocation: dataState !== 'LIVE',
      isSimulated: false,
      equipmentOnline: online,
      equipmentTotal: this.equipment.length,
      equipment: this.equipment,
      alarms: this.alarms,
      recentSamples: this.validator.recentSamples.slice(0, 12),
      quarantinedReplays: this.validator.quarantinedReplays,
    };
  }

  subscribe(listener: (snapshot: PlantSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) listener(snap);
  }
}

/**
 * Development, Testing & Clearly Labeled Demonstration Simulator (10 TPD = 10,000 kg/day).
 * Strictly isolated from production telemetry unless explicitly enabled for sandbox demos.
 */
export class WinCCUnifiedSimulator implements IndustrialMonitor {
  readonly mode = 'SIMULATED' as const;
  private plantId = 'CBG_001';
  private nominalDailyKg = 10000;
  private dailyOutputKg = 9180;
  private ch4PurityPct = 94.2;
  private storagePressureBar = 248.6;
  private gasFlowNm3Hr = 815;
  private digesterTempC = 37.8;
  private electricityKwhToday = 4120;
  private waterLitresToday = 17800;
  private feedstockFedKgToday = 96400;
  private staleMode = false;
  private lastGoodSampleAt = new Date().toISOString();
  private validator: BaseTelemetryValidator;
  private listeners = new Set<(snapshot: PlantSnapshot) => void>();

  private equipment: EquipmentAsset[] = [
    { assetCode: 'DIG-01', name: 'Primary Anaerobic Digester A', subsystem: 'DIGESTER', status: 'ONLINE', runtimeHours: 3412.5 },
    { assetCode: 'DIG-02', name: 'Primary Anaerobic Digester B', subsystem: 'DIGESTER', status: 'ONLINE', runtimeHours: 3398.0 },
    { assetCode: 'PUR-01', name: 'PSA Gas Upgrading Skid', subsystem: 'PURIFICATION', status: 'ONLINE', runtimeHours: 3250.2 },
    { assetCode: 'PUR-02', name: 'H2S Scrubber Tower', subsystem: 'PURIFICATION', status: 'ONLINE', runtimeHours: 3410.0 },
    { assetCode: 'CMP-01', name: 'High-Pressure CBG Compressor A', subsystem: 'COMPRESSION', status: 'ONLINE', runtimeHours: 2980.4 },
    { assetCode: 'CMP-02', name: 'High-Pressure CBG Compressor B', subsystem: 'COMPRESSION', status: 'STANDBY', runtimeHours: 1410.8 },
    { assetCode: 'STR-01', name: 'Cascade Filling Bay 01', subsystem: 'STORAGE', status: 'ONLINE', runtimeHours: 2890.0 },
    { assetCode: 'UTL-01', name: 'Chiller & Flare Safety Unit', subsystem: 'UTILITY', status: 'MAINTENANCE', runtimeHours: 2104.0 },
  ];

  private alarms: AlarmHistoryEvent[] = [
    {
      id: 'ALM-SIM-001',
      plantId: 'CBG_001',
      tagCode: 'UTL01_MAINT_WIN',
      severity: 'WARNING',
      message: '[SIMULATED] Utility Chiller Loop preventive inspection window active',
      occurredAt: new Date(Date.now() - 3600_000 * 2).toISOString(),
      clearedAt: null,
      sourceSystem: 'WINCC_UNIFIED',
      isSimulated: true,
    },
    {
      id: 'ALM-SIM-002',
      plantId: 'CBG_001',
      tagCode: 'CMP01_DISCH_P',
      severity: 'INFO',
      message: '[SIMULATED] Compressor A discharge pressure nominal (248.6 bar)',
      occurredAt: new Date(Date.now() - 3600_000 * 5).toISOString(),
      clearedAt: new Date(Date.now() - 3600_000 * 4.5).toISOString(),
      sourceSystem: 'WINCC_UNIFIED',
      isSimulated: true,
    },
  ];

  constructor(historianDb?: DbClient) {
    this.validator = new BaseTelemetryValidator(historianDb);
    void this.validator.validateAndPersist({
      eventId: crypto.randomUUID(),
      plant_id: this.plantId,
      metric: 'cbg_daily_output_kg',
      value: this.dailyOutputKg,
      unit: 'kg',
      timestamp: this.lastGoodSampleAt,
      ingestedAt: this.lastGoodSampleAt,
      quality: 'GOOD',
      source: 'WINCC_UNIFIED',
      isSimulated: true,
    });
  }

  public startTicker(intervalMs = 10000): NodeJS.Timeout {
    return setInterval(() => {
      if (this.staleMode) {
        this.notify();
        return;
      }
      const deltaKg = Math.floor(Math.random() * 14) + 4;
      this.dailyOutputKg = Math.min(9920, this.dailyOutputKg + deltaKg);
      this.ch4PurityPct = Number((93.8 + Math.random() * 0.7).toFixed(2));
      this.storagePressureBar = Number((247.5 + Math.random() * 2.2).toFixed(1));
      this.gasFlowNm3Hr = Math.round(805 + Math.random() * 25);
      this.digesterTempC = Number((37.5 + Math.random() * 0.5).toFixed(1));
      this.electricityKwhToday += Math.floor(deltaKg * 0.44);
      this.waterLitresToday += Math.floor(deltaKg * 1.75);

      const now = new Date().toISOString();
      this.lastGoodSampleAt = now;
      void this.ingestSample({
        eventId: crypto.randomUUID(),
        plant_id: this.plantId,
        metric: 'cbg_daily_output_kg',
        value: this.dailyOutputKg,
        unit: 'kg',
        timestamp: now,
        ingestedAt: now,
        quality: 'GOOD',
        source: 'WINCC_UNIFIED',
        isSimulated: true,
      });
      this.notify();
    }, intervalMs);
  }

  public async ingestSample(sample: TelemetrySampleInput): Promise<{ accepted: boolean; reason?: string }> {
    const res = await this.validator.validateAndPersist(sample);
    if (res.accepted && sample.value !== null && (sample.metric === 'cbg_daily_output_kg' || sample.metric === 'daily_cbg_production')) {
      this.dailyOutputKg = sample.value;
    }
    return res;
  }

  public setStaleMode(enabled: boolean): void {
    this.staleMode = enabled;
    if (enabled) {
      const now = new Date().toISOString();
      // Never zero-fill missing readings: store explicit null with STALE flag
      void this.validator.validateAndPersist({
        eventId: crypto.randomUUID(),
        plant_id: this.plantId,
        metric: 'cbg_daily_output_kg',
        value: null,
        unit: 'kg',
        timestamp: now,
        ingestedAt: now,
        quality: 'STALE',
        source: 'WINCC_UNIFIED',
        isSimulated: true,
      });
    } else {
      this.lastGoodSampleAt = new Date().toISOString();
    }
    this.notify();
  }

  public async simulateReplayAttack(): Promise<{ accepted: boolean; reason?: string }> {
    const latest = this.validator.recentSamples[0];
    if (!latest) return { accepted: false, reason: 'NO_SAMPLE' };
    return this.validator.validateAndPersist({ ...latest });
  }

  public getSnapshot(): PlantSnapshot {
    const onlineCount = this.equipment.filter((e) => e.status === 'ONLINE').length;
    const ageSec = (Date.now() - new Date(this.lastGoodSampleAt).getTime()) / 1000;
    const isStale = this.staleMode || ageSec > 60;

    return {
      plantId: this.plantId,
      nominalDailyKg: this.nominalDailyKg,
      dailyOutputKg: this.dailyOutputKg,
      utilizationPct: Number(((this.dailyOutputKg / this.nominalDailyKg) * 100).toFixed(1)),
      ch4PurityPct: this.ch4PurityPct,
      storagePressureBar: this.storagePressureBar,
      gasFlowNm3Hr: this.gasFlowNm3Hr,
      digesterTempC: this.digesterTempC,
      electricityKwhToday: this.electricityKwhToday,
      waterLitresToday: this.waterLitresToday,
      feedstockFedKgToday: this.feedstockFedKgToday,
      quality: isStale ? 'STALE' : 'GOOD',
      dataState: isStale ? 'STALE' : 'SIMULATED',
      sourceSystem: 'WINCC_UNIFIED',
      staleReason: isStale
        ? 'WinCC Unified DMZ relay heartbeat delayed (>60s). Automatic commercial allocation releases frozen.'
        : null,
      lastGoodSampleAt: this.lastGoodSampleAt,
      freezeAutoAllocation: isStale,
      isSimulated: true,
      equipmentOnline: onlineCount,
      equipmentTotal: this.equipment.length,
      equipment: this.equipment,
      alarms: this.alarms,
      recentSamples: this.validator.recentSamples.slice(0, 12),
      quarantinedReplays: this.validator.quarantinedReplays,
    };
  }

  public subscribe(listener: (snapshot: PlantSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) listener(snap);
  }
}

export function createIndustrialMonitor(opts: {
  mode: 'SIMULATED' | IndustrialSourceSystem;
  gatewayUrl?: string;
  historianDb?: DbClient;
}): IndustrialMonitor {
  if (opts.mode === 'SIMULATED') {
    return new WinCCUnifiedSimulator(opts.historianDb);
  }
  return new ReadOnlyGatewayMonitor(opts.mode, opts.gatewayUrl || '', opts.historianDb);
}
