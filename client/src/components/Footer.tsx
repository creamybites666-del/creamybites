import { Link } from 'react-router';
import { ArrowUpRight, BadgeCheck, MapPin, MessageCircle, Navigation } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import type { SiteData } from '../services/types';
import { BUSINESS, businessMapUrl } from '../utils/business';
import { InstagramIcon, LogoBadge } from './Brand';

export function Footer() {
  const { data: site } = useApi<SiteData>('/api/content/site', { staleMs: 5 * 60_000 });
  const instagram = site?.instagramUrl || 'https://www.instagram.com/creamy_bites_s/';
  const visit = site?.visit;
  const address = visit?.address || BUSINESS.address;
  const mapHref = visit?.directionsUrl || businessMapUrl;
  const links = [
    { to: '/games', label: 'Games' },
    { to: '/menu', label: 'Our Menu' },
    { to: '/about', label: 'Our Story' },
    { to: '/visit', label: 'Find Us' },
  ];

  return (
    <footer className="relative mt-[calc(var(--cb-section-gap)+12px)] overflow-hidden bg-[#2b1720] text-white">
      <svg className="absolute -top-[23px] left-0 h-6 w-full text-[#2b1720]" viewBox="0 0 1440 48" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 48V22C180 2 360 0 540 14s360 30 540 18 270-30 360-26v20z" fill="currentColor" />
      </svg>
      <div className="pointer-events-none absolute -top-40 right-[-8%] h-80 w-80 rounded-full bg-[#c9a45c]/10 blur-3xl" aria-hidden="true" />

      <div className="page-container relative grid gap-8 py-10 sm:grid-cols-2 lg:grid-cols-[1.2fr_0.75fr_1fr_1fr] lg:gap-10 lg:py-12">
        <section aria-labelledby="footer-brand-heading">
          <Link to="/" viewTransition className="inline-flex items-center gap-3" aria-label="Creamy Bites home">
            <LogoBadge className="w-14 rounded-full ring-2 ring-[#c9a45c]/40" eager={false} />
            <span>
              <span id="footer-brand-heading" className="block font-display text-[23px] font-semibold leading-tight">Creamy Bites</span>
              <span className="mt-1 block text-[12px] font-medium tracking-[0.14em] text-[#e6c986] uppercase">{BUSINESS.tagline}</span>
            </span>
          </Link>
          <p className="mt-5 text-sm font-semibold text-white/85">{BUSINESS.service}</p>
          <p className="mt-1 text-[13px] text-white/65">{BUSINESS.products.join(' · ')}</p>
          <span className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#c9a45c]/35 bg-[#c9a45c]/10 px-3 py-1.5 text-[12px] font-semibold text-[#f0dca8]">
            <BadgeCheck size={15} aria-hidden="true" /> {BUSINESS.certification}
          </span>
        </section>

        <nav aria-label="Footer" className="sm:pt-1">
          <h2 className="mb-3 text-[11px] font-bold tracking-[0.17em] text-[#e6c986] uppercase">Explore</h2>
          <ul className="grid gap-1">
            {links.map((link) => (
              <li key={link.to}>
                <Link to={link.to} className="inline-flex min-h-9 items-center text-[14px] text-white/75 transition-colors hover:text-white">
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <a href={instagram} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-2 text-[14px] text-white/75 transition-colors hover:text-white">
                <InstagramIcon size={17} /> Instagram <span className="sr-only">(opens in a new tab)</span>
              </a>
            </li>
          </ul>
        </nav>

        <section aria-labelledby="footer-location-heading" className="sm:pt-1">
          <h2 id="footer-location-heading" className="mb-3 text-[11px] font-bold tracking-[0.17em] text-[#e6c986] uppercase">Visit &amp; Delivery</h2>
          <a href={mapHref} target="_blank" rel="noopener noreferrer" className="group flex items-start gap-2.5 text-[14px] text-white/85 transition-colors hover:text-white">
            <MapPin size={18} className="mt-0.5 flex-none text-[#e6c986]" aria-hidden="true" />
            <span>{address}<span className="mt-1 block text-[12px] text-white/55">{BUSINESS.delivery}</span></span>
            <ArrowUpRight size={14} className="mt-0.5 flex-none text-white/45 transition group-hover:text-[#e6c986]" aria-hidden="true" />
          </a>
          <Link to="/visit" className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-white/20 px-3.5 text-[13px] font-semibold text-white transition hover:border-[#e6c986]/70 hover:bg-white/5">
            <Navigation size={15} className="text-[#e6c986]" aria-hidden="true" /> Open map &amp; details
          </Link>
        </section>

        <section aria-labelledby="footer-contact-heading" className="sm:pt-1">
          <h2 id="footer-contact-heading" className="mb-3 text-[11px] font-bold tracking-[0.17em] text-[#e6c986] uppercase">Say Hello</h2>
          <p className="mb-3 text-[13px] leading-relaxed text-white/60">For cakes, desserts and cookies, message us on WhatsApp.</p>
          <a href={BUSINESS.whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2.5 rounded-full bg-[#315c45] px-4 text-[14px] font-bold text-white shadow-[0_10px_24px_-14px_rgb(49_92_69/0.9)] transition hover:bg-[#3c7055]">
            <MessageCircle size={17} aria-hidden="true" /> WhatsApp {BUSINESS.whatsappNumber}
          </a>
          {visit?.email && <a href={`mailto:${visit.email}`} className="mt-2 block text-[12px] text-white/60 hover:text-white">{visit.email}</a>}
        </section>
      </div>

      <div className="page-container relative flex flex-col gap-1 border-t border-white/10 py-4 text-[12px] text-white/50 sm:flex-row sm:items-center sm:justify-between">
        <span>© {new Date().getFullYear()} Creamy Bites</span>
        <span className="font-display text-[13px] italic tracking-wide text-[#e6c986]/80">Love at first bite</span>
      </div>
    </footer>
  );
}
