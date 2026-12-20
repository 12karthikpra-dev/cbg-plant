import type { DbClient } from '@cbg/database';
import { addDaysIndia, getDaysInMonth, getIndiaDateString, isLeapYear } from '@cbg/configuration';

export type ProductionSourceStatus = 'VERIFIED_SENSOR' | 'MANUAL' | 'ESTIMATED' | 'ZERO' | 'MISSING';

export interface DailyProductionPoint {
  date: string;
  actualKg: number | null;
  plannedCapacityKg: number;
  utilizationPct: number | null;
  avgUptimePct: number | null;
  sourceStatus: ProductionSourceStatus;
  approvalStatus: string | null;
}

export interface MonthlyProductionPoint {
  month: string; // YYYY-MM
  label: string;
  calendarDays: number;
  isLeapYear: boolean;
  reportedDays: number;
  missingDays: number;
  plannedCapacityKg: number;
  actualKg: number;
  utilizationPct: number | null;
}

export interface ProductionAnalyticsSummary {
  timezone: 'Asia/Kolkata';
  todayDate: string;
  nominalCapacityKgPerDay: number;
  today: {
    actualKg: number | null;
    plannedKg: number;
    utilizationPct: number | null;
    sourceStatus: ProductionSourceStatus;
  };
  monthToDate: {
    month: string;
    calendarDays: number;
    elapsedDays: number;
    reportedDays: number;
    missingDays: number;
    actualKg: number;
    mtdPlannedKg: number;
    fullMonthTargetKg: number;
    mtdUtilizationPct: number | null;
  };
  yearToDate: {
    year: number;
    isLeapYear: boolean;
    totalYearDays: number;
    reportedDays: number;
    actualKg: number;
    yearlyTargetKg: number;
    ytdUtilizationPct: number | null;
  };
  dailySeries: DailyProductionPoint[];
  monthlySeries: MonthlyProductionPoint[];
}

export interface DateRangeFilter {
  preset?: 'today' | 'yesterday' | '7d' | '30d' | 'current_month' | 'previous_month' | 'fy' | 'custom';
  from?: string;
  to?: string;
}

export function resolveIndiaDateRange(filter: DateRangeFilter, referenceDate = getIndiaDateString()): { from: string; to: string } {
  const [yr, mo] = referenceDate.split('-').map(Number);
  switch (filter.preset) {
    case 'today':
      return { from: referenceDate, to: referenceDate };
    case 'yesterday': {
      const y = addDaysIndia(referenceDate, -1);
      return { from: y, to: y };
    }
    case '7d':
      return { from: addDaysIndia(referenceDate, -6), to: referenceDate };
    case 'current_month': {
      const mStr = String(mo).padStart(2, '0');
      return { from: `${yr}-${mStr}-01`, to: referenceDate };
    }
    case 'previous_month': {
      const prevMo = mo === 1 ? 12 : mo - 1;
      const prevYr = mo === 1 ? yr - 1 : yr;
      const days = getDaysInMonth(prevYr, prevMo);
      const mStr = String(prevMo).padStart(2, '0');
      return { from: `${prevYr}-${mStr}-01`, to: `${prevYr}-${mStr}-${String(days).padStart(2, '0')}` };
    }
    case 'fy': {
      const fyStartYear = mo >= 4 ? yr : yr - 1;
      return { from: `${fyStartYear}-04-01`, to: referenceDate };
    }
    case 'custom':
      if (filter.from && filter.to && /^\d{4}-\d{2}-\d{2}$/.test(filter.from) && /^\d{4}-\d{2}-\d{2}$/.test(filter.to)) {
        return filter.from <= filter.to ? { from: filter.from, to: filter.to } : { from: filter.to, to: filter.from };
      }
      return { from: addDaysIndia(referenceDate, -29), to: referenceDate };
    case '30d':
    default:
      return { from: addDaysIndia(referenceDate, -29), to: referenceDate };
  }
}

