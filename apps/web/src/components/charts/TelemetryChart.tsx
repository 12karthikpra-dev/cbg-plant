import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { EmptyState, LoadingSkeleton, StatusBadge } from '../ui';

export interface ChartSeriesSpec {
  dataKey: string;
  name: string;
  color: string;
  type?: 'bar' | 'line';
}

export function EnterpriseChartCard({
  title,
  unit,
  dateRangeLabel,
  dataSourceLabel,
  lastUpdatedAt,
  data,
  xKey,
  series,
  chartType = 'bar',
  loading = false,
  onExportCsv,
}: {
  title: string;
  unit: string;
  dateRangeLabel: string;
  dataSourceLabel: string;
  lastUpdatedAt?: string | null;
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: ChartSeriesSpec[];
  chartType?: 'bar' | 'line';
  loading?: boolean;
  onExportCsv?: () => void;
}) {
  return (
    <div className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
        <div>
          <h3 className="text-[15px] font-semibold text-on-surface dark:text-slate-100">
            {title} <span className="text-[12px] font-mono text-on-surface-variant dark:text-slate-400">({unit})</span>
          </h3>
          <div className="text-[11px] text-on-surface-variant dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
            <span>Range: {dateRangeLabel}</span>
            <span>•</span>
            <span>Source: {dataSourceLabel}</span>
            {lastUpdatedAt && (
              <>
                <span>•</span>
                <span className="font-mono">Updated: {new Date(lastUpdatedAt).toLocaleTimeString('en-IN')}</span>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={dataSourceLabel.includes('SIMULATED') ? 'SIMULATED' : 'LIVE'} />
          {onExportCsv && (
            <button
              type="button"
              onClick={onExportCsv}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant dark:border-dark-border text-[11px] font-medium hover:border-primary"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : data.length === 0 ? (
        <EmptyState title="No chart observations" description="Zero database records found in the selected date window." />
      ) : (
        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === 'bar' ? (
              <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#DFE6E1" opacity={0.5} />
                <XAxis dataKey={xKey} tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(value) => [`${value ?? '—'} ${unit}`, '']}
                  contentStyle={{
                    borderRadius: '6px',
                    border: '1px solid #DFE6E1',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                {series.map((s) => (
                  <Bar key={s.dataKey} dataKey={s.dataKey} name={s.name} fill={s.color} radius={[3, 3, 0, 0]} />
                ))}
              </BarChart>
            ) : (
              <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#DFE6E1" opacity={0.5} />
                <XAxis dataKey={xKey} tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(value) => [`${value ?? '—'} ${unit}`, '']} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                {series.map((s) => (
                  <Line
                    key={s.dataKey}
                    type="monotone"
                    dataKey={s.dataKey}
                    name={s.name}
                    stroke={s.color}
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                    connectNulls={false}
                  />
                ))}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
