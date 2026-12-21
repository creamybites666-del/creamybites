export const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 393, height: 852 },
  { width: 412, height: 915 },
  { width: 430, height: 932 },
  { width: 600, height: 960 },
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
] as const;

export const LANDSCAPE = [
  { width: 667, height: 375 },
  { width: 844, height: 390 },
] as const;

export const ROUTES = [
  { name: 'home', path: '/' },
  { name: 'games', path: '/games' },
  { name: 'game-details', path: '/games/test-game-1' },
  { name: 'leaderboard', path: '/leaderboard/test-game-1' },
  { name: 'challenges', path: '/challenges' },
  { name: 'profile', path: '/profile' },
  // /menu is the 3D & AR menu (its own app), checked in flows.spec.ts.
  { name: 'about', path: '/about' },
  { name: 'visit', path: '/visit' },
] as const;
