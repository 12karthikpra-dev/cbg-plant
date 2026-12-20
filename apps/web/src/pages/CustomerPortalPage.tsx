import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  Clock,
  Download,
  FileText,
  LogOut,
  MapPin,
  MessageSquare,
  Plus,
  RefreshCw,
  ShoppingCart,
  Trash2,
  Truck,
} from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';
import {
  COMMERCIAL_API_URL,
  addDaysIndiaISO,
  commercialFetch,
  downloadProtectedFile,
  formatDateIN,
  formatINR,
  getCommercialSession,
  getTodayIndiaISO,
  setCommercialSession,
} from '../lib/api';
import {
  AlertBanner,
  Button,
  ConfirmDialog,
  DataTable,
  LoadingSkeleton,
  MetricCard,
  StatusBadge,
} from '../components/ui';

type Tab = 'overview' | 'order' | 'orders' | 'addresses' | 'quotations' | 'shipments' | 'support' | 'security';

export function CustomerPortalPage() {
  const navigate = useNavigate();
  const [session, setSession] = useState(() => getCommercialSession());
  const [tab, setTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'success' | 'error' | 'info' | 'warning'; message: string } | null>(null);

  const [orders, setOrders] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [shipments, setShipments] = useState<any[]>([]);
  const [quotations, setQuotations] = useState<any[]>([]);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loginHistory, setLoginHistory] = useState<any[]>([]);

  // Ordering workflow
  const defaultDate = useMemo(() => addDaysIndiaISO(getTodayIndiaISO(), 2), []);
  const [productSku, setProductSku] = useState('CBG-IS16087');
  const [quantityKg, setQuantityKg] = useState(500);
  const [deliveryMode, setDeliveryMode] = useState<'DELIVERY' | 'PICKUP'>('DELIVERY');
  const [deliveryDate, setDeliveryDate] = useState(defaultDate);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [availability, setAvailability] = useState<any | null>(null);
  const [activeReservation, setActiveReservation] = useState<any | null>(null);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [cancelOrderTarget, setCancelOrderTarget] = useState<any | null>(null);

  // Forms
  const [addrForm, setAddrForm] = useState({ label: '', line1: '', city: '', state: '', pincode: '', gstin: '' });
  const [quoteForm, setQuoteForm] = useState({ requestedKg: 2500, frequency: 'MONTHLY', notes: '' });
  const [ticketForm, setTicketForm] = useState({ subject: '', description: '', orderRef: '' });

  async function loadWorkspace() {
    if (!session?.token) return;
    setLoading(true);
    try {
      const [ordRes, invRes, shpRes, qteRes, adrRes, tktRes, notRes, sesRes] = await Promise.all([
        commercialFetch('/api/orders/me'),
        commercialFetch('/api/invoices/me'),
        commercialFetch('/api/shipments/me'),
        commercialFetch('/api/quotations/me'),
        commercialFetch('/api/addresses'),
        commercialFetch('/api/support/me'),
        commercialFetch('/api/notifications'),
        commercialFetch('/api/auth/sessions'),
      ]);
      setOrders(ordRes.orders || []);
      setInvoices(invRes.invoices || []);
      setShipments(shpRes.shipments || []);
      setQuotations(qteRes.quotations || []);
      setAddresses(adrRes.addresses || []);
      if (!selectedAddressId && adrRes.addresses?.[0]?.id) setSelectedAddressId(adrRes.addresses[0].id);
      setTickets(tktRes.tickets || []);
      setNotifications(notRes.notifications || []);
      setLoginHistory(sesRes.loginHistory || []);
    } catch (err) {
      setBanner({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadWorkspace();
  }, [session?.token]);

  useEffect(() => {
    if (!activeReservation?.expiresAt) {
      setCountdownSec(null);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.floor((new Date(activeReservation.expiresAt).getTime() - Date.now()) / 1000));
      setCountdownSec(rem);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeReservation?.expiresAt]);

  async function handleCheckAvailability(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setAvailability(null);
    try {
      const res = await commercialFetch('/api/availability/check', {
        method: 'POST',
        body: JSON.stringify({
          product: productSku,
          requested_kg: Number(quantityKg),
          delivery_date: deliveryDate,
          mode: deliveryMode,
        }),
      });
      setAvailability(res);
      if (res.decision !== 'OFFER_AVAILABLE') {
        setBanner({ tone: 'warning', message: res.reason || 'No commercial allocation available for selected date.' });
      }
    } catch (err) {
      setBanner({ tone: 'error', message: (err as Error).message });
    }
  }

  async function handleCreateReservation() {
    setBanner(null);
    try {
      const res = await commercialFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          productSku,
          requestedKg: Number(quantityKg),
          deliveryDate,
          deliveryMode,
          addressId: deliveryMode === 'DELIVERY' ? selectedAddressId || undefined : undefined,
        }),
      });
      setActiveReservation(res.order);
      setBanner({
        tone: 'success',
        message: `Reservation ${res.order.orderRef} locked for 15 minutes. Complete payment before timer expires.`,
      });
      await loadWorkspace();
    } catch (err) {
      setBanner({ tone: 'error', message: (err as Error).message });
    }
  }

  async function handleInitiatePayment(orderId: string, provider: 'RAZORPAY' | 'CASHFREE') {
    setBanner(null);
    try {
      const res = await commercialFetch('/api/payments/create', {
        method: 'POST',
        body: JSON.stringify({ orderId, provider }),
      });
      setBanner({
        tone: 'info',
        message: `Server payment order ${res.payment.providerOrderId} initialized via ${res.payment.provider}. Complete verification via gateway checkout.`,
      });
    } catch (err) {
      setBanner({ tone: 'error', message: (err as Error).message });
    }
  }

  async function handleCancelOrderConfirm() {
    if (!cancelOrderTarget) return;
    try {
      const res = await commercialFetch(`/api/orders/${cancelOrderTarget.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Buyer requested cancellation via portal' }),
      });
      setBanner({
        tone: 'success',
        message: `Order ${res.order.orderRef} updated (${res.order.status}). Commercial pool quantity restored.`,
      });
      setCancelOrderTarget(null);
      await loadWorkspace();
    } catch (err) {
      setBanner({ tone: 'error', message: (err as Error).message });
      setCancelOrderTarget(null);
    }
  }

  async function handleLogoutAll() {
    await commercialFetch('/api/auth/logout-all', { method: 'POST' }).catch(() => {});
    setCommercialSession(null);
    setSession(null);
    navigate('/login?portal=customer');
  }

  if (!session?.token || !['CUSTOMER', 'DEALER'].includes(session?.user?.role)) {
    return (
      <PublicLayout>
        <section className="py-16 bg-surface min-h-[70vh] flex items-center justify-center px-[5%]">
          <div className="max-w-lg w-full rounded-lg border border-outline-variant bg-white p-8 space-y-4 text-center">
            <h1 className="text-[22px] font-bold text-on-surface">Customer Portal Authentication Required</h1>
            <p className="text-[14px] text-on-surface-variant">
              Shared guest customer access has been retired for organization-level B2B security. Sign in or register an account to check allocation offers, lock 15-minute reservations, and download GST invoices.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Link to="/login?portal=customer">
                <Button>Sign In to Customer Account</Button>
              </Link>
              <Link to="/login?portal=customer&mode=register">
                <Button variant="outline">Register Organization</Button>
              </Link>
            </div>
          </div>
        </section>
      </PublicLayout>
    );
  }

  const activeOrdersCount = orders.filter((o) => !['COMPLETED', 'CANCELLED', 'RESERVATION_EXPIRED', 'REFUNDED'].includes(o.status)).length;
  const pendingPaymentOrders = orders.filter((o) => o.payment_status === 'PENDING' && !['CANCELLED', 'RESERVATION_EXPIRED'].includes(o.status));
  const totalSpendPaise = orders.filter((o) => o.payment_status === 'PAID').reduce((a, o) => a + Number(o.total_paise || 0), 0);

  return (
    <PublicLayout>
      <section className="py-8 bg-surface min-h-[82vh]">
        <div className="max-w-[1280px] mx-auto px-[5%] space-y-6">
          {/* Header */}
          <div className="rounded-lg border border-outline-variant bg-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-light-sage text-primary">
                  {session.organization?.code} • {session.user?.role}
                </span>
                <StatusBadge status={session.organization?.verificationStatus || 'APPROVED'} />
              </div>
              <h1 className="text-[22px] font-bold text-on-surface mt-1">
                {session.organization?.legalName} — B2B Customer Workspace
              </h1>
              <p className="text-[12px] text-on-surface-variant">
                Signed in as {session.user?.fullName} ({session.user?.email})
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={loadWorkspace} loading={loading}>
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  commercialFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
                  setCommercialSession(null);
                  setSession(null);
                  navigate('/login?portal=customer');
                }}
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </Button>
            </div>
          </div>

          {banner && <AlertBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />}

          {/* Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-outline-variant pb-3">
            {[
              ['overview', 'Dashboard'],
              ['order', 'Place CBG Order'],
              ['orders', `Orders & Invoices (${orders.length})`],
              ['addresses', `Saved Addresses (${addresses.length})`],
              ['quotations', 'Quotations'],
              ['shipments', `Deliveries (${shipments.length})`],
              ['support', `Support (${tickets.length})`],
              ['security', 'Security & Alerts'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id as Tab)}
                className={`px-3.5 py-2 rounded text-[13px] font-medium transition-colors ${
                  tab === id ? 'bg-primary text-white' : 'bg-white border border-outline-variant text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {loading && orders.length === 0 ? (
            <LoadingSkeleton rows={6} />
          ) : (
            <>
              {tab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <MetricCard label="Active Orders" value={activeOrdersCount} subtext="Reserved, confirmed or in transit" onClick={() => setTab('orders')} />
                    <MetricCard label="Pending Payments" value={pendingPaymentOrders.length} subtext="Awaiting gateway confirmation" onClick={() => setTab('orders')} />
                    <MetricCard label="Paid Purchases" value={formatINR(totalSpendPaise)} subtext={`${invoices.length} GST invoices issued`} />
                    <MetricCard label="Unread Notifications" value={notifications.filter((n) => n.status === 'UNREAD').length} subtext={`${tickets.length} support tickets`} onClick={() => setTab('security')} />
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-md border border-outline-variant bg-white p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[15px] font-semibold">Recent Orders</h3>
                        <Button size="sm" onClick={() => setTab('order')}>
                          <ShoppingCart className="w-3.5 h-3.5" /> New Order
                        </Button>
                      </div>
                      <DataTable
                        rows={orders.slice(0, 5)}
                        rowKey={(r) => r.id}
                        pageSize={5}
                        columns={[
                          { key: 'ref', header: 'Order Ref', render: (r) => <span className="font-mono font-semibold">{r.order_ref}</span> },
                          { key: 'qty', header: 'Qty (kg)', align: 'right', render: (r) => Number(r.requested_kg).toLocaleString('en-IN') },
                          { key: 'amt', header: 'Total', align: 'right', render: (r) => <span className="font-mono">{formatINR(r.total_paise)}</span> },
                          { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                        ]}
                      />
                    </div>

                    <div className="rounded-md border border-outline-variant bg-white p-5 space-y-3">
                      <h3 className="text-[15px] font-semibold flex items-center gap-2">
                        <Bell className="w-4 h-4 text-primary" /> Recent Notifications
                      </h3>
                      {notifications.length === 0 ? (
                        <p className="text-[13px] text-on-surface-variant">No alerts recorded yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {notifications.slice(0, 5).map((n) => (
                            <div key={n.id} className="rounded border border-outline-variant p-3 text-[13px]">
                              <div className="font-semibold text-on-surface">{n.title}</div>
                              <div className="text-on-surface-variant text-[12px] mt-0.5">{n.body}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'order' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form onSubmit={handleCheckAvailability} className="lg:col-span-6 rounded-md border border-outline-variant bg-white p-6 space-y-4">
                    <h2 className="text-[17px] font-semibold">1. Configure Supply &amp; Check Availability</h2>
                    <label className="block space-y-1">
                      <span className="text-[13px] font-medium">Product</span>
                      <select
                        value={productSku}
                        onChange={(e) => setProductSku(e.target.value)}
                        className="w-full h-10 px-3 rounded border border-outline-variant text-[14px] bg-white"
                      >
                        <option value="CBG-IS16087">Compressed Biogas (CBG-IS16087 — 250 bar)</option>
                      </select>
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-[13px] font-medium">Quantity (kg)</span>
                        <input
                          type="number"
                          min={50}
                          max={10000}
                          step={50}
                          value={quantityKg}
                          onChange={(e) => setQuantityKg(Number(e.target.value))}
                          className="w-full h-10 px-3 rounded border border-outline-variant font-mono text-[14px]"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[13px] font-medium">Preferred Date (IST)</span>
                        <input
                          type="date"
                          value={deliveryDate}
                          min={getTodayIndiaISO()}
                          onChange={(e) => setDeliveryDate(e.target.value)}
                          className="w-full h-10 px-3 rounded border border-outline-variant font-mono text-[14px]"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-[13px] font-medium">Fulfillment Mode</span>
                        <select
                          value={deliveryMode}
                          onChange={(e) => setDeliveryMode(e.target.value as 'DELIVERY' | 'PICKUP')}
                          className="w-full h-10 px-3 rounded border border-outline-variant text-[14px] bg-white"
                        >
                          <option value="DELIVERY">Cascade Delivery</option>
                          <option value="PICKUP">Ex-Works Plant Pickup</option>
                        </select>
                      </label>
                      {deliveryMode === 'DELIVERY' && (
                        <label className="block space-y-1">
                          <span className="text-[13px] font-medium">Saved Address</span>
                          <select
                            value={selectedAddressId}
                            onChange={(e) => setSelectedAddressId(e.target.value)}
                            className="w-full h-10 px-3 rounded border border-outline-variant text-[14px] bg-white"
                          >
                            <option value="">Organization Default</option>
                            {addresses.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.label} ({a.city})
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                    <Button type="submit" className="w-full">
                      Check Commercial Availability &amp; Price
                    </Button>
                  </form>

                  <div className="lg:col-span-6 rounded-md border border-outline-variant bg-white p-6 space-y-4">
                    <h2 className="text-[17px] font-semibold">2. Transparent Price Breakdown &amp; 15-Min Hold</h2>
                    {availability?.decision === 'OFFER_AVAILABLE' ? (
                      <div className="space-y-4">
                        <div className="rounded bg-surface border border-outline-variant p-4 space-y-2 text-[13px]">
                          <div className="flex justify-between">
                            <span>Product Rate ({availability.pricing.rateSource})</span>
                            <span className="font-mono">{formatINR(availability.pricing.unitRatePaise)} / kg</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Subtotal ({availability.pricing.quantityKg} kg)</span>
                            <span className="font-mono">{formatINR(availability.pricing.subtotalPaise)}</span>
                          </div>
                          {availability.pricing.discountPaise > 0 && (
                            <div className="flex justify-between text-success">
                              <span>Volume Discount</span>
                              <span className="font-mono">-{formatINR(availability.pricing.discountPaise)}</span>
                            </div>
                          )}
                          <div className="flex justify-between">
                            <span>Cascade Freight</span>
                            <span className="font-mono">{formatINR(availability.pricing.freightPaise)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>GST ({(availability.pricing.gstRateBps / 100).toFixed(1)}%)</span>
                            <span className="font-mono">{formatINR(availability.pricing.taxPaise)}</span>
                          </div>
                          <div className="border-t border-outline-variant pt-2 flex justify-between font-bold text-[15px] text-primary">
                            <span>Final Payable</span>
                            <span className="font-mono">{formatINR(availability.pricing.totalPaise)}</span>
                          </div>
                        </div>
                        <Button className="w-full" onClick={handleCreateReservation}>
                          Lock 15-Minute Commercial Reservation
                        </Button>
                      </div>
                    ) : (
                      <p className="text-[13px] text-on-surface-variant">
                        Submit delivery parameters on the left to inspect authoritative pricing and availability.
                      </p>
                    )}

                    {activeReservation && (
                      <div className="rounded border border-primary/30 bg-light-sage/50 p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold text-primary">{activeReservation.orderRef}</span>
                          {countdownSec !== null && (
                            <span className="inline-flex items-center gap-1 font-mono text-[12px] text-warning font-semibold">
                              <Clock className="w-3.5 h-3.5" />
                              {Math.floor(countdownSec / 60)}m {String(countdownSec % 60).padStart(2, '0')}s remaining
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" onClick={() => handleInitiatePayment(activeReservation.id, 'RAZORPAY')}>
                            Pay via Razorpay
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => handleInitiatePayment(activeReservation.id, 'CASHFREE')}>
                            Pay via Cashfree
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'orders' && (
                <div className="space-y-6">
                  <div className="rounded-md border border-outline-variant bg-white p-5 space-y-4">
                    <h2 className="text-[16px] font-semibold">Order History &amp; Lifecycle Actions</h2>
                    <DataTable
                      rows={orders}
                      rowKey={(r) => r.id}
                      searchText={(r) => `${r.order_ref} ${r.status} ${r.product_name}`}
                      columns={[
                        { key: 'ref', header: 'Order Ref', render: (r) => <span className="font-mono font-semibold">{r.order_ref}</span> },
                        { key: 'date', header: 'Delivery Date', render: (r) => formatDateIN(r.delivery_date) },
                        { key: 'qty', header: 'Quantity', align: 'right', render: (r) => `${r.requested_kg} kg` },
                        { key: 'tot', header: 'Total Payable', align: 'right', render: (r) => <span className="font-mono">{formatINR(r.total_paise)}</span> },
                        { key: 'pay', header: 'Payment', render: (r) => <StatusBadge status={r.payment_status} /> },
                        { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                        {
                          key: 'act',
                          header: 'Actions',
                          render: (r) => (
                            <div className="flex gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setProductSku(r.product_sku || 'CBG-IS16087');
                                  setQuantityKg(Number(r.requested_kg));
                                  setDeliveryMode(r.delivery_mode || 'DELIVERY');
                                  setTab('order');
                                }}
                              >
                                Reorder
                              </Button>
                              {['RESERVED', 'PAYMENT_PENDING', 'CONFIRMED'].includes(r.status) && (
                                <Button size="sm" variant="danger" onClick={() => setCancelOrderTarget(r)}>
                                  Cancel
                                </Button>
                              )}
                            </div>
                          ),
                        },
                      ]}
                    />
                  </div>

                  <div className="rounded-md border border-outline-variant bg-white p-5 space-y-4">
                    <h2 className="text-[16px] font-semibold">GST Tax Invoices</h2>
                    <DataTable
                      rows={invoices}
                      rowKey={(r) => r.id}
                      columns={[
                        { key: 'ref', header: 'Invoice Ref', render: (r) => <span className="font-mono font-semibold">{r.invoice_ref}</span> },
                        { key: 'ord', header: 'Order', render: (r) => r.order_ref },
                        { key: 'kg', header: 'Billed Qty', align: 'right', render: (r) => `${r.billable_kg} kg` },
                        { key: 'tot', header: 'Invoice Total', align: 'right', render: (r) => <span className="font-mono">{formatINR(r.total_paise)}</span> },
                        {
                          key: 'dl',
                          header: 'PDF',
                          render: (r) => (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                downloadProtectedFile(COMMERCIAL_API_URL, `/api/invoices/${r.id}/pdf`, session.token, `${r.invoice_ref}.pdf`)
                              }
                            >
                              <Download className="w-3.5 h-3.5" /> PDF
                            </Button>
                          ),
                        },
                      ]}
                    />
                  </div>
                </div>
              )}

              {tab === 'addresses' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await commercialFetch('/api/addresses', { method: 'POST', body: JSON.stringify(addrForm) });
                      setAddrForm({ label: '', line1: '', city: '', state: '', pincode: '', gstin: '' });
                      setBanner({ tone: 'success', message: 'Delivery address saved.' });
                      await loadWorkspace();
                    }}
                    className="lg:col-span-5 rounded-md border border-outline-variant bg-white p-5 space-y-3"
                  >
                    <h3 className="text-[15px] font-semibold flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-primary" /> Add Delivery Location
                    </h3>
                    <input required placeholder="Label (e.g. Chakan Plant Gate 2)" value={addrForm.label} onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant text-[13px]" />
                    <input required placeholder="Street / Plot Address" value={addrForm.line1} onChange={(e) => setAddrForm({ ...addrForm, line1: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant text-[13px]" />
                    <div className="grid grid-cols-3 gap-2">
                      <input required placeholder="City" value={addrForm.city} onChange={(e) => setAddrForm({ ...addrForm, city: e.target.value })} className="h-9 px-2.5 rounded border border-outline-variant text-[13px]" />
                      <input required placeholder="State" value={addrForm.state} onChange={(e) => setAddrForm({ ...addrForm, state: e.target.value })} className="h-9 px-2.5 rounded border border-outline-variant text-[13px]" />
                      <input required placeholder="PIN" value={addrForm.pincode} onChange={(e) => setAddrForm({ ...addrForm, pincode: e.target.value })} className="h-9 px-2.5 rounded border border-outline-variant font-mono text-[13px]" />
                    </div>
                    <input placeholder="Site GSTIN (optional)" value={addrForm.gstin} onChange={(e) => setAddrForm({ ...addrForm, gstin: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant font-mono text-[13px]" />
                    <Button type="submit" className="w-full">
                      <Plus className="w-4 h-4" /> Save Delivery Site
                    </Button>
                  </form>
                  <div className="lg:col-span-7 space-y-3">
                    {addresses.map((a) => (
                      <div key={a.id} className="rounded-md border border-outline-variant bg-white p-4 flex items-center justify-between">
                        <div>
                          <div className="font-semibold text-[14px]">{a.label}</div>
                          <div className="text-[13px] text-on-surface-variant">
                            {a.line1}, {a.city}, {a.state} — {a.pincode}
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            await commercialFetch(`/api/addresses/${a.id}`, { method: 'DELETE' });
                            await loadWorkspace();
                          }}
                        >
                          <Trash2 className="w-4 h-4 text-error" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'quotations' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await commercialFetch('/api/quotations', { method: 'POST', body: JSON.stringify(quoteForm) });
                      setBanner({ tone: 'success', message: 'Formal commercial quotation generated.' });
                      await loadWorkspace();
                    }}
                    className="lg:col-span-4 rounded-md border border-outline-variant bg-white p-5 space-y-3"
                  >
                    <h3 className="text-[15px] font-semibold flex items-center gap-2">
                      <FileText className="w-4 h-4 text-primary" /> Request Commercial Quotation
                    </h3>
                    <input type="number" min={100} value={quoteForm.requestedKg} onChange={(e) => setQuoteForm({ ...quoteForm, requestedKg: Number(e.target.value) })} className="w-full h-9 px-3 rounded border border-outline-variant font-mono text-[13px]" />
                    <select value={quoteForm.frequency} onChange={(e) => setQuoteForm({ ...quoteForm, frequency: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant text-[13px] bg-white">
                      <option value="ONE_TIME">One-Time Spot Supply</option>
                      <option value="WEEKLY">Weekly Recurring</option>
                      <option value="MONTHLY">Monthly Contract</option>
                    </select>
                    <textarea rows={2} placeholder="Delivery site or cascade notes" value={quoteForm.notes} onChange={(e) => setQuoteForm({ ...quoteForm, notes: e.target.value })} className="w-full p-2.5 rounded border border-outline-variant text-[13px]" />
                    <Button type="submit" className="w-full">Generate Quotation</Button>
                  </form>
                  <div className="lg:col-span-8 rounded-md border border-outline-variant bg-white p-5">
                    <DataTable
                      rows={quotations}
                      rowKey={(r) => r.id}
                      columns={[
                        { key: 'ref', header: 'Quote Ref', render: (r) => <span className="font-mono font-semibold">{r.quote_ref}</span> },
                        { key: 'kg', header: 'Volume', align: 'right', render: (r) => `${r.requested_kg} kg` },
                        { key: 'rate', header: 'Quoted Rate', align: 'right', render: (r) => <span className="font-mono">{formatINR(r.quoted_rate_paise)}/kg</span> },
                        { key: 'tot', header: 'Total Est.', align: 'right', render: (r) => <span className="font-mono">{formatINR(r.total_paise)}</span> },
                        { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                      ]}
                    />
                  </div>
                </div>
              )}

              {tab === 'shipments' && (
                <div className="rounded-md border border-outline-variant bg-white p-5 space-y-4">
                  <h2 className="text-[16px] font-semibold flex items-center gap-2">
                    <Truck className="w-4 h-4 text-primary" /> Assigned Deliveries &amp; Proof Acknowledgement
                  </h2>
                  <DataTable
                    rows={shipments}
                    rowKey={(r) => r.id}
                    columns={[
                      { key: 'ref', header: 'Shipment Ref', render: (r) => <span className="font-mono font-semibold">{r.shipment_ref}</span> },
                      { key: 'ord', header: 'Order', render: (r) => r.order_ref },
                      { key: 'veh', header: 'Vehicle', render: (r) => r.vehicle_reg || 'Assigning' },
                      { key: 'st', header: 'Trip Status', render: (r) => <StatusBadge status={r.status} /> },
                      {
                        key: 'ack',
                        header: 'Acknowledge',
                        render: (r) =>
                          r.status !== 'DELIVERED' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                await commercialFetch(`/api/shipments/${r.id}/acknowledge`, { method: 'POST' });
                                setBanner({ tone: 'success', message: `Delivery acknowledged for ${r.shipment_ref}.` });
                                await loadWorkspace();
                              }}
                            >
                              Confirm Receipt
                            </Button>
                          ) : (
                            <span className="text-[12px] text-success font-medium">Completed</span>
                          ),
                      },
                    ]}
                  />
                </div>
              )}

              {tab === 'support' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await commercialFetch('/api/support', { method: 'POST', body: JSON.stringify(ticketForm) });
                      setTicketForm({ subject: '', description: '', orderRef: '' });
                      setBanner({ tone: 'success', message: 'Support ticket created.' });
                      await loadWorkspace();
                    }}
                    className="lg:col-span-5 rounded-md border border-outline-variant bg-white p-5 space-y-3"
                  >
                    <h3 className="text-[15px] font-semibold flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-primary" /> Raise Commercial Ticket
                    </h3>
                    <input required placeholder="Subject" value={ticketForm.subject} onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant text-[13px]" />
                    <input placeholder="Order Ref (optional)" value={ticketForm.orderRef} onChange={(e) => setTicketForm({ ...ticketForm, orderRef: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant font-mono text-[13px]" />
                    <textarea required rows={3} placeholder="Describe delivery, billing, or documentation question..." value={ticketForm.description} onChange={(e) => setTicketForm({ ...ticketForm, description: e.target.value })} className="w-full p-2.5 rounded border border-outline-variant text-[13px]" />
                    <Button type="submit" className="w-full">Submit Ticket</Button>
                  </form>
                  <div className="lg:col-span-7 rounded-md border border-outline-variant bg-white p-5">
                    <DataTable
                      rows={tickets}
                      rowKey={(r) => r.id}
                      columns={[
                        { key: 'sub', header: 'Subject', render: (r) => <span className="font-medium">{r.subject}</span> },
                        { key: 'ord', header: 'Order Ref', render: (r) => r.order_ref || '—' },
                        { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                        { key: 'dt', header: 'Opened', render: (r) => formatDateIN(r.created_at) },
                      ]}
                    />
                  </div>
                </div>
              )}

              {tab === 'security' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="rounded-md border border-outline-variant bg-white p-5 space-y-4">
                    <h3 className="text-[15px] font-semibold">Recent Account Login Activity</h3>
                    <DataTable
                      rows={loginHistory}
                      rowKey={(r) => r.id}
                      pageSize={6}
                      columns={[
                        { key: 'dt', header: 'Timestamp', render: (r) => formatDateIN(r.created_at) },
                        { key: 'ip', header: 'IP', render: (r) => <span className="font-mono text-[12px]">{r.ip_address || 'local'}</span> },
                        { key: 'out', header: 'Outcome', render: (r) => <StatusBadge status={r.outcome} /> },
                      ]}
                    />
                    <Button variant="danger" onClick={handleLogoutAll}>
                      Revoke All Active Sessions (Logout All Devices)
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(cancelOrderTarget)}
        title={`Cancel Order ${cancelOrderTarget?.order_ref || ''}?`}
        message="Cancelling restores your reserved or committed CBG quantity back to the commercial allocation pool. Paid orders enter REFUND_PENDING until confirmed by the payment gateway."
        confirmLabel="Confirm Cancellation"
        danger
        onConfirm={handleCancelOrderConfirm}
        onCancel={() => setCancelOrderTarget(null)}
      />
    </PublicLayout>
  );
}
