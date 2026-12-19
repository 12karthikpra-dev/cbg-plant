import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  FileText,
  Factory,
  Store,
  Fuel,
  Truck,
  Handshake,
  Sprout,
  Recycle,
  Cylinder,
  Leaf,
  RefreshCw,
  MapPin,
  Phone,
  Mail,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import { PublicLayout, COMPANY_NAME } from '../components/PublicLayout';
import { commercialFetch } from '../lib/api';

export function HomePage() {
  const [formState, setFormState] = useState({
    fullName: '',
    companyName: '',
    businessEmail: '',
    enquiryType: 'Compressed Biogas (CBG) Purchase',
    summary: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  async function handleEnquirySubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await commercialFetch('/api/enquiries', {
        method: 'POST',
        body: JSON.stringify(formState),
      });
      setFeedback({ type: 'success', message: res.message });
      setFormState({
        fullName: '',
        companyName: '',
        businessEmail: '',
        enquiryType: 'Compressed Biogas (CBG) Purchase',
        summary: '',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: (err as Error).message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PublicLayout transparentHero>
      {/* Full-Screen Cinematic Hero Section */}
      <section className="relative min-h-[100svh] w-full flex items-center overflow-hidden bg-[#031816]">
        {/* Clean Background-Only Aerial Sunrise CBG Photograph */}
        <img
          src="/images/hero-cbg-sunrise.jpg"
          alt="Aerial view of modern compressed biogas plant at golden sunrise surrounded by greenery and hills"
          className="absolute inset-0 w-full h-full object-cover object-center select-none pointer-events-none"
        />

        {/* Dark Green Cinematic Overlay (Left Scrim + Top Bar Contrast) */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `
              linear-gradient(
                180deg,
                rgba(3, 24, 22, 0.58) 0%,
                rgba(3, 24, 22, 0.08) 28%,
                rgba(3, 24, 22, 0.00) 60%
              ),
              linear-gradient(
                90deg,
                rgba(3, 24, 22, 0.88) 0%,
                rgba(5, 29, 25, 0.65) 35%,
                rgba(5, 29, 25, 0.20) 70%,
                rgba(5, 29, 25, 0.05) 100%
              )
            `,
          }}
        />

        {/* Left-Aligned Hero Content */}
        <div className="relative z-10 w-full px-[5%] pt-20 pb-12">
          <div className="max-w-3xl flex flex-col items-start">
            <h1 className="font-display font-extrabold uppercase tracking-[-0.02em] leading-[1.06] text-[36px] sm:text-[48px] lg:text-[56px]">
              <span className="block text-white">RELIABLE ENERGY.</span>
              <span className="block text-hero-mint mt-1 sm:whitespace-nowrap">RESPONSIBLE FUTURE.</span>
            </h1>

            {/* Accent Horizontal Rule (Mint-green segment fading into muted translucent line) */}
            <div className="w-56 flex items-center my-6" aria-hidden="true">
              <span className="w-16 h-[2.5px] bg-hero-mint rounded-full" />
              <span className="flex-1 h-px bg-white/25" />
            </div>

            <p className="font-body text-[17px] sm:text-[19px] leading-[1.55] text-white/90 max-w-md">
              Sustainable compressed biogas solutions
              <br />
              for industries and businesses.
            </p>

            {/* Primary & Secondary Pill CTAs */}
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to="/products"
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full bg-primary-cta hover:bg-primary-cta-hover text-white font-label text-[15px] font-medium transition-colors duration-150 shadow-sm"
              >
                <span>Explore Solutions</span>
                <ArrowUpRight className="w-4 h-4" />
              </Link>
              <a
                href="#contact"
                className="inline-flex items-center justify-center px-7 py-3.5 rounded-full bg-[#051D19]/45 hover:bg-white/15 text-white border border-white/75 font-label text-[15px] font-medium backdrop-blur-[2px] transition-colors duration-150"
              >
                Request a Quote
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Company Introduction */}
      <section className="py-16 lg:py-20 border-b border-outline-variant bg-surface">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5">
            <div className="rounded-lg overflow-hidden border border-outline-variant bg-surface-container-lowest shadow-sm">
              <img
                src="/images/image_2.png"
                alt="Stainless steel gas compression manifold and high-pressure storage cylinders"
                className="w-full h-[300px] lg:h-[380px] object-cover"
              />
            </div>
          </div>
          <div className="lg:col-span-7 flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <span className="font-label text-[12px] font-semibold text-primary-cta uppercase tracking-wider">
                Commercial Fuel Infrastructure
              </span>
              <h2 className="font-headline text-[28px] lg:text-[32px] leading-[38px] font-bold text-on-surface">
                Engineered for Commercial Fuel Reliability
              </h2>
              <p className="font-body text-[16px] leading-[24px] text-on-surface-variant max-w-prose">
                {COMPANY_NAME} is developing an industrial Compressed Biogas (CBG) manufacturing and distribution
                enterprise focused on serving commercial energy buyers, fleet operators, and regional fuel distributors.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                {
                  title: 'Who We Are',
                  desc: 'An industrial renewable energy company in its engineering and project execution phase, built on automated process control.',
                },
                {
                  title: 'What We Supply',
                  desc: 'High-purity Compressed Biogas meeting IS 16087:2016 standards alongside bulk cascade delivery and organic soil nutrients.',
                },
                {
                  title: 'Commitment to Sustainability',
                  desc: 'Converting regional agricultural and organic residues into clean-burning fuel while returning nutrients to local farmland.',
                },
                {
                  title: 'Dependable Distribution',
                  desc: 'Structured quotation, transparent scheduling, and dedicated cascade logistics for uninterrupted commercial operations.',
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 flex flex-col gap-1.5 hover:border-primary/40 transition-colors"
                >
                  <h3 className="font-title text-[16px] font-semibold text-primary">{card.title}</h3>
                  <p className="font-body text-[14px] text-on-surface-variant leading-relaxed">{card.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Products & Commercial Supply */}
      <section id="products" className="py-16 lg:py-20 bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="font-label text-[12px] font-semibold text-primary-cta uppercase tracking-wider">
                Commercial Portfolio
              </span>
              <h2 className="font-headline text-[28px] lg:text-[32px] leading-[38px] font-bold text-on-surface">
                Products &amp; Commercial Supply
              </h2>
              <p className="font-body text-[15px] text-on-surface-variant max-w-prose">
                Structured fuel and agricultural by-product offerings designed for commercial procurement and long-term
                industrial energy planning.
              </p>
            </div>
            <Link
              to="/products"
              className="font-label text-[14px] font-semibold text-primary-cta hover:text-primary inline-flex items-center gap-1.5 shrink-0"
            >
              <span>Full Product Catalogue</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
            {/* Product 1 */}
            <article className="bg-surface border border-outline-variant rounded-lg overflow-hidden flex flex-col justify-between h-full">
              <div>
                <img
                  src="/images/image_3.png"
                  alt="Compressed Biogas high-pressure cylinder cascade"
                  className="w-full h-56 object-cover border-b border-outline-variant"
                />
                <div className="p-6 flex flex-col gap-2">
                  <h3 className="font-title text-[20px] font-semibold text-on-surface">Compressed Biogas (CBG)</h3>
                  <p className="font-body text-[13px] font-medium text-primary-cta">
                    IS 16087:2016 Automotive &amp; Industrial Grade
                  </p>
                  <p className="font-body text-[15px] text-on-surface-variant mt-1">
                    Purified renewable methane compressed to 250 bar for commercial fleets, industrial boilers, and
                    captive thermal applications.
                  </p>
                </div>
              </div>
              <footer className="px-6 py-4 bg-surface-container-lowest border-t border-outline-variant flex flex-wrap items-center gap-3">
                <Link
                  to="/products"
                  className="inline-flex items-center justify-center px-4 py-2 bg-surface-container-lowest text-primary rounded-full border border-outline-variant hover:border-primary font-label text-[13px] font-medium transition-colors"
                >
                  View Details
                </Link>
                <Link
                  to="/portal/customer"
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2 bg-primary-cta text-white rounded-full hover:bg-primary font-label text-[13px] font-medium transition-colors"
                >
                  <span>Order via Portal</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </footer>
            </article>

            {/* Product 2 */}
            <article className="bg-surface border border-outline-variant rounded-lg overflow-hidden flex flex-col justify-between h-full">
              <div>
                <img
                  src="/images/image_4.png"
                  alt="Industrial gas metering and bulk distribution station"
                  className="w-full h-56 object-cover border-b border-outline-variant"
                />
                <div className="p-6 flex flex-col gap-2">
                  <h3 className="font-title text-[20px] font-semibold text-on-surface">Bulk CBG Supply</h3>
                  <p className="font-body text-[13px] font-medium text-primary-cta">
                    Cascade Skid &amp; Tube Trailer Dispatch
                  </p>
                  <p className="font-body text-[15px] text-on-surface-variant mt-1">
                    Scheduled bulk deliveries for fuel distributors, city gas networks, and high-volume commercial
                    consumers with transparent invoicing.
                  </p>
                </div>
              </div>
              <footer className="px-6 py-4 bg-surface-container-lowest border-t border-outline-variant flex flex-wrap items-center gap-3">
                <Link
                  to="/products"
                  className="inline-flex items-center justify-center px-4 py-2 bg-surface-container-lowest text-primary rounded-full border border-outline-variant hover:border-primary font-label text-[13px] font-medium transition-colors"
                >
                  View Details
                </Link>
                <a
                  href="#contact"
                  className="inline-flex items-center justify-center px-5 py-2 bg-primary-cta text-white rounded-full hover:bg-primary font-label text-[13px] font-medium transition-colors"
                >
                  Request Quote
                </a>
              </footer>
            </article>

            {/* Product 3 */}
            <article className="bg-surface border border-outline-variant rounded-lg overflow-hidden flex flex-col justify-between h-full">
              <div className="p-6 flex flex-col gap-4">
                <div className="w-11 h-11 rounded-lg bg-primary-container text-primary flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="flex flex-col gap-1">
                  <h3 className="font-title text-[20px] font-semibold text-on-surface">
                    Long-Term Industrial Supply Agreements
                  </h3>
                  <p className="font-body text-[13px] font-medium text-primary-cta">Dedicated Offtake &amp; Price Stability</p>
                </div>
                <p className="font-body text-[15px] text-on-surface-variant">
                  Multi-year fuel supply contracts tailored for manufacturing plants and energy partners seeking
                  predictable monthly allocations and priority dispatch slots.
                </p>
              </div>
              <footer className="px-6 py-4 bg-surface-container-lowest border-t border-outline-variant flex flex-wrap items-center gap-3">
                <Link
                  to="/products"
                  className="inline-flex items-center justify-center px-4 py-2 bg-surface-container-lowest text-primary rounded-full border border-outline-variant hover:border-primary font-label text-[13px] font-medium transition-colors"
                >
                  View Details
                </Link>
                <a
                  href="#contact"
                  className="inline-flex items-center justify-center px-5 py-2 bg-primary-cta text-white rounded-full hover:bg-primary font-label text-[13px] font-medium transition-colors"
                >
                  Request Quote
                </a>
              </footer>
            </article>

            {/* Product 4 */}
            <article className="bg-surface border border-outline-variant rounded-lg overflow-hidden flex flex-col justify-between h-full">
              <div>
                <img
                  src="/images/image_5.png"
                  alt="Fermented organic bio-manure and agricultural compost"
                  className="w-full h-44 object-cover border-b border-outline-variant"
                />
                <div className="p-6 flex flex-col gap-2">
                  <h3 className="font-title text-[20px] font-semibold text-on-surface">
                    Organic Fertilizer &amp; By-products
                  </h3>
                  <p className="font-body text-[13px] font-medium text-primary-cta">
                    Fermented Organic Manure (Subject to Commercial Availability)
                  </p>
                  <p className="font-body text-[15px] text-on-surface-variant mt-1">
                    Nutrient-rich solid and liquid bio-fertilizer co-products supporting regional agriculture and soil
                    health initiatives.
                  </p>
                </div>
              </div>
              <footer className="px-6 py-4 bg-surface-container-lowest border-t border-outline-variant flex flex-wrap items-center gap-3">
                <Link
                  to="/products"
                  className="inline-flex items-center justify-center px-4 py-2 bg-surface-container-lowest text-primary rounded-full border border-outline-variant hover:border-primary font-label text-[13px] font-medium transition-colors"
                >
                  View Details
                </Link>
                <a
                  href="#contact"
                  className="inline-flex items-center justify-center px-5 py-2 bg-primary-cta text-white rounded-full hover:bg-primary font-label text-[13px] font-medium transition-colors"
                >
                  Request Quote
                </a>
              </footer>
            </article>
          </div>
        </div>
      </section>

      {/* Industries Served */}
      <section className="py-14 border-b border-outline-variant bg-surface">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h2 className="font-headline text-[24px] lg:text-[28px] leading-[34px] font-bold text-on-surface">
              Industries Served
            </h2>
            <p className="font-body text-[15px] text-on-surface-variant">
              Supporting commercial energy transition across five core sectors.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { icon: Factory, title: 'Industrial Businesses', desc: 'Process heating, boilers, and thermal manufacturing.' },
              { icon: Store, title: 'Commercial Fuel Consumers', desc: 'Hospitality, cold storage, and commercial kitchens.' },
              { icon: Fuel, title: 'Fuel Distributors', desc: 'Regional retail networks and cascade resellers.' },
              { icon: Truck, title: 'Fleet Operators', desc: 'Commercial logistics, transit buses, and haulage.' },
              { icon: Handshake, title: 'Energy Partners', desc: 'City gas distribution and institutional offtakers.' },
            ].map((ind) => (
              <div
                key={ind.title}
                className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 flex flex-col gap-2.5"
              >
                <ind.icon className="w-5 h-5 text-primary-cta" />
                <h3 className="font-title text-[16px] font-semibold text-on-surface">{ind.title}</h3>
                <p className="font-body text-[14px] text-on-surface-variant">{ind.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Sustainability Section */}
      <section id="sustainability" className="py-16 lg:py-20 bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-8">
          <div className="max-w-2xl flex flex-col gap-1.5">
            <span className="font-label text-[12px] font-semibold text-primary-cta uppercase tracking-wider">
              Sustainability
            </span>
            <h2 className="font-headline text-[28px] lg:text-[32px] leading-[38px] font-bold text-on-surface">
              Circular Waste-to-Energy Model
            </h2>
            <p className="font-body text-[15px] text-on-surface-variant">
              Our operations close the loop between agricultural residue management, clean industrial fuel production, and
              nutrient return to regional soil.
            </p>
          </div>

          <div className="bg-[#051D19] text-white rounded-lg p-6 lg:p-8">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-5 items-stretch">
              {[
                {
                  icon: Sprout,
                  trailing: ArrowRight,
                  title: '1. Organic Feedstock',
                  desc: 'Agricultural crop residues and approved organic biomass sourced from local suppliers.',
                },
                {
                  icon: Recycle,
                  trailing: ArrowRight,
                  title: '2. Controlled Conversion',
                  desc: 'Biological digestion and multi-stage purification produce pipeline-quality renewable methane.',
                },
                {
                  icon: Cylinder,
                  trailing: ArrowRight,
                  title: '3. Clean Commercial Fuel',
                  desc: 'Compressed Biogas dispatched to industries, distributors, and commercial fleets as a fossil-fuel alternative.',
                },
                {
                  icon: Leaf,
                  trailing: RefreshCw,
                  title: '4. Soil Nutrient Return',
                  desc: 'Stabilized organic manure returned to regional farmland, supporting sustainable crop cycles.',
                },
              ].map((step) => (
                <div
                  key={step.title}
                  className="bg-white/5 border border-white/10 rounded-lg p-5 flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-9 h-9 rounded-lg bg-primary-cta text-white flex items-center justify-center">
                      <step.icon className="w-5 h-5" />
                    </span>
                    <step.trailing className="w-4 h-4 text-hero-mint hidden md:block" />
                  </div>
                  <h3 className="font-title text-[16px] font-semibold text-white">{step.title}</h3>
                  <p className="font-body text-[14px] text-white/75 leading-relaxed">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* How to Purchase */}
      <section id="how-to-purchase" className="py-16 lg:py-20 border-b border-outline-variant bg-surface">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="font-headline text-[28px] lg:text-[32px] leading-[38px] font-bold text-on-surface">
                How to Purchase CBG
              </h2>
              <p className="font-body text-[15px] text-on-surface-variant">
                A straightforward four-step commercial procurement workflow.
              </p>
            </div>
            <Link
              to="/login?mode=register"
              className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-primary-cta text-white rounded-full hover:bg-primary font-label text-[14px] font-medium shrink-0 transition-colors"
            >
              <span>Start Business Onboarding</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                num: 'Step 01',
                title: 'Register your business.',
                desc: 'Complete commercial onboarding with your GSTIN, company details, and delivery location.',
              },
              {
                num: 'Step 02',
                title: 'Submit your requirements.',
                desc: 'Specify monthly volume, cascade or bulk trailer preference, and preferred supply frequency.',
              },
              {
                num: 'Step 03',
                title: 'Confirm your quotation.',
                desc: 'Review transparent unit pricing, applicable taxes, and commercial terms before approval.',
              },
              {
                num: 'Step 04',
                title: 'Schedule delivery.',
                desc: 'Select dispatch windows and track fulfilled consignments through the Customer Portal.',
              },
            ].map((s) => (
              <div
                key={s.num}
                className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-2"
              >
                <span className="font-mono text-[13px] font-semibold text-primary-cta tabular-nums">{s.num}</span>
                <h3 className="font-title text-[16px] font-semibold text-on-surface">{s.title}</h3>
                <p className="font-body text-[14px] text-on-surface-variant">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Contact & Commercial Enquiries */}
      <section id="contact" className="py-16 lg:py-20 bg-surface-container-lowest">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 flex flex-col gap-6">
            <div className="flex flex-col gap-1.5">
              <span className="font-label text-[12px] font-semibold text-primary-cta uppercase tracking-wider">
                Commercial Desk
              </span>
              <h2 className="font-headline text-[28px] lg:text-[32px] leading-[38px] font-bold text-on-surface">
                Commercial &amp; Sales Enquiries
              </h2>
              <p className="font-body text-[15px] text-on-surface-variant">
                Connect with our commercial team for bulk CBG pricing, distributor onboarding, or feedstock supply
                discussions.
              </p>
            </div>

            <div className="bg-surface border border-outline-variant rounded-lg p-6 flex flex-col gap-4">
              <div className="flex items-start gap-4">
                <MapPin className="w-5 h-5 text-primary-cta mt-0.5 shrink-0" />
                <div>
                  <div className="font-label text-[13px] font-semibold text-on-surface">Corporate Office</div>
                  <div className="font-body text-[14px] text-on-surface-variant">
                    Plot E-42, Chakan Industrial Area Phase II, Pune, Maharashtra — 410501
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <Phone className="w-5 h-5 text-primary-cta mt-0.5 shrink-0" />
                <div>
                  <div className="font-label text-[13px] font-semibold text-on-surface">Sales &amp; Procurement Desk</div>
                  <div className="font-body text-[14px] text-on-surface-variant tabular-nums">+91 20 2740 8100</div>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <Mail className="w-5 h-5 text-primary-cta mt-0.5 shrink-0" />
                <div>
                  <div className="font-label text-[13px] font-semibold text-on-surface">Commercial Email</div>
                  <div className="font-body text-[14px] text-on-surface-variant">sales@greengridbio.in</div>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <Clock className="w-5 h-5 text-primary-cta mt-0.5 shrink-0" />
                <div>
                  <div className="font-label text-[13px] font-semibold text-on-surface">Business Hours</div>
                  <div className="font-body text-[14px] text-on-surface-variant">
                    Monday – Saturday, 09:00 AM – 06:00 PM IST
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <form
              onSubmit={handleEnquirySubmit}
              className="bg-surface border border-outline-variant rounded-lg p-6 lg:p-8 flex flex-col gap-4"
            >
              <h3 className="font-title text-[20px] font-semibold text-on-surface">Business Enquiry Form</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[13px] font-medium text-on-surface">Full Name *</span>
                  <input
                    type="text"
                    required
                    value={formState.fullName}
                    onChange={(e) => setFormState({ ...formState, fullName: e.target.value })}
                    placeholder="e.g., Rajesh Kulkarni"
                    className="w-full px-3 py-2.5 bg-surface-container-lowest text-on-surface placeholder:text-on-surface-variant border border-outline-variant rounded-md focus:border-primary-cta focus:ring-1 focus:ring-primary-cta focus:outline-none text-[15px]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-[13px] font-medium text-on-surface">Company Name *</span>
                  <input
                    type="text"
                    required
                    value={formState.companyName}
                    onChange={(e) => setFormState({ ...formState, companyName: e.target.value })}
                    placeholder="e.g., Western Logistics Pvt. Ltd."
                    className="w-full px-3 py-2.5 bg-surface-container-lowest text-on-surface placeholder:text-on-surface-variant border border-outline-variant rounded-md focus:border-primary-cta focus:ring-1 focus:ring-primary-cta focus:outline-none text-[15px]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[13px] font-medium text-on-surface">Business Email *</span>
                  <div className="relative flex items-center">
                    <Mail className="w-4 h-4 text-on-surface-variant absolute left-3 pointer-events-none" />
                    <input
                      type="email"
                      required
                      value={formState.businessEmail}
                      onChange={(e) => setFormState({ ...formState, businessEmail: e.target.value })}
                      placeholder="procurement@company.in"
                      className="w-full pl-10 pr-3 py-2.5 bg-surface-container-lowest text-on-surface placeholder:text-on-surface-variant border border-outline-variant rounded-md focus:border-primary-cta focus:ring-1 focus:ring-primary-cta focus:outline-none text-[15px]"
                    />
                  </div>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-[13px] font-medium text-on-surface">Enquiry Type</span>
                  <select
                    value={formState.enquiryType}
                    onChange={(e) => setFormState({ ...formState, enquiryType: e.target.value })}
                    className="w-full px-3 py-2.5 bg-surface-container-lowest text-on-surface border border-outline-variant rounded-md focus:border-primary-cta focus:ring-1 focus:ring-primary-cta focus:outline-none text-[15px]"
                  >
                    <option>Compressed Biogas (CBG) Purchase</option>
                    <option>Bulk Distributor Partnership</option>
                    <option>Long-Term Industrial Supply Agreement</option>
                    <option>Feedstock / Raw Material Supply</option>
                    <option>Organic Fertilizer Enquiry</option>
                  </select>
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-[13px] font-medium text-on-surface">Requirement Summary</span>
                <textarea
                  rows={3}
                  value={formState.summary}
                  onChange={(e) => setFormState({ ...formState, summary: e.target.value })}
                  placeholder="Share estimated monthly volume, delivery location, or commercial questions..."
                  className="w-full px-3 py-2.5 bg-surface-container-lowest text-on-surface placeholder:text-on-surface-variant border border-outline-variant rounded-md focus:border-primary-cta focus:ring-1 focus:ring-primary-cta focus:outline-none text-[15px]"
                />
              </label>

              {feedback && (
                <div
                  className={`p-3 rounded-md text-[14px] flex items-center gap-2 ${
                    feedback.type === 'success'
                      ? 'bg-success-container text-on-success-container'
                      : 'bg-error-container text-on-error-container'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{feedback.message}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <span className="font-body text-[14px] text-on-surface-variant">Commercial enquiries only.</span>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 px-7 py-2.5 bg-primary-cta text-white rounded-full hover:bg-primary font-label text-[14px] font-medium transition-colors duration-150 disabled:opacity-60"
                >
                  <span>{submitting ? 'Submitting Enquiry...' : 'Submit Sales Enquiry'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
