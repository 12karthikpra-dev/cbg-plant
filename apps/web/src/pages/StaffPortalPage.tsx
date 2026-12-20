import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Bot,
  CheckSquare,
  Download,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';
import {
  INTERNAL_ERP_API_URL,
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
  LoadingSkeleton,
  MetricCard,
  StatusBadge,
} from '../components/ui';

export function StaffPortalPage() {
  const [session, setSession] = useState(() => getInternalSession());
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [email, setEmail] = useState('123@gmail.com');
  const [password, setPassword] = useState('123');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'success' | 'error' | 'info' | 'warning'; message: string } | null>(null);
  const [workspace, setWorkspace] = useState<any | null>(null);

  // Forms
  const [prodForm, setProdForm] = useState({
    date: getTodayIndiaISO(),
    shift: 'FULL_DAY',
    cbgOutputKg: 9150,
    uptimePct: 96.0,
    notes: '',
  });
  const [handoverForm, setHandoverForm] = useState({
    shiftDate: getTodayIndiaISO(),
    shiftName: 'SHIFT_A',
    observations: '',
    incidentReported: false,
  });
  const [ledgerForm, setLedgerForm] = useState({
    ledgerDate: getTodayIndiaISO(),
    entryType: 'RECEIPT',
    deltaKg: 500,
    reason: '',
  });
  const [wbForm, setWbForm] = useState({
    direction: 'INBOUND_FEEDSTOCK',
    vehicleReg: '',
    grossKg: 18500,
    tareKg: 6200,
    moisturePct: 18.5,
  });
  const [maintForm, setMaintForm] = useState({
    equipmentId: '',
    workType: 'PREVENTIVE',
    priority: 'MEDIUM',
    description: '',
  });
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiAnswer, setAiAnswer] = useState<{ answer: string; citations?: string[] } | null>(null);

  function toggleDark() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
  }

  async function loadWorkspace() {
    if (!session?.token) return;
    setLoading(true);
    try {
      const data = await internalFetch('/internal/staff/workspace');
      setWorkspace(data);
      if (!maintForm.equipmentId && data.equipment?.[0]?.id) {
        setMaintForm((f) => ({ ...f, equipmentId: data.equipment[0].id }));
      }
    } catch (err) {
      setBanner({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadWorkspace();
  }, [session?.token]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setBanner(null);
    try {
      const data = await internalFetch('/internal/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setInternalSession(data);
      setSession(data);
    } catch (err) {
      setBanner({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  if (!session?.token) {
    return (
      <PublicLayout>
        <section className="py-14 bg-surface min-h-[75vh] flex items-center justify-center px-[5%]">
          <div className="max-w-md w-full rounded-lg border border-outline-variant bg-white p-7 space-y-5 shadow-sm">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold text-primary uppercase">
                <Lock className="w-3.5 h-3.5" /> Internal Operations Gateway
              </div>
              <h1 className="text-[22px] font-bold text-on-surface">Staff Portal Sign-In</h1>
              <p className="text-[13px] text-on-surface-variant">
                Role-scoped access for Plant Operators, Inventory Managers, Maintenance Engineers, Finance Managers, and Plant Managers.
              </p>
            </div>
            {banner && <AlertBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />}
            <form onSubmit={handleLogin} className="space-y-3.5">
              <label className="block space-y-1">
                <span className="text-[13px] font-medium">Employee Email</span>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="123@gmail.com" className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]" />
              </label>
              <label className="block space-y-1">
                <span className="text-[13px] font-medium">Password</span>
                <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]" />
              </label>
              <Button type="submit" className="w-full" loading={loading}>Sign In to Plant ERP</Button>
            </form>
            <div className="text-[12px] text-center text-on-surface-variant">
              Owner / Director? <Link to="/portal/admin" className="text-primary font-semibold hover:underline">Executive Portal →</Link>
            </div>
          </div>
        </section>
      </PublicLayout>
    );
  }

  const role = workspace?.employeeRole || session.employee?.role;
  const tel = workspace?.telemetry;

  return (
    <div className="min-h-screen bg-surface dark:bg-dark-bg text-on-surface dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface px-[5%] h-16 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link to="/" className="font-bold text-[16px] text-primary dark:text-hero-mint">GreenGrid BioEnergy</Link>
          <span className="text-outline-variant">|</span>
          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-light-sage dark:bg-dark-bg text-primary dark:text-hero-mint font-semibold">
            STAFF ERP • {role}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <DarkModeToggle dark={dark} onToggle={toggleDark} />
          <Button size="sm" variant="outline" onClick={loadWorkspace} loading={loading}>
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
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

      <main className="max-w-[1320px] mx-auto px-[5%] py-8 space-y-6">
        {banner && <AlertBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />}

        {loading && !workspace ? (
          <LoadingSkeleton rows={6} />
        ) : workspace ? (
          <>
            {/* Top Telemetry & Role KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                label="Telemetry State"
                value={tel?.dailyOutputKg !== null ? `${tel?.dailyOutputKg} kg` : 'No Signal'}
                badge={tel?.dataState || 'DISCONNECTED'}
                subtext={`Source: ${tel?.sourceSystem} | CH4: ${tel?.ch4PurityPct ?? '—'}%`}
                icon={<Activity className="w-4 h-4 text-primary dark:text-hero-mint" />}
              />
              <MetricCard
                label="Saleable Stock"
                value={`${workspace.inventory?.saleableStockKg ?? 0} kg`}
                subtext={`Uncommitted: ${workspace.inventory?.availableUncommittedStockKg ?? 0} kg`}
              />
              <MetricCard
                label="Open Work Orders"
                value={(workspace.maintenanceWorkOrders || []).filter((m: any) => m.status !== 'COMPLETED').length}
                subtext={`${workspace.equipment?.length || 0} monitored assets`}
                icon={<Wrench className="w-4 h-4 text-on-surface-variant" />}
              />
              <MetricCard
                label="Assigned Tasks"
                value={(workspace.tasks || []).filter((t: any) => t.status !== 'COMPLETED').length}
                subtext="Pending shift/role items"
                icon={<CheckSquare className="w-4 h-4 text-primary dark:text-hero-mint" />}
              />
            </div>

            {/* Role-Specific Action Panels */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Operator / Plant Manager: Production & Handover */}
              {['PLANT_OPERATOR', 'PLANT_MANAGER', 'OWNER_DIRECTOR'].includes(role) && (
                <>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const r = await internalFetch('/internal/production', { method: 'POST', body: JSON.stringify(prodForm) });
                        setBanner({ tone: 'success', message: `Production batch ${r.batchRef} recorded (${r.approvalStatus}).` });
                        await loadWorkspace();
                      } catch (err) {
                        setBanner({ tone: 'error', message: (err as Error).message });
                      }
                    }}
                    className="lg:col-span-6 rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3"
                  >
                    <h3 className="text-[15px] font-semibold">Log Shift / Daily CBG Output (10 TPD Nominal)</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <input type="date" value={prodForm.date} onChange={(e) => setProdForm({ ...prodForm, date: e.target.value })} className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                      <select value={prodForm.shift} onChange={(e) => setProdForm({ ...prodForm, shift: e.target.value })} className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]">
                        <option value="FULL_DAY">Full Day</option>
                        <option value="SHIFT_A">Shift A</option>
                        <option value="SHIFT_B">Shift B</option>
                        <option value="SHIFT_C">Shift C</option>
                      </select>
                      <input type="number" min={0} max={20000} value={prodForm.cbgOutputKg} onChange={(e) => setProdForm({ ...prodForm, cbgOutputKg: Number(e.target.value) })} placeholder="Output kg" className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                      <input type="number" min={0} max={100} step={0.1} value={prodForm.uptimePct} onChange={(e) => setProdForm({ ...prodForm, uptimePct: Number(e.target.value) })} placeholder="Uptime %" className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                    </div>
                    <input placeholder="Shift engineering observations" value={prodForm.notes} onChange={(e) => setProdForm({ ...prodForm, notes: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]" />
                    <Button type="submit" className="w-full">Submit Production Log</Button>
                  </form>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await internalFetch('/internal/handovers', { method: 'POST', body: JSON.stringify(handoverForm) });
                      setHandoverForm({ ...handoverForm, observations: '' });
                      setBanner({ tone: 'success', message: 'Shift handover checklist logged.' });
                      await loadWorkspace();
                    }}
                    className="lg:col-span-6 rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3"
                  >
                    <h3 className="text-[15px] font-semibold">Shift Handover &amp; Incident Log</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <input type="date" value={handoverForm.shiftDate} onChange={(e) => setHandoverForm({ ...handoverForm, shiftDate: e.target.value })} className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                      <select value={handoverForm.shiftName} onChange={(e) => setHandoverForm({ ...handoverForm, shiftName: e.target.value })} className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]">
                        <option value="SHIFT_A">Shift A (06:00–14:00)</option>
                        <option value="SHIFT_B">Shift B (14:00–22:00)</option>
                        <option value="SHIFT_C">Shift C (22:00–06:00)</option>
                      </select>
                    </div>
                    <textarea required rows={2} placeholder="Checklist status, digester notes, or incident report..." value={handoverForm.observations} onChange={(e) => setHandoverForm({ ...handoverForm, observations: e.target.value })} className="w-full p-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]" />
                    <label className="flex items-center gap-2 text-[12px]">
                      <input type="checkbox" checked={handoverForm.incidentReported} onChange={(e) => setHandoverForm({ ...handoverForm, incidentReported: e.target.checked })} />
                      Flag safety / process incident for Plant Manager review
                    </label>
                    <Button type="submit" variant="secondary" className="w-full">Save Shift Handover</Button>
                  </form>
                </>
              )}

              {/* Inventory Manager: Stock Ledger & Weighbridge */}
              {['INVENTORY_MANAGER', 'PLANT_MANAGER', 'OWNER_DIRECTOR'].includes(role) && (
                <>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await internalFetch('/internal/inventory/entries', { method: 'POST', body: JSON.stringify(ledgerForm) });
                      setLedgerForm({ ...ledgerForm, reason: '' });
                      setBanner({ tone: 'success', message: 'Inventory ledger movement recorded.' });
                      await loadWorkspace();
                    }}
                    className="lg:col-span-6 rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3"
                  >
                    <h3 className="text-[15px] font-semibold">Record Authoritative Inventory Movement</h3>
                    <div className="grid grid-cols-3 gap-2">
                      <select value={ledgerForm.entryType} onChange={(e) => setLedgerForm({ ...ledgerForm, entryType: e.target.value })} className="h-9 px-2 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[12px]">
                        <option value="RECEIPT">Receipt (+)</option>
                        <option value="DISPATCH">Dispatch (-)</option>
                        <option value="CORRECTION">Correction (+/-)</option>
                        <option value="QUALITY_HOLD_CHANGE">Quality Hold</option>
                      </select>
                      <input type="number" value={ledgerForm.deltaKg} onChange={(e) => setLedgerForm({ ...ledgerForm, deltaKg: Number(e.target.value) })} className="h-9 px-2.5 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                      <input type="date" value={ledgerForm.ledgerDate} onChange={(e) => setLedgerForm({ ...ledgerForm, ledgerDate: e.target.value })} className="h-9 px-2 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[12px]" />
                    </div>
                    <input required minLength={5} placeholder="Audit justification / weighbridge ticket reference" value={ledgerForm.reason} onChange={(e) => setLedgerForm({ ...ledgerForm, reason: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]" />
                    <Button type="submit" className="w-full">Post Ledger Entry</Button>
                  </form>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const res = await internalFetch('/internal/weighbridge', { method: 'POST', body: JSON.stringify(wbForm) });
                      setBanner({ tone: 'success', message: `Weighbridge ticket ${res.ticketRef} logged (Net: ${res.netKg} kg).` });
                      await loadWorkspace();
                    }}
                    className="lg:col-span-6 rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3"
                  >
                    <h3 className="text-[15px] font-semibold">Weighbridge Ticket Capture</h3>
                    <div className="grid grid-cols-2 gap-2.5">
                      <select value={wbForm.direction} onChange={(e) => setWbForm({ ...wbForm, direction: e.target.value })} className="h-9 px-2 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[12px]">
                        <option value="INBOUND_FEEDSTOCK">Inbound Feedstock</option>
                        <option value="OUTBOUND_CBG">Outbound CBG</option>
                      </select>
                      <input required placeholder="Vehicle Reg (e.g. MH12TR4821)" value={wbForm.vehicleReg} onChange={(e) => setWbForm({ ...wbForm, vehicleReg: e.target.value })} className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[12px] uppercase" />
                      <input type="number" placeholder="Gross kg" value={wbForm.grossKg} onChange={(e) => setWbForm({ ...wbForm, grossKg: Number(e.target.value) })} className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                      <input type="number" placeholder="Tare kg" value={wbForm.tareKg} onChange={(e) => setWbForm({ ...wbForm, tareKg: Number(e.target.value) })} className="h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg font-mono text-[13px]" />
                    </div>
                    <Button type="submit" variant="secondary" className="w-full">Save Weighbridge Ticket</Button>
                  </form>
                </>
              )}

              {/* Maintenance Engineer */}
              {['MAINTENANCE_ENGINEER', 'PLANT_MANAGER', 'OWNER_DIRECTOR'].includes(role) && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const res = await internalFetch('/internal/maintenance', { method: 'POST', body: JSON.stringify(maintForm) });
                    setMaintForm({ ...maintForm, description: '' });
                    setBanner({ tone: 'success', message: `Maintenance work order ${res.workOrderRef} created.` });
                    await loadWorkspace();
                  }}
                  className="lg:col-span-6 rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3"
                >
                  <h3 className="text-[15px] font-semibold">Create Equipment Work Order</h3>
                  <div className="grid grid-cols-3 gap-2">
                    <select value={maintForm.equipmentId} onChange={(e) => setMaintForm({ ...maintForm, equipmentId: e.target.value })} className="h-9 px-2 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[12px]">
                      {(workspace.equipment || []).map((eq: any) => (
                        <option key={eq.id} value={eq.id}>{eq.asset_code} — {eq.name}</option>
                      ))}
                    </select>
                    <select value={maintForm.workType} onChange={(e) => setMaintForm({ ...maintForm, workType: e.target.value })} className="h-9 px-2 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[12px]">
                      <option value="PREVENTIVE">Preventive</option>
                      <option value="CORRECTIVE">Corrective</option>
                      <option value="INSPECTION">Inspection</option>
                    </select>
                    <select value={maintForm.priority} onChange={(e) => setMaintForm({ ...maintForm, priority: e.target.value })} className="h-9 px-2 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[12px]">
                      <option value="LOW">Low</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HIGH">High</option>
                      <option value="CRITICAL">Critical</option>
                    </select>
                  </div>
                  <input required placeholder="Inspection / repair scope" value={maintForm.description} onChange={(e) => setMaintForm({ ...maintForm, description: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]" />
                  <Button type="submit" className="w-full">Open Work Order</Button>
                </form>
              )}

              {/* Read-Only AI Business Assistant (Every Authorized Internal Role) */}
              <div className="lg:col-span-6 rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[15px] font-semibold flex items-center gap-2">
                    <Bot className="w-4 h-4 text-primary dark:text-hero-mint" /> Internal AI Business Assistant (Read-Only)
                  </h3>
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-light-sage dark:bg-dark-bg text-primary dark:text-hero-mint">
                    <ShieldCheck className="w-3 h-3 inline mr-1" />RBAC Enforced
                  </span>
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const res = await internalFetch('/internal/ai/assistant', {
                        method: 'POST',
                        body: JSON.stringify({ question: aiQuestion }),
                      });
                      setAiAnswer(res);
                    } catch (err) {
                      setAiAnswer({ answer: (err as Error).message });
                    }
                  }}
                  className="flex gap-2"
                >
                  <input
                    required
                    placeholder="Ask: yesterday's production, inventory stock, maintenance, cost per kg..."
                    value={aiQuestion}
                    onChange={(e) => setAiQuestion(e.target.value)}
                    className="flex-1 h-9 px-3 rounded border border-outline-variant dark:border-dark-border dark:bg-dark-bg text-[13px]"
                  />
                  <Button type="submit" size="sm">Ask</Button>
                </form>
                {aiAnswer && (
                  <div className="rounded bg-surface dark:bg-dark-bg border border-outline-variant dark:border-dark-border p-3 text-[13px] space-y-1">
                    <p>{aiAnswer.answer}</p>
                    {aiAnswer.citations && aiAnswer.citations.length > 0 && (
                      <div className="font-mono text-[11px] text-on-surface-variant dark:text-slate-400">
                        Sources: {aiAnswer.citations.join(', ')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Tasks Table */}
            <div className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold">Assigned Staff Tasks &amp; Work Orders</h3>
                {['FINANCE_MANAGER', 'PLANT_MANAGER', 'OWNER_DIRECTOR'].includes(role) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadProtectedFile(INTERNAL_ERP_API_URL, '/internal/reports/export?type=production&format=xlsx', session.token, 'cbg-production.xlsx')}
                  >
                    <Download className="w-3.5 h-3.5" /> Export Production XLSX
                  </Button>
                )}
              </div>
              <DataTable<any>
                rows={workspace.tasks || []}
                rowKey={(t) => t.id}
                columns={[
                  { key: 'ttl', header: 'Task', render: (t) => <span className="font-medium">{t.title}</span> },
                  { key: 'role', header: 'Assigned Role', render: (t) => <span className="font-mono text-[12px]">{t.assigned_role}</span> },
                  { key: 'due', header: 'Due Date', render: (t) => formatDateIN(t.due_date) },
                  { key: 'st', header: 'Status', render: (t) => <StatusBadge status={t.status} /> },
                  {
                    key: 'act',
                    header: 'Action',
                    render: (t) =>
                      t.status !== 'COMPLETED' ? (
                        <Button
                          size="sm"
                          onClick={async () => {
                            await internalFetch(`/internal/tasks/${t.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'COMPLETED' }) });
                            await loadWorkspace();
                          }}
                        >
                          Complete
                        </Button>
                      ) : (
                        <span className="text-[12px] text-success">Done</span>
                      ),
                  },
                ]}
              />
            </div>

            {workspace.expenses?.length > 0 && (
              <div className="rounded-md border border-outline-variant dark:border-dark-border bg-white dark:bg-dark-surface p-5 space-y-3">
                <h3 className="text-[15px] font-semibold">Recent Operating Expenses</h3>
                <DataTable<any>
                  rows={workspace.expenses}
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
          </>
        ) : null}
      </main>
    </div>
  );
}
