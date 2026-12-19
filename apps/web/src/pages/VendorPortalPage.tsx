import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  LogOut,
  FileCheck,
  Truck,
  Sprout,
  CheckCircle2,
  LayoutDashboard,
  LifeBuoy,
  KeyRound,
  AlertCircle,
  ShoppingBag,
} from 'lucide-react';
import { BrandLogo, COMPANY_NAME } from '../components/PublicLayout';
import {
  commercialFetch,
  formatDateIN,
  formatINR,
  getCommercialSession,
  setCommercialSession,
} from '../lib/api';

export function VendorPortalPage() {
  const navigate = useNavigate();
  const session = getCommercialSession();
  const role: string = session?.user?.role || '';

  const [tab, setTab] = useState<'overview' | 'cbg' | 'deliveries' | 'support' | 'password'>('cbg');
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [vendorOrders, setVendorOrders] = useState<any[]>([]);
  const [vendorInvoices, setVendorInvoices] = useState<any[]>([]);
  const [supportEmail, setSupportEmail] = useState('sales@greengridbio.in');
  const [tickets, setTickets] = useState<any[]>([]);

  // Vendor CBG Requirement State (5 TPD commercial pool)
  const [reqKg, setReqKg] = useState(500);
  const [reqDate, setReqDate] = useState('2026-12-22');
  const [reqMode, setReqMode] = useState<'DELIVERY' | 'PICKUP'>('DELIVERY');
  const [offer, setOffer] = useState<any>(null);
  const [busyOrder, setBusyOrder] = useState(false);

  // Dealer / Transporter preserved state
  const [contracts, setContracts] = useState<any[]>([]);
  const [quotations, setQuotations] = useState<any[]>([]);
  const [trips, setTrips] = useState<any[]>([]);
  const [rfqKg, setRfqKg] = useState(5000);
  const [rfqFreq, setRfqFreq] = useState('WEEKLY');

  // Support & Password forms
  const [deliveryRef, setDeliveryRef] = useState('');
  const [supportNote, setSupportNote] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  async function loadRoleData() {
    try {
      const [tRes, voRes] = await Promise.all([
        commercialFetch('/api/support/me'),
        commercialFetch('/api/vendor/orders/me'),
      ]);
      setTickets(tRes.tickets || []);
      setVendorOrders(voRes.orders || []);
      setVendorInvoices(voRes.invoices || []);

      if (role === 'SUPPLIER') {
        const res = await commercialFetch('/api/supplier/deliveries');
        setDeliveries(res.deliveries || []);
        if (res.supportEmail) setSupportEmail(res.supportEmail);
      } else if (role === 'DEALER') {
        const res = await commercialFetch('/api/contracts/me');
        setContracts(res.contracts || []);
        setQuotations(res.quotations || []);
      } else if (role === 'TRANSPORTER') {
        const res = await commercialFetch('/api/transporter/trips');
        setTrips(res.trips || []);
      }
    } catch {
      // handled cleanly
    }
  }

  useEffect(() => {
    if (!session || !['DEALER', 'SUPPLIER', 'TRANSPORTER'].includes(role)) {
      navigate('/login?portal=vendor');
      return;
    }
    loadRoleData();
  }, [role]);

  async function handleCheckVendorOffer(e: React.FormEvent) {
    e.preventDefault();
    setBusyOrder(true);
    setFeedback(null);
    setOffer(null);
    try {
      const res = await commercialFetch('/api/availability/check', {
        method: 'POST',
        body: JSON.stringify({
          product: 'CBG-IS16087',
          requested_kg: Number(reqKg),
          delivery_date: reqDate,
          mode: reqMode,
        }),
      });
      setOffer(res);
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    } finally {
      setBusyOrder(false);
    }
  }

  async function handleConfirmVendorOrder() {
    setBusyOrder(true);
    setFeedback(null);
    try {
      const res = await commercialFetch('/api/vendor/orders', {
        method: 'POST',
        body: JSON.stringify({
          requestedKg: Number(reqKg),
          deliveryDate: reqDate,
          deliveryMode: reqMode,
          idempotencyKey: `vendor-ui-${Date.now()}-${reqKg}`,
        }),
      });
      setOffer(null);
      setFeedback({
        type: 'success',
        text: `Vendor CBG order ${res.order.orderRef} (${res.order.requestedKg} kg, ${formatINR(res.order.totalPaise)}) confirmed and synced to Admin Sales Dashboard.`,
      });
      await loadRoleData();
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    } finally {
      setBusyOrder(false);
    }
  }

  async function handleRequestQuote(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await commercialFetch('/api/quotations', {
        method: 'POST',
        body: JSON.stringify({ requestedKg: Number(rfqKg), frequency: rfqFreq }),
      });
      setFeedback({ type: 'success', text: `Quotation ${res.quotation.quoteRef} generated.` });
      await loadRoleData();
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleMarkDelivered(shipmentRef: string) {
    try {
      await commercialFetch(`/api/transporter/trips/${shipmentRef}/deliver`, { method: 'POST' });
      setFeedback({ type: 'success', text: `Proof of delivery recorded for ${shipmentRef}.` });
      await loadRoleData();
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleSupportRequest(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await commercialFetch('/api/support', {
        method: 'POST',
        body: JSON.stringify({
          subject: deliveryRef ? `Delivery Correction: ${deliveryRef}` : 'Vendor Commercial Support Query',
          description: supportNote,
        }),
      });
      setDeliveryRef('');
      setSupportNote('');
      setFeedback({ type: 'success', text: 'Support correction request submitted to commercial team.' });
      await loadRoleData();
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await commercialFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setFeedback({ type: 'success', text: res.message });
      setCurrentPassword('');
      setNewPassword('');
      setTimeout(() => {
        setCommercialSession(null);
        navigate('/login?portal=vendor');
      }, 1500);
    } catch (err) {
      setFeedback({ type: 'error', text: (err as Error).message });
    }
  }

  const statusBadge = (status: string) => {
    if (status === 'Accepted' || status === 'CONFIRMED') return 'bg-success-container text-on-success-container';
    if (status === 'Received') return 'bg-info-container text-on-info-container';
    if (status === 'Rejected' || status === 'REJECTED') return 'bg-error-container text-on-error-container';
    return 'bg-warning-container text-on-warning-container';
  };

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col">
      {/* Unified Deep Forest Header */}
      <header className="bg-[#051D19] text-white border-b border-white/10">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 h-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <Link to="/" className="flex items-center gap-2.5">
              <BrandLogo size={32} />
              <span className="font-display text-[16px] font-bold text-white">{COMPANY_NAME}</span>
            </Link>
            <span className="hidden sm:inline-block h-4 w-px bg-white/25" aria-hidden="true" />
            <span className="px-3 py-1 rounded-full bg-white/10 border border-white/15 text-hero-mint font-label text-[12px] font-medium">
              Vendor Portal • {role}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <div className="font-label text-[13px] font-semibold text-white">{session?.organization?.legalName}</div>
              <div className="font-mono text-[12px] text-white/70">{session?.organization?.code}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                setCommercialSession(null);
                navigate('/portals');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-white/25 bg-white/10 hover:bg-white/20 text-[13px] font-medium text-white transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-[5%] lg:px-8 py-8 flex flex-col gap-6">
        <div className="p-3.5 rounded-lg bg-surface-container-lowest border border-outline-variant text-[13px] text-on-surface-variant flex items-center justify-between flex-wrap gap-2">
          <span>
            <strong className="text-on-surface">Vendor Commercial Workspace:</strong> Request CBG requirements against
            approved commercial supply or review your assigned deliveries. Zero plant telemetry or internal stock counts
            exposed.
          </span>
          <span className="font-mono text-[12px] text-primary-cta">Commercial Allocation Connected</span>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-outline-variant pb-3">
          {[
            { id: 'cbg', label: `Take CBG / Orders (${vendorOrders.length})`, icon: ShoppingBag },
            { id: 'overview', label: 'Overview', icon: LayoutDashboard },
            {
              id: 'deliveries',
              label: role === 'SUPPLIER' ? `Inbound Deliveries (${deliveries.length})` : role === 'DEALER' ? 'Contracts & RFQ' : `Trips (${trips.length})`,
              icon: role === 'TRANSPORTER' ? Truck : Sprout,
            },
            { id: 'support', label: 'Support', icon: LifeBuoy },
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

        {/* TAB: TAKE CBG / VENDOR ORDERS */}
        {tab === 'cbg' && (
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleCheckVendorOffer}
                className="lg:col-span-6 bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-4"
              >
                <div>
                  <h2 className="font-title text-[18px] font-semibold">Place Vendor CBG Requirement</h2>
                  <p className="text-[13px] text-on-surface-variant mt-0.5">
                    Enter the CBG quantity required. Confirmed orders sync directly to the Admin Sales Dashboard.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1">
                    <span className="text-[13px] font-medium">Required CBG (kg)</span>
                    <input
                      type="number"
                      min={50}
                      max={5000}
                      step={50}
                      value={reqKg}
                      onChange={(e) => setReqKg(Number(e.target.value))}
                      className="px-3 py-2 border border-outline-variant rounded-md tabular-nums text-[15px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[13px] font-medium">Required Date</span>
                    <input
                      type="date"
                      value={reqDate}
                      onChange={(e) => setReqDate(e.target.value)}
                      className="px-3 py-2 border border-outline-variant rounded-md tabular-nums text-[15px]"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1">
                  <span className="text-[13px] font-medium">Dispatch Mode</span>
                  <select
                    value={reqMode}
                    onChange={(e) => setReqMode(e.target.value as 'DELIVERY' | 'PICKUP')}
                    className="px-3 py-2 border border-outline-variant rounded-md text-[14px]"
                  >
                    <option value="DELIVERY">Company Cascade Delivery (+₹2,500 Freight)</option>
                    <option value="PICKUP">Authorized PESO Cascade Pickup (₹0 Freight)</option>
                  </select>
                </label>

                <button
                  type="submit"
                  disabled={busyOrder}
                  className="px-6 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium disabled:opacity-60"
                >
                  {busyOrder ? 'Checking Commercial Pool...' : 'Check Commercial Availability'}
                </button>
              </form>

              <div className="lg:col-span-6 bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col justify-center">
                {!offer ? (
                  <div className="text-center text-[14px] text-on-surface-variant py-6">
                    Check commercial availability to get a server-priced offer for your vendor requirement.
                  </div>
                ) : offer.decision === 'OFFER_AVAILABLE' ? (
                  <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                      <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container text-[12px] font-medium">
                        OFFER AVAILABLE
                      </span>
                      <span className="font-mono text-[13px] text-on-surface-variant">{offer.offer_id}</span>
                    </div>
                    <div className="border border-outline-variant rounded-lg divide-y divide-outline-variant bg-surface text-[14px]">
                      <div className="px-4 py-2 flex justify-between">
                        <span className="text-on-surface-variant">Quantity &amp; Date</span>
                        <span className="font-medium tabular-nums">
                          {reqKg.toLocaleString('en-IN')} kg • {formatDateIN(offer.delivery_date)}
                        </span>
                      </div>
                      <div className="px-4 py-2 flex justify-between">
                        <span className="text-on-surface-variant">Rate + Freight + GST (5%)</span>
                        <span className="font-medium tabular-nums">
                          {formatINR(offer.unit_rate_paise)}/kg • Total {formatINR(offer.estimated_total_paise)}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyOrder}
                      onClick={handleConfirmVendorOrder}
                      className="px-6 py-3 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium"
                    >
                      Confirm &amp; Take CBG Requirement
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <span className="self-start px-3 py-1 rounded-full bg-warning-container text-on-warning-container text-[12px] font-medium">
                      REQUESTED DATE UNAVAILABLE
                    </span>
                    <p className="text-[14px]">{offer.message}</p>
                    {offer.alternative_date && (
                      <button
                        type="button"
                        onClick={() => setReqDate(offer.alternative_date)}
                        className="self-start px-4 py-2 rounded-full border border-primary-cta text-primary-cta text-[13px] font-medium"
                      >
                        Use Suggested Date ({formatDateIN(offer.alternative_date)})
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Vendor CBG Orders Table */}
            <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
              <div className="px-6 py-4 border-b border-outline-variant flex items-center justify-between">
                <h3 className="font-title text-[16px] font-semibold">My Vendor CBG Orders &amp; Invoices</h3>
                <span className="text-[13px] text-on-surface-variant">
                  Total Taken:{' '}
                  <strong className="tabular-nums text-on-surface">
                    {vendorOrders.reduce((s, o) => s + o.requestedKg, 0).toLocaleString('en-IN')} kg
                  </strong>
                </span>
              </div>
              {vendorOrders.length === 0 ? (
                <div className="p-6 text-[14px] text-on-surface-variant">
                  No CBG orders placed yet from this vendor account.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-surface-container-low border-b border-outline-variant">
                      <tr>
                        <th className="px-4 py-3 text-[13px] font-semibold">Order Ref</th>
                        <th className="px-4 py-3 text-[13px] font-semibold">Quantity (kg)</th>
                        <th className="px-4 py-3 text-[13px] font-semibold">Delivery Date</th>
                        <th className="px-4 py-3 text-[13px] font-semibold">Amount (INR)</th>
                        <th className="px-4 py-3 text-[13px] font-semibold">Invoice</th>
                        <th className="px-4 py-3 text-[13px] font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant text-[14px]">
                      {vendorOrders.map((o) => {
                        const inv = vendorInvoices.find((i) => i.orderId === o.id);
                        return (
                          <tr key={o.id}>
                            <td className="px-4 py-3 font-mono font-medium">{o.orderRef}</td>
                            <td className="px-4 py-3 tabular-nums">{o.requestedKg.toLocaleString('en-IN')} kg</td>
                            <td className="px-4 py-3 tabular-nums">{formatDateIN(o.deliveryDate)}</td>
                            <td className="px-4 py-3 tabular-nums font-semibold">{formatINR(o.totalPaise)}</td>
                            <td className="px-4 py-3 font-mono text-[13px]">{inv?.invoiceRef || '—'}</td>
                            <td className="px-4 py-3">
                              <span className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${statusBadge(o.status)}`}>
                                {o.status}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: OVERVIEW */}
        {tab === 'overview' && (
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
                <div className="text-[12px] text-on-surface-variant">CBG Orders Taken</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">{vendorOrders.length}</div>
              </div>
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
                <div className="text-[12px] text-on-surface-variant">CBG Volume Ordered</div>
                <div className="font-headline text-[24px] font-bold text-primary-cta tabular-nums mt-1">
                  {vendorOrders.reduce((s, o) => s + o.requestedKg, 0).toLocaleString('en-IN')} kg
                </div>
              </div>
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
                <div className="text-[12px] text-on-surface-variant">Total CBG Purchases</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">
                  {formatINR(vendorOrders.reduce((s, o) => s + o.totalPaise, 0))}
                </div>
              </div>
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
                <div className="text-[12px] text-on-surface-variant">Scheduled Inbound Deliveries</div>
                <div className="font-headline text-[24px] font-bold tabular-nums mt-1">
                  {deliveries.filter((d) => d.status === 'Scheduled').length}
                </div>
              </div>
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6">
              <h2 className="font-title text-[16px] font-semibold mb-3">Delivery Status Guide</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[13px]">
                {[
                  ['Scheduled', 'The owner has entered a planned delivery.'],
                  ['Received', 'The plant has recorded receipt. Acceptance is still pending.'],
                  ['Accepted', 'The plant has accepted the delivery.'],
                  ['Rejected', 'Contact commercial support about the decision.'],
                ].map(([st, desc]) => (
                  <div key={st} className="p-3 rounded-md border border-outline-variant bg-surface">
                    <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${statusBadge(st)}`}>
                      {st}
                    </span>
                    <p className="mt-2 text-on-surface-variant">{desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB: DELIVERIES / ROLE WORKSPACE */}
        {tab === 'deliveries' && (
          <>
            {role === 'SUPPLIER' && (
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-4">
                <div>
                  <h2 className="font-title text-[18px] font-semibold">Assigned Inbound Deliveries</h2>
                  <p className="text-[14px] text-on-surface-variant mt-0.5">
                    Vendors cannot edit a delivery or confirm its acceptance. Include the Delivery ID in Support if a
                    correction is needed before dispatch.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-surface-container-low border-b border-outline-variant">
                      <tr>
                        <th className="px-4 py-3 text-[13px] font-semibold">Delivery ID</th>
                        <th className="px-4 py-3 text-[13px] font-semibold">Vendor Name</th>
                        <th className="px-4 py-3 text-[13px] font-semibold">Material</th>
                        <th className="px-4 py-3 text-[13px] font-semibold">Quantity (kg)</th>
                        <th className="px-4 py-3 text-[13px] font-semibold">Date</th>
                        <th className="px-4 py-3 text-[13px] font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant text-[14px]">
                      {deliveries.map((d) => (
                        <tr key={d.id} className="hover:bg-surface-container-low">
                          <td className="px-4 py-3 font-mono font-medium">{d.deliveryId}</td>
                          <td className="px-4 py-3">{d.vendorName}</td>
                          <td className="px-4 py-3">{d.material}</td>
                          <td className="px-4 py-3 tabular-nums">{d.quantityKg.toLocaleString('en-IN')} kg</td>
                          <td className="px-4 py-3 tabular-nums">{formatDateIN(d.scheduledDate)}</td>
                          <td className="px-4 py-3">
                            <span className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${statusBadge(d.status)}`}>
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

            {role === 'DEALER' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleRequestQuote}
                  className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-4"
                >
                  <div className="flex items-center gap-2">
                    <FileCheck className="w-5 h-5 text-primary-cta" />
                    <h2 className="font-title text-[16px] font-semibold">Request Bulk Quotation</h2>
                  </div>
                  <label className="flex flex-col gap-1">
                    <span className="text-[13px] font-medium">Volume per Dispatch (kg)</span>
                    <input
                      type="number"
                      min={500}
                      step={500}
                      value={rfqKg}
                      onChange={(e) => setRfqKg(Number(e.target.value))}
                      className="px-3 py-2 border border-outline-variant rounded-md tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[13px] font-medium">Supply Frequency</span>
                    <select
                      value={rfqFreq}
                      onChange={(e) => setRfqFreq(e.target.value)}
                      className="px-3 py-2 border border-outline-variant rounded-md"
                    >
                      <option value="WEEKLY">Weekly Cascade Dispatch</option>
                      <option value="BIWEEKLY">Bi-Weekly Supply</option>
                      <option value="MONTHLY">Monthly Contract Schedule</option>
                    </select>
                  </label>
                  <button
                    type="submit"
                    className="px-5 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium"
                  >
                    Submit Bulk RFQ
                  </button>
                </form>

                <div className="lg:col-span-7 flex flex-col gap-4">
                  <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6">
                    <h3 className="font-title text-[16px] font-semibold mb-3">Active Contracts</h3>
                    {contracts.map((c) => (
                      <div key={c.id} className="border border-outline-variant rounded-md p-4 bg-surface flex justify-between items-center">
                        <div>
                          <div className="font-mono font-semibold text-[14px]">{c.contractRef}</div>
                          <div className="text-[13px] text-on-surface-variant">
                            Agreed {formatINR(c.agreedRatePaise)}/kg • {c.monthlyCommitmentKg.toLocaleString('en-IN')} kg/month
                          </div>
                        </div>
                        <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container text-[12px] font-medium">
                          {c.status}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6">
                    <h3 className="font-title text-[16px] font-semibold mb-3">Quotation History</h3>
                    <div className="divide-y divide-outline-variant">
                      {quotations.map((q) => (
                        <div key={q.id} className="py-2.5 flex justify-between text-[14px]">
                          <div>
                            <span className="font-mono font-medium">{q.quoteRef}</span> (v{q.version}) —{' '}
                            {q.requestedKg.toLocaleString('en-IN')} kg ({q.frequency})
                          </div>
                          <span className="font-medium text-primary-cta">{formatINR(q.quotedRatePaise)}/kg</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {role === 'TRANSPORTER' && (
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-4">
                <h2 className="font-title text-[18px] font-semibold">Assigned Cascade Shipments</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {trips.map((t) => (
                    <div key={t.shipmentRef} className="border border-outline-variant rounded-lg p-4 bg-surface flex flex-col gap-3">
                      <div className="flex justify-between items-center">
                        <span className="font-mono font-semibold">{t.shipmentRef}</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container text-[12px] font-medium">
                          {t.status}
                        </span>
                      </div>
                      <div className="text-[14px] text-on-surface-variant">
                        Order: <span className="font-mono text-on-surface">{t.orderRef}</span> • Vehicle:{' '}
                        <span className="font-mono text-on-surface">{t.vehicleNumber}</span>
                      </div>
                      {t.status !== 'DELIVERED' && (
                        <button
                          type="button"
                          onClick={() => handleMarkDelivered(t.shipmentRef)}
                          className="self-start px-5 py-2 bg-primary-cta hover:bg-primary text-white rounded-full text-[13px] font-medium"
                        >
                          Submit Proof of Delivery (POD)
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* TAB: SUPPORT */}
        {tab === 'support' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSupportRequest}
              className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-4"
            >
              <div>
                <h2 className="font-title text-[16px] font-semibold">Commercial Support</h2>
                <p className="text-[13px] text-on-surface-variant mt-1">
                  Support Email: <span className="font-mono text-primary-cta">{supportEmail}</span>
                </p>
              </div>
              <input
                type="text"
                placeholder="Delivery ID (e.g., DEL-2026-042)"
                value={deliveryRef}
                onChange={(e) => setDeliveryRef(e.target.value)}
                className="px-3 py-2 border border-outline-variant rounded-md text-[14px] font-mono"
              />
              <textarea
                rows={3}
                required
                placeholder="Describe weight, material, or date correction needed before dispatch..."
                value={supportNote}
                onChange={(e) => setSupportNote(e.target.value)}
                className="px-3 py-2 border border-outline-variant rounded-md text-[14px]"
              />
              <button
                type="submit"
                className="px-5 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium"
              >
                Send Correction Request
              </button>
            </form>
            <div className="lg:col-span-7 flex flex-col gap-3">
              {tickets.map((t) => (
                <div key={t.id} className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4">
                  <div className="flex justify-between items-center">
                    <span className="font-mono text-[13px] text-primary-cta">{t.id}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container text-[12px] font-medium">
                      {t.status}
                    </span>
                  </div>
                  <div className="font-title text-[15px] font-semibold mt-1">{t.subject}</div>
                  <p className="text-[14px] text-on-surface-variant mt-1">{t.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB: PASSWORD */}
        {tab === 'password' && (
          <form
            onSubmit={handleChangePassword}
            className="max-w-md bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-4"
          >
            <h2 className="font-title text-[18px] font-semibold">Change Vendor Password</h2>
            <p className="text-[13px] text-on-surface-variant">
              After updating your password, you will be signed out and prompted to sign in again.
            </p>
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
