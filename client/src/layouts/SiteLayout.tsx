import { Suspense, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Footer } from '../components/Footer';
import { MobileBottomNavigation, MobileHeader } from '../mobile/Navigation';
import { PageLoader } from '../components/PageLoader';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** Customer layout: sticky header, page content, footer and the mobile bottom navigation. */
export function SiteLayout() {
  return (
    <div className="flex min-h-svh flex-col">
      <a href="#main" className="sr-only z-50 rounded-full bg-white px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Skip to content
      </a>
      <ScrollToTop />
      <MobileHeader />
      <main id="main" className="has-bottom-nav relative z-10 flex-1" tabIndex={-1}>
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
        <Footer />
      </main>
      <MobileBottomNavigation />
    </div>
  );
}
