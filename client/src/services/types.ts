export interface ImageAsset {
  base: string;
  widths: number[];
  width: number;
  height: number;
  alt?: string;
}

export type Orientation = 'any' | 'portrait' | 'landscape';
export type ScoreMode = 'none' | 'casual' | 'server';
export type GameControl = 'touch' | 'tap' | 'swipe' | 'dpad' | 'keyboard' | 'pointer';
export type Period = 'daily' | 'weekly' | 'monthly' | 'all';

export interface GameSummary {
  id: string;
  slug: string;
  name: string;
  shortDescription: string;
  category: string;
  thumbnail: ImageAsset | null;
  orientation: Orientation;
  mobileSupport: 'full' | 'partial' | 'desktop-only';
  controls: GameControl[];
  scoreMode: ScoreMode;
  scoreOrder: 'asc' | 'desc';
  scoreLabel: string;
  scoreFormat: 'number' | 'time-ms';
  featured: boolean;
  scoreVariants: { id: string; label: string }[];
  playCount: number;
  isNew: boolean;
}

export interface GameDetails extends GameSummary {
  description: string;
  instructions: string;
  launchUrl: string | null;
}

export interface Player {
  nickname: string;
  avatar: string;
  createdAt?: string;
}

export interface LeaderboardRowData {
  rank: number;
  nickname: string;
  avatar: string;
  score: number;
  achievedAt: string;
  isMe: boolean;
}

export interface LeaderboardData {
  game: GameSummary;
  period: Period;
  variant: string | null;
  rows: LeaderboardRowData[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  me: { rank: number; score: number } | null;
}

export interface ChallengeData {
  id: string;
  title: string;
  description: string;
  kind: 'play_sessions' | 'play_distinct_games' | 'reach_score' | 'complete_game';
  target: number;
  game: { slug: string; name: string } | null;
  startsAt: string;
  endsAt: string;
  featured: boolean;
  progress: number;
  completedAt: string | null;
}

export interface Banner {
  id: string;
  title: string;
  text: string;
  image: ImageAsset | null;
  linkPath: string;
  linkLabel: string;
}

export interface HomeData {
  hero: { heading: string; subheading: string };
  featuredGame: GameSummary | null;
  spotlight: GameSummary[];
  games: GameSummary[];
  stats: { playsToday: number; playersToday: number };
  continueGames: GameSummary[];
  dailyChallenge: ChallengeData | null;
  leaderboard: LeaderboardData | null;
  banners: Banner[];
  instagramUrl: string;
}

export interface VisitInfo {
  address: string;
  mapQuery: string;
  directionsUrl: string;
  hours: { label: string; value: string }[];
  phone: string;
  whatsapp: string;
  email: string;
}

export interface SiteData {
  hero: { heading: string; subheading: string };
  instagramUrl: string;
  menuIntro: string;
  about: { story: string; images: ImageAsset[] };
  visit: VisitInfo;
}

export interface MenuCategoryData {
  id: string;
  name: string;
  slug: string;
  description: string;
}

export interface MenuItemData {
  id: string;
  name: string;
  description: string;
  price: number | null;
  currency: string;
  categoryId: string | null;
  image: ImageAsset | null;
  featured: boolean;
  todaysSpecial: boolean;
  available: boolean;
}

export interface MenuData {
  intro: string;
  categories: MenuCategoryData[];
  items: MenuItemData[];
}

export interface ProfileData {
  player: Player;
  stats: { gamesPlayed: number; differentGames: number; challengesCompleted: number };
  favouriteGame: GameSummary | null;
  personalBests: { game: GameSummary; variant: string | null; variantLabel: string | null; score: number; lastPlayedAt: string }[];
  recent: { game: GameSummary; startedAt: string; bestScore: number | null; completed: boolean }[];
  recentlyPlayed: GameSummary[];
}

export interface SessionStart {
  sessionId: string;
  nonce: string;
  gameId: string;
  scoreMode: ScoreMode;
  expiresAt: string;
  personalBest: { score: number; achievedAt: string } | null;
  personalBests: PersonalBestEntry[];
}

export interface PersonalBestEntry {
  variant: string | null;
  label: string;
  score: number;
  achievedAt: string;
}

export interface ScoreResult {
  accepted: boolean;
  score: number;
  verification: 'casual' | 'server';
  variant: string | null;
  variantLabel: string | null;
  isNewBest: boolean;
  personalBest: number;
  weeklyRank: number | null;
}

export interface PlayAccessData {
  cafeOnly: boolean;
  allowed: boolean;
  via: 'open' | 'wifi' | 'pass' | null;
  passExpiresAt: number | null;
  wifiEnabled: boolean;
  qrEnabled: boolean;
  wifiName: string;
}

export interface LaunchData {
  url: string;
  expiresAt: number | null;
  access: PlayAccessData;
}
