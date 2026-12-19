import { Link } from 'react-router-dom';
import { Eye, Flag, User, Wrench, Briefcase, CheckCircle2, ArrowRight } from 'lucide-react';
import { PublicLayout, COMPANY_NAME } from '../components/PublicLayout';

export function AboutPage() {
  return (
    <PublicLayout transparentHero>
      {/* Cinematic Deep-Forest Subpage Banner */}
      <section className="relative bg-[#031816] text-white pt-32 pb-16 overflow-hidden border-b border-white/10">
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 85% 20%, rgba(110, 224, 132, 0.14) 0%, rgba(5, 29, 25, 0.0) 55%)',
          }}
        />
        <div className="relative z-10 max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-6">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 font-label text-[13px] font-medium text-white/65">
            <Link to="/" className="hover:text-white transition-colors">
              Home
            </Link>
            <span>/</span>
            <span className="text-hero-mint">About Us</span>
          </nav>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 flex flex-col gap-4">
              <h1 className="font-display text-[34px] lg:text-[42px] leading-[1.15] font-extrabold tracking-tight text-white">
                Building Dependable <span className="text-hero-mint">Renewable Gas Infrastructure</span>
              </h1>
              <div className="w-40 flex items-center" aria-hidden="true">
                <span className="w-14 h-[2.5px] bg-hero-mint rounded-full" />
                <span className="flex-1 h-px bg-white/25" />
              </div>
              <p className="font-body text-[16px] leading-[26px] text-white/85 max-w-prose">
                {COMPANY_NAME} is an industrial Compressed Biogas (CBG) manufacturing and commercial distribution
                company currently in its planning and engineering stage. Our focus is on disciplined plant engineering,
                transparent feedstock partnerships, and reliable commercial fuel supply.
              </p>
            </div>
            <div className="lg:col-span-5 bg-white/5 border border-white/15 rounded-lg p-6 flex flex-col gap-2 backdrop-blur-sm">
              <span className="font-label text-[12px] font-semibold text-hero-mint uppercase tracking-wider">
                Project Stage
              </span>
              <h2 className="font-title text-[18px] font-semibold text-white">
                Planning &amp; Engineering Phase
              </h2>
              <p className="font-body text-[14px] text-white/75 leading-relaxed">
                Currently executing detailed plant engineering, industrial automation architecture, and commercial
                offtake alignment ahead of commissioning.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Vision & Mission */}
      <section className="py-14 border-b border-outline-variant bg-surface">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 grid grid-cols-1 md:grid-cols-2 gap-6">
          <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-2.5">
            <div className="flex items-center gap-2 text-primary-cta">
              <Eye className="w-5 h-5" />
              <h2 className="font-title text-[20px] font-semibold text-on-surface">Our Vision</h2>
            </div>
            <p className="font-body text-[15px] text-on-surface-variant leading-relaxed">
              To be a trusted regional producer of industrial-grade Compressed Biogas, enabling commercial businesses and
              transport fleets to transition to reliable, domestically produced renewable fuel.
            </p>
          </article>

          <article className="bg-surface-container-lowest border border-outline-variant rounded-lg p-6 flex flex-col gap-2.5">
            <div className="flex items-center gap-2 text-secondary">
              <Flag className="w-5 h-5" />
              <h2 className="font-title text-[20px] font-semibold text-on-surface">Our Mission</h2>
            </div>
            <p className="font-body text-[15px] text-on-surface-variant leading-relaxed">
              To operate safe, automated waste-to-energy facilities that deliver consistent fuel quality, fair long-term
              value to agricultural feedstock suppliers, and dependable service to bulk energy buyers.
            </p>
          </article>
        </div>
      </section>

      {/* Leadership */}
      <section className="py-14 bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 flex flex-col gap-6">
          <div>
            <span className="font-label text-[12px] font-semibold text-primary-cta uppercase tracking-wider">
              Organization
            </span>
            <h2 className="font-headline text-[28px] leading-[36px] font-bold text-on-surface mt-1">
              Leadership &amp; Governance
            </h2>
            <p className="font-body text-[15px] text-on-surface-variant max-w-prose mt-1">
              Guided by an experienced management and engineering team overseeing project execution, regulatory
              compliance, and commercial operations.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                icon: User,
                name: 'Arvind Deshpande',
                role: 'Managing Director',
                bio: 'Oversees corporate strategy, capital planning, and institutional energy partnerships.',
              },
              {
                icon: Wrench,
                name: 'Meera Nair',
                role: 'Director — Plant & Process Engineering',
                bio: 'Leads plant design, safety compliance, and industrial automation integration.',
              },
              {
                icon: Briefcase,
                name: 'Kavita Menon',
                role: 'Head — Commercial & Supply Chain',
                bio: 'Manages distributor networks, industrial offtake agreements, and feedstock procurement.',
              },
            ].map((leader) => (
              <div
                key={leader.name}
                className="bg-surface border border-outline-variant rounded-lg p-6 flex flex-col gap-2"
              >
                <div className="w-10 h-10 rounded-lg bg-primary-container text-primary flex items-center justify-center mb-1">
                  <leader.icon className="w-5 h-5" />
                </div>
                <h3 className="font-title text-[16px] font-semibold text-on-surface">{leader.name}</h3>
                <span className="font-label text-[13px] font-semibold text-primary-cta">{leader.role}</span>
                <p className="font-body text-[14px] text-on-surface-variant">{leader.bio}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Renewable Energy Commitment & Company Journey */}
      <section className="py-14 border-b border-outline-variant bg-surface">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 flex flex-col gap-4">
            <h2 className="font-headline text-[28px] leading-[36px] font-bold text-on-surface">
              Renewable Energy Commitment
            </h2>
            <p className="font-body text-[15px] text-on-surface-variant leading-relaxed">
              We are committed to responsible resource recovery. By sourcing agricultural waste through structured
              supplier agreements and converting it into clean-burning CBG, {COMPANY_NAME} reduces open-field residue
              burning and supports regional industrial decarbonization.
            </p>
            <div className="rounded-lg overflow-hidden border border-outline-variant bg-surface-container-lowest">
              <img src="/images/image_2.png" alt="Industrial gas handling infrastructure" className="w-full h-56 object-cover" />
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col gap-4">
            <h2 className="font-headline text-[28px] leading-[36px] font-bold text-on-surface">
              Company Journey &amp; Project Milestones
            </h2>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-lg divide-y divide-outline-variant">
              {[
                {
                  phase: 'Phase 1',
                  active: true,
                  title: 'Site Selection & Feedstock Assessment',
                  desc: 'Feasibility study, regional biomass mapping, and land acquisition for industrial operations.',
                },
                {
                  phase: 'Phase 2',
                  active: true,
                  title: 'Detailed Engineering & Automation Design',
                  desc: 'Process engineering, safety layout, and digital platform architecture (Current Stage).',
                },
                {
                  phase: 'Phase 3',
                  active: false,
                  title: 'Construction & Statutory Commissioning',
                  desc: 'Civil works, equipment installation, safety inspections, and trial gas generation.',
                },
                {
                  phase: 'Phase 4',
                  active: false,
                  title: 'Commercial Supply & Distribution',
                  desc: 'Scheduled bulk cascade dispatch and long-term industrial fuel deliveries.',
                },
              ].map((m) => (
                <div key={m.phase} className="p-4 flex items-start gap-4">
                  <span
                    className={`font-mono text-[14px] font-semibold shrink-0 pt-0.5 ${
                      m.active ? 'text-primary-cta' : 'text-on-surface-variant'
                    }`}
                  >
                    {m.phase}
                  </span>
                  <div className="flex flex-col gap-1">
                    <h3 className="font-title text-[16px] font-semibold text-on-surface">{m.title}</h3>
                    <p className="font-body text-[14px] text-on-surface-variant">{m.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Planned Infrastructure & Compliance */}
      <section className="py-14 bg-surface-container-lowest border-b border-outline-variant">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-6 flex flex-col gap-4">
            <h2 className="font-headline text-[24px] leading-[32px] font-bold text-on-surface">
              Planned Infrastructure Overview
            </h2>
            <p className="font-body text-[15px] text-on-surface-variant">
              The planned facility is designed around standardized industrial safety and automated process control to
              ensure consistent gas purity and reliable dispatch readiness.
            </p>
            <ul className="flex flex-col gap-2.5 font-body text-[15px] text-on-surface">
              {[
                'Dedicated feedstock reception, sorting, and pre-treatment yard',
                'Automated anaerobic digestion and biogas purification units',
                'High-pressure compression and PESO-compliant cascade filling bays',
                'On-site quality testing laboratory and commercial weighbridge',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-primary-cta mt-0.5 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-6 flex flex-col gap-4">
            <h2 className="font-headline text-[24px] leading-[32px] font-bold text-on-surface">
              Certifications &amp; Regulatory Alignment
            </h2>
            <p className="font-body text-[15px] text-on-surface-variant">
              All facility designs are aligned with Indian statutory and fuel quality standards. Final certifications
              will be published upon commissioning.
            </p>
            <div className="bg-surface border border-outline-variant rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-4 py-3 font-label text-[13px] font-semibold text-on-surface">Standard / Authority</th>
                    <th className="px-4 py-3 font-label text-[13px] font-semibold text-on-surface">Stage Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant font-body text-[14px]">
                  <tr>
                    <td className="px-4 py-3 text-on-surface">IS 16087:2016 (CBG Fuel Quality)</td>
                    <td className="px-4 py-3 text-primary-cta font-medium">Design Compliant</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 text-on-surface">PESO Gas Cylinder &amp; Storage Rules</td>
                    <td className="px-4 py-3 text-on-surface-variant">Engineering Review</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 text-on-surface">State Pollution Control Board Norms</td>
                    <td className="px-4 py-3 text-on-surface-variant">Pre-Commissioning</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-12 bg-surface">
        <div className="max-w-[1280px] mx-auto px-[5%] lg:px-8">
          <div className="bg-[#051D19] text-white rounded-lg p-6 lg:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <h2 className="font-headline text-[24px] font-bold text-white">Partner With {COMPANY_NAME}</h2>
              <p className="font-body text-[15px] text-white/75 mt-1">
                Discuss commercial CBG offtake, distributorship, or biomass supply agreements.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                to="/products"
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white border border-white/30 font-label text-[14px] font-medium transition-colors"
              >
                Explore Products
              </Link>
              <a
                href="/#contact"
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-primary-cta hover:bg-primary-cta-hover text-white font-label text-[14px] font-medium transition-colors"
              >
                <span>Contact Commercial Team</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
