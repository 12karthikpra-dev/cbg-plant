import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShoppingBag,
  FileText,
  Truck,
  LifeBuoy,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Clock,
  CreditCard,
} from 'lucide-react';
import { BrandLogo, COMPANY_NAME } from '../components/PublicLayout';
import {
  commercialFetch,
  formatDateIN,
  formatINR,
  getCommercialSession,
  setCommercialSession,
} from '../lib/api';

interface AvailabilityOffer {
  decision: 'OFFER_AVAILABLE' | 'REQUESTED_DATE_UNAVAILABLE';
  offer_id?: string;
  delivery_date: string;
  mode?: string;
  unit_rate_paise?: number;
  freight_paise?: number;
  tax_paise?: number;
  estimated_total_paise?: number;
  alternative_date?: string | null;
  message?: string;
}

export function CustomerPortalPage() {
  const navigate = useNavigate();
  const [session, setSession] = useState(getCommercialSession());
  const [tab, setTab] = useState<'buy' | 'orders' | 'tracking' | 'invoices' | 'support'>('buy');

  const [orders, setOrders] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [shipments, setShipments] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);

  // Buy CBG state
  const [qtyKg, setQtyKg] = useState(500);
  const [deliveryDate, setDeliveryDate] = useState('2026-12-22');
  const [mode, setMode] = useState<'DELIVERY' | 'PICKUP'>('DELIVERY');
  const [offer, setOffer] = useState<AvailabilityOffer | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Support ticket
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');

  async function refreshAll() {
    try {
      const [oRes, iRes, sRes, tRes] = await Promise.all([
        commercialFetch('/api/orders/me'),
        commercialFetch('/api/invoices/me'),
        commercialFetch('/api/shipments/me'),
        commercialFetch('/api/support/me'),
      ]);
      setOrders(oRes.orders || []);
      setInvoices(iRes.invoices || []);
      setShipments(sRes.shipments || []);
      setTickets(tRes.tickets || []);
    } catch {
      // ignore if session expired
    }
  }

  useEffect(() => {
    async function initPasswordlessCustomer() {
      const current = getCommercialSession();
      if (!current || (current.user?.role !== 'CUSTOMER' && current.user?.role !== 'DEALER')) {
        try {
          const guest = await commercialFetch('/api/auth/guest-customer', { method: 'POST' });
          setCommercialSession(guest);
          setSession(guest);
        } catch {
          return;
        }
      }
      await refreshAll();
    }
    initPasswordlessCustomer();
  }, []);

  async function handleCheckAvailability(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    setOffer(null);
    try {
      const res = await commercialFetch('/api/availability/check', {
        method: 'POST',
        body: JSON.stringify({
          product: 'CBG-IS16087',
          requested_kg: Number(qtyKg),
          delivery_date: deliveryDate,
          mode,
        }),
      });
      setOffer(res);
    } catch (err) {
      setStatusMsg({ type: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateReservation() {
    setBusy(true);
    setStatusMsg(null);
    try {
      const idempotencyKey = `web-${Date.now()}-${qtyKg}-${deliveryDate}`;
      const res = await commercialFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          productSku: 'CBG-IS16087',
          requestedKg: Number(qtyKg),
          deliveryDate,
          deliveryMode: mode,
          idempotencyKey,
        }),
      });
      setStatusMsg({
        type: 'success',
        text: `Reservation ${res.order.orderRef} created (15-min hold). Complete sandbox payment below to confirm.`,
      });
      setOffer(null);
      await refreshAll();
      setTab('orders');
    } catch (err) {
      setStatusMsg({ type: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleSandboxWebhookPay(orderId: string) {
    setBusy(true);
    setStatusMsg(null);
    try {
      const intent = await commercialFetch('/api/payments/create', {
        method: 'POST',
        body: JSON.stringify({ orderId }),
      });
      const confirmRes = await commercialFetch('/api/payments/webhook', {
        method: 'POST',
        headers: {
          'x-webhook-signature': intent.sandboxWebhookDemo.signature,
        },
        body: JSON.stringify(intent.sandboxWebhookDemo.payload),
      });
      setStatusMsg({
        type: 'success',
        text: `Signed webhook verified! Order ${confirmRes.order.orderRef} confirmed and invoice ${confirmRes.invoice.invoiceRef} issued.`,
      });
      await refreshAll();
    } catch (err) {
      setStatusMsg({ type: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    try {
      await commercialFetch('/api/support', {
        method: 'POST',
        body: JSON.stringify({ subject: ticketSubject, description: ticketDesc }),
      });
      setTicketSubject('');
      setTicketDesc('');
      await refreshAll();
      setStatusMsg({ type: 'success', text: 'Support ticket submitted.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: (err as Error).message });
    }
  }

  function logout() {
    setCommercialSession(null);
    navigate('/portals');
  }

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
            <span className="hidden sm:inline-block px-3 py-1 rounded-full bg-white/10 border border-white/15 text-hero-mint font-label text-[12px] font-medium">
              Customer Portal
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <div className="font-label text-[13px] font-semibold text-white">
                {session?.organization?.legalName}
              </div>
              <div className="font-mono text-[12px] text-white/70">
                {session?.organization?.code} • {session?.user?.fullName}
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-white/25 bg-white/10 hover:bg-white/20 text-[13px] font-medium text-white transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Portals Hub
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-[5%] lg:px-8 py-8 flex flex-col gap-6">
        {/* Commercial KPI Summary — Zero Plant Telemetry */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
            <div className="font-label text-[12px] font-medium text-on-surface-variant">Active Orders</div>
            <div className="font-headline text-[24px] font-bold text-on-surface tabular-nums mt-1">
              {orders.filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED').length}
            </div>
          </div>
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
            <div className="font-label text-[12px] font-medium text-on-surface-variant">Total Invoices Issued</div>
            <div className="font-headline text-[24px] font-bold text-on-surface tabular-nums mt-1">
              {invoices.length}
            </div>
          </div>
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
            <div className="font-label text-[12px] font-medium text-on-surface-variant">Scheduled Deliveries</div>
            <div className="font-headline text-[24px] font-bold text-on-surface tabular-nums mt-1">
              {shipments.filter((s) => s.status !== 'DELIVERED').length}
            </div>
          </div>
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5">
            <div className="font-label text-[12px] font-medium text-on-surface-variant">Account Status</div>
            <div className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-[13px] font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Verified Buyer
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-outline-variant pb-3">
          {[
            { id: 'buy', label: 'Buy CBG & Availability', icon: ShoppingBag },
            { id: 'orders', label: `My Orders (${orders.length})`, icon: Clock },
            { id: 'tracking', label: `Track Delivery (${shipments.length})`, icon: Truck },
            { id: 'invoices', label: `Invoices (${invoices.length})`, icon: FileText },
            { id: 'support', label: `Support (${tickets.length})`, icon: LifeBuoy },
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

        {statusMsg && (
          <div
            className={`p-4 rounded-lg border flex items-center gap-2 text-[14px] ${
              statusMsg.type === 'success'
                ? 'bg-success-container border-success/30 text-on-success-container'
                : 'bg-error-container border-error/30 text-on-error-container'
            }`}
          >
            {statusMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Tab: Buy CBG */}
        {tab === 'buy' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleCheckAvailability}
              className="lg:col-span-6 bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-4"
            >
              <div>
                <h2 className="font-title text-[18px] font-semibold text-on-surface">
                  Check Commercial CBG Availability
                </h2>
                <p className="font-body text-[14px] text-on-surface-variant mt-0.5">
                  Server-priced commercial offer against approved sales allocation. No plant stock counts exposed.
                </p>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-[13px] font-medium text-on-surface">Product</span>
                <input
                  type="text"
                  readOnly
                  value="Compressed Biogas (CBG) — IS 16087:2016"
                  className="px-3 py-2 bg-surface-container-low border border-outline-variant rounded-md text-[14px] text-on-surface"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[13px] font-medium text-on-surface">Requested Quantity (kg)</span>
                  <input
                    type="number"
                    min={50}
                    max={10000}
                    step={50}
                    value={qtyKg}
                    onChange={(e) => setQtyKg(Number(e.target.value))}
                    className="px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[15px] tabular-nums"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-[13px] font-medium text-on-surface">Delivery Date</span>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className="px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[15px] tabular-nums"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-[13px] font-medium text-on-surface">Fulfillment Mode</span>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'DELIVERY' | 'PICKUP')}
                  className="px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[14px]"
                >
                  <option value="DELIVERY">Company Cascade Delivery (+₹2,500 Freight)</option>
                  <option value="PICKUP">Authorized PESO Cascade Pickup (₹0 Freight)</option>
                </select>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center px-6 py-3 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium disabled:opacity-60 transition-colors"
              >
                {busy ? 'Checking Offer...' : 'Check Commercial Availability'}
              </button>
            </form>

            <div className="lg:col-span-6 bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col justify-between gap-4">
              {!offer ? (
                <div className="text-on-surface-variant text-[14px] my-auto text-center py-8">
                  Submit a quantity and date to receive a server-priced commercial offer.
                </div>
              ) : offer.decision === 'OFFER_AVAILABLE' ? (
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container font-label text-[12px] font-medium">
                      OFFER AVAILABLE
                    </span>
                    <span className="font-mono text-[13px] text-on-surface-variant">{offer.offer_id}</span>
                  </div>
                  <div className="border border-outline-variant rounded-lg divide-y divide-outline-variant bg-surface">
                    <div className="px-4 py-2.5 flex justify-between text-[14px]">
                      <span className="text-on-surface-variant">Quantity &amp; Date</span>
                      <span className="font-medium tabular-nums">
                        {qtyKg.toLocaleString('en-IN')} kg • {formatDateIN(offer.delivery_date)}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between text-[14px]">
                      <span className="text-on-surface-variant">Agreed Rate</span>
                      <span className="font-medium tabular-nums">{formatINR(offer.unit_rate_paise || 0)}/kg</span>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between text-[14px]">
                      <span className="text-on-surface-variant">Freight ({offer.mode})</span>
                      <span className="font-medium tabular-nums">{formatINR(offer.freight_paise || 0)}</span>
                    </div>
                    <div className="px-4 py-2.5 flex justify-between text-[14px]">
                      <span className="text-on-surface-variant">GST (5%)</span>
                      <span className="font-medium tabular-nums">{formatINR(offer.tax_paise || 0)}</span>
                    </div>
                    <div className="px-4 py-3 flex justify-between text-[16px] font-semibold bg-surface-container-lowest">
                      <span>Total Payable</span>
                      <span className="text-primary-cta tabular-nums">{formatINR(offer.estimated_total_paise || 0)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCreateReservation}
                    disabled={busy}
                    className="inline-flex items-center justify-center px-6 py-3 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium transition-colors"
                  >
                    Lock 15-Min Reservation &amp; Proceed to Payment
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <span className="self-start px-3 py-1 rounded-full bg-warning-container text-on-warning-container font-label text-[12px] font-medium">
                    REQUESTED DATE UNAVAILABLE
                  </span>
                  <p className="text-[14px] text-on-surface">{offer.message}</p>
                  {offer.alternative_date && (
                    <button
                      type="button"
                      onClick={() => setDeliveryDate(offer.alternative_date!)}
                      className="self-start px-4 py-2 rounded-full border border-primary-cta text-primary-cta font-label text-[13px] font-medium hover:bg-primary-container"
                    >
                      Use Suggested Date ({formatDateIN(offer.alternative_date)})
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab: My Orders */}
        {tab === 'orders' && (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-4 py-3 font-label text-[13px] font-semibold">Order Ref</th>
                    <th className="px-4 py-3 font-label text-[13px] font-semibold">Qty (kg)</th>
                    <th className="px-4 py-3 font-label text-[13px] font-semibold">Delivery Date</th>
                    <th className="px-4 py-3 font-label text-[13px] font-semibold">Total (INR)</th>
                    <th className="px-4 py-3 font-label text-[13px] font-semibold">Status</th>
                    <th className="px-4 py-3 font-label text-[13px] font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant text-[14px]">
                  {orders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-surface-container-low">
                      <td className="px-4 py-3 font-mono font-medium">{ord.orderRef}</td>
                      <td className="px-4 py-3 tabular-nums">{ord.requestedKg.toLocaleString('en-IN')} kg</td>
                      <td className="px-4 py-3 tabular-nums">{formatDateIN(ord.deliveryDate)}</td>
                      <td className="px-4 py-3 tabular-nums font-medium">{formatINR(ord.totalPaise)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                            ord.status === 'CONFIRMED' || ord.status === 'DELIVERED'
                              ? 'bg-success-container text-on-success-container'
                              : ord.status === 'RESERVED'
                                ? 'bg-warning-container text-on-warning-container'
                                : 'bg-surface-container text-on-surface-variant'
                          }`}
                        >
                          {ord.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {ord.status === 'RESERVED' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSandboxWebhookPay(ord.id)}
                            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-primary-cta text-white rounded-full text-[13px] font-medium hover:bg-primary"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Pay (Signed Webhook)
                          </button>
                        ) : (
                          <span className="text-[13px] text-on-surface-variant">{ord.paymentStatus}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab: Track Delivery */}
        {tab === 'tracking' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {shipments.map((shp) => (
              <div key={shp.id} className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-4">
                <div className="flex items-center justify-between border-b border-outline-variant pb-3">
                  <div>
                    <div className="font-mono text-[14px] font-semibold text-on-surface">{shp.shipmentRef}</div>
                    <div className="text-[13px] text-on-surface-variant">
                      Order {shp.orderRef} • Vehicle {shp.vehicleNumber}
                    </div>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-info-container text-on-info-container font-label text-[12px] font-medium">
                    {shp.status}
                  </span>
                </div>
                <ul className="flex flex-col gap-2.5">
                  {shp.milestones.map((m: any) => (
                    <li key={m.label} className="flex items-start gap-2.5 text-[14px]">
                      <CheckCircle2
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          m.completed ? 'text-primary-cta' : 'text-outline'
                        }`}
                      />
                      <div>
                        <div className={m.completed ? 'text-on-surface font-medium' : 'text-on-surface-variant'}>
                          {m.label}
                        </div>
                        {m.timestamp && (
                          <div className="font-mono text-[12px] text-on-surface-variant">{formatDateIN(m.timestamp)}</div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {/* Tab: Invoices */}
        {tab === 'invoices' && (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-4 py-3 font-label text-[13px] font-semibold">Invoice Ref</th>
                  <th className="px-4 py-3 font-label text-[13px] font-semibold">Order Ref</th>
                  <th className="px-4 py-3 font-label text-[13px] font-semibold">Billable Qty</th>
                  <th className="px-4 py-3 font-label text-[13px] font-semibold">GST</th>
                  <th className="px-4 py-3 font-label text-[13px] font-semibold">Total</th>
                  <th className="px-4 py-3 font-label text-[13px] font-semibold">Issued</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant text-[14px]">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-3 font-mono font-medium">{inv.invoiceRef}</td>
                    <td className="px-4 py-3 font-mono">{inv.orderRef}</td>
                    <td className="px-4 py-3 tabular-nums">{inv.billableKg.toLocaleString('en-IN')} kg</td>
                    <td className="px-4 py-3 tabular-nums">{formatINR(inv.gstPaise)}</td>
                    <td className="px-4 py-3 tabular-nums font-semibold">{formatINR(inv.totalPaise)}</td>
                    <td className="px-4 py-3 tabular-nums">{formatDateIN(inv.issuedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab: Support */}
        {tab === 'support' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleCreateTicket}
              className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-4"
            >
              <h2 className="font-title text-[16px] font-semibold">Raise Service Ticket</h2>
              <input
                type="text"
                required
                placeholder="Subject"
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                className="px-3 py-2 border border-outline-variant rounded-md text-[14px]"
              />
              <textarea
                rows={3}
                placeholder="Describe delivery, billing, or documentation query..."
                value={ticketDesc}
                onChange={(e) => setTicketDesc(e.target.value)}
                className="px-3 py-2 border border-outline-variant rounded-md text-[14px]"
              />
              <button
                type="submit"
                className="px-5 py-2.5 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium transition-colors"
              >
                Submit Support Ticket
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
      </main>
    </div>
  );
}
