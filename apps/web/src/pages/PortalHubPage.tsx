import { Link } from 'react-router-dom';
import { Truck, ClipboardList, TrendingUp, ShoppingBag, ArrowRight, Lock, CheckCircle2 } from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';

export function PortalHubPage() {
  const portals = [
    {
      title: 'Vendor Portal',
      subtitle: 'Suppliers, Bulk Dealers & Transporters',
      description:
        'View scheduled inbound feedstock deliveries, delivery status (Scheduled, Received, Accepted, Rejected), bulk contracts, and transport trips.',
      badge: 'Commercial Partner Login',
      icon: Truck,
      to: '/login?portal=vendor',
      cta: 'Go to Vendor Login',
      accent: 'border-outline-variant hover:border-primary-cta',
      ctaClass: 'bg-primary-cta hover:bg-primary text-white',
    },
    {
      title: 'Internal Staff Portal',
      subtitle: 'Plant Operations & Shift Review (Read-Only)',
      description:
        'Read-only internal workspace covering customer orders, all inbound vendor deliveries, plant capacity & inventory balance, and daily CBG production.',
      badge: 'Staff Auth + MFA',
      icon: ClipboardList,
      to: '/portal/staff',
      cta: 'Go to Internal Staff Login',
      accent: 'border-outline-variant hover:border-secondary',
      ctaClass: 'bg-secondary hover:bg-[#0d202c] text-white',
    },
    {
      title: 'Admin & Owner Portal',
      subtitle: 'Sales Dashboard & Complete Management',
      description:
        'Full commercial sales dashboard, order status approvals, vendor delivery scheduling, inventory & production management, accounts, settings, and activity logs.',
      badge: 'Owner Auth + MFA',
      icon: TrendingUp,
      to: '/portal/admin',
      cta: 'Go to Admin & Owner Login',
      accent: 'border-primary-cta/50 hover:border-primary-cta',
      ctaClass: 'bg-[#051D19] hover:bg-primary text-white',
    },
  ];

  return (
    <PublicLayout transparentHero>
      {/* Header Banner */}
      <section className="bg-[#031816] text-white pt-32 pb-14 border-b border-white/10">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-4">
          <span className="font-label text-[12px] font-semibold text-hero-mint uppercase tracking-wider">
            Portal Access Gateway
          </span>
          <h1 className="font-display text-[32px] lg:text-[42px] font-extrabold tracking-tight text-white">
            Select Your <span className="text-hero-mint">Workspace Portal</span>
          </h1>
          <p className="font-body text-[16px] text-white/80 max-w-2xl">
            Choose your portal below to proceed to its dedicated login screen. External commercial accounts and internal
            plant roles remain strictly separated.
          </p>
        </div>
      </section>

      {/* Portal Selection Cards */}
      <section className="py-14 bg-surface flex-1">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {portals.map((p) => (
              <div
                key={p.title}
                className={`bg-surface-container-lowest border rounded-lg p-6 flex flex-col justify-between gap-6 transition-colors ${p.accent}`}
              >
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <div className="w-11 h-11 rounded-lg bg-primary-container text-primary flex items-center justify-center">
                      <p.icon className="w-5 h-5" />
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low text-on-surface-variant font-mono text-[11px] font-medium">
                      <Lock className="w-3 h-3" />
                      {p.badge}
                    </span>
                  </div>

                  <div>
                    <h2 className="font-headline text-[20px] font-bold text-on-surface">{p.title}</h2>
                    <div className="text-[13px] font-semibold text-primary-cta mt-0.5">{p.subtitle}</div>
                  </div>

                  <p className="font-body text-[14px] text-on-surface-variant leading-relaxed">{p.description}</p>
                </div>

                <Link
                  to={p.to}
                  className={`inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full font-label text-[14px] font-medium transition-colors ${p.ctaClass}`}
                >
                  <span>{p.cta}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            ))}
          </div>

          {/* Direct Passwordless Customer Portal Callout */}
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-lg bg-success-container text-on-success-container flex items-center justify-center shrink-0">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-title text-[17px] font-semibold text-on-surface">
                    Customer Portal (Direct CBG Buying &amp; Tracking)
                  </h3>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-[11px] font-semibold">
                    <CheckCircle2 className="w-3 h-3" />
                    No Password Required
                  </span>
                </div>
                <p className="font-body text-[14px] text-on-surface-variant mt-0.5">
                  Check CBG availability, reserve quantities, pay via sandbox checkout, and track deliveries directly.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <Link
                to="/"
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-full border border-outline-variant text-primary hover:border-primary font-label text-[14px] font-medium"
              >
                Main Website
              </Link>
              <Link
                to="/portal/customer"
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-primary-cta hover:bg-primary text-white font-label text-[14px] font-medium"
              >
                <span>Open Customer Portal</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