export async function computeProductionAnalytics(
  db: DbClient,
  plantId = 'CBG_001',
  range?: DateRangeFilter,
  referenceDate = getIndiaDateString()
): Promise<ProductionAnalyticsSummary> {
  const plantRes = await db.query<{ nominal_capacity_kg_day: number }>(
    'SELECT nominal_capacity_kg_day FROM plants WHERE id = $1',
    [plantId]
  );
  const nominalDaily = Number(plantRes.rows[0]?.nominal_capacity_kg_day || 10000);

  const [batchesRes, shutdownsRes] = await Promise.all([
    db.query<{
      production_date: string;
      source_type: ProductionSourceStatus;
      cbg_output_kg: number;
      uptime_pct: string;
      planned_capacity_kg: number;
      approval_status: string;
    }>(
      `SELECT TO_CHAR(production_date, 'YYYY-MM-DD') AS production_date, source_type, cbg_output_kg, uptime_pct, planned_capacity_kg, approval_status
       FROM production_batches
       WHERE plant_id = $1 AND approval_status != 'REJECTED'
       ORDER BY production_date ASC`,
      [plantId]
    ),
    db.query<{ shutdown_date: string; planned_capacity_kg: number }>(
      `SELECT TO_CHAR(shutdown_date, 'YYYY-MM-DD') AS shutdown_date, planned_capacity_kg
       FROM planned_shutdowns WHERE plant_id = $1`,
      [plantId]
    ),
  ]);

  const shutdownMap = new Map(shutdownsRes.rows.map((s) => [s.shutdown_date, Number(s.planned_capacity_kg)]));

  // Aggregate shifts per calendar date cleanly (never fabricating missing days)
  const dayAgg = new Map<
    string,
    { actualKg: number; plannedKg: number; uptimes: number[]; sourceStatus: ProductionSourceStatus; approvalStatus: string }
  >();
  for (const b of batchesRes.rows) {
    const existing = dayAgg.get(b.production_date);
    const uptimeNum = Number(b.uptime_pct || 0);
    if (!existing) {
      dayAgg.set(b.production_date, {
        actualKg: Number(b.cbg_output_kg),
        plannedKg: shutdownMap.has(b.production_date) ? shutdownMap.get(b.production_date)! : Number(b.planned_capacity_kg || nominalDaily),
        uptimes: [uptimeNum],
        sourceStatus: b.source_type,
        approvalStatus: b.approval_status,
      });
    } else {
      existing.actualKg += Number(b.cbg_output_kg);
      existing.uptimes.push(uptimeNum);
      if (b.source_type === 'VERIFIED_SENSOR') existing.sourceStatus = 'VERIFIED_SENSOR';
    }
  }

  const resolvedRange = resolveIndiaDateRange(range || { preset: '30d' }, referenceDate);
  const dailySeries: DailyProductionPoint[] = [];
  let cursor = resolvedRange.from;
  let guard = 0;
  while (cursor <= resolvedRange.to && guard < 370) {
    const agg = dayAgg.get(cursor);
    const plannedCap = shutdownMap.has(cursor) ? shutdownMap.get(cursor)! : (agg?.plannedKg ?? nominalDaily);
    if (!agg) {
      dailySeries.push({
        date: cursor,
        actualKg: null,
        plannedCapacityKg: plannedCap,
        utilizationPct: null,
        avgUptimePct: null,
        sourceStatus: 'MISSING',
        approvalStatus: null,
      });
    } else {
      const avgUptime = agg.uptimes.reduce((a, b) => a + b, 0) / agg.uptimes.length;
      dailySeries.push({
        date: cursor,
        actualKg: agg.actualKg,
        plannedCapacityKg: plannedCap,
        utilizationPct: plannedCap > 0 ? Number(((agg.actualKg / plannedCap) * 100).toFixed(1)) : 0,
        avgUptimePct: Number(avgUptime.toFixed(1)),
        sourceStatus: agg.actualKg === 0 && agg.sourceStatus !== 'ZERO' ? 'ZERO' : agg.sourceStatus,
        approvalStatus: agg.approvalStatus,
      });
    }
    cursor = addDaysIndia(cursor, 1);
    guard += 1;
  }

  const todayRow = dayAgg.get(referenceDate);
  const todayPlanned = shutdownMap.has(referenceDate) ? shutdownMap.get(referenceDate)! : nominalDaily;

  const [refYear, refMonth, refDay] = referenceDate.split('-').map(Number);
  const leap = isLeapYear(refYear);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const monthlySeries: MonthlyProductionPoint[] = [];
  let ytdActual = 0;
  let ytdReported = 0;
  let yearlyTargetKg = 0;

  for (let m = 1; m <= 12; m++) {
    const calDays = getDaysInMonth(refYear, m);
    const mStr = String(m).padStart(2, '0');
    const ym = `${refYear}-${mStr}`;
    let monthPlanned = 0;
    let monthActual = 0;
    let monthReported = 0;

    for (let d = 1; d <= calDays; d++) {
      const iso = `${ym}-${String(d).padStart(2, '0')}`;
      const dayPlanned = shutdownMap.has(iso) ? shutdownMap.get(iso)! : nominalDaily;
      monthPlanned += dayPlanned;
      yearlyTargetKg += dayPlanned;
      const rec = dayAgg.get(iso);
      if (rec) {
        monthActual += rec.actualKg;
        monthReported += 1;
        ytdActual += rec.actualKg;
        ytdReported += 1;
      }
    }

    monthlySeries.push({
      month: ym,
      label: `${monthNames[m - 1]} ${refYear}`,
      calendarDays: calDays,
      isLeapYear: leap,
      reportedDays: monthReported,
      missingDays: calDays - monthReported,
      plannedCapacityKg: monthPlanned,
      actualKg: monthActual,
      utilizationPct: monthReported > 0 && monthPlanned > 0 ? Number(((monthActual / monthPlanned) * 100).toFixed(1)) : null,
    });
  }

  const curMonthStats = monthlySeries[refMonth - 1];
  let mtdPlannedKg = 0;
  for (let d = 1; d <= refDay; d++) {
    const iso = `${refYear}-${String(refMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    mtdPlannedKg += shutdownMap.has(iso) ? shutdownMap.get(iso)! : nominalDaily;
  }

  return {
    timezone: 'Asia/Kolkata',
    todayDate: referenceDate,
    nominalCapacityKgPerDay: nominalDaily,
    today: {
      actualKg: todayRow ? todayRow.actualKg : null,
      plannedKg: todayPlanned,
      utilizationPct: todayRow && todayPlanned > 0 ? Number(((todayRow.actualKg / todayPlanned) * 100).toFixed(1)) : null,
      sourceStatus: todayRow ? todayRow.sourceStatus : 'MISSING',
    },
    monthToDate: {
      month: curMonthStats.month,
      calendarDays: curMonthStats.calendarDays,
      elapsedDays: refDay,
      reportedDays: curMonthStats.reportedDays,
      missingDays: Math.max(0, refDay - curMonthStats.reportedDays),
      actualKg: curMonthStats.actualKg,
      mtdPlannedKg,
      fullMonthTargetKg: curMonthStats.plannedCapacityKg,
      mtdUtilizationPct: curMonthStats.reportedDays > 0 && mtdPlannedKg > 0 ? Number(((curMonthStats.actualKg / mtdPlannedKg) * 100).toFixed(1)) : null,
    },
    yearToDate: {
      year: refYear,
      isLeapYear: leap,
      totalYearDays: leap ? 366 : 365,
      reportedDays: ytdReported,
      actualKg: ytdActual,
      yearlyTargetKg,
      ytdUtilizationPct: ytdReported > 0 && yearlyTargetKg > 0 ? Number(((ytdActual / yearlyTargetKg) * 100).toFixed(1)) : null,
    },
    dailySeries,
    monthlySeries,
  };
}
