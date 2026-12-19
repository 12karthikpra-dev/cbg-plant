import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldAlert,
  Activity,
  Lock,
  Moon,
  Sun,
  Gauge,
  Database,
  AlertTriangle,
  CheckCircle2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { BrandLogo, COMPANY_NAME } from '../components/PublicLayout';
import {
  INTERNAL_ERP_API_URL,
  formatDateIN,
  formatINR,
  getInternalSession,
  internalFetch,
  setInternalSession,
} from '../lib/api';

export function ManagementPortalPage() {
  const [session, setSession] = useState(getInternalSession());
  const [darkMode, setDarkMode] = useState(false);

  // Staff Login + Mandatory MFA
  const [email, setEmail] = useState('owner@company-domain.in');
  const [password, setPassword] = useState('Staff@123');
  const [mfaCode, setMfaCode] = useState('123456');
  const [authError, setAuthError] = useState<string | null>(null);

  // Dashboard state
  const [dashboard, setDashboard] = useState<any>(null);
  const [finance, setFinance] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [releaseDate, setReleaseDate] = useState('2026-12-22');
  const [releaseKg, setReleaseKg] = useState(3000);
  const [isAutoRelease, setIsAutoRelease] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  async function loadAll() {
    if (!getInternalSession()) return;
    try {
      const [dash, fin, aud] = await Promise.all([
        internalFetch('/internal/dashboard'),
        internalFetch('/internal/finance').catch(() => null),
        internalFetch('/internal/audit-logs').catch(() => ({ logs: [] })),
      ]);
      setDashboard(dash);
      setFinance(fin);
      setAuditLogs(aud.logs || []);
    } catch (err) {
      setActionMsg({ type: 'error', text: (err as Error).message });
    }
  }

  // Subscribe to SSE read-only WinCC Unified simulated stream
  useEffect(() => {
    if (!session?.token) return;
    loadAll();

    const sse = new EventSource(
      `${INTERNAL_ERP_API_URL}/internal/telemetry/stream?token=${encodeURIComponent(session.token)}`
    );
    sse.onmessage = (evt) => {
      try {
        const snap = JSON.parse(evt.data);
        setDashboard((prev: any) => (prev ? { ...prev, telemetry: snap } : prev));
      } catch {
        // ignore parse errors
      }
    };
    return () => sse.close();
  }, [session?.token]);

  async function handleInternalLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await fetch(`${INTERNAL_ERP_API_URL}/internal/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, mfaCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Authentication failed');
      setInternalSession(data);
      setSession(data);
    } catch (err) {
      setAuthError((err as Error).message);
    }
  }

  async function handleReleaseAllocation(e: React.FormEvent) {
    e.preventDefault();
    setActionMsg(null);
    try {
      const res = await internalFetch('/internal/allocations', {
        method: 'POST',
        body: JSON.stringify({
          allocationDate: releaseDate,
          channel: 'BOTH',
          productSku: 'CBG-IS16087',
          releasedPoolKg: Number(releaseKg),
          isAutoRelease,
        }),
      });
      setActionMsg({
        type: 'success',
        text: `Allocation v${res.release.version} (${res.release.releasedPoolKg} kg) published via Business Data Exchange (${res.exchangeResult?.status || 'DELIVERED'}).`,
      });
      await loadAll();
    } catch (err) {
      setActionMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleSimControl(action: 'SET_STALE' | 'SET_GOOD' | 'TEST_REPLAY') {
    setActionMsg(null);
    try {
      const res = await internalFetch('/internal/simulator/control', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      if (action === 'TEST_REPLAY') {
        setActionMsg({
          type: 'success',
          text: `Replay Protection Verified: ${res.replayResult?.reason} (Quarantined count: ${res.snapshot.quarantinedReplays})`,
        });
      } else {
        setActionMsg({ type: 'success', text: `WinCC Simulator state: ${res.status}` });
      }
      await loadAll();
    } catch (err) {
      setActionMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleSignOut() {
    try {
      await internalFetch('/internal/auth/revoke', { method: 'POST' });
    } catch {
      // ignore
    }
    setInternalSession(null);
    setSession(null);
    setDashboard(null);
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-[#031816] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-8 flex flex-col gap-6 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <BrandLogo />
              <div>
                <div className="font-display text-[16px] font-bold text-on-surface">{COMPANY_NAME}</div>
                <div className="font-mono text-[12px] text-primary-cta">PRIVATE MANAGEMENT GATEWAY</div>
              </div>
            </div>
            <Lock className="w-5 h-5 text-secondary" />
          </div>

          <div className="p-3 rounded-md bg-secondary-container text-on-secondary-container text-[13px]">
            Separate internal staff realm with mandatory MFA. Commercial tokens are rejected at this gateway.
          </div>

          {authError && (
            <div className="p-3 rounded-md bg-error-container text-on-error-container text-[13px]">{authError}</div>
          )}

          <form onSubmit={handleInternalLogin} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1">
              <span className="font-label text-[13px] font-medium">Staff Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="px-3 py-2 border border-outline-variant rounded-md text-[14px]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-[13px] font-medium">Password</span>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="px-3 py-2 border border-outline-variant rounded-md text-[14px]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-[13px] font-medium">MFA Verification Code (Demo: 123456)</span>
              <input
                type="text"
                required
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                className="px-3 py-2 border border-outline-variant rounded-md font-mono text-[14px]"
              />
            </label>
            <button
              type="submit"
              className="px-5 py-3 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium transition-colors"
            >
              Verify MFA &amp; Enter Plant Management
            </button>
          </form>

          <div className="pt-3 border-t border-outline-variant flex justify-between items-center text-[13px]">
            <Link to="/" className="text-on-surface-variant hover:text-on-surface">
              ← Back to Public Website
            </Link>
            <span className="font-mono text-[12px] text-on-surface-variant">Staff@123 / 123456</span>
          </div>
        </div>
      </div>
    );
  }

  const t = dashboard?.telemetry;
  const inv = dashboard?.inventorySummary;

  return (
    <div className={darkMode ? 'dark' : ''}>
      <div className="min-h-screen bg-surface dark:bg-[#0B1714] text-on-surface dark:text-[#E8EFEA] flex flex-col">
        {/* Internal Header */}
        <header className="bg-[#051D19] text-white border-b border-white/10">
          <div className="max-w-[1400px] mx-auto px-[5%] lg:px-8 h-20 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <BrandLogo />
              <span className="font-display text-[16px] font-bold text-white">{COMPANY_NAME} — Internal ERP</span>
              <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-mono text-[11px] font-semibold">
                SIMULATED TELEMETRY • CBG_001 (10 TPD)
              </span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setDarkMode(!darkMode)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-white/25 bg-white/10 hover:bg-white/20 text-[13px] text-white transition-colors"
                title="Toggle optional internal dark mode"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                <span className="hidden sm:inline">{darkMode ? 'Light' : 'Dark'}</span>
              </button>
              <div className="text-right hidden md:block">
                <div className="text-[13px] font-medium text-white">{session.staff.fullName}</div>
                <div className="font-mono text-[11px] text-hero-mint">{session.staff.role}</div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border border-white/25 bg-white/10 hover:bg-white/20 text-[13px] font-medium text-white transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Revoke &amp; Exit
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-[1400px] w-full mx-auto px-[5%] lg:px-8 py-6 flex flex-col gap-6">
          {/* Read-only Safety Banner */}
          <div className="p-4 rounded-lg border border-outline-variant dark:border-[#2A3B34] bg-surface-container-lowest dark:bg-[#13221D] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[13px]">
              <ShieldAlert className="w-4 h-4 text-primary-cta dark:text-hero-mint" />
              <span>
                <strong>Siemens WinCC Unified Read-Only Monitor:</strong> Telemetry flows one-way via Industrial DMZ.
                No start/stop, setpoint, or alarm-acknowledge commands exist on this web platform.
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleSimControl(t?.quality === 'STALE' ? 'SET_GOOD' : 'SET_STALE')}
                className="px-3.5 py-1.5 rounded-full border border-outline-variant dark:border-[#2A3B34] text-[12px] font-medium hover:bg-surface-container-low dark:hover:bg-[#1E2E28]"
              >
                {t?.quality === 'STALE' ? 'Restore GOOD Telemetry' : 'Simulate Stale Telemetry'}
              </button>
              <button
                type="button"
                onClick={() => handleSimControl('TEST_REPLAY')}
                className="px-3.5 py-1.5 rounded-full border border-outline-variant dark:border-[#2A3B34] text-[12px] font-medium hover:bg-surface-container-low dark:hover:bg-[#1E2E28]"
              >
                Test Replay Guard
              </button>
            </div>
          </div>

          {actionMsg && (
            <div
              className={`p-3 rounded-lg text-[14px] flex items-center gap-2 ${
                actionMsg.type === 'success'
                  ? 'bg-success-container text-on-success-container'
                  : 'bg-error-container text-on-error-container'
              }`}
            >
              {actionMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              <span>{actionMsg.text}</span>
            </div>
          )}

          {/* Stale Alert */}
          {t?.quality === 'STALE' && (
            <div className="p-4 rounded-lg bg-warning-container text-on-warning-container flex items-center gap-3 text-[14px]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{t.staleReason}</span>
            </div>
          )}

          {/* Executive KPIs */}
          {t && inv && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-4">
                <div className="text-[12px] opacity-75">Daily Output (Nominal 10,000 kg)</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">
                  {t.dailyOutputKg.toLocaleString('en-IN')} kg
                </div>
                <div className="text-[12px] text-primary-cta dark:text-hero-mint tabular-nums mt-0.5">
                  {t.utilizationPct}% Utilization • Quality: {t.quality}
                </div>
              </div>

              <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-4">
                <div className="text-[12px] opacity-75">CH4 Purity &amp; Storage Pressure</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">{t.ch4PurityPct}%</div>
                <div className="text-[12px] opacity-75 tabular-nums mt-0.5">{t.storagePressureBar} bar @ 15°C</div>
              </div>

              <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-4">
                <div className="text-[12px] opacity-75">Verified Closing Stock</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">
                  {inv.closingPhysicalStockKg.toLocaleString('en-IN')} kg
                </div>
                <div className="text-[12px] opacity-75 tabular-nums mt-0.5">
                  Uncommitted Max: {inv.uncommittedMaxKg.toLocaleString('en-IN')} kg
                </div>
              </div>

              <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-4">
                <div className="text-[12px] opacity-75">Equipment Availability</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">
                  {t.equipmentOnline}/{t.equipmentTotal}
                </div>
                <div className="text-[12px] opacity-75 mt-0.5">Read-only WinCC status</div>
              </div>

              <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-4">
                <div className="text-[12px] opacity-75">Confirmed Orders / Est. Cost</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">
                  {dashboard.commercialSummary.pendingDispatchCount} Queued
                </div>
                <div className="text-[12px] opacity-75 tabular-nums mt-0.5">
                  {finance ? `Est. ${formatINR(finance.estimatedCostPerKgPaise)}/kg` : 'Finance restricted'}
                </div>
              </div>
            </div>
          )}

          {/* Physical Ledger vs Commercial Allocation Release */}
          {inv && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-4">
                <div className="flex items-center gap-2">
                  <Database className="w-5 h-5 text-primary-cta dark:text-hero-mint" />
                  <h2 className="font-title text-[16px] font-semibold">
                    Physical Gas Ledger vs. Commercial Allocation Ceiling (Section 9)
                  </h2>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[13px]">
                  {[
                    ['Opening Stock', `${inv.openingStockKg.toLocaleString('en-IN')} kg`],
                    ['+ Verified Output', `${inv.verifiedProductionKg.toLocaleString('en-IN')} kg`],
                    ['− Verified Dispatches', `${inv.verifiedDispatchKg.toLocaleString('en-IN')} kg`],
                    ['= Physical Closing', `${inv.closingPhysicalStockKg.toLocaleString('en-IN')} kg`],
                    ['− Operational Reserve', `${inv.operationalReserveKg.toLocaleString('en-IN')} kg`],
                    ['− Quality Hold', `${inv.qualityHoldKg.toLocaleString('en-IN')} kg`],
                    ['− Committed Orders', `${inv.committedCommercialKg.toLocaleString('en-IN')} kg`],
                  ].map(([k, v]) => (
                    <div key={k} className="p-3 rounded-md border border-outline-variant dark:border-[#2A3B34] bg-surface dark:bg-[#0B1714]">
                      <div className="opacity-75 text-[12px]">{k}</div>
                      <div className="font-mono font-semibold tabular-nums mt-0.5">{v}</div>
                    </div>
                  ))}
                </div>
              </div>

              <form
                onSubmit={handleReleaseAllocation}
                className="lg:col-span-5 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-4"
              >
                <div className="flex items-center gap-2">
                  <RefreshCw className="w-5 h-5 text-primary-cta dark:text-hero-mint" />
                  <h2 className="font-title text-[16px] font-semibold">Publish Sales Allocation to Commercial API</h2>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium">Allocation Date</span>
                    <input
                      type="date"
                      value={releaseDate}
                      onChange={(e) => setReleaseDate(e.target.value)}
                      className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[14px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium">Approved Pool (kg)</span>
                    <input
                      type="number"
                      min={0}
                      step={100}
                      value={releaseKg}
                      onChange={(e) => setReleaseKg(Number(e.target.value))}
                      className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[14px] tabular-nums"
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={isAutoRelease}
                    onChange={(e) => setIsAutoRelease(e.target.checked)}
                  />
                  <span>Simulate Automatic Release (blocked if telemetry is STALE)</span>
                </label>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium transition-colors"
                >
                  Approve &amp; Publish via Exchange
                </button>
              </form>
            </div>
          )}

          {/* Equipment, Alarms & Audit Trail */}
          {t && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <Gauge className="w-5 h-5 text-primary-cta dark:text-hero-mint" />
                  <h2 className="font-title text-[16px] font-semibold">WinCC Equipment &amp; Alarm History (Read-Only)</h2>
                </div>
                <div className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[13px]">
                  {t.equipment.map((eq: any) => (
                    <div key={eq.assetCode} className="py-2 flex justify-between items-center">
                      <div>
                        <span className="font-mono font-semibold">{eq.assetCode}</span> — {eq.name}
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                          eq.status === 'ONLINE'
                            ? 'bg-success-container text-on-success-container'
                            : eq.status === 'MAINTENANCE'
                              ? 'bg-warning-container text-on-warning-container'
                              : 'bg-surface-container text-on-surface-variant'
                        }`}
                      >
                        {eq.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-6 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-5 h-5 text-primary-cta dark:text-hero-mint" />
                  <h2 className="font-title text-[16px] font-semibold">Security Audit &amp; Confirmed Dispatch Queue</h2>
                </div>
                <div className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[13px]">
                  {auditLogs.slice(0, 7).map((log) => (
                    <div key={log.id} className="py-2 flex justify-between items-center gap-2">
                      <div>
                        <span className="font-mono font-medium">{log.action}</span>{' '}
                        <span className="opacity-75">by {log.actorEmail}</span>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono ${
                          log.outcome === 'ALLOW'
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-error-container text-on-error-container'
                        }`}
                      >
                        {log.outcome}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-outline-variant dark:border-[#2A3B34]">
                  <div className="text-[12px] font-medium opacity-75 mb-1">Latest Confirmed Orders Received via Exchange</div>
                  {dashboard.commercialSummary.confirmedOrders.slice(0, 3).map((co: any) => (
                    <div key={co.orderRef} className="text-[13px] flex justify-between py-1">
                      <span className="font-mono">{co.orderRef} ({co.committedKg} kg)</span>
                      <span>{formatDateIN(co.deliveryDate)} • {formatINR(co.totalPaise)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
