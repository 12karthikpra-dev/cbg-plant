import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  TrendingUp,
  ShoppingBag,
  Truck,
  Database,
  Factory,
  Users,
  Settings,
  Activity,
  KeyRound,
  Lock,
  LogOut,
  Moon,
  Sun,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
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

type AdminTab =
  | 'dashboard'
  | 'orders'
  | 'deliveries'
  | 'inventory'
  | 'production'
  | 'accounts'
  | 'settings'
  | 'activity'
  | 'password';

export function AdminPortalPage() {
  const [session, setSession] = useState(getInternalSession());
  const [darkMode, setDarkMode] = useState(false);
  const [tab, setTab] = useState<AdminTab>('dashboard');

  // Owner Login + MFA
  const [email, setEmail] = useState('owner@company-domain.in');
  const [password, setPassword] = useState('Staff@123');
  const [mfaCode, setMfaCode] = useState('123456');
  const [authError, setAuthError] = useState<string | null>(null);

  // Admin workspace data
  const [ws, setWs] = useState<any>(null);
  const [wincc, setWincc] = useState<any>(null);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Forms state
  const [orderStatusDraft, setOrderStatusDraft] = useState<Record<string, string>>({});
  const [delForm, setDelForm] = useState({ organizationId: 'org-sup-301', material: '', quantityKg: 10000, scheduledDate: '2026-12-23' });
  const [invForm, setInvForm] = useState({ designCapacityTpd: 5, saleableKg: 4250, allocatedKg: 2000 });
  const [prodForm, setProdForm] = useState({ date: '2026-12-19', cbgOutputKg: 4350, uptimePct: 96.4 });
  const [prodPeriod, setProdPeriod] = useState<'daily' | 'monthly' | 'yearly'>('daily');
  const [accountGroup, setAccountGroup] = useState<'CUSTOMER' | 'VENDOR' | 'STAFF'>('CUSTOMER');
  const [newAcct, setNewAcct] = useState({ fullName: '', email: '', companyName: '', category: 'CUSTOMER', role: 'INTERNAL_STAFF', password: '' });
  const [settingsForm, setSettingsForm] = useState({ brandName: 'GreenGrid BioEnergy', supportEmail: 'sales@greengridbio.in', referencePricePaise: 6000 });
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '' });

  async function loadWorkspace() {
    if (!getInternalSession()) return;
    try {
      const data = await internalFetch('/internal/admin/workspace');
      setWs(data);
      setWincc(data.winccTelemetry);
      if (data.inventory) {
        setInvForm({
          designCapacityTpd: data.inventory.designCapacityTpd,
          saleableKg: data.inventory.saleableKg,
          allocatedKg: data.inventory.allocatedKg,
        });
      }
      if (data.settings) setSettingsForm(data.settings);
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
    }
  }

  useEffect(() => {
    if (!session?.token || session?.staff?.role !== 'OWNER_DIRECTOR') return;
    loadWorkspace();

    const sse = new EventSource(
      `${INTERNAL_ERP_API_URL}/internal/telemetry/stream?token=${encodeURIComponent(session.token)}`
    );
    sse.onmessage = (evt) => {
      try {
        setWincc(JSON.parse(evt.data));
      } catch {
        // ignore
      }
    };
    return () => sse.close();
  }, [session?.token]);

  async function handleLogin(e: React.FormEvent) {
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
      if (data.staff.role !== 'OWNER_DIRECTOR') {
        throw new Error('This portal is restricted to Owner / Admin accounts. Use the Internal Staff Portal instead.');
      }
      setInternalSession(data);
      setSession(data);
    } catch (err) {
      setAuthError((err as Error).message);
    }
  }

  async function handleOrderUpdate(orderId: string, fallbackStatus: string) {
    setMsg(null);
    try {
      const status = orderStatusDraft[orderId] || fallbackStatus;
      await internalFetch(`/internal/admin/orders/${orderId}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      setMsg({ type: 'success', text: `Order status updated to ${status}.` });
      await loadWorkspace();
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleScheduleDelivery(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await internalFetch('/internal/admin/deliveries', {
        method: 'POST',
        body: JSON.stringify(delForm),
      });
      setMsg({ type: 'success', text: `Scheduled inbound delivery ${res.delivery.deliveryId}.` });
      setDelForm({ ...delForm, material: '' });
      await loadWorkspace();
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleDeliveryStatus(deliveryId: string, status: string) {
    setMsg(null);
    try {
      await internalFetch(`/internal/admin/deliveries/${deliveryId}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      setMsg({ type: 'success', text: `Delivery ${deliveryId} updated to ${status}.` });
      await loadWorkspace();
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleSaveInventory(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await internalFetch('/internal/admin/inventory', {
        method: 'PUT',
        body: JSON.stringify(invForm),
      });
      setMsg({ type: 'success', text: 'Plant inventory saved.' });
      await loadWorkspace();
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleSaveProduction(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await internalFetch('/internal/admin/production', {
        method: 'POST',
        body: JSON.stringify(prodForm),
      });
      setMsg({ type: 'success', text: `Daily production for ${prodForm.date} saved.` });
      await loadWorkspace();
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await internalFetch('/internal/admin/accounts', {
        method: 'POST',
        body: JSON.stringify({
          accountType: accountGroup,
          fullName: newAcct.fullName,
          email: newAcct.email,
          companyName: newAcct.companyName || newAcct.fullName,
          category: accountGroup === 'VENDOR' ? 'SUPPLIER' : 'CUSTOMER',
          role: newAcct.role,
          password: newAcct.password,
        }),
      });
      setMsg({ type: 'success', text: `${accountGroup} account created for ${newAcct.email}.` });
      setNewAcct({ fullName: '', email: '', companyName: '', category: 'CUSTOMER', role: 'INTERNAL_STAFF', password: '' });
      await loadWorkspace();
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleToggleAccount(accountType: 'STAFF' | 'COMMERCIAL', id: string, currentActive: boolean) {
    setMsg(null);
    try {
      await internalFetch(`/internal/admin/accounts/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ accountType, isActive: !currentActive }),
      });
      setMsg({
        type: 'success',
        text: `Account ${!currentActive ? 'enabled' : 'disabled'} and active sessions terminated.`,
      });
      await loadWorkspace();
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await internalFetch('/internal/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      setMsg({ type: 'success', text: 'Company commercial settings updated.' });
      await loadWorkspace();
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await internalFetch('/internal/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(pwdForm),
      });
      setMsg({ type: 'success', text: res.message });
      setTimeout(() => {
        setInternalSession(null);
        setSession(null);
      }, 1500);
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleSimControl(action: 'SET_STALE' | 'SET_GOOD' | 'TEST_REPLAY') {
    try {
      const res = await internalFetch('/internal/simulator/control', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setMsg({
        type: 'success',
        text:
          action === 'TEST_REPLAY'
            ? `Replay Guard: ${res.replayResult?.reason}`
            : `WinCC Unified simulator: ${res.status}`,
      });
      await loadWorkspace();
    } catch (err) {
      setMsg({ type: 'error', text: (err as Error).message });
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
    setWs(null);
  }

  if (!session || session?.staff?.role !== 'OWNER_DIRECTOR') {
    return (
      <div className="min-h-screen bg-[#031816] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-8 flex flex-col gap-6 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <BrandLogo />
              <div>
                <div className="font-display text-[16px] font-bold text-on-surface">{COMPANY_NAME}</div>
                <div className="font-mono text-[12px] text-primary-cta">OWNER &amp; ADMIN PORTAL</div>
              </div>
            </div>
            <Lock className="w-5 h-5 text-secondary" />
          </div>

          <div className="p-3 rounded-md bg-secondary-container text-on-secondary-container text-[13px]">
            Owner / Admin access with mandatory MFA. Manages all commercial sales, orders, deliveries, inventory,
            production, accounts, and settings.
          </div>

          {authError && (
            <div className="p-3 rounded-md bg-error-container text-on-error-container text-[13px]">{authError}</div>
          )}

          <form onSubmit={handleLogin} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1">
              <span className="font-label text-[13px] font-medium">Owner Email</span>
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
              className="px-5 py-3 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium"
            >
              Verify MFA &amp; Open Admin Sales Dashboard
            </button>
          </form>

          <div className="pt-3 border-t border-outline-variant flex justify-between items-center text-[12px]">
            <Link to="/" className="text-on-surface-variant hover:text-on-surface">
              ← Public Website
            </Link>
            <Link to="/portal/staff" className="text-primary-cta font-medium hover:underline">
              Internal Staff Portal →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const sales = ws?.salesSummary;
  const orders = ws?.orders || [];
  const inv = ws?.inventory;
  const prodSum = ws?.productionSummary;

  return (
    <div className={darkMode ? 'dark' : ''}>
      <div className="min-h-screen bg-surface dark:bg-[#0B1714] text-on-surface dark:text-[#E8EFEA] flex flex-col">
        {/* Header */}
        <header className="bg-[#051D19] text-white border-b border-white/10">
          <div className="max-w-[1440px] mx-auto px-[4%] lg:px-8 h-20 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <BrandLogo />
              <span className="font-display text-[16px] font-bold text-white">{COMPANY_NAME} — Owner / Admin</span>
              <span className="hidden md:inline-block px-3 py-0.5 rounded-full bg-white/10 border border-white/15 text-hero-mint font-mono text-[11px] font-semibold">
                SALES DASHBOARD &amp; OPERATIONS
              </span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setDarkMode(!darkMode)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-white/25 bg-white/10 hover:bg-white/20 text-[13px] text-white"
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
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border border-white/25 bg-white/10 hover:bg-white/20 text-[13px] font-medium text-white"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>
        </header>

        {/* Sub-nav Tabs */}
        <div className="bg-surface-container-lowest dark:bg-[#13221D] border-b border-outline-variant dark:border-[#2A3B34]">
          <div className="max-w-[1440px] mx-auto px-[4%] lg:px-8 py-3 flex flex-wrap gap-2">
            {[
              { id: 'dashboard', label: 'Sales Dashboard', icon: TrendingUp },
              { id: 'orders', label: `Orders (${orders.length})`, icon: ShoppingBag },
              { id: 'deliveries', label: `Deliveries (${ws?.deliveries?.length || 0})`, icon: Truck },
              { id: 'inventory', label: 'Inventory', icon: Database },
              { id: 'production', label: 'Production & WinCC', icon: Factory },
              { id: 'accounts', label: 'Customers, Vendors & Staff', icon: Users },
              { id: 'settings', label: 'Settings', icon: Settings },
              { id: 'activity', label: 'Activity (200)', icon: Activity },
              { id: 'password', label: 'Password', icon: KeyRound },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as AdminTab)}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[13px] font-medium border transition-colors ${
                  tab === t.id
                    ? 'bg-primary-cta text-white border-primary-cta'
                    : 'bg-surface dark:bg-[#0B1714] text-on-surface-variant dark:text-white/75 border-outline-variant dark:border-[#2A3B34] hover:border-primary-cta'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <main className="flex-1 max-w-[1440px] w-full mx-auto px-[4%] lg:px-8 py-6 flex flex-col gap-6">
          {msg && (
            <div
              className={`p-3.5 rounded-lg text-[14px] flex items-center gap-2 ${
                msg.type === 'success'
                  ? 'bg-success-container text-on-success-container'
                  : 'bg-error-container text-on-error-container'
              }`}
            >
              {msg.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              <span>{msg.text}</span>
            </div>
          )}

          {/* TAB: SALES DASHBOARD */}
          {tab === 'dashboard' && sales && inv && (
            <div className="flex flex-col gap-6">
              {/* Primary Sales KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                  <div className="text-[12px] opacity-75">Total Commercial Sales Value</div>
                  <div className="font-headline text-[26px] font-bold text-primary-cta dark:text-hero-mint tabular-nums mt-1">
                    {formatINR(sales.totalSalesPaise)}
                  </div>
                  <div className="text-[12px] opacity-75 mt-0.5 tabular-nums">
                    Settled Paid: {formatINR(sales.paidSalesPaise)}
                  </div>
                </div>

                <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                  <div className="text-[12px] opacity-75">Total CBG Sold Volume</div>
                  <div className="font-headline text-[26px] font-bold tabular-nums mt-1">
                    {sales.totalVolumeKg.toLocaleString('en-IN')} kg
                  </div>
                  <div className="text-[12px] opacity-75 mt-0.5">
                    {sales.confirmedOrdersCount} Confirmed / Dispatched
                  </div>
                </div>

                <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                  <div className="text-[12px] opacity-75">Pending Gas Requests</div>
                  <div className="font-headline text-[26px] font-bold tabular-nums mt-1">
                    {sales.pendingOrdersCount}
                  </div>
                  <div className="text-[12px] opacity-75 mt-0.5">Out of {sales.totalOrdersCount} total orders</div>
                </div>

                <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                  <div className="text-[12px] opacity-75">Unallocated CBG Balance</div>
                  <div className="font-headline text-[26px] font-bold tabular-nums mt-1">
                    {inv.unallocatedKg.toLocaleString('en-IN')} kg
                  </div>
                  <div className="text-[12px] opacity-75 mt-0.5 tabular-nums">
                    {inv.saleableKg.toLocaleString('en-IN')} saleable − {inv.allocatedKg.toLocaleString('en-IN')} alloc.
                  </div>
                </div>

                <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                  <div className="text-[12px] opacity-75">Active Reference Price</div>
                  <div className="font-headline text-[26px] font-bold tabular-nums mt-1">
                    {ws.settings?.referencePricePaise > 0
                      ? `${formatINR(ws.settings.referencePricePaise)}/kg`
                      : 'On request'}
                  </div>
                  <div className="text-[12px] opacity-75 mt-0.5">Scheduled Deliveries: {sales.scheduledDeliveriesCount}</div>
                </div>
              </div>

              {/* Vendor vs Customer Sales + 5 TPD Production Snapshot */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                  <div className="text-[12px] opacity-75">Vendor Portal CBG Sales</div>
                  <div className="font-headline text-[22px] font-bold text-primary-cta dark:text-hero-mint tabular-nums mt-1">
                    {formatINR(sales.vendorSalesPaise || 0)}
                  </div>
                  <div className="text-[12px] opacity-75 mt-0.5 tabular-nums">
                    {(sales.vendorVolumeKg || 0).toLocaleString('en-IN')} kg across {sales.vendorOrdersCount || 0} vendor orders
                  </div>
                </div>

                <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                  <div className="text-[12px] opacity-75">Customer Portal CBG Sales</div>
                  <div className="font-headline text-[22px] font-bold tabular-nums mt-1">
                    {formatINR(sales.customerSalesPaise || 0)}
                  </div>
                  <div className="text-[12px] opacity-75 mt-0.5 tabular-nums">
                    {(sales.customerVolumeKg || 0).toLocaleString('en-IN')} kg across {sales.customerOrdersCount || 0} customer orders
                  </div>
                </div>

                {prodSum && (
                  <>
                    <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                      <div className="text-[12px] opacity-75">5 TPD Daily &amp; Monthly Production</div>
                      <div className="font-headline text-[22px] font-bold tabular-nums mt-1">
                        {prodSum.daily.actualKg.toLocaleString('en-IN')} kg{' '}
                        <span className="text-[13px] font-normal opacity-75">({prodSum.daily.utilizationPct}%)</span>
                      </div>
                      <div className="text-[12px] opacity-75 mt-0.5 tabular-nums">
                        Month MTD: {prodSum.monthly.actualKg.toLocaleString('en-IN')} kg ({prodSum.monthly.daysRecorded}d)
                      </div>
                    </div>

                    <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5 flex flex-col justify-between">
                      <div>
                        <div className="text-[12px] opacity-75">Yearly Production (2026)</div>
                        <div className="font-headline text-[22px] font-bold tabular-nums mt-1">
                          {prodSum.yearly.actualKg.toLocaleString('en-IN')} kg
                        </div>
                        <div className="text-[12px] opacity-75 mt-0.5 tabular-nums">
                          {prodSum.yearly.utilizationPct}% of {prodSum.yearly.targetKg.toLocaleString('en-IN')} kg nominal
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* All Sales Orders Summary Table + Public Enquiries */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg overflow-hidden">
                  <div className="px-6 py-4 border-b border-outline-variant dark:border-[#2A3B34] flex items-center justify-between">
                    <h2 className="font-title text-[16px] font-semibold">Recent Commercial Sales &amp; Orders (Customer + Vendor)</h2>
                    <button
                      type="button"
                      onClick={() => setTab('orders')}
                      className="text-[13px] font-medium text-primary-cta dark:text-hero-mint hover:underline"
                    >
                      Manage All Orders →
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-surface-container-low dark:bg-[#0B1714] border-b border-outline-variant dark:border-[#2A3B34]">
                        <tr>
                          <th className="px-4 py-3 text-[12px] font-semibold">Order</th>
                          <th className="px-4 py-3 text-[12px] font-semibold">Channel</th>
                          <th className="px-4 py-3 text-[12px] font-semibold">Buyer / Vendor</th>
                          <th className="px-4 py-3 text-[12px] font-semibold">Qty (kg)</th>
                          <th className="px-4 py-3 text-[12px] font-semibold">Amount</th>
                          <th className="px-4 py-3 text-[12px] font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[13px]">
                        {orders.map((o: any) => (
                          <tr key={o.id}>
                            <td className="px-4 py-3 font-mono font-medium">{o.orderRef}</td>
                            <td className="px-4 py-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                                  o.sourcePortal === 'VENDOR'
                                    ? 'bg-secondary-container text-on-secondary-container'
                                    : 'bg-surface-container text-on-surface'
                                }`}
                              >
                                {o.sourcePortal || 'CUSTOMER'}
                              </span>
                            </td>
                            <td className="px-4 py-3">{o.customerName}</td>
                            <td className="px-4 py-3 tabular-nums">{o.requestedKg.toLocaleString('en-IN')}</td>
                            <td className="px-4 py-3 tabular-nums font-semibold">{formatINR(o.totalPaise)}</td>
                            <td className="px-4 py-3">
                              <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container text-[11px] font-medium">
                                {o.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="lg:col-span-4 flex flex-col gap-4">
                  {/* WinCC Read-Only Card */}
                  {wincc && (
                    <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5 flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="font-label text-[12px] font-semibold text-primary-cta dark:text-hero-mint uppercase">
                          WinCC Unified (Read-Only)
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container text-[11px] font-mono">
                          SIMULATED
                        </span>
                      </div>
                      <div className="text-[22px] font-bold tabular-nums">
                        {wincc.dailyOutputKg.toLocaleString('en-IN')} kg{' '}
                        <span className="text-[13px] font-normal opacity-75">({wincc.utilizationPct}%)</span>
                      </div>
                      <div className="text-[13px] opacity-75">
                        CH4: {wincc.ch4PurityPct}% • Pressure: {wincc.storagePressureBar} bar • Quality: {wincc.quality}
                      </div>
                    </div>
                  )}

                  {/* Inbound Sales Enquiries */}
                  <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5 flex flex-col gap-3">
                    <h3 className="font-title text-[15px] font-semibold">
                      Public Website Enquiries ({ws.enquiries?.length || 0})
                    </h3>
                    {(ws.enquiries || []).length === 0 ? (
                      <p className="text-[13px] opacity-75">No public sales enquiries submitted yet.</p>
                    ) : (
                      <div className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[13px]">
                        {ws.enquiries.slice(0, 4).map((enq: any) => (
                          <div key={enq.id} className="py-2">
                            <div className="font-medium">{enq.companyName}</div>
                            <div className="text-[12px] opacity-75">
                              {enq.fullName} • {enq.enquiryType}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB: ORDERS APPROVAL */}
          {tab === 'orders' && (
            <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-4">
              <div>
                <h2 className="font-title text-[18px] font-semibold">Customer Orders Management</h2>
                <p className="text-[13px] opacity-75 mt-0.5">
                  Changing order status tracks commercial approval; update allocated inventory manually in the Inventory
                  tab to reconcile balances.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-surface-container-low dark:bg-[#0B1714] border-b border-outline-variant dark:border-[#2A3B34]">
                    <tr>
                      <th className="px-4 py-3 text-[13px] font-semibold">Order ID</th>
                      <th className="px-4 py-3 text-[13px] font-semibold">Customer</th>
                      <th className="px-4 py-3 text-[13px] font-semibold">Qty (kg)</th>
                      <th className="px-4 py-3 text-[13px] font-semibold">Delivery Date</th>
                      <th className="px-4 py-3 text-[13px] font-semibold">Ref Price</th>
                      <th className="px-4 py-3 text-[13px] font-semibold">Total</th>
                      <th className="px-4 py-3 text-[13px] font-semibold">Status</th>
                      <th className="px-4 py-3 text-[13px] font-semibold">Update</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[14px]">
                    {orders.map((o: any) => (
                      <tr key={o.id}>
                        <td className="px-4 py-3 font-mono font-medium">{o.orderRef}</td>
                        <td className="px-4 py-3">{o.customerName}</td>
                        <td className="px-4 py-3 tabular-nums">{o.requestedKg.toLocaleString('en-IN')} kg</td>
                        <td className="px-4 py-3 tabular-nums">{formatDateIN(o.deliveryDate)}</td>
                        <td className="px-4 py-3 tabular-nums">{formatINR(o.unitRatePaise)}/kg</td>
                        <td className="px-4 py-3 tabular-nums font-semibold">{formatINR(o.totalPaise)}</td>
                        <td className="px-4 py-3">
                          <select
                            value={orderStatusDraft[o.id] || o.status}
                            onChange={(e) => setOrderStatusDraft({ ...orderStatusDraft, [o.id]: e.target.value })}
                            className="px-2.5 py-1.5 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[13px]"
                          >
                            {[
                              'PENDING_VERIFICATION',
                              'RESERVED',
                              'CONFIRMED',
                              'DISPATCH_SCHEDULED',
                              'DISPATCHED',
                              'DELIVERED',
                              'REJECTED',
                            ].map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => handleOrderUpdate(o.id, o.status)}
                            className="px-4 py-1.5 bg-primary-cta hover:bg-primary text-white rounded-full text-[13px] font-medium"
                          >
                            Update
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB: INBOUND VENDOR DELIVERIES */}
          {tab === 'deliveries' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleScheduleDelivery}
                className="lg:col-span-4 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-4 self-start"
              >
                <h2 className="font-title text-[16px] font-semibold">Schedule Vendor Delivery</h2>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium">Active Vendor</span>
                  <select
                    value={delForm.organizationId}
                    onChange={(e) => setDelForm({ ...delForm, organizationId: e.target.value })}
                    className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[14px]"
                  >
                    {(ws?.vendors || []).map((v: any) => (
                      <option key={v.id} value={v.id}>
                        {v.legalName} ({v.code})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium">Feedstock Material *</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Press Mud & Paddy Straw"
                    value={delForm.material}
                    onChange={(e) => setDelForm({ ...delForm, material: e.target.value })}
                    className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[14px]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium">Quantity (kg)</span>
                    <input
                      type="number"
                      min={100}
                      value={delForm.quantityKg}
                      onChange={(e) => setDelForm({ ...delForm, quantityKg: Number(e.target.value) })}
                      className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[14px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium">Date</span>
                    <input
                      type="date"
                      value={delForm.scheduledDate}
                      onChange={(e) => setDelForm({ ...delForm, scheduledDate: e.target.value })}
                      className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[14px]"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full text-[14px] font-medium"
                >
                  Schedule Delivery
                </button>
              </form>

              <div className="lg:col-span-8 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg overflow-hidden">
                <div className="px-6 py-4 border-b border-outline-variant dark:border-[#2A3B34]">
                  <h2 className="font-title text-[16px] font-semibold">All Inbound Supplier Deliveries</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-surface-container-low dark:bg-[#0B1714] border-b border-outline-variant dark:border-[#2A3B34]">
                      <tr>
                        <th className="px-4 py-3 text-[12px] font-semibold">Delivery ID</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Vendor</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Material</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Qty (kg)</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Date</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Update Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[13px]">
                      {(ws?.deliveries || []).map((d: any) => (
                        <tr key={d.id}>
                          <td className="px-4 py-3 font-mono font-medium">{d.deliveryId}</td>
                          <td className="px-4 py-3">{d.vendorName}</td>
                          <td className="px-4 py-3">{d.material}</td>
                          <td className="px-4 py-3 tabular-nums">{d.quantityKg.toLocaleString('en-IN')}</td>
                          <td className="px-4 py-3 tabular-nums">{formatDateIN(d.scheduledDate)}</td>
                          <td className="px-4 py-3">
                            <select
                              value={d.status}
                              onChange={(e) => handleDeliveryStatus(d.id, e.target.value)}
                              className="px-2.5 py-1 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[13px]"
                            >
                              {['Scheduled', 'Received', 'Accepted', 'Rejected'].map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB: INVENTORY */}
          {tab === 'inventory' && inv && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSaveInventory}
                className="lg:col-span-6 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-4"
              >
                <h2 className="font-title text-[18px] font-semibold">Plant Capacity &amp; CBG Inventory</h2>
                <p className="text-[13px] opacity-75">
                  Allocated kg cannot exceed saleable kg. Unallocated balance = Saleable − Allocated.
                </p>
                <label className="flex flex-col gap-1">
                  <span className="text-[13px] font-medium">Design Capacity (TPD)</span>
                  <input
                    type="number"
                    min={1}
                    value={invForm.designCapacityTpd}
                    onChange={(e) => setInvForm({ ...invForm, designCapacityTpd: Number(e.target.value) })}
                    className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1">
                    <span className="text-[13px] font-medium">Saleable CBG (kg)</span>
                    <input
                      type="number"
                      min={0}
                      value={invForm.saleableKg}
                      onChange={(e) => setInvForm({ ...invForm, saleableKg: Number(e.target.value) })}
                      className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[13px] font-medium">Allocated CBG (kg)</span>
                    <input
                      type="number"
                      min={0}
                      value={invForm.allocatedKg}
                      onChange={(e) => setInvForm({ ...invForm, allocatedKg: Number(e.target.value) })}
                      className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714]"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  className="self-start px-6 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full text-[14px] font-medium"
                >
                  Save Inventory
                </button>
              </form>

              <div className="lg:col-span-6 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col justify-center gap-3">
                <div className="text-[13px] opacity-75">Live Unallocated Balance</div>
                <div className="font-headline text-[36px] font-bold text-primary-cta dark:text-hero-mint tabular-nums">
                  {Math.max(0, invForm.saleableKg - invForm.allocatedKg).toLocaleString('en-IN')} kg
                </div>
                <p className="text-[13px] opacity-75">
                  5 TPD baseline: 4,250 kg saleable − 2,000 kg allocated = 2,250 kg unallocated. When a Vendor or
                  Customer confirms CBG orders, allocated balance increases automatically via the Business Data Exchange.
                </p>
              </div>
            </div>
          )}

          {/* TAB: PRODUCTION & WINCC */}
          {tab === 'production' && (
            <div className="flex flex-col gap-6">
              {/* 5 TPD Daily / Monthly / Yearly Rollup Cards */}
              {prodSum && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                    <div className="text-[12px] opacity-75">Daily Production ({formatDateIN(prodSum.daily.date)})</div>
                    <div className="font-headline text-[26px] font-bold text-primary-cta dark:text-hero-mint tabular-nums mt-1">
                      {prodSum.daily.actualKg.toLocaleString('en-IN')} kg
                    </div>
                    <div className="text-[13px] opacity-75 mt-1 tabular-nums">
                      Target: {prodSum.daily.targetKg.toLocaleString('en-IN')} kg ({prodSum.daily.utilizationPct}%) • Uptime {prodSum.daily.uptimePct}%
                    </div>
                  </div>

                  <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                    <div className="text-[12px] opacity-75">Monthly Production ({prodSum.monthly.month})</div>
                    <div className="font-headline text-[26px] font-bold tabular-nums mt-1">
                      {prodSum.monthly.actualKg.toLocaleString('en-IN')} kg
                    </div>
                    <div className="text-[13px] opacity-75 mt-1 tabular-nums">
                      {prodSum.monthly.daysRecorded} days logged • Avg {prodSum.monthly.dailyAvgKg.toLocaleString('en-IN')} kg/day ({prodSum.monthly.utilizationPct}% of 1,50,000 kg)
                    </div>
                  </div>

                  <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-5">
                    <div className="text-[12px] opacity-75">Yearly Production ({prodSum.yearly.year})</div>
                    <div className="font-headline text-[26px] font-bold tabular-nums mt-1">
                      {prodSum.yearly.actualKg.toLocaleString('en-IN')} kg
                    </div>
                    <div className="text-[13px] opacity-75 mt-1 tabular-nums">
                      {prodSum.yearly.utilizationPct}% of {prodSum.yearly.targetKg.toLocaleString('en-IN')} kg annual capacity
                    </div>
                  </div>
                </div>
              )}

              <div className="p-4 rounded-lg border border-outline-variant dark:border-[#2A3B34] bg-surface-container-lowest dark:bg-[#13221D] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[13px]">
                  <ShieldAlert className="w-4 h-4 text-primary-cta dark:text-hero-mint" />
                  <span>
                    <strong>WinCC Unified Read-Only Monitor ({ws?.inventory?.designCapacityTpd || 5} TPD):</strong>{' '}
                    Live output {wincc?.dailyOutputKg?.toLocaleString('en-IN')} kg ({wincc?.utilizationPct}%). Simulator
                    controls test stale freeze &amp; replay quarantine.
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleSimControl(wincc?.quality === 'STALE' ? 'SET_GOOD' : 'SET_STALE')}
                    className="px-3.5 py-1.5 rounded-full border border-outline-variant dark:border-[#2A3B34] text-[12px] font-medium"
                  >
                    {wincc?.quality === 'STALE' ? 'Restore GOOD Telemetry' : 'Simulate Stale Telemetry'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSimControl('TEST_REPLAY')}
                    className="px-3.5 py-1.5 rounded-full border border-outline-variant dark:border-[#2A3B34] text-[12px] font-medium"
                  >
                    Test Replay Guard
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSaveProduction}
                  className="lg:col-span-4 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-4 self-start"
                >
                  <h2 className="font-title text-[16px] font-semibold">Enter Daily Production Record</h2>
                  <p className="text-[12px] opacity-75">
                    Saving the same date replaces the previous entry and recalculates Daily, Monthly, and Yearly totals.
                  </p>
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium">Production Date</span>
                    <input
                      type="date"
                      value={prodForm.date}
                      onChange={(e) => setProdForm({ ...prodForm, date: e.target.value })}
                      className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium">CBG Output (kg — 5 TPD nominal = 5,000 kg)</span>
                    <input
                      type="number"
                      min={0}
                      value={prodForm.cbgOutputKg}
                      onChange={(e) => setProdForm({ ...prodForm, cbgOutputKg: Number(e.target.value) })}
                      className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] font-medium">Plant Uptime (0–100%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.1}
                      value={prodForm.uptimePct}
                      onChange={(e) => setProdForm({ ...prodForm, uptimePct: Number(e.target.value) })}
                      className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714]"
                    />
                  </label>
                  <button
                    type="submit"
                    className="px-5 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full text-[14px] font-medium"
                  >
                    Save Daily Record
                  </button>
                </form>

                <div className="lg:col-span-8 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg overflow-hidden">
                  <div className="px-6 py-4 border-b border-outline-variant dark:border-[#2A3B34] flex items-center justify-between flex-wrap gap-3">
                    <h2 className="font-title text-[16px] font-semibold">Production Data Explorer</h2>
                    <div className="flex gap-1.5">
                      {(['daily', 'monthly', 'yearly'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setProdPeriod(p)}
                          className={`px-3.5 py-1 rounded-full text-[12px] font-medium capitalize border ${
                            prodPeriod === p
                              ? 'bg-primary-cta text-white border-primary-cta'
                              : 'border-outline-variant dark:border-[#2A3B34]'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  {prodPeriod === 'daily' && (
                    <div className="overflow-x-auto max-h-[420px]">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-surface-container-low dark:bg-[#0B1714] border-b border-outline-variant dark:border-[#2A3B34]">
                          <tr>
                            <th className="px-4 py-3 text-[13px] font-semibold">Date</th>
                            <th className="px-4 py-3 text-[13px] font-semibold">CBG Output (kg)</th>
                            <th className="px-4 py-3 text-[13px] font-semibold">5 TPD Utilization</th>
                            <th className="px-4 py-3 text-[13px] font-semibold">Uptime (%)</th>
                            <th className="px-4 py-3 text-[13px] font-semibold">Entered By</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[14px]">
                          {(ws?.production || []).map((p: any) => (
                            <tr key={p.date}>
                              <td className="px-4 py-2.5 font-mono">{formatDateIN(p.date)}</td>
                              <td className="px-4 py-2.5 tabular-nums font-medium">
                                {p.cbgOutputKg.toLocaleString('en-IN')} kg
                              </td>
                              <td className="px-4 py-2.5 tabular-nums">
                                {((p.cbgOutputKg / ((ws?.inventory?.designCapacityTpd || 5) * 1000)) * 100).toFixed(1)}%
                              </td>
                              <td className="px-4 py-2.5 tabular-nums">{p.uptimePct}%</td>
                              <td className="px-4 py-2.5 opacity-75">{p.enteredBy}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {prodPeriod === 'monthly' && prodSum && (
                    <div className="p-6 flex flex-col gap-4">
                      <div className="text-[14px] opacity-80">
                        2026 Monthly Output vs 5 TPD Capacity ({(prodSum.dailyNominalKg * 30).toLocaleString('en-IN')} kg / 30-day month)
                      </div>
                      <div className="grid grid-cols-12 gap-2 items-end h-44 pt-4 border-b border-outline-variant dark:border-[#2A3B34] pb-2">
                        {prodSum.monthlyBreakdown.map((m: any) => (
                          <div key={m.month} className="flex flex-col items-center gap-1 h-full justify-end">
                            <span className="text-[10px] font-mono opacity-75">{m.utilizationPct}%</span>
                            <div
                              className="w-full rounded-t bg-primary-cta dark:bg-hero-mint transition-all"
                              style={{ height: `${Math.min(100, Math.max(8, m.utilizationPct))}%` }}
                              title={`${m.label}: ${m.actualKg.toLocaleString('en-IN')} kg`}
                            />
                            <span className="text-[11px] font-mono">{m.label.slice(0, 3)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {prodPeriod === 'yearly' && prodSum && (
                    <div className="overflow-x-auto max-h-[420px]">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-surface-container-low dark:bg-[#0B1714] border-b border-outline-variant dark:border-[#2A3B34]">
                          <tr>
                            <th className="px-4 py-3 text-[13px] font-semibold">Month</th>
                            <th className="px-4 py-3 text-[13px] font-semibold">Days</th>
                            <th className="px-4 py-3 text-[13px] font-semibold">Actual CBG (kg)</th>
                            <th className="px-4 py-3 text-[13px] font-semibold">Target (kg)</th>
                            <th className="px-4 py-3 text-[13px] font-semibold">Utilization</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[13px]">
                          {prodSum.monthlyBreakdown.map((m: any) => (
                            <tr key={m.month}>
                              <td className="px-4 py-2.5 font-medium">{m.label}</td>
                              <td className="px-4 py-2.5 tabular-nums">{m.daysRecorded}</td>
                              <td className="px-4 py-2.5 tabular-nums font-semibold">
                                {m.actualKg.toLocaleString('en-IN')} kg
                              </td>
                              <td className="px-4 py-2.5 tabular-nums opacity-75">
                                {m.targetKg.toLocaleString('en-IN')} kg
                              </td>
                              <td className="px-4 py-2.5 tabular-nums">{m.utilizationPct}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: ACCOUNTS (CUSTOMERS, VENDORS & STAFF) */}
          {tab === 'accounts' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleCreateAccount}
                className="lg:col-span-4 bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-4 self-start"
              >
                <h2 className="font-title text-[16px] font-semibold">Create Account</h2>
                <div className="flex gap-2">
                  {(['CUSTOMER', 'VENDOR', 'STAFF'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setAccountGroup(g)}
                      className={`px-3 py-1.5 rounded-full text-[12px] font-medium border ${
                        accountGroup === g
                          ? 'bg-primary-cta text-white border-primary-cta'
                          : 'border-outline-variant dark:border-[#2A3B34]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  value={newAcct.fullName}
                  onChange={(e) => setNewAcct({ ...newAcct, fullName: e.target.value })}
                  className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[14px]"
                />
                {accountGroup !== 'STAFF' && (
                  <input
                    type="text"
                    placeholder="Company / Organization Name"
                    value={newAcct.companyName}
                    onChange={(e) => setNewAcct({ ...newAcct, companyName: e.target.value })}
                    className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[14px]"
                  />
                )}
                <input
                  type="email"
                  required
                  placeholder="Unique Email"
                  value={newAcct.email}
                  onChange={(e) => setNewAcct({ ...newAcct, email: e.target.value })}
                  className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[14px]"
                />
                <input
                  type="password"
                  required
                  minLength={12}
                  placeholder="Initial Password (min 12 chars)"
                  value={newAcct.password}
                  onChange={(e) => setNewAcct({ ...newAcct, password: e.target.value })}
                  className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] text-[14px]"
                />
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full text-[14px] font-medium"
                >
                  Create {accountGroup} Account
                </button>
              </form>

              <div className="lg:col-span-8 flex flex-col gap-4">
                <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg overflow-hidden">
                  <div className="px-6 py-4 border-b border-outline-variant dark:border-[#2A3B34]">
                    <h3 className="font-title text-[16px] font-semibold">Customers &amp; Vendors</h3>
                  </div>
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-surface-container-low dark:bg-[#0B1714] border-b border-outline-variant dark:border-[#2A3B34]">
                      <tr>
                        <th className="px-4 py-3 text-[12px] font-semibold">Name &amp; Organization</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Email</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Role</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Status</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[13px]">
                      {(ws?.commercialAccounts || []).map((a: any) => (
                        <tr key={a.id}>
                          <td className="px-4 py-3">
                            <div className="font-medium">{a.fullName}</div>
                            <div className="text-[12px] opacity-75">{a.organizationName}</div>
                          </td>
                          <td className="px-4 py-3 font-mono">{a.email}</td>
                          <td className="px-4 py-3">{a.role}</td>
                          <td className="px-4 py-3">{a.isActive ? 'Active' : 'Disabled'}</td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => handleToggleAccount('COMMERCIAL', a.id, a.isActive)}
                              className="px-3 py-1 rounded-full border border-outline-variant dark:border-[#2A3B34] text-[12px]"
                            >
                              {a.isActive ? 'Disable' : 'Enable'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg overflow-hidden">
                  <div className="px-6 py-4 border-b border-outline-variant dark:border-[#2A3B34]">
                    <h3 className="font-title text-[16px] font-semibold">Internal Staff &amp; Owner Accounts</h3>
                  </div>
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-surface-container-low dark:bg-[#0B1714] border-b border-outline-variant dark:border-[#2A3B34]">
                      <tr>
                        <th className="px-4 py-3 text-[12px] font-semibold">Name</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Email</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Role</th>
                        <th className="px-4 py-3 text-[12px] font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[13px]">
                      {(ws?.staffAccounts || []).map((s: any) => (
                        <tr key={s.id}>
                          <td className="px-4 py-3 font-medium">{s.fullName}</td>
                          <td className="px-4 py-3 font-mono">{s.email}</td>
                          <td className="px-4 py-3">{s.role}</td>
                          <td className="px-4 py-3">
                            {s.role !== 'OWNER_DIRECTOR' && (
                              <button
                                type="button"
                                onClick={() => handleToggleAccount('STAFF', s.id, s.isActive)}
                                className="px-3 py-1 rounded-full border border-outline-variant dark:border-[#2A3B34] text-[12px]"
                              >
                                {s.isActive ? 'Disable' : 'Enable'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB: SETTINGS */}
          {tab === 'settings' && (
            <form
              onSubmit={handleSaveSettings}
              className="max-w-lg bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-4"
            >
              <h2 className="font-title text-[18px] font-semibold">Company Commercial Settings</h2>
              <label className="flex flex-col gap-1">
                <span className="text-[13px] font-medium">Brand Name</span>
                <input
                  type="text"
                  value={settingsForm.brandName}
                  onChange={(e) => setSettingsForm({ ...settingsForm, brandName: e.target.value })}
                  className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[13px] font-medium">Commercial Support Email</span>
                <input
                  type="email"
                  value={settingsForm.supportEmail}
                  onChange={(e) => setSettingsForm({ ...settingsForm, supportEmail: e.target.value })}
                  className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[13px] font-medium">
                  Reference Price (paise/kg — e.g. 7200 for ₹72/kg, or 0 for &quot;On request&quot;)
                </span>
                <input
                  type="number"
                  min={0}
                  value={settingsForm.referencePricePaise}
                  onChange={(e) => setSettingsForm({ ...settingsForm, referencePricePaise: Number(e.target.value) })}
                  className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714] font-mono"
                />
              </label>
              <button
                type="submit"
                className="self-start px-6 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full text-[14px] font-medium"
              >
                Save Settings
              </button>
            </form>
          )}

          {/* TAB: ACTIVITY (LATEST 200 UTC) */}
          {tab === 'activity' && (
            <div className="bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg overflow-hidden">
              <div className="px-6 py-4 border-b border-outline-variant dark:border-[#2A3B34]">
                <h2 className="font-title text-[16px] font-semibold">Activity Log (Latest 200 Events — UTC)</h2>
              </div>
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low dark:bg-[#0B1714] border-b border-outline-variant dark:border-[#2A3B34]">
                  <tr>
                    <th className="px-4 py-3 text-[12px] font-semibold">UTC Timestamp</th>
                    <th className="px-4 py-3 text-[12px] font-semibold">Account</th>
                    <th className="px-4 py-3 text-[12px] font-semibold">Role</th>
                    <th className="px-4 py-3 text-[12px] font-semibold">Action</th>
                    <th className="px-4 py-3 text-[12px] font-semibold">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant dark:divide-[#2A3B34] text-[13px]">
                  {(ws?.activity || []).map((log: any) => (
                    <tr key={log.id}>
                      <td className="px-4 py-2.5 font-mono text-[12px]">{log.timestamp}</td>
                      <td className="px-4 py-2.5">{log.actorEmail}</td>
                      <td className="px-4 py-2.5 font-mono text-[12px]">{log.actorRole}</td>
                      <td className="px-4 py-2.5 font-mono">{log.action}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-mono ${
                            log.outcome === 'ALLOW'
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-error-container text-on-error-container'
                          }`}
                        >
                          {log.outcome}
                        </span>
                      </td>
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
              className="max-w-md bg-surface-container-lowest dark:bg-[#13221D] border border-outline-variant dark:border-[#2A3B34] rounded-lg p-6 flex flex-col gap-4"
            >
              <h2 className="font-title text-[18px] font-semibold">Change Owner Password</h2>
              <input
                type="password"
                required
                placeholder="Current password"
                value={pwdForm.currentPassword}
                onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714]"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="New password (min 8 chars)"
                value={pwdForm.newPassword}
                onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                className="px-3 py-2 border border-outline-variant dark:border-[#2A3B34] rounded-md bg-surface dark:bg-[#0B1714]"
              />
              <button
                type="submit"
                className="px-5 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full text-[14px] font-medium"
              >
                Update Owner Password
              </button>
            </form>
          )}
        </main>
      </div>
    </div>
  );
}
