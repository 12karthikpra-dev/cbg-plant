// Read-Only Siemens WinCC Unified Simulator & Industrial DMZ Data Quality Validator
// Enforces Section 8: No remote equipment commands, no zero-filling on missing samples,
// deduplication of replays, out-of-order cumulative protection, and automatic stale detection.

import crypto from 'node:crypto';

export type TelemetryQuality = 'GOOD' | 'STALE' | 'BAD';

export interface WinCCTelemetrySample {
  eventId: string;
  plant_id: string;
  metric: string;
  value: number | null;
  unit: string;
  timestamp: string;
  ingestedAt: string;
  quality: TelemetryQuality;
  source: 'WINCC_UNIFIED';
  isSimulated: true;
}

export interface EquipmentAsset {
  assetCode: string;
  name: string;
  subsystem: 'DIGESTER' | 'PURIFICATION' | 'COMPRESSION' | 'STORAGE' | 'UTILITY';
  status: 'ONLINE' | 'MAINTENANCE' | 'STANDBY';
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
  isSimulated: true;
}

export interface PlantSnapshot {
  plantId: string;
  nominalDailyKg: number;
  dailyOutputKg: number;
  utilizationPct: number;
  ch4PurityPct: number;
  storagePressureBar: number;
  electricityKwhToday: number;
  waterLitresToday: number;
  feedstockFedKgToday: number;
  quality: TelemetryQuality;
  staleReason: string | null;
  lastGoodSampleAt: string;
  freezeAutoAllocation: boolean;
  isSimulated: true;
  equipmentOnline: number;
  equipmentTotal: number;
  equipment: EquipmentAsset[];
  alarms: AlarmHistoryEvent[];
  recentSamples: WinCCTelemetrySample[];
  quarantinedReplays: number;
}

export class WinCCUnifiedSimulator {
  private plantId = 'CBG_001';
  private nominalDailyKg = 5000;
  private dailyOutputKg = 4350;
  private ch4PurityPct = 93.4;
  private storagePressureBar = 248.6;
  private electricityKwhToday = 2140;
  private waterLitresToday = 9200;
  private feedstockFedKgToday = 48200;
  private staleMode = false;
  private lastGoodSampleAt = new Date().toISOString();
  private seenEventIds = new Set<string>();
  private lastCumulativeOutputByPlant = new Map<string, { value: number; ts: number }>();
  private quarantinedReplays = 0;
  private recentSamples: WinCCTelemetrySample[] = [];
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
      id: 'ALM-2026-091',
      plantId: 'CBG_001',
      tagCode: 'UTL01_TEMP_HI',
      severity: 'WARNING',
      message: 'Utility Chiller Loop scheduled preventive service window active',
      occurredAt: new Date(Date.now() - 3600_000 * 2).toISOString(),
      clearedAt: null,
      isSimulated: true,
    },
    {
      id: 'ALM-2026-090',
      plantId: 'CBG_001',
      tagCode: 'CMP01_DISCH_P',
      severity: 'INFO',
      message: 'Compressor A pressure stabilized at 248.6 bar',
      occurredAt: new Date(Date.now() - 3600_000 * 5).toISOString(),
      clearedAt: new Date(Date.now() - 3600_000 * 4.5).toISOString(),
      isSimulated: true,
    },
  ];

  constructor() {
    // Seed initial sample
    this.ingestSample({
      eventId: crypto.randomUUID(),
      plant_id: this.plantId,
      metric: 'daily_cbg_production',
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
      // Realistic small step forward in cumulative daily output (never exceeding 5 TPD nominal in sim)
      const deltaKg = Math.floor(Math.random() * 8) + 2;
      this.dailyOutputKg = Math.min(4950, this.dailyOutputKg + deltaKg);
      this.ch4PurityPct = Number((93.1 + Math.random() * 0.8).toFixed(2));
      this.storagePressureBar = Number((247.5 + Math.random() * 2.2).toFixed(1));
      this.electricityKwhToday += Math.floor(deltaKg * 0.45);
      this.waterLitresToday += Math.floor(deltaKg * 1.8);

      const now = new Date().toISOString();
      this.lastGoodSampleAt = now;

      this.ingestSample({
        eventId: crypto.randomUUID(),
        plant_id: this.plantId,
        metric: 'daily_cbg_production',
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

  /**
   * Validates and ingests a sample from the Industrial DMZ collector.
   * Rejects replays (same eventId) and out-of-order cumulative drops without zeroing or double counting.
   */
  public ingestSample(sample: WinCCTelemetrySample): { accepted: boolean; reason?: string } {
    if (sample.source !== 'WINCC_UNIFIED') {
      this.quarantinedReplays += 1;
      return { accepted: false, reason: 'UNAPPROVED_SCADA_SOURCE' };
    }
    if (this.seenEventIds.has(sample.eventId)) {
      this.quarantinedReplays += 1;
      return { accepted: false, reason: 'DUPLICATE_EVENT_ID_REPLAY' };
    }

    if (sample.metric === 'daily_cbg_production' && sample.value !== null) {
      const prev = this.lastCumulativeOutputByPlant.get(sample.plant_id);
      const sampleTs = new Date(sample.timestamp).getTime();
      if (prev && sampleTs < prev.ts) {
        this.quarantinedReplays += 1;
        return { accepted: false, reason: 'OUT_OF_ORDER_CUMULATIVE_SAMPLE' };
      }
      if (prev && sample.value < prev.value) {
        // Guard against counter reset corrupting totals; quarantine for review
        this.quarantinedReplays += 1;
        return { accepted: false, reason: 'CUMULATIVE_RESET_QUARANTINED' };
      }
      this.lastCumulativeOutputByPlant.set(sample.plant_id, { value: sample.value, ts: sampleTs });
      this.dailyOutputKg = sample.value;
    }

    this.seenEventIds.add(sample.eventId);
    this.recentSamples.unshift(sample);
    if (this.recentSamples.length > 30) this.recentSamples.pop();
    return { accepted: true };
  }

  public setStaleMode(enabled: boolean): void {
    this.staleMode = enabled;
    if (enabled) {
      const now = new Date().toISOString();
      const staleEventId = crypto.randomUUID();
      this.seenEventIds.add(staleEventId);
      // Never replace missing readings with 0 — mark STALE with null value
      this.recentSamples.unshift({
        eventId: staleEventId,
        plant_id: this.plantId,
        metric: 'daily_cbg_production',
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

  public simulateReplayAttack(): { accepted: boolean; reason?: string } {
    const latest = this.recentSamples[0];
    if (!latest) return { accepted: false, reason: 'NO_SAMPLE' };
    return this.ingestSample({ ...latest });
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
      electricityKwhToday: this.electricityKwhToday,
      waterLitresToday: this.waterLitresToday,
      feedstockFedKgToday: this.feedstockFedKgToday,
      quality: isStale ? 'STALE' : 'GOOD',
      staleReason: isStale ? 'WinCC Unified DMZ relay heartbeat delayed (>60s). Automatic allocation releases frozen.' : null,
      lastGoodSampleAt: this.lastGoodSampleAt,
      freezeAutoAllocation: isStale,
      isSimulated: true,
      equipmentOnline: 24 + (onlineCount >= 6 ? 0 : -1), // Illustrative 24/25 facility readiness from handbook
      equipmentTotal: 25,
      equipment: this.equipment,
      alarms: this.alarms,
      recentSamples: this.recentSamples.slice(0, 12),
      quarantinedReplays: this.quarantinedReplays,
    };
  }

  public subscribe(listener: (snapshot: PlantSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
