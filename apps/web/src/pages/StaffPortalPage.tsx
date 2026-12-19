import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingBag,
  Truck,
  Database,
  Factory,
  KeyRound,
  Lock,
  LogOut,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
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

export function StaffPortalPage() {
  const [session, setSession] = useState(getInternalSession());
  const [tab, setTab] = useState<'overview' | 'orders' | 'deliveries' | 'inventory' | 'production' | 'password'>(
    'overview'
  );

  // Staff Login
  const [email, setEmail] = useState('staff@company-domain.in');
  const [password, setPassword] = useState('Staff@123');
  const [mfaCode, setMfaCode] = useState('123456');
  const [authError, setAuthError] = useState<string | null>(null);

  // Workspace Data
  const [workspace, setWorkspace] = useState<any>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  async function loadWorkspace() {
    try {
      const data = await internalFetch('/internal/staff/workspace');
      setWorkspace(data);
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    }
  }

  useEffect(() => {
    if (session?.token) loadWorkspace();
  }, [session?.token]);

  async function handleStaffLogin(e: React.FormEvent) {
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

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await internalFetch('/internal/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setFeedback({ type: 'success', text: res.message });
      setCurrentPassword('');
      setNewPassword('');
      setTimeout(() => {
        setInternalSession(null);
        setSession(null);
      }, 1500);
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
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
    setWorkspace(null);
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
                <div className="font-mono text-[12px] text-primary-cta">INTERNAL STAFF PORTAL (READ-ONLY)</div>
              </div>
            </div>
            <Lock className="w-5 h-5 text-secondary" />
          </div>

          <div className="p-3 rounded-md bg-secondary-container text-on-secondary-container text-[13px]">
            Authorized internal staff only. Read-only operational visibility across orders, deliveries, inventory, and
            production records.
          </div>

          {authError && (
            <div className="p-3 rounded-md bg-error-container text-on-error-container text-[13px]">{authError}</div>
          )}

          <form onSubmit={handleStaffLogin} className="flex flex-col gap-4">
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
              <span className="font-label text-[13px] font-medium">MFA Code (Demo: 123456)</span>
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
              Sign In to Staff Workspace
            </button>
          </form>

          <div className="pt-3 border-t border-outline-variant flex justify-between items-center text-[12px]">
            <Link to="/" className="text-on-surface-variant hover:text-on-surface">
              ← Public Website
            </Link>
            <Link to="/portal/admin" className="text-primary-cta font-medium hover:underline">
              Owner / Admin Portal →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const ov = workspace?.overview;
  const inv = workspace?.inventory;

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col">
      <header className="bg-[#051D19] text-white border-b border-white/10">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 h-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <Link to="/" className="flex items-center gap-2.5">
              <BrandLogo size={32} />
              <span className="font-display text-[16px] font-bold text-white">{COMPANY_NAME}</span>
            </Link>
            <span className="hidden sm:inline-block h-4 w-px bg-white/25" aria-hidden="true" />
            <span className="px-3 py-1 rounded-full bg-white/10 border border-white/15 text-hero-mint font-label text-[12px] font-medium">
              Internal Staff Portal • Read-Only
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <div className="text-[13px] font-semibold text-white">{session.staff.fullName}</div>
              <div className="font-mono text-[11px] text-hero-mint">{session.staff.role}</div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-white/25 bg-white/10 hover:bg-white/20 text-[13px] font-medium text-white"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-[5%] lg:px-8 py-8 flex flex-col gap-6">
        <div className="p-3.5 rounded-lg bg-surface-container-lowest border border-outline-variant text-[13px] flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary-cta" />
            <span>
              <strong>Read-Only Operational Access:</strong> Keep production and plant inventory figures out of vendor
              and customer communications. Report discrepancies to the Owner.
            </span>
          </div>
          <span className="font-mono text-[12px] text-on-surface-variant">WinCC Unified: Read-Only / Disconnected Pilot</span>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-outline-variant pb-3">
          {[
            { id: 'overview', label: 'Overview', icon: LayoutDashboard },
            { id: 'orders', label: `Orders (${workspace?.orders?.length || 0})`, icon: ShoppingBag },
            { id: 'deliveries', label: `Deliveries (${workspace?.deliveries?.length || 0})`, icon: Truck },
            { id: 'inventory', label: 'Inventory', icon: Database },
            { id: 'production', label: 'Production', icon: Factory },
            { id: 'password', label: 'Password', icon: KeyRound },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-2 px-5 py-2 rounded-full font-label text-[14px] font-medium border transition-colors ${
                tab === t.id
                  ? 'bg-primary-cta text-white border-primary-cta'
                  : 'bg-surface-container-lowest text-on-surface-variant border-outline-variant hover:text-primary'
              }`}
            >
              <t.icon className="w-4 h-4" />
              {t.label}
            </button>
          ))}
        </div>

        {feedback && (
          <div
            className={`p-3.5 rounded-lg text-[14px] flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-success-container text-on-success-container'
                : 'bg-error-container text-on-error-container'
            }`}
          >
            {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* TAB: OVERVIEW */}
        {tab === 'overview' && ov && (
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
                <div className="text-[12px] text-on-surface-variant">Design Capacity</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">
                  {ov.designCapacityTpd} TPD
                </div>
              </div>
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
                <div className="text-[12px] text-on-surface-variant">Pending Gas Requests</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">{ov.pendingRequestsCount}</div>
              </div>
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
                <div className="text-[12px] text-on-surface-variant">Scheduled Vendor Deliveries</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">
                  {ov.scheduledDeliveriesCount}
                </div>
              </div>
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
                <div className="text-[12px] text-on-surface-variant">Unallocated Gas (Saleable − Allocated)</div>
                <div className="font-headline text-[24px] font-bold text-primary-cta tabular-nums mt-1">
                  {ov.unallocatedKg.toLocaleString('en-IN')} kg
                </div>
              </div>
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6">
              <h2 className="font-title text-[16px] font-semibold mb-3">Suggested Shift Review Checklist</h2>
              <ol className="list-decimal list-inside space-y-2 text-[14px] text-on-surface-variant">
                <li>Check pending customer orders and expected inbound vendor deliveries against the shift plan.</li>
                <li>
                  Compare the inventory balance (<span className="font-mono text-on-surface">Unallocated kg = saleable kg − allocated kg</span>) with approved internal records.
                </li>
                <li>Verify that a manual daily production entry exists for the active date (a missing entry does not mean zero production).</li>
                <li>Flag any discrepancies to the Owner through an approved internal channel with record ID, recorded value, and expected value.</li>
              </ol>
            </div>
          </div>
        )}

        {/* TAB: ORDERS (READ-ONLY) */}
        {tab === 'orders' && (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-outline-variant">
              <h2 className="font-title text-[16px] font-semibold">All Customer Gas Orders (Read-Only)</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-4 py-3 text-[13px] font-semibold">Order ID</th>
                    <th className="px-4 py-3 text-[13px] font-semibold">Customer</th>
                    <th className="px-4 py-3 text-[13px] font-semibold">Requested Qty</th>
                    <th className="px-4 py-3 text-[13px] font-semibold">Date</th>
                    <th className="px-4 py-3 text-[13px] font-semibold">Saved Ref Price</th>
                    <th className="px-4 py-3 text-[13px] font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant text-[14px]">
                  {(workspace?.orders || []).map((o: any) => (
                    <tr key={o.id} className="hover:bg-surface-container-low">
                      <td className="px-4 py-3 font-mono font-medium">{o.orderRef}</td>
                      <td className="px-4 py-3">{o.customerName}</td>
                      <td className="px-4 py-3 tabular-nums">{o.requestedKg.toLocaleString('en-IN')} kg</td>
                      <td className="px-4 py-3 tabular-nums">{formatDateIN(o.deliveryDate)}</td>
                      <td className="px-4 py-3 tabular-nums">{formatINR(o.unitRatePaise)}/kg</td>
                      <td className="px-4 py-3">
                        <span className="px-2.5 py-0.5 rounded-full bg-surface-container text-[12px] font-medium">
                          {o.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: DELIVERIES (READ-ONLY) */}
        {tab === 'deliveries' && (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-outline-variant">
              <h2 className="font-title text-[16px] font-semibold">All Inbound Vendor Deliveries (Read-Only)</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-4 py-3 text-[13px] font-semibold">Delivery ID</th>
                    <th className="px-4 py-3 text-[13px] font-semibold">Vendor</th>
                    <th className="px-4 py-3 text-[13px] font-semibold">Material</th>
                    <th className="px-4 py-3 text-[13px] font-semibold">Quantity (kg)</th>
                    <th className="px-4 py-3 text-[13px] font-semibold">Date</th>
                    <th className="px-4 py-3 text-[13px] font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant text-[14px]">
                  {(workspace?.deliveries || []).map((d: any) => (
                    <tr key={d.id}>
                      <td className="px-4 py-3 font-mono font-medium">{d.deliveryId}</td>
                      <td className="px-4 py-3">{d.vendorName}</td>
                      <td className="px-4 py-3">{d.material}</td>
                      <td className="px-4 py-3 tabular-nums">{d.quantityKg.toLocaleString('en-IN')} kg</td>
                      <td className="px-4 py-3 tabular-nums">{formatDateIN(d.scheduledDate)}</td>
                      <td className="px-4 py-3">
                        <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container text-[12px] font-medium">
                          {d.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: INVENTORY (READ-ONLY) */}
        {tab === 'inventory' && inv && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6">
              <div className="text-[13px] text-on-surface-variant">Design Capacity</div>
              <div className="font-headline text-[28px] font-bold tabular-nums mt-1">{inv.designCapacityTpd} TPD</div>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6">
              <div className="text-[13px] text-on-surface-variant">Saleable CBG</div>
              <div className="font-headline text-[28px] font-bold tabular-nums mt-1">
                {inv.saleableKg.toLocaleString('en-IN')} kg
              </div>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6">
              <div className="text-[13px] text-on-surface-variant">Allocated CBG</div>
              <div className="font-headline text-[28px] font-bold tabular-nums mt-1">
                {inv.allocatedKg.toLocaleString('en-IN')} kg
              </div>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6">
              <div className="text-[13px] text-on-surface-variant">Unallocated CBG</div>
              <div className="font-headline text-[28px] font-bold text-primary-cta tabular-nums mt-1">
                {inv.unallocatedKg.toLocaleString('en-IN')} kg
              </div>
            </div>
          </div>
        )}

        {/* TAB: PRODUCTION (READ-ONLY) */}
        {tab === 'production' && (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-outline-variant flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="font-title text-[16px] font-semibold">Manual Daily CBG Output &amp; Uptime (Read-Only)</h2>
                <p className="text-[13px] text-on-surface-variant">
                  A missing date entry does not mean zero production. Live WinCC Unified integration is read-only.
                </p>
              </div>
            </div>
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-4 py-3 text-[13px] font-semibold">Date</th>
                  <th className="px-4 py-3 text-[13px] font-semibold">Daily CBG Output (kg)</th>
                  <th className="px-4 py-3 text-[13px] font-semibold">Plant Uptime (%)</th>
                  <th className="px-4 py-3 text-[13px] font-semibold">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant text-[14px]">
                {(workspace?.production || []).map((p: any) => (
                  <tr key={p.date}>
                    <td className="px-4 py-3 font-mono">{formatDateIN(p.date)}</td>
                    <td className="px-4 py-3 tabular-nums font-medium">{p.cbgOutputKg.toLocaleString('en-IN')} kg</td>
                    <td className="px-4 py-3 tabular-nums">{p.uptimePct}%</td>
                    <td className="px-4 py-3 text-on-surface-variant">{p.enteredBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB: PASSWORD */}
        {tab === 'password' && (
          <form
            onSubmit={handleChangePassword}
            className="max-w-md bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-4"
          >
            <h2 className="font-title text-[18px] font-semibold">Change Staff Password</h2>
            <input
              type="password"
              required
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="px-3 py-2 border border-outline-variant rounded-md text-[14px]"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="New password (min 8 characters)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="px-3 py-2 border border-outline-variant rounded-md text-[14px]"
            />
            <button
              type="submit"
              className="px-5 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium"
            >
              Update Password
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
