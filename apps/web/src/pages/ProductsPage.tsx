import { Link } from 'react-router-dom';
import { Flame, Bus, Network, Zap, ArrowUpRight } from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';

export function ProductsPage() {
  return (
    <PublicLayout transparentHero>
      {/* Cinematic Deep-Forest Product Overview Header */}
      <section className="relative bg-[#031816] text-white pt-32 pb-16 overflow-hidden border-b border-white/10">
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 80% 30%, rgba(110, 224, 132, 0.14) 0%, rgba(5, 29, 25, 0.0) 60%)',
          }}
        />
        <div className="relative z-10 max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-6">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 font-label text-[13px] font-medium text-white/65">
            <Link to="/" className="hover:text-white transition-colors">
              Home
            </Link>
            <span>/</span>
            <span className="text-hero-mint">Compressed Biogas (CBG)</span>
          </nav>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6">
              <div className="rounded-lg overflow-hidden border border-white/15 bg-black/30">
                <img
                  src="/images/image_3.png"
                  alt="Compressed Biogas high-pressure cylinder cascade skid ready for commercial dispatch"
                  className="w-full h-[320px] lg:h-[380px] object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-6 flex flex-col gap-6">
              <div className="flex flex-col gap-2">
                <span className="font-label text-[12px] font-semibold text-hero-mint uppercase tracking-wider">
                  IS 16087:2016 Renewable Fuel
                </span>
                <h1 className="font-display text-[34px] lg:text-[42px] leading-[1.12] font-extrabold tracking-tight text-white">
                  Compressed Biogas (CBG)
                </h1>
                <div className="w-40 flex items-center my-1" aria-hidden="true">
                  <span className="w-14 h-[2.5px] bg-hero-mint rounded-full" />
                  <span className="flex-1 h-px bg-white/25" />
                </div>
                <p className="font-body text-[16px] leading-[26px] text-white/85 max-w-prose">
                  High-purity renewable methane upgraded from anaerobic digestion of organic feedstock and compressed to
                  250 bar for direct use in industrial thermal equipment, commercial vehicles, and city gas distribution
                  networks.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 bg-white/5 border border-white/15 rounded-lg p-4 backdrop-blur-sm">
                <div>
                  <div className="font-label text-[12px] font-medium text-white/65">Methane Purity</div>
                  <div className="font-title text-[18px] font-semibold text-hero-mint tabular-nums">≥ 90.0% (v/v)</div>
                </div>
                <div>
                  <div className="font-label text-[12px] font-medium text-white/65">Dispatch Pressure</div>
                  <div className="font-title text-[18px] font-semibold text-white tabular-nums">250 bar (at 15°C)</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <Link
                  to="/portal/customer"
                  className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-primary-cta hover:bg-primary-cta-hover text-white font-label text-[14px] font-medium transition-colors"
                >
                  <span>Buy CBG in Customer Portal</span>
                  <ArrowUpRight className="w-4 h-4" />
                </Link>
                <a
                  href="#specifications"
                  className="inline-flex items-center justify-center px-7 py-3 rounded-full bg-white/10 hover:bg-white/20 text-white border border-white/35 font-label text-[14px] font-medium transition-colors"
                >
                  View Specifications
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Commercial Applications */}
      <section id="applications" className="py-14 border-b border-outline-variant bg-surface">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-6">
          <div>
            <span className="font-label text-[12px] font-semibold text-primary-cta uppercase tracking-wider">
              Use Cases
            </span>
            <h2 className="font-headline text-[28px] leading-[36px] font-bold text-on-surface mt-1">
              Commercial Applications
            </h2>
            <p className="font-body text-[15px] text-on-surface-variant mt-1">
              Compatible with existing natural gas and CNG infrastructure without equipment modification.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                icon: Flame,
                title: 'Industrial Thermal Use',
                desc: 'Clean replacement for furnace oil, LPG, and diesel in industrial boilers, kilns, and dryers.',
              },
              {
                icon: Bus,
                title: 'Commercial Fleet Fuel',
                desc: 'Drop-in fuel for CNG-compatible trucks, buses, and commercial logistics fleets.',
              },
              {
                icon: Network,
                title: 'CGD & Retail Cascades',
                desc: 'Bulk supply to City Gas Distribution networks and authorized retail dispensing stations.',
              },
              {
                icon: Zap,
                title: 'Captive Power & Heating',
                desc: 'Reliable fuel for commercial gas generators and hospitality heating systems.',
              },
            ].map((app) => (
              <div
                key={app.title}
                className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-2.5"
              >
                <app.icon className="w-5 h-5 text-primary-cta" />
                <h3 className="font-title text-[16px] font-semibold text-on-surface">{app.title}</h3>
                <p className="font-body text-[14px] text-on-surface-variant">{app.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Approved Specifications Table */}
      <section id="specifications" className="py-14 bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-6">
          <div>
            <h2 className="font-headline text-[28px] leading-[36px] font-bold text-on-surface">
              Approved Product Specifications
            </h2>
            <p className="font-body text-[15px] text-on-surface-variant mt-1">
              Engineered to meet Bureau of Indian Standards (IS 16087:2016) commercial CBG parameters.
            </p>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-6 py-3 font-label text-[13px] font-semibold text-on-surface">Gas Parameter</th>
                    <th className="px-6 py-3 font-label text-[13px] font-semibold text-on-surface">Target Specification</th>
                    <th className="px-6 py-3 font-label text-[13px] font-semibold text-on-surface">Compliance Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant text-[14px]">
                  {[
                    ['Methane (CH4) Content', '≥ 90.0% (v/v)', 'IS 16087:2016'],
                    ['Carbon Dioxide (CO2)', '≤ 4.0% (v/v)', 'IS 16087:2016'],
                    ['Hydrogen Sulphide (H2S)', '≤ 20 mg/m³', 'IS 16087:2016'],
                    ['Moisture Content', '≤ 5 mg/m³', 'IS 16087:2016'],
                    ['Filling Pressure', '250 bar (at 15°C)', 'PESO Gas Cylinder Rules'],
                  ].map(([param, target, ref]) => (
                    <tr key={param} className="hover:bg-surface-container-low transition-colors duration-150">
                      <td className="px-6 py-3.5 text-on-surface">{param}</td>
                      <td className="px-6 py-3.5 text-on-surface tabular-nums font-mono">{target}</td>
                      <td className="px-6 py-3.5 text-on-surface-variant">{ref}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Supply & Delivery Formats */}
      <section id="logistics" className="py-14 bg-surface">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 flex flex-col gap-6">
            <div>
              <h2 className="font-headline text-[28px] leading-[36px] font-bold text-on-surface">
                Supply &amp; Logistics Formats
              </h2>
              <p className="font-body text-[15px] text-on-surface-variant mt-1">
                Flexible dispatch modes tailored to your facility&apos;s consumption profile and receiving infrastructure.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 flex flex-col gap-1">
                <h3 className="font-title text-[16px] font-semibold text-on-surface">Cascade Cylinder Skids</h3>
                <p className="font-body text-[14px] text-on-surface-variant">
                  Interchangeable high-pressure cylinder banks for industrial burners and mid-volume commercial buyers.
                </p>
              </div>
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-5 flex flex-col gap-1">
                <h3 className="font-title text-[16px] font-semibold text-on-surface">Bulk Tube Trailers</h3>
                <p className="font-body text-[14px] text-on-surface-variant">
                  High-capacity mobile cascades for distributors, fleet depots, and regional CGD partners.
                </p>
              </div>
            </div>
            <div>
              <a
                href="/#contact"
                className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-primary-cta hover:bg-primary text-white font-label text-[14px] font-medium transition-colors"
              >
                <span>Request Bulk Supply Quote</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-lg overflow-hidden border border-outline-variant bg-surface-container-lowest">
              <img src="/images/image_4.png" alt="Commercial gas metering and distribution manifold" className="w-full h-64 object-cover" />
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
