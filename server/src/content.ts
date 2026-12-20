import type { ImageAsset } from './constants.js';
import { getSetting, putSetting } from './db.js';
import type { D1Database } from './platform.js';

export interface Banner {
  id: string;
  title: string;
  text: string;
  image: ImageAsset | null;
  linkPath: string;
  linkLabel: string;
  active: boolean;
  sortOrder: number;
}

export interface SiteContent {
  hero: { heading: string; subheading: string };
  banners: Banner[];
  instagramUrl: string;
  menuIntro: string;
  about: { story: string; images: ImageAsset[] };
  visit: {
    address: string;
    mapQuery: string;
    directionsUrl: string;
    hours: { label: string; value: string }[];
    phone: string;
    whatsapp: string;
    email: string;
  };
  updatedAt: number | null;
}

export const defaultSite = (): SiteContent => ({
  hero: { heading: 'Welcome to Creamy Bites!', subheading: 'Grab a snack, pick a game and have some fun!' },
  banners: [],
  instagramUrl: 'https://www.instagram.com/creamy_bites_s/',
  menuIntro: '',
  about: { story: '', images: [] },
  visit: { address: '', mapQuery: '', directionsUrl: '', hours: [], phone: '', whatsapp: '', email: '' },
  updatedAt: null,
});

export function getSiteContent(db: D1Database) {
  return getSetting(db, 'site', defaultSite);
}

export async function saveSiteContent(db: D1Database, site: SiteContent) {
  site.updatedAt = Date.now();
  await putSetting(db, 'site', site);
}
