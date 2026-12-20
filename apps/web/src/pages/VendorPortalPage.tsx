import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, FileCheck2, LogOut, RefreshCw, ShieldAlert, Truck, Warehouse } from 'lucide-react';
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
import { AlertBanner, Button, DataTable, LoadingSkeleton, MetricCard, StatusBadge } from '../components/ui';
import { EnterpriseChartCard } from '../components/charts/TelemetryChart';

export function VendorPortalPage() {
  const navigate = useNavigate();
  const [session, setSession] = useState(() => getCommercialSession());
  const role = session?.user?.role as string | undefined;
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'success' | 'error' | 'info' | 'warning'; message: string } | null>(null);

  // Dealer state
  const [dealerSummary, setDealerSummary] = useState<any | null>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [bulkQty, setBulkQty] = useState(2000);
  const [bulkDate, setBulkDate] = useState(addDaysIndiaISO(getTodayIndiaISO(), 2));
  const [bulkMode, setBulkMode] = useState<'DELIVERY' | 'PICKUP'>('DELIVERY');
  const [useCredit, setUseCredit] = useState(true);
  const [availOffer, setAvailOffer] = useState<any | null>(null);

  // Supplier state
  const [supplierDeliveries, setSupplierDeliveries] = useState<any[]>([]);
  const [supForm, setSupForm] = useState({
    poRef: 'PO-BIOMASS-2026',
    materialCategory: 'Paddy Straw & Press Mud',
    expectedKg: 12000,
    scheduledDate: addDaysIndiaISO(getTodayIndiaISO(), 1),
    vehicleReg: '',
  });

  // Transporter state
  const [trips, setTrips] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [vehForm, setVehForm] = useState({
    registrationNo: '',
    capacityKg: 3500,
    cascadeCount: 1,
    insuranceExpiry: addDaysIndiaISO(getTodayIndiaISO(), 180),
    fitnessExpiry: addDaysIndiaISO(getTodayIndiaISO(), 180),
    permitExpiry: addDaysIndiaISO(getTodayIndiaISO(), 180),
  });
  const [drvForm, setDrvForm] = useState({
    fullName: '',
    phone: '',
    licenseNo: '',
    licenseExpiry: addDaysIndiaISO(getTodayIndiaISO(), 365),
  });

  async function loadVendorWorkspace() {
    if (!session?.token || !role) return;
    setLoading(true);
    try {
      if (role === 'DEALER') {
        const [sum, ord, inv] = await Promise.all([
          commercialFetch('/api/dealer/summary'),
          commercialFetch('/api/orders/me'),
          commercialFetch('/api/invoices/me'),
        ]);
        setDealerSummary(sum);
        setOrders(ord.orders || []);
        setInvoices(inv.invoices || []);
      } else if (role === 'SUPPLIER') {
        const del = await commercialFetch('/api/supplier/deliveries');
        setSupplierDeliveries(del.deliveries || []);
      } else if (role === 'TRANSPORTER') {
        const [tr, fl] = await Promise.all([
          commercialFetch('/api/transporter/trips'),
          commercialFetch('/api/transporter/fleet'),
        ]);
        setTrips(tr.trips || []);
        setVehicles(fl.vehicles || []);
        setDrivers(fl.drivers || []);
      }
    } catch (err) {
      setBanner({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadVendorWorkspace();
  }, [session?.token, role]);

  const dealerChartData = useMemo(() => {
    return (dealerSummary?.monthlyAnalytics || []).map((m: any) => ({
      month: String(m.month || '').slice(0, 7),
      totalKg: Number(m.total_kg || 0),
    }));
  }, [dealerSummary]);

  if (!session?.token || !['DEALER', 'SUPPLIER', 'TRANSPORTER'].includes(role || '')) {
    return (
      <PublicLayout>
        <section className="py-16 bg-surface min-h-[70vh] flex items-center justify-center px-[5%]">
          <div className="max-w-lg w-full rounded-lg border border-outline-variant bg-white p-8 space-y-4 text-center">
            <h1 className="text-[22px] font-bold text-on-surface">Vendor Partner Sign-In Required</h1>
            <p className="text-[14px] text-on-surface-variant">
              Bulk Dealers, Feedstock Suppliers, and Authorized Transporters each receive a strictly scoped portal workspace based on their verified role.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Link to="/login?portal=vendor"><Button>Sign In as Vendor</Button></Link>
              <Link to="/login?portal=vendor&mode=register"><Button variant="outline">Register Vendor Organization</Button></Link>
            </div>
          </div>
        </section>
      </PublicLayout>
    );
  }

  return (
    <PublicLayout>
      <section className="py-8 bg-surface min-h-[82vh]">
        <div className="max-w-[1280px] mx-auto px-[5%] space-y-6">
          {/* Role Banner */}
          <div className="rounded-lg border border-outline-variant bg-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-secondary text-white">
                  {role === 'DEALER' && 'BULK DEALER PORTAL'}
                  {role === 'SUPPLIER' && 'FEEDSTOCK SUPPLIER PORTAL'}
                  {role === 'TRANSPORTER' && 'TRANSPORTER FLEET PORTAL'}
                </span>
                <StatusBadge status={session.organization?.verificationStatus || 'PENDING_REVIEW'} />
              </div>
              <h1 className="text-[22px] font-bold text-on-surface mt-1">{session.organization?.legalName}</h1>
              <p className="text-[12px] text-on-surface-variant">{session.user?.fullName} • {session.user?.email}</p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={loadVendorWorkspace} loading={loading}>
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  commercialFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
                  setCommercialSession(null);
                  setSession(null);
                  navigate('/login?portal=vendor');
                }}
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </Button>
            </div>
          </div>

          {banner && <AlertBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />}

          {loading && !dealerSummary && supplierDeliveries.length === 0 && trips.length === 0 ? (
            <LoadingSkeleton rows={6} />
          ) : (
            <>
              {/* ================================================================= */}
              {/* A. BULK DEALER WORKSPACE */}
              {/* ================================================================= */}
              {role === 'DEALER' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <MetricCard
                      label="Approved Credit Limit"
                      value={formatINR(dealerSummary?.organization?.credit_limit_paise || 0)}
                      subtext={`Used: ${formatINR(dealerSummary?.organization?.credit_used_paise || 0)}`}
                    />
                    <MetricCard
                      label="Active Contracts"
                      value={dealerSummary?.contracts?.length || 0}
                      subtext={dealerSummary?.contracts?.[0]?.contract_ref || 'Standard Dealer Tier'}
                    />
                    <MetricCard label="Bulk Orders" value={orders.length} subtext="Dealer-channel CBG orders" />
                    <MetricCard label="Invoices Issued" value={invoices.length} subtext="GST tax invoices" />
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-5 rounded-md border border-outline-variant bg-white p-5 space-y-4">
                      <h2 className="text-[16px] font-semibold">Bulk CBG Contract Ordering</h2>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-[12px] font-medium">Bulk Quantity (kg)</span>
                          <input type="number" min={100} max={10000} step={100} value={bulkQty} onChange={(e) => setBulkQty(Number(e.target.value))} className="w-full h-9 px-3 rounded border border-outline-variant font-mono text-[13px]" />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[12px] font-medium">Dispatch Date</span>
                          <input type="date" min={getTodayIndiaISO()} value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} className="w-full h-9 px-3 rounded border border-outline-variant font-mono text-[13px]" />
                        </label>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <select value={bulkMode} onChange={(e) => setBulkMode(e.target.value as 'DELIVERY' | 'PICKUP')} className="h-9 px-3 rounded border border-outline-variant text-[13px] bg-white">
                          <option value="DELIVERY">Cascade Delivery</option>
                          <option value="PICKUP">Ex-Works Pickup</option>
                        </select>
                        <label className="flex items-center gap-2 text-[12px]">
                          <input type="checkbox" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} />
                          Use Approved Credit Line
                        </label>
                      </div>
                      <Button
                        variant="outline"
                        className="w-full"
                        onClick={async () => {
                          try {
                            const res = await commercialFetch('/api/availability/check', {
                              method: 'POST',
                              body: JSON.stringify({ product: 'CBG-IS16087', requested_kg: bulkQty, delivery_date: bulkDate, mode: bulkMode }),
                            });
                            setAvailOffer(res);
                          } catch (err) {
                            setBanner({ tone: 'error', message: (err as Error).message });
                          }
                        }}
                      >
                        Check Commercial Pool &amp; Dealer Rate
                      </Button>
                      {availOffer?.decision === 'OFFER_AVAILABLE' && (
                        <div className="rounded bg-surface border border-outline-variant p-3.5 text-[13px] space-y-1.5">
                          <div className="flex justify-between">
                            <span>Rate ({availOffer.pricing.rateSource})</span>
                            <span className="font-mono font-semibold">{formatINR(availOffer.pricing.unitRatePaise)}/kg</span>
                          </div>
                          <div className="flex justify-between font-bold text-primary">
                            <span>Total Payable (incl. GST)</span>
                            <span className="font-mono">{formatINR(availOffer.pricing.totalPaise)}</span>
                          </div>
                          <Button
                            className="w-full mt-2"
                            onClick={async () => {
                              try {
                                const ord = await commercialFetch('/api/orders', {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    productSku: 'CBG-IS16087',
                                    requestedKg: bulkQty,
                                    deliveryDate: bulkDate,
                                    deliveryMode: bulkMode,
                                    useCredit,
                                  }),
                                });
                                setBanner({ tone: 'success', message: `Bulk order ${ord.order.orderRef} submitted (${ord.order.status}).` });
                                setAvailOffer(null);
                                await loadVendorWorkspace();
                              } catch (err) {
                                setBanner({ tone: 'error', message: (err as Error).message });
                              }
                            }}
                          >
                            Place Bulk Order
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="lg:col-span-7">
                      <EnterpriseChartCard
                        title="Monthly CBG Offtake Volume"
                        unit="kg"
                        dateRangeLabel="Last 12 Months"
                        dataSourceLabel="COMMERCIAL_ORDERS_LEDGER"
                        data={dealerChartData}
                        xKey="month"
                        series={[{ dataKey: 'totalKg', name: 'Purchased kg', color: '#124734' }]}
                      />
                    </div>
                  </div>

                  <div className="rounded-md border border-outline-variant bg-white p-5 space-y-3">
                    <h3 className="text-[15px] font-semibold">Dealer Orders &amp; Invoices</h3>
                    <DataTable
                      rows={orders}
                      rowKey={(r) => r.id}
                      columns={[
                        { key: 'ref', header: 'Order Ref', render: (r) => <span className="font-mono font-semibold">{r.order_ref}</span> },
                        { key: 'dt', header: 'Delivery Date', render: (r) => formatDateIN(r.delivery_date) },
                        { key: 'kg', header: 'Qty', align: 'right', render: (r) => `${r.requested_kg} kg` },
                        { key: 'tot', header: 'Payable', align: 'right', render: (r) => <span className="font-mono">{formatINR(r.total_paise)}</span> },
                        { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                      ]}
                    />
                    {invoices.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-2">
                        {invoices.slice(0, 5).map((inv) => (
                          <Button
                            key={inv.id}
                            size="sm"
                            variant="outline"
                            onClick={() => downloadProtectedFile(COMMERCIAL_API_URL, `/api/invoices/${inv.id}/pdf`, session.token, `${inv.invoice_ref}.pdf`)}
                          >
                            <Download className="w-3.5 h-3.5" /> {inv.invoice_ref}.pdf
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ================================================================= */}
              {/* B. FEEDSTOCK SUPPLIER WORKSPACE (NO CBG PURCHASING) */}
              {/* ================================================================= */}
              {role === 'SUPPLIER' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <MetricCard label="Scheduled Deliveries" value={supplierDeliveries.length} subtext="Biomass / agricultural feedstock dispatches" icon={<Warehouse className="w-4 h-4 text-primary" />} />
                    <MetricCard label="Accepted Tonnage" value={`${(supplierDeliveries.reduce((a, d) => a + Number(d.received_kg || 0), 0) / 1000).toFixed(2)} MT`} subtext="Verified weighbridge net weight" />
                    <MetricCard label="CBG Buying Access" value="Restricted" subtext="Feedstock Suppliers cannot place CBG purchases" icon={<ShieldAlert className="w-4 h-4 text-on-surface-variant" />} />
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await commercialFetch('/api/supplier/deliveries', { method: 'POST', body: JSON.stringify(supForm) });
                          setBanner({ tone: 'success', message: 'Feedstock dispatch scheduled for weighbridge intake.' });
                          await loadVendorWorkspace();
                        } catch (err) {
                          setBanner({ tone: 'error', message: (err as Error).message });
                        }
                      }}
                      className="lg:col-span-4 rounded-md border border-outline-variant bg-white p-5 space-y-3"
                    >
                      <h3 className="text-[15px] font-semibold">Schedule Feedstock Delivery</h3>
                      <input required placeholder="PO Ref" value={supForm.poRef} onChange={(e) => setSupForm({ ...supForm, poRef: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant font-mono text-[13px]" />
                      <input required placeholder="Material Category" value={supForm.materialCategory} onChange={(e) => setSupForm({ ...supForm, materialCategory: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant text-[13px]" />
                      <input required type="number" min={500} placeholder="Expected kg" value={supForm.expectedKg} onChange={(e) => setSupForm({ ...supForm, expectedKg: Number(e.target.value) })} className="w-full h-9 px-3 rounded border border-outline-variant font-mono text-[13px]" />
                      <input required type="date" value={supForm.scheduledDate} onChange={(e) => setSupForm({ ...supForm, scheduledDate: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant font-mono text-[13px]" />
                      <input placeholder="Vehicle Registration" value={supForm.vehicleReg} onChange={(e) => setSupForm({ ...supForm, vehicleReg: e.target.value })} className="w-full h-9 px-3 rounded border border-outline-variant font-mono text-[13px] uppercase" />
                      <Button type="submit" className="w-full">Schedule Weighbridge Slot</Button>
                    </form>

                    <div className="lg:col-span-8 rounded-md border border-outline-variant bg-white p-5">
                      <h3 className="text-[15px] font-semibold mb-3">Weighbridge, Quality &amp; Settlement Records</h3>
                      <DataTable
                        rows={supplierDeliveries}
                        rowKey={(r) => r.id}
                        columns={[
                          { key: 'ref', header: 'Delivery Ref', render: (r) => <span className="font-mono font-semibold">{r.delivery_ref}</span> },
                          { key: 'mat', header: 'Material', render: (r) => r.material_category },
                          { key: 'exp', header: 'Expected', align: 'right', render: (r) => `${r.expected_kg} kg` },
                          { key: 'rec', header: 'Received', align: 'right', render: (r) => (r.received_kg ? `${r.received_kg} kg` : 'Pending') },
                          { key: 'mst', header: 'Moisture', align: 'right', render: (r) => (r.moisture_pct ? `${r.moisture_pct}%` : '—') },
                          { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                          { key: 'set', header: 'Settlement', render: (r) => <StatusBadge status={r.settlement_status} /> },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* ================================================================= */}
              {/* C. TRANSPORTER WORKSPACE (NO CBG PURCHASING) */}
              {/* ================================================================= */}
              {role === 'TRANSPORTER' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <MetricCard label="Assigned / Available Trips" value={trips.length} subtext="CBG cascade logistics" icon={<Truck className="w-4 h-4 text-primary" />} />
                    <MetricCard label="Registered Vehicles" value={vehicles.length} subtext="Cascade trailers on fleet roster" />
                    <MetricCard label="Registered Drivers" value={drivers.length} subtext="Hazmat-compliant drivers" icon={<FileCheck2 className="w-4 h-4 text-primary" />} />
                  </div>

                  <div className="rounded-md border border-outline-variant bg-white p-5 space-y-3">
                    <h3 className="text-[16px] font-semibold">Dispatch Assignments &amp; Proof of Delivery</h3>
                    <DataTable
                      rows={trips}
                      rowKey={(r) => r.id}
                      columns={[
                        { key: 'ref', header: 'Shipment', render: (r) => <span className="font-mono font-semibold">{r.shipment_ref}</span> },
                        { key: 'ord', header: 'Order', render: (r) => r.order_ref },
                        { key: 'dest', header: 'Buyer / City', render: (r) => `${r.buyer_name} (${r.destination_city || '—'})` },
                        { key: 'kg', header: 'Load', align: 'right', render: (r) => `${r.requested_kg} kg` },
                        { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                        {
                          key: 'act',
                          header: 'Trip Actions',
                          render: (r) => (
                            <div className="flex flex-wrap gap-1.5">
                              {r.status === 'SCHEDULED' && (
                                <Button
                                  size="sm"
                                  onClick={async () => {
                                    await commercialFetch(`/api/transporter/trips/${r.shipment_ref}/respond`, {
                                      method: 'POST',
                                      body: JSON.stringify({ decision: 'ACCEPT', vehicleReg: vehicles[0]?.registration_no }),
                                    });
                                    await loadVendorWorkspace();
                                  }}
                                >
                                  Accept
                                </Button>
                              )}
                              {['ASSIGNED', 'LOADING', 'DISPATCHED', 'IN_TRANSIT'].includes(r.status) && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={async () => {
                                    await commercialFetch(`/api/transporter/trips/${r.shipment_ref}/deliver`, {
                                      method: 'POST',
                                      body: JSON.stringify({ status: 'DELIVERED', proofReference: `POD-${r.shipment_ref}` }),
                                    });
                                    await loadVendorWorkspace();
                                  }}
                                >
                                  Mark Delivered (POD)
                                </Button>
                              )}
                            </div>
                          ),
                        },
                      ]}
                    />
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-md border border-outline-variant bg-white p-5 space-y-4">
                      <h3 className="text-[15px] font-semibold">Register Cascade Vehicle</h3>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await commercialFetch('/api/transporter/vehicles', { method: 'POST', body: JSON.stringify(vehForm) });
                          setVehForm({ ...vehForm, registrationNo: '' });
                          await loadVendorWorkspace();
                        }}
                        className="grid grid-cols-2 gap-2.5"
                      >
                        <input required placeholder="Reg No (e.g. MH-12-TR-4821)" value={vehForm.registrationNo} onChange={(e) => setVehForm({ ...vehForm, registrationNo: e.target.value })} className="h-9 px-3 rounded border border-outline-variant font-mono text-[13px] uppercase" />
                        <input required type="number" placeholder="Capacity kg" value={vehForm.capacityKg} onChange={(e) => setVehForm({ ...vehForm, capacityKg: Number(e.target.value) })} className="h-9 px-3 rounded border border-outline-variant font-mono text-[13px]" />
                        <label className="text-[11px] text-on-surface-variant">Insurance Expiry<input type="date" value={vehForm.insuranceExpiry} onChange={(e) => setVehForm({ ...vehForm, insuranceExpiry: e.target.value })} className="w-full h-9 px-2 rounded border border-outline-variant font-mono text-[12px]" /></label>
                        <label className="text-[11px] text-on-surface-variant">PESO / Fitness Expiry<input type="date" value={vehForm.fitnessExpiry} onChange={(e) => setVehForm({ ...vehForm, fitnessExpiry: e.target.value })} className="w-full h-9 px-2 rounded border border-outline-variant font-mono text-[12px]" /></label>
                        <Button type="submit" className="col-span-2">Add Vehicle to Fleet</Button>
                      </form>
                      <DataTable
                        rows={vehicles}
                        rowKey={(v) => v.id}
                        pageSize={4}
                        columns={[
                          { key: 'reg', header: 'Reg No', render: (v) => <span className="font-mono font-semibold">{v.registration_no}</span> },
                          { key: 'cap', header: 'Capacity', render: (v) => `${v.capacity_kg} kg` },
                          { key: 'fit', header: 'Fitness Expiry', render: (v) => formatDateIN(v.fitness_expiry) },
                        ]}
                      />
                    </div>

                    <div className="rounded-md border border-outline-variant bg-white p-5 space-y-4">
                      <h3 className="text-[15px] font-semibold">Register Driver</h3>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await commercialFetch('/api/transporter/drivers', { method: 'POST', body: JSON.stringify(drvForm) });
                          setDrvForm({ ...drvForm, fullName: '', phone: '', licenseNo: '' });
                          await loadVendorWorkspace();
                        }}
                        className="grid grid-cols-2 gap-2.5"
                      >
                        <input required placeholder="Driver Full Name" value={drvForm.fullName} onChange={(e) => setDrvForm({ ...drvForm, fullName: e.target.value })} className="h-9 px-3 rounded border border-outline-variant text-[13px]" />
                        <input required placeholder="Phone" value={drvForm.phone} onChange={(e) => setDrvForm({ ...drvForm, phone: e.target.value })} className="h-9 px-3 rounded border border-outline-variant text-[13px]" />
                        <input required placeholder="License No" value={drvForm.licenseNo} onChange={(e) => setDrvForm({ ...drvForm, licenseNo: e.target.value })} className="h-9 px-3 rounded border border-outline-variant font-mono text-[13px] uppercase" />
                        <input type="date" value={drvForm.licenseExpiry} onChange={(e) => setDrvForm({ ...drvForm, licenseExpiry: e.target.value })} className="h-9 px-3 rounded border border-outline-variant font-mono text-[12px]" />
                        <Button type="submit" className="col-span-2">Add Driver</Button>
                      </form>
                      <DataTable
                        rows={drivers}
                        rowKey={(d) => d.id}
                        pageSize={4}
                        columns={[
                          { key: 'nm', header: 'Driver', render: (d) => d.full_name },
                          { key: 'lic', header: 'License', render: (d) => <span className="font-mono">{d.license_no}</span> },
                          { key: 'exp', header: 'Expiry', render: (d) => formatDateIN(d.license_expiry) },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </PublicLayout>
  );
}
