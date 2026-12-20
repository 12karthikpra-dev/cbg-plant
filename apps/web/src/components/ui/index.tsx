import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react';

// ============================================================================
// Button
// ============================================================================
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary:
      'bg-primary text-white hover:bg-primary-hover focus-visible:ring-primary/40 border border-primary',
    secondary:
      'bg-secondary text-white hover:bg-[#0E222E] focus-visible:ring-secondary/40 border border-secondary',
    outline:
      'bg-white dark:bg-dark-surface text-on-surface dark:text-slate-100 border border-outline-variant dark:border-dark-border hover:bg-surface-container-low dark:hover:bg-dark-border/50',
    ghost:
      'bg-transparent text-on-surface dark:text-slate-200 hover:bg-light-sage/60 dark:hover:bg-dark-border/50 border border-transparent',
    danger: 'bg-error text-white hover:bg-red-800 border border-error',
  };
  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'h-8 px-3 text-[12px]',
    md: 'h-10 px-4 text-[13px]',
    lg: 'h-11 px-5 text-[14px]',
  };
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded font-medium transition-all duration-200 focus:outline-none focus-visible:ring-2 disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

// ============================================================================
// StatusBadge
// ============================================================================
export function StatusBadge({ status }: { status: string }) {
  const norm = String(status || 'UNKNOWN').toUpperCase();
  const styles: Record<string, string> = {
    LIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    GOOD: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    APPROVED: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    CONFIRMED: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    PAID: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    DELIVERED: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    COMPLETED: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    VERIFIED_SENSOR: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    SIMULATED: 'bg-sky-50 text-sky-900 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
    MANUAL: 'bg-indigo-50 text-indigo-900 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
    RESERVED: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    PAYMENT_PENDING: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    PENDING: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    PENDING_REVIEW: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    REFUND_PENDING: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    STALE: 'bg-orange-50 text-orange-900 border-orange-300 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
    ESTIMATED: 'bg-orange-50 text-orange-900 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
    MISSING: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    DISCONNECTED: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    FAILED: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    CANCELLED: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    RESERVATION_EXPIRED: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    REJECTED: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
  };
  const cls =
    styles[norm] ||
    'bg-surface-container-low text-on-surface-variant border-outline-variant dark:bg-dark-surface dark:text-slate-300 dark:border-dark-border';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${cls}`}>
      {norm.replace(/_/g, ' ')}
    </span>
  );
}

// ============================================================================
// MetricCard
// ============================================================================
export function MetricCard({
  label,
  value,
  subtext,
  badge,
  onClick,
  icon,
}: {
  label: string;
  value: string | number;
  subtext?: string;
  badge?: string;
  onClick?: () => void;
  icon?: React.ReactNode;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-4 transition-all duration-200 ${
        onClick ? 'hover:border-primary dark:hover:border-hero-mint cursor-pointer' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-[12px] font-medium text-on-surface-variant dark:text-slate-400">{label}</span>
        {icon || (badge ? <StatusBadge status={badge} /> : null)}
      </div>
      <div className="font-mono text-[22px] font-semibold text-on-surface dark:text-slate-100 tabular-nums leading-tight">
        {value}
      </div>
      {subtext && <div className="mt-1 text-[11px] text-on-surface-variant dark:text-slate-400">{subtext}</div>}
    </Tag>
  );
}

// ============================================================================
// LoadingSkeleton, EmptyState, ErrorBanner, NoticeBanner
// ============================================================================
export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Loading data">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 rounded bg-surface-container-low dark:bg-dark-border/60" />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-md border border-dashed border-outline-variant dark:border-dark-border bg-white/70 dark:bg-dark-surface/60 p-8 text-center">
      <Info className="w-6 h-6 text-on-surface-variant dark:text-slate-400 mx-auto mb-2" />
      <h4 className="text-[14px] font-semibold text-on-surface dark:text-slate-100">{title}</h4>
      <p className="text-[13px] text-on-surface-variant dark:text-slate-400 mt-1 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function AlertBanner({
  tone = 'info',
  title,
  message,
  onDismiss,
}: {
  tone?: 'success' | 'warning' | 'error' | 'info';
  title?: string;
  message: string;
  onDismiss?: () => void;
}) {
  const styles = {
    success: 'bg-success-container text-on-success-container border-secondary-green/30',
    warning: 'bg-warning-container text-on-warning-container border-warning/30',
    error: 'bg-error-container text-on-error-container border-error/30',
    info: 'bg-info-container text-on-info-container border-info/30',
  }[tone];
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertCircle;
  return (
    <div role="status" className={`rounded-md border px-4 py-3 flex items-start justify-between gap-3 text-[13px] ${styles}`}>
      <div className="flex items-start gap-2.5">
        <Icon className="w-4 h-4 mt-0.5 shrink-0" />
        <div>
          {title && <div className="font-semibold">{title}</div>}
          <div>{message}</div>
        </div>
      </div>
      {onDismiss && (
        <button onClick={onDismiss} aria-label="Dismiss notification" className="opacity-70 hover:opacity-100">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

// ============================================================================
// ConfirmDialog
// ============================================================================
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-6 shadow-xl">
        <h3 className="text-[16px] font-semibold text-on-surface dark:text-slate-100">{title}</h3>
        <p className="mt-2 text-[13px] text-on-surface-variant dark:text-slate-300">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// DataTable (searchable, paginated, accessible)
// ============================================================================
export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  searchPlaceholder = 'Search records...',
  searchText,
  pageSize = 8,
  emptyTitle = 'No matching records',
  emptyDescription = 'No operational records match the current filter criteria.',
}: {
  rows: T[];
  columns: TableColumn<T>[];
  rowKey: (row: T) => string;
  searchPlaceholder?: string;
  searchText?: (row: T) => string;
  pageSize?: number;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    if (!query.trim() || !searchText) return rows;
    const q = query.trim().toLowerCase();
    return rows.filter((r) => searchText(r).toLowerCase().includes(q));
  }, [rows, query, searchText]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="space-y-3">
      {searchText && (
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            className="w-full h-9 pl-9 pr-3 rounded border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-bg text-[13px] text-on-surface dark:text-slate-100 focus:outline-none focus:border-primary"
          />
        </div>
      )}

      {pageRows.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <div className="overflow-x-auto rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-outline-variant dark:border-dark-border bg-surface-container-low dark:bg-dark-bg/70 text-[11px] uppercase tracking-wider text-on-surface-variant dark:text-slate-400">
                {columns.map((c) => (
                  <th key={c.key} className={`py-2.5 px-3 font-semibold ${c.align === 'right' ? 'text-right' : ''}`}>
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/70 dark:divide-dark-border">
              {pageRows.map((row) => (
                <tr key={rowKey(row)} className="hover:bg-surface-container-low/60 dark:hover:bg-dark-border/30 transition-colors">
                  {columns.map((c) => (
                    <td key={c.key} className={`py-2.5 px-3 text-on-surface dark:text-slate-200 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-[12px] text-on-surface-variant dark:text-slate-400">
          <span>
            Page {safePage} of {totalPages} ({filtered.length} records)
          </span>
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" disabled={safePage <= 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Button size="sm" variant="outline" disabled={safePage >= totalPages} onClick={() => setPage((p) => p + 1)}>
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// DateRangeToolbar & DarkModeToggle
// ============================================================================
export function DateRangeToolbar({
  preset,
  from,
  to,
  onChange,
}: {
  preset: string;
  from: string;
  to: string;
  onChange: (next: { preset: string; from?: string; to?: string }) => void;
}) {
  const presets = [
    ['today', 'Today'],
    ['yesterday', 'Yesterday'],
    ['7d', 'Last 7d'],
    ['30d', 'Last 30d'],
    ['current_month', 'This Month'],
    ['previous_month', 'Prev Month'],
    ['fy', 'Current FY'],
    ['custom', 'Custom'],
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Calendar className="w-4 h-4 text-on-surface-variant dark:text-slate-400" />
      {presets.map(([val, label]) => (
        <button
          key={val}
          type="button"
          onClick={() => onChange({ preset: val, from, to })}
          className={`px-2.5 py-1 rounded text-[12px] font-medium border transition-colors ${
            preset === val
              ? 'bg-primary text-white border-primary'
              : 'bg-white dark:bg-dark-surface text-on-surface-variant dark:text-slate-300 border-outline-variant dark:border-dark-border hover:border-primary'
          }`}
        >
          {label}
        </button>
      ))}
      {preset === 'custom' && (
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={from}
            onChange={(e) => onChange({ preset: 'custom', from: e.target.value, to })}
            className="h-8 px-2 rounded border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface text-[12px]"
          />
          <span className="text-[12px] text-on-surface-variant">to</span>
          <input
            type="date"
            value={to}
            onChange={(e) => onChange({ preset: 'custom', from, to: e.target.value })}
            className="h-8 px-2 rounded border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface text-[12px]"
          />
        </div>
      )}
    </div>
  );
}

export function DarkModeToggle({ dark, onToggle }: { dark: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface text-[12px] font-medium text-on-surface dark:text-slate-200 hover:border-primary transition-colors"
    >
      {dark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-secondary" />}
      <span>{dark ? 'Light Mode' : 'Dark Mode'}</span>
    </button>
  );
}
