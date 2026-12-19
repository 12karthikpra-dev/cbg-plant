import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Menu,
  X,
  ChevronDown,
  User,
  ArrowRight,
  Building2,
  Truck,
  Flame,
} from 'lucide-react';

export const COMPANY_NAME = 'GreenGrid BioEnergy';

export function BrandLogo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#1F7A3E" />
      <path
        d="M16 6C11.5817 6 8 9.58172 8 14C8 19.5 16 26 16 26C16 26 24 19.5 24 14C24 9.58172 20.4183 6 16 6Z"
        stroke="#FFFFFF"
        strokeWidth="1.75"
      />
      <circle cx="16" cy="14" r="3" fill="#6EE084" />
    </svg>
  );
}

interface PublicLayoutProps {
  children: React.ReactNode;
  transparentHero?: boolean;
}

export function PublicLayout({ children, transparentHero = false }: PublicLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [productsOpen, setProductsOpen] = useState(false);

  const productsRef = useRef<HTMLDivElement>(null);
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (productsRef.current && !productsRef.current.contains(e.target as Node)) {
        setProductsOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setProductsOpen(false);
  }, [location.pathname, location.hash]);

  const isOverlay = transparentHero && !scrolled;

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      {/* Navigation Bar */}
      <header
        className={`${
          transparentHero ? 'fixed top-0 left-0 right-0' : 'sticky top-0'
        } z-50 h-20 transition-all duration-300 ${
          isOverlay
            ? 'bg-transparent text-white border-b border-white/10'
            : 'bg-white/95 backdrop-blur-md text-primary border-b border-outline-variant shadow-sm'
        }`}
      >
        <div className="h-full w-full px-[5%] flex items-center justify-between gap-6">
          {/* Left: Existing Logo + Existing Company Name + Subtle Vertical Separator */}
          <div className="flex items-center gap-5 shrink-0">
            <Link
              to="/"
              className="flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-mint rounded"
            >
              <BrandLogo size={34} />
              <span
                className={`font-display text-[17px] font-bold tracking-tight transition-colors ${
                  isOverlay ? 'text-white' : 'text-primary'
                }`}
              >
                {COMPANY_NAME}
              </span>
            </Link>
            <span
              aria-hidden="true"
              className={`hidden lg:block h-5 w-px transition-colors ${
                isOverlay ? 'bg-white/25' : 'bg-outline-variant'
              }`}
            />
          </div>

          {/* Centre: About, Products (dropdown), Sustainability, Contact */}
          <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-8">
            <Link
              to="/about"
              className={`font-label text-[15px] font-medium transition-colors ${
                isOverlay
                  ? 'text-white/90 hover:text-white'
                  : location.pathname === '/about'
                    ? 'text-primary-cta font-semibold'
                    : 'text-primary/80 hover:text-primary'
              }`}
            >
              About
            </Link>

            {/* Products Dropdown */}
            <div ref={productsRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProductsOpen((v) => !v);
                }}
                aria-expanded={productsOpen}
                className={`inline-flex items-center gap-1.5 font-label text-[15px] font-medium transition-colors ${
                  isOverlay
                    ? 'text-white/90 hover:text-white'
                    : location.pathname === '/products'
                      ? 'text-primary-cta font-semibold'
                      : 'text-primary/80 hover:text-primary'
                }`}
              >
                <span>Products</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-200 ${
                    productsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {productsOpen && (
                <div className="absolute left-0 mt-3 w-72 rounded-lg bg-white text-on-surface border border-outline-variant shadow-lg py-2 z-50">
                  <Link
                    to="/products"
                    className="flex items-start gap-3 px-4 py-2.5 hover:bg-surface-container-low transition-colors"
                  >
                    <Flame className="w-4 h-4 text-primary-cta mt-0.5 shrink-0" />
                    <div>
                      <div className="text-[14px] font-semibold text-on-surface">
                        Compressed Biogas (CBG)
                      </div>
                      <div className="text-[12px] text-on-surface-variant">
                        IS 16087:2016 • 250 bar grade
                      </div>
                    </div>
                  </Link>
                  <Link
                    to="/products#logistics"
                    className="flex items-start gap-3 px-4 py-2.5 hover:bg-surface-container-low transition-colors"
                  >
                    <Truck className="w-4 h-4 text-primary-cta mt-0.5 shrink-0" />
                    <div>
                      <div className="text-[14px] font-semibold text-on-surface">
                        Bulk CBG &amp; Cascade Supply
                      </div>
                      <div className="text-[12px] text-on-surface-variant">
                        Cascade skids &amp; tube trailers
                      </div>
                    </div>
                  </Link>
                  <a
                    href="/#products"
                    className="flex items-start gap-3 px-4 py-2.5 hover:bg-surface-container-low transition-colors"
                  >
                    <Building2 className="w-4 h-4 text-primary-cta mt-0.5 shrink-0" />
                    <div>
                      <div className="text-[14px] font-semibold text-on-surface">
                        Supply Agreements &amp; Bio-Manure
                      </div>
                      <div className="text-[12px] text-on-surface-variant">
                        Industrial offtake &amp; organic fertilizer
                      </div>
                    </div>
                  </a>
                </div>
              )}
            </div>

            <a
              href="/#sustainability"
              className={`font-label text-[15px] font-medium transition-colors ${
                isOverlay ? 'text-white/90 hover:text-white' : 'text-primary/80 hover:text-primary'
              }`}
            >
              Sustainability
            </a>

            <a
              href="/#contact"
              className={`font-label text-[15px] font-medium transition-colors ${
                isOverlay ? 'text-white/90 hover:text-white' : 'text-primary/80 hover:text-primary'
              }`}
            >
              Contact
            </a>
          </nav>

          {/* Right: Login pill linking to Portal Selector (/portals) + Get Quote pill with arrow */}
          <div className="hidden lg:flex items-center gap-3 shrink-0">
            <Link
              to="/portals"
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-label text-[14px] font-medium border transition-all duration-200 ${
                isOverlay
                  ? 'bg-white/10 hover:bg-white/20 text-white border-white/25 backdrop-blur-sm'
                  : 'bg-surface hover:bg-surface-container-low text-primary border-outline-variant'
              }`}
            >
              <User className="w-4 h-4" />
              <span>Login</span>
            </Link>

            <a
              href="/#contact"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-primary-cta hover:bg-primary-cta-hover text-white font-label text-[14px] font-medium transition-colors duration-150"
            >
              <span>Get Quote</span>
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>

          {/* Mobile Hamburger Toggle */}
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            className={`lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-full border transition-colors ${
              isOverlay
                ? 'border-white/30 text-white hover:bg-white/10'
                : 'border-outline-variant text-primary hover:bg-surface-container-low'
            }`}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="lg:hidden bg-white text-on-surface border-t border-outline-variant shadow-lg px-[5%] py-5">
            <nav className="flex flex-col gap-3 mb-4">
              <Link to="/about" className="font-label text-[15px] font-medium py-1.5 text-primary">
                About
              </Link>
              <Link to="/products" className="font-label text-[15px] font-medium py-1.5 text-primary">
                Products — CBG &amp; Bulk Supply
              </Link>
              <a href="/#sustainability" className="font-label text-[15px] font-medium py-1.5 text-primary">
                Sustainability
              </a>
              <a href="/#contact" className="font-label text-[15px] font-medium py-1.5 text-primary">
                Contact
              </a>
            </nav>
            <div className="flex flex-col gap-2.5 pt-4 border-t border-outline-variant">
              <Link
                to="/portal/customer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full border border-outline-variant text-primary font-label text-[14px] font-medium"
              >
                <span>Customer Portal (No Password)</span>
              </Link>
              <Link
                to="/portals"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full border border-outline-variant bg-surface-container-low text-secondary font-label text-[14px] font-medium"
              >
                <User className="w-4 h-4" />
                <span>Login — Vendor / Staff / Admin</span>
              </Link>
              <a
                href="/#contact"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-primary-cta text-white font-label text-[14px] font-medium"
              >
                <span>Get Quote</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      {/* Footer (Commercial & Legal Only — Cohesive Deep Forest / Navy Visual Identity) */}
      <footer className="bg-[#051D19] text-white border-t border-white/10">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2.5">
              <BrandLogo size={28} />
              <span className="font-display text-[16px] font-bold text-white">{COMPANY_NAME}</span>
            </div>
            <p className="font-body text-[14px] text-white/75 leading-relaxed">
              Industrial Compressed Biogas manufacturing and commercial renewable fuel distribution.
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            <h3 className="font-label text-[12px] font-semibold text-hero-mint uppercase tracking-wider">
              Products
            </h3>
            <ul className="flex flex-col gap-2 font-body text-[14px] text-white/80">
              <li>
                <Link to="/products" className="hover:text-white transition-colors">
                  Compressed Biogas (CBG)
                </Link>
              </li>
              <li>
                <Link to="/products#logistics" className="hover:text-white transition-colors">
                  Bulk CBG Supply
                </Link>
              </li>
              <li>
                <a href="/#products" className="hover:text-white transition-colors">
                  Long-Term Supply Agreements
                </a>
              </li>
              <li>
                <a href="/#products" className="hover:text-white transition-colors">
                  Organic Fertilizer &amp; By-products
                </a>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-2.5">
            <h3 className="font-label text-[12px] font-semibold text-hero-mint uppercase tracking-wider">
              Commercial Portals
            </h3>
            <ul className="flex flex-col gap-2 font-body text-[14px] text-white/80">
              <li>
                <Link to="/portal/customer" className="hover:text-white transition-colors">
                  Customer Portal (No Password)
                </Link>
              </li>
              <li>
                <Link to="/portals" className="hover:text-white transition-colors">
                  Portal Login Hub (Vendor / Staff / Admin)
                </Link>
              </li>
              <li>
                <Link to="/login?mode=register" className="hover:text-white transition-colors">
                  Vendor Registration
                </Link>
              </li>
              <li>
                <Link to="/about" className="hover:text-white transition-colors">
                  About {COMPANY_NAME}
                </Link>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-2.5">
            <h3 className="font-label text-[12px] font-semibold text-hero-mint uppercase tracking-wider">
              Contact &amp; Legal
            </h3>
            <ul className="flex flex-col gap-2 font-body text-[14px] text-white/80">
              <li>sales@greengridbio.in</li>
              <li className="tabular-nums">+91 20 2740 8100</li>
              <li>
                <a href="/#contact" className="hover:text-white transition-colors">
                  Privacy Policy &amp; Terms
                </a>
              </li>
              <li>
                <Link to="/management" className="text-white/55 hover:text-white text-[12px] transition-colors">
                  Staff Gateway (Private Auth)
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 font-body text-[13px] text-white/65">
            <span>© 2026 {COMPANY_NAME} Pvt. Ltd. All rights reserved.</span>
            <span className="font-mono text-[12px]">CIN: U40200PN2026PTC000101 (Illustrative)</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
