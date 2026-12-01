import { lazy, Suspense } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { SiteLayout } from './layouts/SiteLayout';
import { PageLoader } from './components/PageLoader';
import { RouteError } from './pages/RouteError';
import HomePage from './pages/HomePage';

// Route-level code splitting: only the homepage ships in the initial bundle.
const GamesPage = lazy(() => import('./pages/GamesPage'));
const GameDetailsPage = lazy(() => import('./pages/GameDetailsPage'));
const PlayPage = lazy(() => import('./pages/PlayPage'));
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage'));
const ChallengesPage = lazy(() => import('./pages/ChallengesPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const MenuPage = lazy(() => import('./pages/MenuPage'));
const AboutPage = lazy(() => import('./pages/AboutPage'));
const VisitPage = lazy(() => import('./pages/VisitPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const PassPage = lazy(() => import('./pages/PassPage'));
const CounterPage = lazy(() => import('./pages/CounterPage'));
const AdminApp = lazy(() => import('./pages/admin/AdminApp'));

const router = createBrowserRouter([
  {
    element: <SiteLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'games', element: <GamesPage /> },
      { path: 'games/:slug', element: <GameDetailsPage /> },
      { path: 'leaderboard', element: <LeaderboardPage /> },
      { path: 'leaderboard/:slug', element: <LeaderboardPage /> },
      { path: 'challenges', element: <ChallengesPage /> },
      { path: 'profile', element: <ProfilePage /> },
      { path: 'menu', element: <MenuPage /> },
      { path: 'about', element: <AboutPage /> },
      { path: 'visit', element: <VisitPage /> },
      { path: 'pass', element: <PassPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    // Dedicated full-screen game player: no site header, footer or bottom navigation.
    path: 'play/:slug',
    errorElement: <RouteError />,
    element: (
      <Suspense fallback={<PageLoader label="Getting the game ready…" />}>
        <PlayPage />
      </Suspense>
    ),
  },
  {
    // Counter tablet: rotating QR + café network beacon (no site navigation).
    path: 'counter',
    errorElement: <RouteError />,
    element: (
      <Suspense fallback={<PageLoader />}>
        <CounterPage />
      </Suspense>
    ),
  },
  {
    path: 'admin/*',
    errorElement: <RouteError />,
    element: (
      <Suspense fallback={<PageLoader />}>
        <AdminApp />
      </Suspense>
    ),
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
