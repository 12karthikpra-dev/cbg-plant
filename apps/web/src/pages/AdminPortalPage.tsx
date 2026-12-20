import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Bot,
  Cpu,
  Download,
  Lock,
  LogOut,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';
import {
  INTERNAL_ERP_API_URL,
  addDaysIndiaISO,
  downloadProtectedFile,
  formatDateIN,
  formatINR,
  getInternalSession,
  getTodayIndiaISO,
  internalFetch,
  setInternalSession,
} from '../lib/api';
import {
  AlertBanner,
  Button,
  DarkModeToggle,
  DataTable,
  DateRangeToolbar,
  LoadingSkeleton,
  MetricCard,
  StatusBadge,
} from '../components/ui';
import { EnterpriseChartCard } from '../components/charts/TelemetryChart';

type AdminTab =
  | 'overview'
  | 'production'
  | 'inventory'
  | 'commercial'
  | 'logistics'
  | 'finance'
  | 'industrial'
  | 'ai'
  | 'governance';

export function AdminPortalPage() {
  const [session, setSession] = useState(() => getInternalSession());
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'success' | 'error' | 'info' | 'warning'; message: string } | null>(null);

  // Login form
  const [email, setEmail] = useState('123@gmail.com');
  const [password, setPassword] = useState('123');

  // Filters
  const [dateFilter, setDateFilter] = useState<{ preset: string; from: string; to: string }>({
    preset: '30d',
    from: addDaysIndiaISO(getTodayIndiaISO(), -29),
    to: getTodayIndiaISO(),
  });

  // Data
  const [dash, setDash] = useState<any | null>(null);
  const [workspace, setWorkspace] = useState<any | null>(null);
  const [aiInsights, setAiInsights] = useState<any | null>(null);
  const [employees, setEmployees] = useState<any[]>([]);

  // Action Forms
  const [allocForm, setAllocForm] = useState({
    allocationDate: addDaysIndiaISO(getTodayIndiaISO(), 1),
    channel: 'BOTH',
    releasedPoolKg: 3000,
    isAutoRelease: false,
    reason: 'Owner daily commercial pool release',
  });
  const [prodForm, setProdForm] = useState({
    date: getTodayIndiaISO(),
    cbgOutputKg: 9400,
    uptimePct: 97.2,
  });
  const [expenseForm, setExpenseForm] = useState({
    category: 'FEEDSTOCK',
    amountRupees: 45000,
    expenseDate: getTodayIndiaISO(),
    description: '',
  });
  const [pricingForm, setPricingForm] = useState({
    standardRatePaise: 6000,
    dealerRatePaise: 5800,
    freightFlatPaise: 250000,
    gstRateBps: 500,
  });
  const [newEmp, setNewEmp] = useState({
    fullName: '',
    email: '',
    role: 'PLANT_OPERATOR',
    password: '',
  });
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiReply, setAiReply] = useState<{ answer: string; citations?: string[] } | null>(null);

  function toggleDark() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
  }

  async function loadExecutiveData() {
    if (!session?.token) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        preset: dateFilter.preset,
        from: dateFilter.from,
        to: dateFilter.to,
      }).toString();
      const [dRes, wRes, aiRes, empRes] = await Promise.all([
        internalFetch(`/internal/dashboard?${qs}`),
        internalFetch(`/internal/admin/workspace?${qs}`).catch(() => null),
        internalFetch('/internal/ai/insights').catch(() => null),
        internalFetch('/internal/employees').catch(() => ({ employees: [] })),
      ]);
      setDash(dRes);
      setWorkspace(wRes);
      setAiInsights(aiRes);
      setEmployees(empRes.employees || []);
    } catch (err) {
      setBanner({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadExecutiveData();
  }, [session?.token, dateFilter.preset, dateFilter.from, dateFilter.to]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setBanner(null);
    try {
      const res = await internalFetch('/internal/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setInternalSession(res);
      setSession(res);
    } catch (err) {
      setBanner({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  const dailyChartData = useMemo(() => {
    return (dash?.production?.dailySeries || []).map((d: any) => ({
      date: d.date.slice(5),
      actualKg: d.actualKg,
      targetKg: d.plannedCapacityKg,
    }));
  }, [dash]);

  const monthlyChartData = useMemo(() => {
    return (dash?.production?.monthlySeries || []).map((m: any) => ({
      month: m.label.slice(0, 3),
      actualKg: m.actualKg,
      targetKg: m.plannedCapacityKg,
    }));
  }, [dash]);

  const expenseChartData = useMemo(() => {
    return (dash?.expensesByCategory || []).map((e: any) => ({
      category: e.category,
      rupees: Math.round((e.totalPaise || 0) / 100),
    }));
  }, [dash]);

  if (!session?.token) {
    return (
      <PublicLayout>
        <section className="py-14 bg-surface min-h-[75vh] flex items-center justify-center px-[5%]">
          <div className="max-w-md w-full rounded-lg border border-outline-variant bg-white p-7 space-y-5 shadow-sm">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold text-primary uppercase">
                <Lock className="w-3.5 h-3.5" /> Executive Management Portal
              </div>
              <h1 className="text-[22px] font-bold text-on-surface">Owner &amp; Plant Management Sign-In</h1>
              <p className="text-[13px] text-on-surface-variant">
                Multi-factor authenticated access for 10 TPD executive analytics, authoritative ledger governance, financial statements, and commercial allocations.
              </p>
            </div>
            {banner && <AlertBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />}
            <form onSubmit={handleLogin} className="space-y-3.5">
              <label className="block space-y-1">
                <span className="text-[13px] font-medium">Executive Email</span>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="123@gmail.com" className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]" />
              </label>
              <label className="block space-y-1">
                <span className="text-[13px] font-medium">Password</span>
                <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]" />
              </label>
              <Button type="submit" className="w-full" loading={loading}>Authenticate Executive Session</Button>
            </form>
            <div className="text-[12px] text-center text-on-surface-variant">
              Shift operator or engineer? <Link to="/portal/staff" className="text-primary font-semibold hover:underline">Staff Portal →</Link>
            </div>
          </div>
        </section>
      </PublicLayout>
    );
  }

  const m = dash?.summaryMetrics;
  const tel = dash?.telemetry;
  const inv = dash?.inventory;
  const prod = dash?.production;

  return (
    <div className="min-h-screen bg-surface dark:bg-dark-bg text-on-surface dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface px-[4%] h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link to="/" className="font-bold text-[16px] text-primary dark:text-hero-mint">GreenGrid BioEnergy</Link>
          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-secondary text-white font-semibold">
            10 TPD EXECUTIVE ERP
          </span>
          {tel && <StatusBadge status={tel.dataState} />}
        </div>
        <div className="flex items-center gap-2">
          <DarkModeToggle dark={dark} onToggle={toggleDark} />
          <Button size="sm" variant="outline" onClick={loadExecutiveData} loading={loading}>
            <RefreshCw className="w-3.5 h-3.5" /> Sync
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              internalFetch('/internal/auth/revoke', { method: 'POST' }).catch(() => {});
              setInternalSession(null);
              setSession(null);
            }}
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </Button>
        </div>
      </header>

      <main className="max-w-[1400px] mx-auto px-[4%] py-6 space-y-6">
        {banner && <AlertBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />}

        {/* Date Range Toolbar & Module Tabs */}
        <div className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <DateRangeToolbar
              preset={dateFilter.preset}
              from={dateFilter.from}
              to={dateFilter.to}
              onChange={(n) =>
                setDateFilter({
                  preset: n.preset,
                  from: n.from || dateFilter.from,
                  to: n.to || dateFilter.to,
                })
              }
            />
            <span className="font-mono text-[11px] text-on-surface-variant dark:text-slate-400">
              Business TZ: Asia/Kolkata | Window: {dash?.dateRange?.from || dateFilter.from} → {dash?.dateRange?.to || dateFilter.to}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5 border-t border-outline-variant dark:border-dark-border pt-3">
            {[
              ['overview', 'Executive Overview'],
              ['production', 'Production (10 TPD)'],
              ['inventory', 'Inventory & Allocations'],
              ['commercial', 'Sales, Customers & Vendors'],
              ['logistics', 'Feedstock & Logistics'],
              ['finance', 'Finance & Exports'],
              ['industrial', 'Industrial OT Monitor'],
              ['ai', 'AI Analytics & Assistant'],
              ['governance', 'Access, Audit & Pricing'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id as AdminTab)}
                className={`px-3 py-1.5 rounded text-[12px] font-medium transition-colors ${
                  tab === id
                    ? 'bg-primary text-white'
                    : 'bg-surface dark:bg-dark-bg text-on-surface-variant dark:text-slate-300 border border-outline-variant dark:border-dark-border hover:border-primary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading && !dash ? (
          <LoadingSkeleton rows={7} />
        ) : (
          <>
            {/* ============================================================== */}
            {/* 1. EXECUTIVE OVERVIEW */}
            {/* ============================================================== */}
            {tab === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                  <MetricCard
                    label="Today's Production"
                    value={m?.todaysProductionKg !== null ? `${Number(m?.todaysProductionKg || 0).toLocaleString('en-IN')} kg` : 'Missing'}
                    badge={m?.todaysProductionStatus}
                    subtext={`Nominal: ${(m?.nominalCapacityKgDay || 10000).toLocaleString('en-IN')} kg/day`}
                    onClick={() => setTab('production')}
                  />
                  <MetricCard
                    label="Capacity Utilization"
                    value={m?.plantUtilizationPct !== null ? `${m?.plantUtilizationPct}%` : '—'}
                    subtext={`MTD: ${prod?.monthToDate?.mtdUtilizationPct ?? '—'}%`}
                    onClick={() => setTab('production')}
                  />
                  <MetricCard
                    label="Saleable Inventory"
                    value={`${Number(m?.saleableInventoryKg || 0).toLocaleString('en-IN')} kg`}
                    subtext={`Uncommitted: ${Number(m?.availableUncommittedKg || 0).toLocaleString('en-IN')} kg`}
                    onClick={() => setTab('inventory')}
                  />
                  <MetricCard
                    label="Collected Revenue"
                    value={formatINR(m?.collectedRevenuePaise || 0)}
                    subtext={`Receivables: ${formatINR(m?.outstandingPaymentsPaise || 0)}`}
                    onClick={() => setTab('finance')}
                  />
                  <MetricCard
                    label="Est. Operating Profit"
                    value={formatINR(m?.estimatedOperatingProfitPaise || 0)}
                    subtext={`Expenses: ${formatINR(m?.operatingExpensesPaise || 0)} • Maint Open: ${m?.activeMaintenanceIssues ?? 0}`}
                    onClick={() => setTab('finance')}
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <EnterpriseChartCard
                    title="Daily CBG Production vs 10 TPD Target"
                    unit="kg/day"
                    dateRangeLabel={`${dash?.dateRange?.from} to ${dash?.dateRange?.to}`}
                    dataSourceLabel="INTERNAL_ERP_PRODUCTION_BATCHES"
                    lastUpdatedAt={tel?.lastGoodSampleAt}
                    data={dailyChartData}
                    xKey="date"
                    series={[
                      { dataKey: 'actualKg', name: 'Actual Output (kg)', color: '#124734' },
                      { dataKey: 'targetKg', name: 'Planned Target (kg)', color: '#94A3B8' },
                    ]}
                    onExportCsv={() =>
                      downloadProtectedFile(INTERNAL_ERP_API_URL, '/internal/reports/export?type=production&format=csv', session.token, 'daily-production.csv')
                    }
                  />
                  <EnterpriseChartCard
                    title="Operating Expenses Breakdown"
                    unit="INR"
                    dateRangeLabel={`${dash?.dateRange?.from} to ${dash?.dateRange?.to}`}
                    dataSourceLabel="INTERNAL_ERP_EXPENSES"
                    data={expenseChartData}
                    xKey="category"
                    series={[{ dataKey: 'rupees', name: 'Recorded Expense (INR)', color: '#142D3D' }]}
                    onExportCsv={() =>
                      downloadProtectedFile(INTERNAL_ERP_API_URL, '/internal/reports/export?type=finance&format=csv', session.token, 'expenses.csv')
                    }
                  />
                </div>

                <EnterpriseChartCard
                  title={`Yearly Calendar Production (${prod?.yearToDate?.year} — ${prod?.yearToDate?.isLeapYear ? '366 Leap Days' : '365 Days'})`}
                  unit="kg/month"
                  dateRangeLabel={`Jan–Dec ${prod?.yearToDate?.year}`}
                  dataSourceLabel="INTERNAL_ERP_CALENDAR_MATH"
                  data={monthlyChartData}
                  xKey="month"
                  series={[
                    { dataKey: 'actualKg', name: 'Recorded Monthly Output (kg)', color: '#287A54' },
                    { dataKey: 'targetKg', name: 'Monthly Calendar Target (kg)', color: '#CBD5E1' },
                  ]}
                />
              </div>
            )}

            {/* ============================================================== */}
            {/* 2. PRODUCTION (10 TPD REAL CALENDAR CALCULATIONS) */}
            {/* ============================================================== */}
            {tab === 'production' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <MetricCard label="Today's Output" value={prod?.today?.actualKg !== null ? `${prod?.today?.actualKg} kg` : 'MISSING'} badge={prod?.today?.sourceStatus} subtext={`Target: ${prod?.today?.plannedKg} kg`} />
                  <MetricCard label="Month-to-Date Output" value={`${(prod?.monthToDate?.actualKg || 0).toLocaleString('en-IN')} kg`} subtext={`${prod?.monthToDate?.reportedDays}/${prod?.monthToDate?.elapsedDays} elapsed days reported (${prod?.monthToDate?.missingDays} missing)`} />
                  <MetricCard label="Year-to-Date Output" value={`${(prod?.yearToDate?.actualKg || 0).toLocaleString('en-IN')} kg`} subtext={`Yearly Target: ${(prod?.yearToDate?.yearlyTargetKg || 0).toLocaleString('en-IN')} kg`} />
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const res = await internalFetch('/internal/production', { method: 'POST', body: JSON.stringify(prodForm) });
                    setBanner({ tone: 'success', message: `Production batch ${res.batchRef} saved (${res.approvalStatus}).` });
                    await loadExecutiveData();
                  }}
                  className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                >
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium">Production Date</span>
                    <input type="date" value={prodForm.date} onChange={(e) => setProdForm({ ...prodForm, date: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium">CBG Output (kg)</span>
                    <input type="number" min={0} max={20000} value={prodForm.cbgOutputKg} onChange={(e) => setProdForm({ ...prodForm, cbgOutputKg: Number(e.target.value) })} className="w-full h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium">Plant Uptime (%)</span>
                    <input type="number" min={0} max={100} step={0.1} value={prodForm.uptimePct} onChange={(e) => setProdForm({ ...prodForm, uptimePct: Number(e.target.value) })} className="w-full h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                  </label>
                  <Button type="submit">Record Verified Daily Output</Button>
                </form>

                <DataTable
                  rows={[...(prod?.dailySeries || [])].reverse()}
                  rowKey={(r) => r.date}
                  pageSize={10}
                  columns={[
                    { key: 'dt', header: 'Date (IST)', render: (r) => <span className="font-mono">{r.date}</span> },
                    { key: 'act', header: 'Actual Output', align: 'right', render: (r) => (r.actualKg !== null ? `${r.actualKg.toLocaleString('en-IN')} kg` : '—') },
                    { key: 'tgt', header: 'Planned Cap', align: 'right', render: (r) => `${r.plannedCapacityKg.toLocaleString('en-IN')} kg` },
                    { key: 'utl', header: 'Utilization', align: 'right', render: (r) => (r.utilizationPct !== null ? `${r.utilizationPct}%` : '—') },
                    { key: 'st', header: 'Classification', render: (r) => <StatusBadge status={r.sourceStatus} /> },
                  ]}
                />
              </div>
            )}

            {/* ============================================================== */}
            {/* 3. AUTHORITATIVE INVENTORY & COMMERCIAL RELEASES */}
            {/* ============================================================== */}
            {tab === 'inventory' && (
              <div className="space-y-6">
                {inv?.reconciliationWarning && <AlertBanner tone="warning" title="Ledger Reconciliation Alert" message={inv.reconciliationWarning} />}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <MetricCard label="Physical Closing Stock" value={`${(inv?.physicalClosingStockKg || 0).toLocaleString('en-IN')} kg`} subtext="Opening + Prod + Receipts - Dispatch + Corrections" />
                  <MetricCard label="Operational Reserve + Hold" value={`${((inv?.operationalReserveKg || 0) + (inv?.qualityHoldKg || 0)).toLocaleString('en-IN')} kg`} subtext={`Reserve ${inv?.operationalReserveKg} + Hold ${inv?.qualityHoldKg}`} />
                  <MetricCard label="Saleable Stock" value={`${(inv?.saleableStockKg || 0).toLocaleString('en-IN')} kg`} subtext="Physical Closing - Reserve - Quality Hold" />
                  <MetricCard label="Available Uncommitted" value={`${(inv?.availableUncommittedStockKg || 0).toLocaleString('en-IN')} kg`} subtext={`Committed: ${inv?.undispatchedCommittedKg || 0} kg`} />
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const res = await internalFetch('/internal/allocations', { method: 'POST', body: JSON.stringify(allocForm) });
                      setBanner({ tone: 'success', message: `Allocation v${res.release.version} (${res.release.releasedPoolKg} kg) published via Business Data Exchange.` });
                      await loadExecutiveData();
                    } catch (err) {
                      setBanner({ tone: 'error', message: (err as Error).message });
                    }
                  }}
                  className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
                >
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium">Allocation Date</span>
                    <input type="date" value={allocForm.allocationDate} onChange={(e) => setAllocForm({ ...allocForm, allocationDate: e.target.value })} className="w-full h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[12px]" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium">Channel</span>
                    <select value={allocForm.channel} onChange={(e) => setAllocForm({ ...allocForm, channel: e.target.value })} className="w-full h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[12px]">
                      <option value="BOTH">Both (Direct + Bulk)</option>
                      <option value="DIRECT">Direct Customers</option>
                      <option value="BULK_CONTRACT">Bulk Dealers</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[12px] font-medium">Release Pool (kg)</span>
                    <input type="number" min={0} step={100} value={allocForm.releasedPoolKg} onChange={(e) => setAllocForm({ ...allocForm, releasedPoolKg: Number(e.target.value) })} className="w-full h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                  </label>
                  <label className="flex items-center gap-2 text-[12px] pb-2">
                    <input type="checkbox" checked={allocForm.isAutoRelease} onChange={(e) => setAllocForm({ ...allocForm, isAutoRelease: e.target.checked })} />
                    Enforce Telemetry Guard
                  </label>
                  <Button type="submit">Release Commercial Pool</Button>
                </form>

                <DataTable<any>
                  rows={inv?.movements || []}
                  rowKey={(m) => m.id}
                  pageSize={8}
                  columns={[
                    { key: 'dt', header: 'Date', render: (m) => formatDateIN(m.ledger_date) },
                    { key: 'tp', header: 'Movement Type', render: (m) => <StatusBadge status={m.entry_type} /> },
                    { key: 'kg', header: 'Delta (kg)', align: 'right', render: (m) => <span className="font-mono">{m.delta_kg}</span> },
                    { key: 'rsn', header: 'Reason', render: (m) => m.reason },
                    { key: 'by', header: 'By', render: (m) => m.created_by },
                  ]}
                />
              </div>
            )}

            {/* ============================================================== */}
            {/* 4. COMMERCIAL ORDERS, CUSTOMERS & VENDORS */}
            {/* ============================================================== */}
            {tab === 'commercial' && (
              <div className="space-y-6">
                <div className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3">
                  <h3 className="text-[16px] font-semibold">Commercial Orders Synchronized Across Zone Bridge</h3>
                  <DataTable<any>
                    rows={workspace?.commercial?.orders || []}
                    rowKey={(o) => o.id}
                    searchText={(o) => `${o.order_ref} ${o.organization_name} ${o.status}`}
                    columns={[
                      { key: 'ref', header: 'Order Ref', render: (o) => <span className="font-mono font-semibold">{o.order_ref}</span> },
                      { key: 'org', header: 'Organization', render: (o) => o.organization_name },
                      { key: 'kg', header: 'Qty', align: 'right', render: (o) => `${o.requested_kg} kg` },
                      { key: 'tot', header: 'Total', align: 'right', render: (o) => <span className="font-mono">{formatINR(o.total_paise)}</span> },
                      { key: 'pay', header: 'Payment', render: (o) => <StatusBadge status={o.payment_status} /> },
                      { key: 'st', header: 'Status', render: (o) => <StatusBadge status={o.status} /> },
                      {
                        key: 'act',
                        header: 'Dispatch Stage',
                        render: (o) => (
                          <select
                            value={o.status}
                            onChange={async (e) => {
                              await internalFetch(`/internal/admin/orders/${o.id}/status`, {
                                method: 'PUT',
                                body: JSON.stringify({ status: e.target.value }),
                              });
                              await loadExecutiveData();
                            }}
                            className="h-8 px-2 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[12px]"
                          >
                            {['RESERVED', 'CONFIRMED', 'DISPATCH_SCHEDULED', 'LOADING', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED'].map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        ),
                      },
                    ]}
                  />
                </div>

                <div className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3">
                  <h3 className="text-[16px] font-semibold">Customers &amp; Vendor Partners (Verification Approvals)</h3>
                  <DataTable<any>
                    rows={workspace?.commercial?.organizations || []}
                    rowKey={(org) => org.id}
                    columns={[
                      { key: 'cd', header: 'Code', render: (org) => <span className="font-mono font-semibold">{org.code}</span> },
                      { key: 'nm', header: 'Legal Name', render: (org) => org.legal_name },
                      { key: 'cat', header: 'Category', render: (org) => <StatusBadge status={org.category} /> },
                      { key: 'st', header: 'Verification', render: (org) => <StatusBadge status={org.verification_status} /> },
                      {
                        key: 'act',
                        header: 'Review',
                        render: (org) =>
                          org.verification_status !== 'APPROVED' ? (
                            <Button
                              size="sm"
                              onClick={async () => {
                                await internalFetch(`/internal/admin/accounts/${org.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ verificationStatus: 'APPROVED' }),
                                });
                                await loadExecutiveData();
                              }}
                            >
                              Approve
                            </Button>
                          ) : (
                            <span className="text-[12px] text-success font-medium">Verified</span>
                          ),
                      },
                    ]}
                  />
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* 5. FEEDSTOCK & LOGISTICS */}
            {/* ============================================================== */}
            {tab === 'logistics' && (
              <div className="space-y-6">
                <div className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3">
                  <h3 className="text-[16px] font-semibold">Weighbridge Custody Records</h3>
                  <DataTable<any>
                    rows={workspace?.weighbridgeRecords || []}
                    rowKey={(w) => w.id}
                    columns={[
                      { key: 'ref', header: 'Ticket', render: (w) => <span className="font-mono font-semibold">{w.ticket_ref}</span> },
                      { key: 'dir', header: 'Direction', render: (w) => <StatusBadge status={w.direction} /> },
                      { key: 'veh', header: 'Vehicle', render: (w) => <span className="font-mono">{w.vehicle_reg}</span> },
                      { key: 'net', header: 'Net Weight', align: 'right', render: (w) => `${w.net_kg} kg` },
                      { key: 'dec', header: 'Quality', render: (w) => <StatusBadge status={w.quality_decision} /> },
                    ]}
                  />
                </div>
                <div className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3">
                  <h3 className="text-[16px] font-semibold">Inbound Feedstock Deliveries</h3>
                  <DataTable<any>
                    rows={workspace?.commercial?.supplierDeliveries || []}
                    rowKey={(d) => d.id}
                    columns={[
                      { key: 'ref', header: 'Delivery Ref', render: (d) => <span className="font-mono">{d.delivery_ref}</span> },
                      { key: 'mat', header: 'Material', render: (d) => d.material_category },
                      { key: 'exp', header: 'Expected kg', align: 'right', render: (d) => d.expected_kg },
                      { key: 'st', header: 'Status', render: (d) => <StatusBadge status={d.status} /> },
                    ]}
                  />
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* 6. FINANCE & REPORTS EXPORT */}
            {/* ============================================================== */}
            {tab === 'finance' && (
              <div className="space-y-6">
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    onClick={() => downloadProtectedFile(INTERNAL_ERP_API_URL, '/internal/reports/export?type=finance&format=xlsx', session.token, 'cbg-finance.xlsx')}
                  >
                    <Download className="w-4 h-4" /> Export Finance Excel (.xlsx)
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => downloadProtectedFile(INTERNAL_ERP_API_URL, '/internal/reports/export?type=finance&format=pdf', session.token, 'cbg-finance.pdf')}
                  >
                    <Download className="w-4 h-4" /> Export Finance PDF
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => downloadProtectedFile(INTERNAL_ERP_API_URL, '/internal/reports/export?type=production&format=pdf', session.token, 'cbg-production.pdf')}
                  >
                    <Download className="w-4 h-4" /> Export 10 TPD Production PDF
                  </Button>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await internalFetch('/internal/expenses', {
                      method: 'POST',
                      body: JSON.stringify({
                        category: expenseForm.category,
                        amountPaise: Math.round(Number(expenseForm.amountRupees) * 100),
                        expenseDate: expenseForm.expenseDate,
                        description: expenseForm.description,
                      }),
                    });
                    setExpenseForm({ ...expenseForm, description: '' });
                    setBanner({ tone: 'success', message: 'Operating expense recorded.' });
                    await loadExecutiveData();
                  }}
                  className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
                >
                  <select value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })} className="h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[12px]">
                    {['FEEDSTOCK', 'ELECTRICITY', 'WATER', 'SALARIES', 'TRANSPORT', 'MAINTENANCE', 'CONSUMABLES', 'FINANCING'].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <input type="number" min={1} value={expenseForm.amountRupees} onChange={(e) => setExpenseForm({ ...expenseForm, amountRupees: Number(e.target.value) })} placeholder="Amount (INR)" className="h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                  <input type="date" value={expenseForm.expenseDate} onChange={(e) => setExpenseForm({ ...expenseForm, expenseDate: e.target.value })} className="h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[12px]" />
                  <input required placeholder="Expense description" value={expenseForm.description} onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })} className="h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]" />
                  <Button type="submit">Log Expense</Button>
                </form>

                <DataTable<any>
                  rows={workspace?.expenses || []}
                  rowKey={(e) => e.id}
                  columns={[
                    { key: 'dt', header: 'Date', render: (e) => formatDateIN(e.expense_date) },
                    { key: 'cat', header: 'Category', render: (e) => <StatusBadge status={e.category} /> },
                    { key: 'amt', header: 'Amount', align: 'right', render: (e) => <span className="font-mono">{formatINR(e.amount_paise)}</span> },
                    { key: 'desc', header: 'Description', render: (e) => e.description },
                  ]}
                />
              </div>
            )}

            {/* ============================================================== */}
            {/* 7. INDUSTRIAL OT READ-ONLY MONITOR */}
            {/* ============================================================== */}
            {tab === 'industrial' && (
              <div className="space-y-6">
                <AlertBanner
                  tone={tel?.isSimulated ? 'info' : tel?.dataState === 'LIVE' ? 'success' : 'warning'}
                  title={`Industrial Data Mode: ${tel?.dataState} (${tel?.sourceSystem})`}
                  message={
                    tel?.staleReason ||
                    'Strictly read-only OT historian boundary active. Remote PLC/valve/compressor control commands are permanently disabled.'
                  }
                />
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <MetricCard label="CH4 Purity" value={tel?.ch4PurityPct ? `${tel.ch4PurityPct}%` : '—'} subtext="IS 16087 target >= 90%" />
                  <MetricCard label="Cascade Pressure" value={tel?.storagePressureBar ? `${tel.storagePressureBar} bar` : '—'} subtext="250 bar nominal bank" />
                  <MetricCard label="Raw Gas Flow" value={tel?.gasFlowNm3Hr ? `${tel.gasFlowNm3Hr} Nm3/hr` : '—'} subtext={`Digester Temp: ${tel?.digesterTempC ?? '—'} °C`} />
                  <MetricCard label="Quarantined Replays" value={tel?.quarantinedReplays ?? 0} subtext="Rejected out-of-order / duplicate samples" icon={<Activity className="w-4 h-4 text-primary" />} />
                </div>

                {tel?.isSimulated && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await internalFetch('/internal/simulator/control', { method: 'POST', body: JSON.stringify({ action: 'SET_STALE' }) });
                        await loadExecutiveData();
                      }}
                    >
                      Simulate Stale Heartbeat (Freeze Allocations)
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await internalFetch('/internal/simulator/control', { method: 'POST', body: JSON.stringify({ action: 'SET_GOOD' }) });
                        await loadExecutiveData();
                      }}
                    >
                      Restore Simulator Heartbeat
                    </Button>
                  </div>
                )}

                <DataTable<any>
                  rows={tel?.equipment || workspace?.equipment || []}
                  rowKey={(e) => e.assetCode || e.id}
                  columns={[
                    { key: 'cd', header: 'Asset Code', render: (e) => <span className="font-mono font-semibold">{e.assetCode || e.asset_code}</span> },
                    { key: 'nm', header: 'Equipment Name', render: (e) => e.name },
                    { key: 'sub', header: 'Subsystem', render: (e) => e.subsystem },
                    { key: 'hrs', header: 'Runtime Hrs', align: 'right', render: (e) => <span className="font-mono">{e.runtimeHours ?? e.runtime_hours}</span> },
                    { key: 'st', header: 'Status', render: (e) => <StatusBadge status={e.status} /> },
                  ]}
                />
              </div>
            )}

            {/* ============================================================== */}
            {/* 8. AI ANALYTICS & ASSISTANT */}
            {/* ============================================================== */}
            {tab === 'ai' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-6 rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3">
                  <h3 className="text-[16px] font-semibold flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-primary" /> Predictive ML Status (Python FastAPI)
                  </h3>
                  <div className="rounded bg-surface dark:bg-dark-bg border border-outline-variant dark:border-dark-border p-4 text-[13px] space-y-2">
                    <div>
                      <strong>Status:</strong>{' '}
                      <StatusBadge status={aiInsights?.productionForecast?.status || aiInsights?.status || 'OFFLINE'} />
                    </div>
                    <p className="text-on-surface-variant dark:text-slate-300">
                      {aiInsights?.message ||
                        (aiInsights?.productionForecast?.forecasts
                          ? `Next day forecast: ${aiInsights.productionForecast.forecasts.nextDayKg} kg (Model MAE: ${aiInsights.productionForecast.evaluation.modelMaeKg} kg vs Baseline MAE: ${aiInsights.productionForecast.evaluation.baselineMaeKg} kg)`
                          : 'Predictions withheld cleanly when historical data is below 14 verified days or ML container is offline.')}
                    </p>
                  </div>
                </div>

                <div className="lg:col-span-6 rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3">
                  <h3 className="text-[16px] font-semibold flex items-center gap-2">
                    <Bot className="w-4 h-4 text-primary" /> Read-Only Executive Assistant
                  </h3>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const res = await internalFetch('/internal/ai/assistant', { method: 'POST', body: JSON.stringify({ question: aiPrompt }) });
                      setAiReply(res);
                    }}
                    className="flex gap-2"
                  >
                    <input required placeholder="Query production, cost per kg, inventory, maintenance..." value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} className="flex-1 h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]" />
                    <Button type="submit" size="sm">Run Query</Button>
                  </form>
                  {aiReply && (
                    <div className="rounded bg-surface dark:bg-dark-bg border border-outline-variant dark:border-dark-border p-3 text-[13px]">
                      <p>{aiReply.answer}</p>
                      {aiReply.citations && <div className="font-mono text-[11px] text-on-surface-variant mt-1">Citations: {aiReply.citations.join(', ')}</div>}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* 9. GOVERNANCE, PRICING ENGINE & AUDIT LOGS */}
            {/* ============================================================== */}
            {tab === 'governance' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await internalFetch('/internal/admin/pricing', { method: 'PUT', body: JSON.stringify(pricingForm) });
                      setBanner({ tone: 'success', message: 'Centralized CBG pricing engine updated across storefront, orders, and invoices.' });
                    }}
                    className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3"
                  >
                    <h3 className="text-[15px] font-semibold">Centralized CBG Pricing Rules</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-[11px]">Standard Rate (Paise/kg)</span>
                        <input type="number" value={pricingForm.standardRatePaise} onChange={(e) => setPricingForm({ ...pricingForm, standardRatePaise: Number(e.target.value) })} className="w-full h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px]">Dealer Rate (Paise/kg)</span>
                        <input type="number" value={pricingForm.dealerRatePaise} onChange={(e) => setPricingForm({ ...pricingForm, dealerRatePaise: Number(e.target.value) })} className="w-full h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px]">Freight Flat (Paise)</span>
                        <input type="number" value={pricingForm.freightFlatPaise} onChange={(e) => setPricingForm({ ...pricingForm, freightFlatPaise: Number(e.target.value) })} className="w-full h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px]">GST (bps, 500 = 5%)</span>
                        <input type="number" value={pricingForm.gstRateBps} onChange={(e) => setPricingForm({ ...pricingForm, gstRateBps: Number(e.target.value) })} className="w-full h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                      </label>
                    </div>
                    <Button type="submit">Update Centralized Pricing</Button>
                  </form>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const res = await internalFetch('/internal/employees', { method: 'POST', body: JSON.stringify(newEmp) });
                      setNewEmp({ fullName: '', email: '', role: 'PLANT_OPERATOR', password: '' });
                      setBanner({
                        tone: 'success',
                        message: `Employee ${res.employee.email} enrolled. Initial TOTP Secret: ${res.mfaEnrollment.secretBase32}`,
                      });
                      await loadExecutiveData();
                    }}
                    className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3"
                  >
                    <h3 className="text-[15px] font-semibold flex items-center gap-2">
                      <Users className="w-4 h-4 text-primary" /> Enroll Internal Staff &amp; Individual MFA
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5">
                      <input required placeholder="Full Name" value={newEmp.fullName} onChange={(e) => setNewEmp({ ...newEmp, fullName: e.target.value })} className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]" />
                      <input required type="email" placeholder="Corporate Email" value={newEmp.email} onChange={(e) => setNewEmp({ ...newEmp, email: e.target.value })} className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]" />
                      <select value={newEmp.role} onChange={(e) => setNewEmp({ ...newEmp, role: e.target.value })} className="h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[12px]">
                        {['PLANT_OPERATOR', 'INVENTORY_MANAGER', 'MAINTENANCE_ENGINEER', 'FINANCE_MANAGER', 'PLANT_MANAGER', 'ACCESS_ADMIN', 'OWNER_DIRECTOR'].map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                      <input required type="password" minLength={8} placeholder="Initial Password" value={newEmp.password} onChange={(e) => setNewEmp({ ...newEmp, password: e.target.value })} className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]" />
                    </div>
                    <Button type="submit">Create Employee + Generate MFA</Button>
                  </form>
                </div>

                <div className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3">
                  <h3 className="text-[15px] font-semibold flex items-center gap-2">
                    <Shield className="w-4 h-4 text-primary" /> Internal Audit Trail ({employees.length} enrolled staff)
                  </h3>
                  <DataTable<any>
                    rows={workspace?.auditLogs || []}
                    rowKey={(l) => l.id}
                    pageSize={8}
                    columns={[
                      { key: 'ts', header: 'Timestamp', render: (l) => formatDateIN(l.created_at) },
                      { key: 'rl', header: 'Actor Role', render: (l) => <span className="font-mono text-[12px]">{l.actor_role}</span> },
                      { key: 'act', header: 'Action', render: (l) => l.action },
                      { key: 'tgt', header: 'Resource', render: (l) => <span className="font-mono text-[12px]">{l.target_resource}</span> },
                      { key: 'out', header: 'Outcome', render: (l) => <StatusBadge status={l.outcome} /> },
                    ]}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
