import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { BarChart3, Gamepad2, ListOrdered, LogOut, Menu as MenuIcon, ScrollText, Store, Target, Users, X, Heart, ExternalLink, Coffee } from 'lucide-react';
import { LogoWordmark } from '../../components/Brand';
import { PageLoader } from '../../components/PageLoader';
import { api } from '../../services/api';
import { cx } from '../../utils/format';
import { AdminProvider, useAdmin } from './adminKit';
import AdminLogin from './AdminLogin';

const Dashboard = lazy(() => import('./AdminDashboard'));
const GamesList = lazy(() => import('./AdminGames'));
const GameEditor = lazy(() => import('./AdminGameEditor'));
const Players = lazy(() => import('./AdminPlayers'));
const Scores = lazy(() => import('./AdminScores'));
const Challenges = lazy(() => import('./AdminChallenges'));
const BakeryMenu = lazy(() => import('./AdminBakeryMenu'));
const BrandContent = lazy(() => import('./AdminBrandContent'));
const Settings = lazy(() => import('./AdminSettings'));
const CafePlay = lazy(() => import('./AdminCafePlay'));

const NAV = [
  { to: '/admin', label: 'Dashboard', icon: BarChart3, end: true },
  { to: '/admin/games', label: 'Games', icon: Gamepad2 },
  { to: '/admin/players', label: 'Players', icon: Users },
  { to: '/admin/scores', label: 'Scores', icon: ListOrdered },
  { to: '/admin/challenges', label: 'Challenges', icon: Target },
  { to: '/admin/play', label: 'Café play', icon: Coffee },
  { to: '/admin/bakery/menu', label: 'Bakery menu', icon: Store, group: 'Bakery Content' },
  { to: '/admin/bakery/brand', label: 'Brand & homepage', icon: Heart, group: 'Bakery Content' },
  { to: '/admin/settings', label: 'Security & audit', icon: ScrollText },
];

export default function AdminApp() {
  return (
    <AdminProvider>
      <AdminGate />
    </AdminProvider>
  );
}

function AdminGate() {
  const { admin, loading } = useAdmin();
  if (loading) return <PageLoader label="Loading admin…" />;
  if (!admin) return <AdminLogin />;
  return <AdminShell />;
}

function AdminShell() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <div className="min-h-svh bg-cream lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      <header
        className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-light-pink/70 bg-white/95 px-2 backdrop-blur lg:hidden"
        style={{ paddingTop: 'var(--cb-safe-top)' }}
      >
        <button type="button" className="icon-btn" aria-label="Open admin menu" aria-expanded={open} aria-controls="admin-drawer" onClick={() => setOpen(true)}>
          <MenuIcon size={22} aria-hidden="true" />
        </button>
        <LogoWordmark className="h-9" />
        <span className="badge ml-auto">Admin</span>
      </header>

      {open && <div className="fixed inset-0 z-40 bg-berry/40 lg:hidden" aria-hidden="true" onClick={() => setOpen(false)} />}
      <aside
        id="admin-drawer"
        className={cx(
          'fixed inset-y-0 left-0 z-50 flex w-[min(85vw,300px)] flex-col border-r border-light-pink/70 bg-white transition-transform lg:sticky lg:top-0 lg:z-auto lg:h-svh lg:w-auto lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
        style={{ paddingTop: 'var(--cb-safe-top)', paddingBottom: 'var(--cb-safe-bottom)' }}
        aria-label="Admin navigation"
      >
        <div className="flex h-16 items-center gap-2 px-4">
          <LogoWordmark className="h-10" />
          <span className="badge">Admin</span>
          <button type="button" className="icon-btn ml-auto lg:hidden" aria-label="Close admin menu" onClick={() => setOpen(false)}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <AdminNav />
      </aside>

      <main className="min-w-0 px-[var(--cb-page-padding)] pt-4 pb-16 lg:px-8 lg:pt-8" style={{ paddingBottom: 'max(64px, var(--cb-safe-bottom))' }}>
        <div className="mx-auto max-w-5xl">
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route index element={<Dashboard />} />
              <Route path="games" element={<GamesList />} />
              <Route path="games/new" element={<GameEditor />} />
              <Route path="games/:id" element={<GameEditor />} />
              <Route path="players" element={<Players />} />
              <Route path="scores" element={<Scores />} />
              <Route path="challenges" element={<Challenges />} />
              <Route path="play" element={<CafePlay />} />
              <Route path="bakery/menu" element={<BakeryMenu />} />
              <Route path="bakery/brand" element={<BrandContent />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/admin" replace />} />
            </Routes>
          </Suspense>
        </div>
      </main>
    </div>
  );
}

function AdminNav() {
  const { admin, setAdmin } = useAdmin();
  const navigate = useNavigate();
  let lastGroup: string | undefined;
  return (
    <nav className="flex flex-1 flex-col overflow-y-auto px-3 pb-3">
      <ul className="flex flex-col gap-0.5">
        {NAV.map((n) => {
          const heading = n.group && n.group !== lastGroup ? n.group : null;
          lastGroup = n.group;
          return (
            <li key={n.to}>
              {heading && <p className="mt-4 mb-1 px-3 text-[12px] font-semibold tracking-wide text-muted-strong uppercase">{heading}</p>}
              <NavLink
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  cx('flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-semibold', isActive ? 'bg-soft-pink text-strawberry-ink' : 'text-berry hover:bg-blush')
                }
              >
                <n.icon size={19} aria-hidden="true" /> {n.label}
              </NavLink>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto flex flex-col gap-1 border-t border-soft-pink pt-3">
        <Link to="/" className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-[14px] font-semibold text-muted-strong hover:bg-blush">
          <ExternalLink size={18} aria-hidden="true" /> View customer site
        </Link>
        <p className="px-3 text-[13px] text-muted">Signed in as {admin?.displayName}</p>
        <button
          type="button"
          className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-left text-[14px] font-semibold text-berry hover:bg-blush"
          onClick={async () => {
            await api.post('/api/admin/logout').catch(() => {});
            setAdmin(null);
            navigate('/admin');
          }}
        >
          <LogOut size={18} aria-hidden="true" /> Sign out
        </button>
      </div>
    </nav>
  );
}
