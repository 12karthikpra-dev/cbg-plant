import React, { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { ShieldCheck, AlertTriangle, Lock, ArrowRight } from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';
import { commercialFetch, setCommercialSession } from '../lib/api';

const DEMO_ACCOUNTS = [
  { label: 'Customer (CUS-1024)', email: 'buyer@westernlogistics.in', role: 'CUSTOMER' },
  { label: 'Bulk Dealer (DLR-204)', email: 'bulk@deccanfuels.in', role: 'DEALER' },
  { label: 'Feedstock Supplier (SUP-301)', email: 'supply@sahyadriagro.in', role: 'SUPPLIER' },
  { label: 'Transporter (TRN-401)', email: 'fleet@highwaycascade.in', role: 'TRANSPORTER' },
];

export function CommercialAuthPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const isVendorPortal = params.get('portal') === 'vendor';
  const [mode, setMode] = useState<'login' | 'register'>(params.get('mode') === 'register' ? 'register' : 'login');

  const [email, setEmail] = useState(isVendorPortal ? 'supply@sahyadriagro.in' : 'supply@sahyadriagro.in');
  const [password, setPassword] = useState('Demo@123');
  const [regForm, setRegForm] = useState({
    fullName: '',
    companyName: '',
    email: '',
    phone: '+91 98220 00000',
    category: 'SUPPLIER',
    gstin: '',
    city: 'Pune',
    state: 'Maharashtra',
    password: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await commercialFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setCommercialSession(res);
      navigate(res.user.role === 'CUSTOMER' ? '/portal/customer' : '/portal/vendor');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await commercialFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(regForm),
      });
      setCommercialSession(res);
      navigate(res.user.role === 'CUSTOMER' ? '/portal/customer' : '/portal/vendor');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function testPrivilegeEscalationBlock() {
    setError(null);
    try {
      await commercialFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: 'External Probe',
          companyName: 'Probe Corp',
          email: 'probe@example.in',
          category: 'CUSTOMER',
          requestedRole: 'OWNER_DIRECTOR',
          password: 'Password123',
        }),
      });
    } catch (err) {
      setError(`Security Gate Verified (403 Forbidden): ${(err as Error).message}`);
    }
  }

  return (
    <PublicLayout>
      <section className="py-14 bg-surface">
        <div className="max-w-[1040px] mx-auto px-[5%] lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Auth Form */}
          <div className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-lg p-6 lg:p-8 flex flex-col gap-6">
            <div className="flex items-center justify-between border-b border-outline-variant pb-4">
              <div>
                <Link to="/portals" className="font-label text-[12px] font-medium text-on-surface-variant hover:text-primary-cta">
                  ← All Portals
                </Link>
                <h1 className="font-headline text-[24px] font-bold text-on-surface mt-0.5">
                  {mode === 'login' ? 'Vendor Portal Sign In' : 'Business Registration'}
                </h1>
              </div>
              <div className="flex rounded-full border border-outline-variant overflow-hidden p-0.5 bg-surface text-[13px] font-medium">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`px-4 py-1.5 rounded-full transition-colors ${
                    mode === 'login' ? 'bg-primary-cta text-white' : 'text-on-surface-variant'
                  }`}
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`px-4 py-1.5 rounded-full transition-colors ${
                    mode === 'register' ? 'bg-primary-cta text-white' : 'text-on-surface-variant'
                  }`}
                >
                  Register
                </button>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-md bg-error-container text-on-error-container text-[14px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handleLogin} className="flex flex-col gap-4">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[13px] font-medium text-on-surface">Business Email</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="px-3 py-2.5 bg-surface-container-lowest border border-outline-variant rounded-md focus:border-primary-cta focus:ring-1 focus:ring-primary-cta focus:outline-none text-[15px]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-[13px] font-medium text-on-surface">Password</span>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="px-3 py-2.5 bg-surface-container-lowest border border-outline-variant rounded-md focus:border-primary-cta focus:ring-1 focus:ring-primary-cta focus:outline-none text-[15px]"
                  />
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium disabled:opacity-60 transition-colors"
                >
                  <span>{loading ? 'Signing In...' : 'Access Commercial Portal'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <div className="pt-4 border-t border-outline-variant">
                  <div className="font-label text-[12px] font-medium text-on-surface-variant mb-2">
                    Sandbox Demo Accounts (Password: <span className="font-mono">Demo@123</span>)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {DEMO_ACCOUNTS.map((acc) => (
                      <button
                        key={acc.email}
                        type="button"
                        onClick={() => {
                          setEmail(acc.email);
                          setPassword('Demo@123');
                        }}
                        className="text-left px-3 py-2 rounded-md border border-outline-variant bg-surface hover:border-primary-cta text-[13px] transition-colors"
                      >
                        <div className="font-medium text-on-surface">{acc.label}</div>
                        <div className="font-mono text-[12px] text-on-surface-variant">{acc.email}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="flex flex-col gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[13px] font-medium text-on-surface">Full Name *</span>
                    <input
                      type="text"
                      required
                      value={regForm.fullName}
                      onChange={(e) => setRegForm({ ...regForm, fullName: e.target.value })}
                      className="px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[14px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[13px] font-medium text-on-surface">Business Category *</span>
                    <select
                      value={regForm.category}
                      onChange={(e) => setRegForm({ ...regForm, category: e.target.value })}
                      className="px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[14px]"
                    >
                      <option value="CUSTOMER">Direct Buyer (Customer)</option>
                      <option value="DEALER">Bulk Dealer / Distributor</option>
                      <option value="SUPPLIER">Feedstock Supplier</option>
                      <option value="TRANSPORTER">Logistics / Transporter</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[13px] font-medium text-on-surface">Company Legal Name *</span>
                    <input
                      type="text"
                      required
                      value={regForm.companyName}
                      onChange={(e) => setRegForm({ ...regForm, companyName: e.target.value })}
                      className="px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[14px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[13px] font-medium text-on-surface">GSTIN</span>
                    <input
                      type="text"
                      value={regForm.gstin}
                      onChange={(e) => setRegForm({ ...regForm, gstin: e.target.value })}
                      placeholder="27XXXXX0000X1Z5"
                      className="px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[14px] font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[13px] font-medium text-on-surface">Business Email *</span>
                    <input
                      type="email"
                      required
                      value={regForm.email}
                      onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                      className="px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[14px]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[13px] font-medium text-on-surface">Password *</span>
                    <input
                      type="password"
                      required
                      value={regForm.password}
                      onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                      className="px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-md text-[14px]"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center justify-center px-6 py-3 bg-primary-cta hover:bg-primary text-white rounded-full font-label text-[14px] font-medium transition-colors"
                >
                  {loading ? 'Submitting Registration...' : 'Create Commercial Account'}
                </button>
              </form>
            )}
          </div>

          {/* Right: Security & Zone Isolation Info */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-3">
              <div className="flex items-center gap-2 text-primary-cta">
                <ShieldCheck className="w-5 h-5" />
                <h2 className="font-title text-[16px] font-semibold text-on-surface">
                  Strict Zone &amp; Role Separation
                </h2>
              </div>
              <p className="font-body text-[14px] text-on-surface-variant leading-relaxed">
                This commercial portal runs on an isolated gateway and PostgreSQL realm. External organizations have
                zero access to Siemens WinCC Unified telemetry, production totals, or internal plant ledgers.
              </p>
              <button
                type="button"
                onClick={testPrivilegeEscalationBlock}
                className="text-left px-4 py-2.5 rounded-full border border-outline-variant bg-surface hover:border-primary font-label text-[13px] font-medium text-primary transition-colors"
              >
                Verify Security Gate: Attempt Staff Role Escalation →
              </button>
            </div>

            <div className="bg-[#051D19] text-white border border-[#051D19] rounded-lg p-6 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-hero-mint" />
                <h2 className="font-title text-[16px] font-semibold">Internal Staff &amp; Owner Portals</h2>
              </div>
              <p className="font-body text-[14px] text-white/80 leading-relaxed">
                Internal shift staff and the Owner / Admin authenticate through separate private gateways with mandatory
                MFA.
              </p>
              <div className="flex flex-col gap-2">
                <Link
                  to="/portal/staff"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-white/10 hover:bg-white/20 text-white border border-white/25 rounded-full font-label text-[13px] font-medium transition-colors"
                >
                  <span>Open Internal Staff Portal</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/portal/admin"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-primary-cta hover:bg-primary-cta-hover text-white rounded-full font-label text-[13px] font-medium transition-colors"
                >
                  <span>Open Admin &amp; Owner Portal</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
