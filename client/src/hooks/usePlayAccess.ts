import { useEffect } from 'react';
import { useApi } from './useApi';
import type { PlayAccessData } from '../services/types';

/** Last known café-only access state (used by Play buttons to skip full screen when locked). */
let cached: PlayAccessData | null = null;

export function getCachedPlayAccess() {
  return cached;
}

export function setCachedPlayAccess(value: PlayAccessData | null) {
  cached = value;
}

/** Whether this visitor may play right now (café Wi-Fi / Play Pass / café-only off). */
export function usePlayAccess() {
  const result = useApi<PlayAccessData>('/api/play/access', { staleMs: 20_000 });
  useEffect(() => {
    if (result.data) cached = result.data;
  }, [result.data]);
  return result;
}
