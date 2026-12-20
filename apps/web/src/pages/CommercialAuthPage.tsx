import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, KeyRound, MailCheck, Shield, UserPlus } from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';
import { commercialFetch, setCommercialSession } from '../lib/api';
import { AlertBanner, Button } from '../components/ui';

type AuthMode = 'login' | 'register' | 'verify' | 'forgot' | 'reset';

export function CommercialAuthPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const portalHint = searchParams.get('portal');
  const initialMode = (searchParams.get('mode') as AuthMode) || 'login';

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('123@gmail.com');
  const [password, setPassword] = useState('123');
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [category, setCategory] = useState<'CUSTOMER' | 'DEALER' | 'SUPPLIER' | 'TRANSPORTER'>(
    portalHint === 'vendor' ? 'DEALER' : 'CUSTOMER'
  );
  const [tokenInput, setTokenInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'info'; message: string } | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setNotice(null);
    try {
      const data = await commercialFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setCommercialSession(data);
      const role = data.user.role;
      if (role === 'CUSTOMER') navigate('/portal/customer');
      else navigate('/portal/vendor');
    } catch (err) {
      setNotice({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setNotice(null);
    try {
      const res = await commercialFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          companyName,
          email,
          phone: phone || undefined,
          category,
          gstin: gstin || undefined,
          city: city || undefined,
          state: stateName || undefined,
          password,
        }),
      });
      setNotice({
        tone: 'success',
        message: res.devVerificationToken
          ? `${res.message} Dev verification token: ${res.devVerificationToken}`
          : res.message,
      });
      if (res.devVerificationToken) setTokenInput(res.devVerificationToken);
      setMode('verify');
    } catch (err) {
      setNotice({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyEmail(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setNotice(null);
    try {
      await commercialFetch('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: tokenInput }),
      });
      setNotice({ tone: 'success', message: 'Email verified successfully. You may now sign in.' });
      setMode('login');
    } catch (err) {
      setNotice({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setNotice(null);
    try {
      const res = await commercialFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setNotice({
        tone: 'info',
        message: res.devResetToken ? `${res.message} Dev reset token: ${res.devResetToken}` : res.message,
      });
      if (res.devResetToken) setTokenInput(res.devResetToken);
      setMode('reset');
    } catch (err) {
      setNotice({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setNotice(null);
    try {
      await commercialFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: tokenInput, newPassword }),
      });
      setNotice({ tone: 'success', message: 'Password reset completed. Please sign in with your new password.' });
      setMode('login');
    } catch (err) {
      setNotice({ tone: 'error', message: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  return (
    <PublicLayout>
      <section className="py-12 lg:py-16 bg-surface min-h-[75vh]">
        <div className="max-w-xl mx-auto px-[5%]">
          <div className="rounded-lg border border-outline-variant bg-white p-6 sm:p-8 shadow-sm space-y-6">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-[12px] font-mono uppercase tracking-wider text-primary font-semibold">
                <Shield className="w-4 h-4" /> Commercial Account Gateway
              </div>
              <h1 className="text-[24px] font-bold text-on-surface">
                {mode === 'login' && 'Sign In to Customer / Vendor Portal'}
                {mode === 'register' && 'Create Business Account'}
                {mode === 'verify' && 'Verify Business Email'}
                {mode === 'forgot' && 'Reset Account Password'}
                {mode === 'reset' && 'Set New Password'}
              </h1>
              <p className="text-[13px] text-on-surface-variant">
                Every customer, bulk dealer, feedstock supplier, and transporter operates under an isolated organization account.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 border-b border-outline-variant pb-3 text-[12px]">
              {[
                ['login', 'Sign In'],
                ['register', 'Register Account'],
                ['verify', 'Verify Email'],
                ['forgot', 'Forgot Password'],
              ].map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m as AuthMode);
                    setNotice(null);
                  }}
                  className={`px-3 py-1.5 rounded font-medium transition-colors ${
                    mode === m ? 'bg-primary text-white' : 'bg-surface text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {notice && <AlertBanner tone={notice.tone} message={notice.message} onDismiss={() => setNotice(null)} />}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <label className="block space-y-1">
                  <span className="text-[13px] font-medium text-on-surface">Business Email</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.in"
                    className="w-full h-10 px-3 rounded border border-outline-variant text-[14px] focus:outline-none focus:border-primary"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[13px] font-medium text-on-surface">Password</span>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-10 px-3 rounded border border-outline-variant text-[14px] focus:outline-none focus:border-primary"
                  />
                </label>
                <Button type="submit" className="w-full" loading={loading}>
                  <span>Sign In</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </form>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <label className="block space-y-1">
                  <span className="text-[13px] font-medium text-on-surface">Account Category *</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as typeof category)}
                    className="w-full h-10 px-3 rounded border border-outline-variant text-[14px] bg-white focus:outline-none focus:border-primary"
                  >
                    <option value="CUSTOMER">Commercial Customer (CBG Buyer)</option>
                    <option value="DEALER">Bulk CBG Dealer / Distributor</option>
                    <option value="SUPPLIER">Feedstock / Biomass Supplier</option>
                    <option value="TRANSPORTER">Authorized Cascade Transporter</option>
                  </select>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[13px] font-medium">Full Name *</span>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[13px] font-medium">Organization / Company *</span>
                    <input
                      type="text"
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[13px] font-medium">Business Email *</span>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[13px] font-medium">Phone Number</span>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 ..."
                      className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[13px] font-medium">GSTIN</span>
                    <input
                      type="text"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value)}
                      className="w-full h-10 px-3 rounded border border-outline-variant text-[14px] font-mono uppercase"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[13px] font-medium">City</span>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[13px] font-medium">State</span>
                    <input
                      type="text"
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                      className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]"
                    />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-[13px] font-medium">Password (8+ chars, upper/lower/digit) *</span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]"
                  />
                </label>
                <Button type="submit" className="w-full" loading={loading}>
                  <UserPlus className="w-4 h-4" />
                  <span>Create Organization Account</span>
                </Button>
              </form>
            )}

            {mode === 'verify' && (
              <form onSubmit={handleVerifyEmail} className="space-y-4">
                <label className="block space-y-1">
                  <span className="text-[13px] font-medium">Email Verification Token</span>
                  <input
                    type="text"
                    required
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="Paste verification token"
                    className="w-full h-10 px-3 rounded border border-outline-variant font-mono text-[13px]"
                  />
                </label>
                <Button type="submit" className="w-full" loading={loading}>
                  <MailCheck className="w-4 h-4" />
                  <span>Verify Business Email</span>
                </Button>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgot} className="space-y-4">
                <label className="block space-y-1">
                  <span className="text-[13px] font-medium">Registered Business Email</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]"
                  />
                </label>
                <Button type="submit" className="w-full" loading={loading}>
                  <KeyRound className="w-4 h-4" />
                  <span>Request Password Reset</span>
                </Button>
              </form>
            )}

            {mode === 'reset' && (
              <form onSubmit={handleReset} className="space-y-4">
                <label className="block space-y-1">
                  <span className="text-[13px] font-medium">Reset Token</span>
                  <input
                    type="text"
                    required
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline-variant font-mono text-[13px]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[13px] font-medium">New Strong Password</span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline-variant text-[14px]"
                  />
                </label>
                <Button type="submit" className="w-full" loading={loading}>
                  <span>Confirm Password Reset</span>
                </Button>
              </form>
            )}

            <div className="pt-2 border-t border-outline-variant flex items-center justify-between text-[12px] text-on-surface-variant">
              <span>Internal plant or management team?</span>
              <Link to="/portals" className="text-primary font-semibold hover:underline">
                Internal Portal Selector →
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
