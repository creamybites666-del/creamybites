import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { ChevronDown, Gamepad2, Heart, House, Map, MapPin, Menu as MenuIcon, MessageCircle, Target, Trophy, User, Utensils } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { InstagramIcon, LogoBadge, LogoWordmark } from '../components/Brand';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { usePlayer } from '../hooks/usePlayer';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { cx } from '../utils/format';
import { BUSINESS } from '../utils/business';

export const PRIMARY_NAV = [
  { to: '/', label: 'Home', icon: House, end: true },
  { to: '/games', label: 'Games', icon: Gamepad2, end: false },
  { to: '/leaderboard', label: 'Leaderboard', short: 'Ranks', icon: Trophy, end: false },
  { to: '/challenges', label: 'Challenges', icon: Target, end: false },
  { to: '/profile', label: 'Profile', icon: User, end: false },
] as const;

export const BAKERY_NAV = [
  { to: '/menu', label: 'Our Menu', icon: Utensils },
  { to: '/about', label: 'Our Story', icon: Heart },
  { to: '/visit', label: 'Find Us', icon: MapPin },
] as const;

export function MobileHeader() {
  const { player } = usePlayer();
  const [scrolled, setScrolled] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();
  const { instagramUrl } = useSiteConfig();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => setMoreOpen(false), [location.pathname]);

  return (
    <header
      className={cx(
        'vt-header sticky top-0 z-40 transition-[background-color,box-shadow]',
        scrolled
          ? 'border-b border-[#c9a45c]/25 bg-[#fff9f2]/95 shadow-[0_8px_24px_-20px_rgb(84_43_58/0.6)] backdrop-blur-xl'
          : 'border-b border-[#c9a45c]/15 bg-[#fff9f2]/80 backdrop-blur-md',
      )}
      style={{ paddingTop: 'var(--cb-safe-top)' }}
    >
      <div className="page-container relative flex h-[72px] items-center gap-2 lg:h-[88px]">
        <Link to="/" viewTransition className="flex flex-none items-center gap-2.5 rounded-full" aria-label="Creamy Bites home">
          <LogoBadge className={cx('transition-[width] duration-200', scrolled ? 'w-12 lg:w-14' : 'w-[60px] lg:w-[72px]')} label="Creamy Bites" />
          <span className="hidden flex-col leading-tight select-none lg:flex">
            <LogoWordmark className={cx('h-auto w-auto transition-[height] duration-200', scrolled ? 'h-8 lg:h-9' : 'h-9 lg:h-10')} />
            <span className={cx('text-strawberry-ink/80 font-medium italic transition-[font-size] duration-200', scrolled ? 'text-[10px] lg:text-[11px]' : 'text-[11px] lg:text-[13px]')}>
              Love at first bite.
            </span>
          </span>
        </Link>

        <nav aria-label="Main" className="hidden flex-1 items-center justify-center gap-1 lg:flex">
          {PRIMARY_NAV.filter((n) => n.to !== '/profile').map((n) => (
            <NavLink
              viewTransition
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                cx(
                  'rounded-full px-3.5 py-2 text-[14px] font-semibold transition-all duration-200',
                  isActive ? 'bg-berry text-white shadow-[0_7px_16px_-8px_rgb(84_43_58/0.7)]' : 'text-berry/85 hover:bg-white hover:text-strawberry-ink',
                )
              }
            >
              {n.label}
            </NavLink>
          ))}
          {BAKERY_NAV.map((n) => (
            <NavLink
              viewTransition
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                cx(
                  'rounded-full px-3.5 py-2 text-[14px] font-semibold transition-all duration-200',
                  isActive ? 'bg-berry text-white shadow-[0_7px_16px_-8px_rgb(84_43_58/0.7)]' : 'text-berry/85 hover:bg-white hover:text-strawberry-ink',
                )
              }
            >
              {n.label === 'Our Story' ? 'About' : n.label === 'Our Menu' ? 'Menu' : n.label}
            </NavLink>
          ))}
        </nav>

        {/* Centred wordmark — mobile only */}
        <Link to="/" viewTransition className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center leading-none select-none lg:hidden" aria-label="Creamy Bites home">
          <span className="font-['Fraunces',serif] text-[19px] font-semibold tracking-tight text-berry">Creamy Bites</span>
          <span className="text-[10px] font-medium italic tracking-wide text-strawberry-ink/70">Love at first bite.</span>
        </Link>

        <div className="ml-auto flex items-center gap-1">
          <Link
            to="/profile"
            className="hidden min-h-11 items-center gap-1.5 rounded-full bg-white/70 py-1 pr-1 pl-1 shadow-sm ring-1 ring-light-pink hover:bg-white lg:flex lg:pr-3"
            aria-label={player ? `Your profile, ${player.nickname}` : 'Player profile'}
          >
            <Avatar avatar={player?.avatar} size="md" />
            <span className="hidden max-w-[9rem] truncate text-[14px] font-semibold xl:inline">{player ? player.nickname : 'Guest'}</span>
            <ChevronDown size={16} className="hidden text-muted-strong lg:block" aria-hidden="true" />
          </Link>
          <a
            href={BUSINESS.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden min-h-11 items-center gap-2 rounded-full bg-[#315c45] px-4 text-[13px] font-bold text-white shadow-[0_8px_18px_-12px_rgb(49_92_69/0.8)] transition hover:bg-[#274b39] xl:inline-flex"
          >
            <MessageCircle size={16} aria-hidden="true" /> WhatsApp
          </a>
          <button type="button" className="icon-btn lg:hidden" aria-label="More from Creamy Bites" onClick={() => setMoreOpen(true)}>
            <MenuIcon size={22} aria-hidden="true" />
          </button>
        </div>
      </div>

      <ResponsiveModal open={moreOpen} onClose={() => setMoreOpen(false)} title="Explore Creamy Bites" description="In-home service · Cakes, desserts and cookies.">
        <ul className="grid gap-2 pb-2">
          <li>
            <a href={BUSINESS.whatsappUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-12 items-center gap-3 rounded-2xl bg-[#315c45] px-4 font-semibold text-white">
              <MessageCircle size={20} aria-hidden="true" /> WhatsApp · {BUSINESS.whatsappNumber}
            </a>
          </li>
          {BAKERY_NAV.map((n) => (
            <li key={n.to}>
              <Link to={n.to} className="flex min-h-12 items-center gap-3 rounded-2xl bg-blush px-4 font-semibold">
                <n.icon size={20} className="text-strawberry-ink" aria-hidden="true" /> {n.label}
              </Link>
            </li>
          ))}
          {instagramUrl && (
            <li>
              <a href={instagramUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-12 items-center gap-3 rounded-2xl bg-blush px-4 font-semibold">
                <InstagramIcon size={20} className="text-strawberry-ink" /> Instagram
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </li>
          )}
          <li>
            <Link to="/games" className="flex min-h-12 items-center gap-3 rounded-2xl px-4 font-semibold text-strawberry-ink">
              <Map size={20} aria-hidden="true" /> Back to the games
            </Link>
          </li>
        </ul>
      </ResponsiveModal>
    </header>
  );
}

export function MobileBottomNavigation() {
  const { pathname } = useLocation();
  const active = PRIMARY_NAV.findIndex((n) => (n.end ? pathname === n.to : pathname === n.to || pathname.startsWith(`${n.to}/`)));
  return (
    <nav
      aria-label="Primary"
      className="vt-bottom-nav fixed inset-x-0 bottom-0 z-40 rounded-t-[22px] bg-white/97 backdrop-blur lg:hidden"
      style={{
        paddingBottom: 'max(6px, var(--cb-safe-bottom))',
        paddingLeft: 'var(--cb-safe-left)',
        paddingRight: 'var(--cb-safe-right)',
        boxShadow: 'var(--cb-shadow-float)',
      }}
    >
      <ul className="relative mx-auto grid h-16 max-w-xl grid-cols-5">
        {/* Sliding highlight behind the active tab (CSS transform, so it's cheap to animate). */}
        <li
          aria-hidden="true"
          className={cx('pointer-events-none absolute top-2 left-0 h-9 w-1/5 transition-[transform,opacity] duration-300 ease-out', active < 0 && 'opacity-0')}
          style={{ transform: `translateX(${Math.max(active, 0) * 100}%)` }}
        >
          <span className="mx-auto block h-full w-14 rounded-full bg-soft-pink" />
        </li>
        {PRIMARY_NAV.map((n) => (
          <li key={n.to} className="flex">
            <NavLink
              viewTransition
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                cx(
                  'group flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold tracking-tight transition-colors',
                  isActive ? 'text-strawberry-ink' : 'text-berry',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span className={cx('relative flex h-8 w-12 items-center justify-center rounded-full transition-transform duration-200', isActive ? 'anim-pop' : 'group-active:scale-90')}>
                    <n.icon
                      size={22}
                      strokeWidth={isActive ? 2.3 : 1.8}
                      fill={isActive ? 'rgb(231 84 128 / 0.22)' : 'none'}
                      aria-hidden="true"
                    />
                  </span>
                  <span className="leading-none">
                    {'short' in n ? (
                      <>
                        <span className="xs:hidden">{n.short}</span>
                        <span className="hidden xs:inline">{n.label}</span>
                      </>
                    ) : (
                      n.label
                    )}
                  </span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
