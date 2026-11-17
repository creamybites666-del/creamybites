import { z } from 'zod';
import { CHALLENGE_KINDS } from '../models/Challenge.js';
import { AVATARS, GAME_CATEGORIES, GAME_CONTROLS, MOBILE_SUPPORT, ORIENTATIONS, SCORE_MODES } from '../models/shared.js';

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

export const nickname = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters.')
  .max(20, 'Name must be 20 characters or fewer.')
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u, 'Use letters, numbers, spaces, dots, dashes or apostrophes.')
  .transform((s) => s.replace(/\s+/g, ' '));

export const GuestCreate = z.object({
  nickname,
  avatar: z.enum(AVATARS).default('cupcake'),
});

export const GuestUpdate = z
  .object({ nickname: nickname.optional(), avatar: z.enum(AVATARS).optional() })
  .refine((v) => v.nickname !== undefined || v.avatar !== undefined, 'Nothing to update.');

export const PeriodSchema = z.enum(['daily', 'weekly', 'monthly', 'all']).default('weekly');

export const SessionStart = z.object({ slug: z.string().min(1).max(80) });

export const SessionScore = z.object({
  nonce: z.string().min(16).max(128),
  score: z.number(),
  /** Leaderboard variant (e.g. difficulty level) for games that declare scoreVariants. */
  variant: z.string().max(40).optional(),
  /** Optional game-specific proof, only used by server-side validators. Size-limited. */
  proof: z.unknown().optional(),
});

export const SessionNonce = z.object({ nonce: z.string().min(16).max(128) });
export const SessionComplete = SessionNonce.extend({ score: z.number().optional() });
export const SessionError = SessionNonce.extend({ message: z.string().max(300).default('') });

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export const AdminLogin = z.object({
  username: z.string().trim().min(1).max(40),
  password: z.string().min(1).max(200),
});

export const password = z
  .string()
  .min(12, 'Use at least 12 characters.')
  .max(200)
  .refine((p) => /[a-zA-Z]/.test(p) && /[0-9]/.test(p), 'Include letters and numbers.');

export const AdminBootstrap = z.object({
  token: z.string().min(1),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,40}$/, 'Username: 3–40 letters, numbers, dots, dashes or underscores.'),
  displayName: z.string().trim().max(60).default(''),
  password,
});

export const AdminPasswordChange = z.object({ currentPassword: z.string().min(1), newPassword: password });

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug: lowercase letters, numbers and single dashes.')
  .max(60);

const nullableNumber = z.union([z.number().nonnegative(), z.null()]);

export const GameInput = z.object({
  name: z.string().trim().min(2).max(60),
  slug,
  shortDescription: z.string().trim().max(140).default(''),
  description: z.string().trim().max(2000).default(''),
  instructions: z.string().trim().max(2000).default(''),
  category: z.enum(GAME_CATEGORIES),
  orientation: z.enum(ORIENTATIONS).default('any'),
  mobileSupport: z.enum(MOBILE_SUPPORT).default('full'),
  controls: z.array(z.enum(GAME_CONTROLS)).min(1).max(GAME_CONTROLS.length),
  scoreMode: z.enum(SCORE_MODES).default('none'),
  scoreOrder: z.enum(['desc', 'asc']).default('desc'),
  scoreLabel: z.string().trim().min(1).max(20).default('Score'),
  scoreFormat: z.enum(['number', 'time-ms']).default('number'),
  scoreVariants: z
    .array(
      z.object({
        id: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{0,23}$/, 'Level ids: lowercase letters, numbers, - or _.'),
        label: z.string().trim().min(1).max(24),
      }),
    )
    .max(6)
    .refine((v) => new Set(v.map((x) => x.id)).size === v.length, 'Level ids must be unique.')
    .default([]),
  limits: z
    .object({
      maxScore: nullableNumber.default(null),
      minSessionSeconds: z.number().min(0).max(3600).default(0),
      maxScorePerSecond: nullableNumber.default(null),
    })
    .default({ maxScore: null, minSessionSeconds: 0, maxScorePerSecond: null }),
  featured: z.boolean().default(false),
  sortOrder: z.number().int().min(-10000).max(10000).default(0),
});
export const GameUpdate = GameInput.partial();

