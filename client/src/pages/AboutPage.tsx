import { Link } from 'react-router';
import { ArrowRight, BadgeCheck, MapPin, MessageCircle } from 'lucide-react';
import { LogoFull } from '../components/Brand';
import { ResponsiveImage } from '../components/ResponsiveImage';
import { useApi } from '../hooks/useApi';
import { useDocumentTitle } from '../hooks/useDom';
import type { SiteData } from '../services/types';
import { BUSINESS } from '../utils/business';

export default function AboutPage() {
  useDocumentTitle('Our Story');
  const { data, error } = useApi<SiteData>('/api/content/site', { staleMs: 60_000 });
  const story = data?.about.story?.trim() || BUSINESS.aboutStory;
  const images = data?.about.images ?? [];
  const paragraphs = story.split(/\n{2,}/);

  return (
    <div className="page-container flex flex-col gap-6 pt-4 lg:pt-8">
      <header className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#fff7f1] via-[#fce4ec] to-[#f6d6c5] px-5 py-8 text-center shadow-card phone:py-10 lg:py-12">
        <span className="pointer-events-none absolute -top-20 right-[-5%] h-56 w-56 rounded-full bg-white/55 blur-3xl" aria-hidden="true" />
        <LogoFull className="relative mx-auto w-40 phone:w-48 lg:w-56" eager sizes="224px" />
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight phone:text-4xl">Sweetness from Sattur</h1>
        <p className="mt-2 font-display text-[13px] tracking-[0.22em] text-muted-strong uppercase">{BUSINESS.tagline}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <span className="badge bg-white/80 px-3 py-1.5">{BUSINESS.service}</span>
          <span className="badge bg-white/80 px-3 py-1.5">{BUSINESS.certification}</span>
        </div>
      </header>

      {Boolean(error && !data) && <p role="status" className="text-center text-[13px] text-muted">Showing Creamy Bites details saved on this site.</p>}

      <section className="card mx-auto w-full max-w-3xl p-5 phone:p-7" aria-labelledby="story-heading">
        <p className="premium-eyebrow">Meet the bakery</p>
        <h2 id="story-heading" className="section-title mt-1 mb-3">Our story</h2>
        <div className="space-y-3 text-[15px] leading-relaxed text-muted-strong">
          {paragraphs.map((paragraph, index) => <p key={index} className="whitespace-pre-line">{paragraph}</p>)}
        </div>
        <div className="mt-5 grid gap-3 border-t border-light-pink pt-4 sm:grid-cols-2">
          <div className="flex items-start gap-2.5 text-[14px]">
            <MapPin size={18} className="mt-0.5 flex-none text-strawberry-ink" aria-hidden="true" />
            <span><strong className="block text-berry">Based near</strong><span className="text-muted-strong">{BUSINESS.address}</span></span>
          </div>
          <div className="flex items-start gap-2.5 text-[14px]">
            <BadgeCheck size={18} className="mt-0.5 flex-none text-[#9b7631]" aria-hidden="true" />
            <span><strong className="block text-berry">Food safety</strong><span className="text-muted-strong">{BUSINESS.certification}</span></span>
          </div>
        </div>
      </section>

      {images.length > 0 && (
        <section aria-label="Photos from Creamy Bites" className="grid grid-cols-2 gap-2.5 phone:gap-3 md:grid-cols-3">
          {images.map((img, index) => (
            <ResponsiveImage key={img.base} image={img} alt={img.alt || `Creamy Bites photo ${index + 1}`} sizes="(min-width: 768px) 33vw, 50vw" aspect="1 / 1" className="rounded-[var(--cb-card-radius)]" />
          ))}
        </section>
      )}

      <section className="mx-auto flex w-full max-w-3xl flex-col items-center gap-3 rounded-[24px] bg-berry p-5 text-center text-white phone:p-7" aria-labelledby="about-cta-heading">
        <h2 id="about-cta-heading" className="font-display text-2xl font-semibold">Let’s make something sweet</h2>
        <p className="max-w-lg text-[14px] text-white/75">Ask us about cakes, desserts, cookies and delivery availability.</p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <a href={BUSINESS.whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn min-h-12 bg-[#315c45] px-5 font-bold text-white hover:bg-[#3c7055]">
            <MessageCircle size={18} aria-hidden="true" /> WhatsApp {BUSINESS.whatsappNumber}
          </a>
          <Link to="/menu" className="btn min-h-12 border border-white/25 bg-white/10 px-5 font-semibold text-white hover:bg-white/15">
            Explore the menu <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  );
}
