import { useApi } from './useApi';

interface ConfigData {
  gamesOrigin: string;
  categories: string[];
  avatars: string[];
  instagramUrl: string;
  timezone: string;
  protocolVersion: number;
}

const DEFAULT_INSTAGRAM = 'https://www.instagram.com/creamy_bites_s/';

export function useSiteConfig() {
  const { data } = useApi<ConfigData>('/api/config', { staleMs: 5 * 60_000 });
  return {
    gamesOrigin: data?.gamesOrigin ?? null,
    categories: data?.categories ?? [],
    instagramUrl: data?.instagramUrl || DEFAULT_INSTAGRAM,
    loaded: !!data,
  };
}