export const PackageUpdate = z.object({
  entryFile: z.string().min(1).max(300).optional(),
  label: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const PublishInput = z.object({ published: z.boolean() });

export const PlayerModeration = z.object({ nickname: nickname.optional(), hidden: z.boolean().optional() });
export const ScoreModeration = z.object({ hidden: z.boolean() });

const dateish = z.coerce.date();
export const ChallengeInput = z
  .object({
    title: z.string().trim().min(2).max(80),
    description: z.string().trim().max(300).default(''),
    kind: z.enum(CHALLENGE_KINDS),
    target: z.number().int().min(1).max(1_000_000_000),
    game: objectId.nullable().default(null),
    startsAt: dateish,
    endsAt: dateish,
    active: z.boolean().default(true),
    featured: z.boolean().default(false),
    sortOrder: z.number().int().default(0),
  })
  .refine((c) => c.endsAt > c.startsAt, { message: 'End must be after start.', path: ['endsAt'] })
  .refine((c) => c.kind !== 'reach_score' || !!c.game, { message: 'Choose a game for score challenges.', path: ['game'] });

// ---------------------------------------------------------------------------
// Bakery content
// ---------------------------------------------------------------------------

const internalPath = z
  .string()
  .trim()
  .max(200)
  .refine((p) => p === '' || (/^\/[a-zA-Z0-9/_\-?=&.#]*$/.test(p) && !p.startsWith('//')), 'Use an internal path like /menu');

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((u) => u === '' || /^https:\/\/[^\s]+$/i.test(u), 'Must be an https:// link');

export const SiteContentUpdate = z.object({
  hero: z.object({ heading: z.string().trim().min(1).max(60), subheading: z.string().trim().max(120) }).optional(),
  instagramUrl: httpsUrl
    .refine((u) => u === '' || /^https:\/\/(www\.)?instagram\.com\//i.test(u), 'Must be an instagram.com link')
    .optional(),
  menuIntro: z.string().trim().max(400).optional(),
  about: z.object({ story: z.string().trim().max(5000) }).optional(),
  visit: z
    .object({
      address: z.string().trim().max(300).default(''),
      mapQuery: z.string().trim().max(200).default(''),
      directionsUrl: httpsUrl.default(''),
      hours: z.array(z.object({ label: z.string().trim().min(1).max(40), value: z.string().trim().min(1).max(60) })).max(14).default([]),
      phone: z.string().trim().max(30).regex(/^[+\d\s()-]*$/, 'Phone: digits, spaces, + ( ) -').default(''),
      whatsapp: z.string().trim().max(30).regex(/^[+\d\s()-]*$/, 'WhatsApp: digits, spaces, + ( ) -').default(''),
      email: z.union([z.literal(''), z.string().trim().email().max(120)]).default(''),
    })
    .optional(),
});

export const BannerInput = z.object({
  title: z.string().trim().min(1).max(60),
  text: z.string().trim().max(160).default(''),
  linkPath: internalPath.default(''),
  linkLabel: z.string().trim().max(30).default(''),
  active: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
});

export const MenuCategoryInput = z.object({
  name: z.string().trim().min(1).max(50),
  slug,
  description: z.string().trim().max(200).default(''),
  sortOrder: z.number().int().default(0),
  active: z.boolean().default(true),
});

export const MenuItemInput = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).default(''),
  price: z.union([z.number().min(0).max(1_000_000), z.null()]).default(null),
  currency: z.string().trim().length(3).toUpperCase().default('INR'),
  category: objectId.nullable().default(null),
  featured: z.boolean().default(false),
  todaysSpecial: z.boolean().default(false),
  available: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
});

export const ReorderInput = z.object({ ids: z.array(objectId).max(500) });
