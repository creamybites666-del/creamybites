import { useMemo, useState } from 'react';
import { CakeSlice, Cookie, IceCreamCone, MessageCircle, Star } from 'lucide-react';
import { Link } from 'react-router';
import { ResponsiveImage } from '../components/ResponsiveImage';
import { SectionHeader } from '../components/States';
import { useApi } from '../hooks/useApi';
import { useDocumentTitle } from '../hooks/useDom';
import type { MenuData, MenuItemData } from '../services/types';
import { cx, formatPrice } from '../utils/format';
import { BUSINESS } from '../utils/business';

/** Informational menu only — no cart, ordering or payments. */
export default function MenuPage() {
  useDocumentTitle('Our Menu');
  const { data } = useApi<MenuData>('/api/menu', { staleMs: 60_000 });
  const [active, setActive] = useState<string>('');

  const items = data?.items ?? [];
  const specials = items.filter((item) => item.todaysSpecial && item.available);
  const featured = items.filter((item) => item.featured);
  const sections = useMemo(() => {
    if (!data) return [];
    const categorized = data.categories
      .map((category) => ({ id: category.id, name: category.name, description: category.description, items: data.items.filter((item) => item.categoryId === category.id) }))
      .filter((section) => section.items.length);
    const uncategorized = data.items.filter((item) => !item.categoryId);
    if (uncategorized.length) categorized.push({ id: 'other', name: categorized.length ? 'More treats' : 'Our treats', description: '', items: uncategorized });
    return categorized;
  }, [data]);
  const shown = active ? sections.filter((section) => section.id === active) : sections;

  return (
    <div className="page-container flex flex-col gap-5 pt-4 lg:pt-8">
      <header className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#fff7f1] via-[#fce4ec] to-[#f6d6c5] p-5 shadow-card phone:p-7">
        <p className="premium-eyebrow">{BUSINESS.service}</p>
        <h1 className="page-title mt-1">Cakes, Desserts &amp; Cookies</h1>
        <p className="mt-2 max-w-2xl whitespace-pre-line text-muted-strong">
          {data?.intro || `Made with love at Creamy Bites. ${BUSINESS.delivery}. Message us for current options and pricing.`}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full border border-[#c9a45c]/35 bg-white/70 px-3 py-1.5 text-[12px] font-semibold text-[#846525]">{BUSINESS.certification}</span>
          <span className="inline-flex items-center rounded-full bg-white/65 px-3 py-1.5 text-[12px] font-semibold text-berry">{BUSINESS.address}</span>
        </div>
      </header>

      {items.length === 0 ? (
        <MenuCategoryGuide />
      ) : (
        <>
          {specials.length > 0 && (
            <section aria-labelledby="specials-heading" className="rounded-[22px] bg-gradient-to-br from-soft-pink to-blush p-4 phone:p-5">
              <SectionHeader id="specials-heading" title="Today's specials" />
              <MenuGrid items={specials} />
            </section>
          )}
          {featured.length > 0 && (
            <section aria-labelledby="featured-heading">
              <SectionHeader id="featured-heading" title="Featured favourites" />
              <MenuGrid items={featured} />
            </section>
          )}
          {sections.length > 1 && (
            <div className="scroll-row -mx-[var(--cb-page-padding)] px-[var(--cb-page-padding)]" role="group" aria-label="Menu categories">
              <button type="button" className="chip" aria-pressed={!active} onClick={() => setActive('')}>Everything</button>
              {sections.map((section) => (
                <button key={section.id} type="button" className="chip" aria-pressed={active === section.id} onClick={() => setActive(active === section.id ? '' : section.id)}>
                  {section.name}
                </button>
              ))}
            </div>
          )}
          {shown.map((section) => (
            <section key={section.id} aria-labelledby={`cat-${section.id}`}>
              <SectionHeader id={`cat-${section.id}`} title={section.name} subtitle={section.description || undefined} />
              <MenuGrid items={section.items} />
            </section>
          ))}
          <p className="text-center text-[13px] text-muted">Prices and availability may change. Please ask our team.</p>
        </>
      )}
    </div>
  );
}

const MENU_GROUPS = [
  { name: 'Cakes', note: 'Ask us about available cake options and pricing.', icon: CakeSlice },
  { name: 'Desserts', note: 'Message us for the current dessert selection.', icon: IceCreamCone },
  { name: 'Cookies', note: 'Ask us about available cookie varieties and pricing.', icon: Cookie },
];

function MenuCategoryGuide() {
  return (
    <>
      <section aria-labelledby="menu-categories-heading">
        <div className="mb-3">
          <p className="premium-eyebrow">Made for your sweet moments</p>
          <h2 id="menu-categories-heading" className="section-title mt-1">Explore the menu</h2>
        </div>
        <ul className="grid gap-3 sm:grid-cols-3">
          {MENU_GROUPS.map(({ name, note, icon: Icon }) => (
            <li key={name}>
              <article className="card flex h-full flex-col p-4 phone:p-5">
                <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-blush text-strawberry-ink">
                  <Icon size={25} aria-hidden="true" />
                </span>
                <h3 className="font-display text-xl font-semibold">{name}</h3>
                <p className="mt-1 flex-1 text-[13px] leading-relaxed text-muted-strong">{note}</p>
                <a href={BUSINESS.whatsappUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-10 items-center gap-2 text-[13px] font-semibold text-strawberry-ink hover:underline">
                  Ask on WhatsApp <MessageCircle size={15} aria-hidden="true" />
                </a>
              </article>
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col items-center gap-3 rounded-[24px] bg-berry px-5 py-6 text-center text-white phone:py-8">
        <p className="font-display text-2xl font-semibold">A sweet order starts with a message</p>
        <p className="text-[14px] text-white/70">Contact Creamy Bites for current varieties, availability and prices.</p>
        <a href={BUSINESS.whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn min-h-12 bg-[#315c45] px-5 font-bold text-white hover:bg-[#3c7055]">
          <MessageCircle size={18} aria-hidden="true" /> WhatsApp {BUSINESS.whatsappNumber}
        </a>
        <Link to="/visit" className="text-[13px] font-semibold text-[#f0dca8] hover:underline">{BUSINESS.address} · {BUSINESS.delivery}</Link>
      </section>
    </>
  );
}

function MenuGrid({ items }: { items: MenuItemData[] }) {
  return (
    <ul className="game-grid">
      {items.map((item) => (
        <li key={item.id}><MenuCard item={item} /></li>
      ))}
    </ul>
  );
}

function MenuCard({ item }: { item: MenuItemData }) {
  const price = formatPrice(item.price, item.currency);
  return (
    <article className={cx('card flex h-full flex-col overflow-hidden', !item.available && 'opacity-75')}>
      <div className="relative">
        <ResponsiveImage image={item.image} alt={item.image ? item.name : ''} sizes="(min-width: 1024px) 280px, (min-width: 600px) 31vw, 47vw" aspect="1 / 1" className="rounded-none" fallback="🧁" />
        {item.featured && <span className="badge absolute top-2 left-2 bg-white/95"><Star size={12} fill="currentColor" aria-hidden="true" /> Featured</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3 className="min-w-0 font-sans text-[15px] leading-snug font-bold break-words">{item.name}</h3>
        {price && <p className="text-[15px] font-bold text-strawberry-ink">{price}</p>}
        {item.description && <p className="line-clamp-2 text-[13px] text-muted">{item.description}</p>}
        {!item.available && <span className="badge mt-auto self-start bg-blush text-muted-strong">Currently unavailable</span>}
      </div>
    </article>
  );
}
