import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../services/api';

interface CacheEntry {
  data?: unknown;
  at: number;
  promise?: Promise<unknown>;
}

const cache = new Map<string, CacheEntry>();
const listeners = new Map<string, Set<() => void>>();

/**
 * Marks cached responses whose key starts with any of the prefixes as stale (e.g. after a mutation).
 * Mounted components keep showing the current data while it is re-fetched in the background.
 */
export function invalidate(...prefixes: string[]) {
  for (const key of [...cache.keys()]) {
    if (prefixes.some((p) => key.startsWith(p))) {
      markStale(key);
      listeners.get(key)?.forEach((fn) => fn());
    }
  }
}

function markStale(key: string) {
  const entry = cache.get(key);
  if (!entry) return;
  if (entry.data === undefined) cache.delete(key);
  else cache.set(key, { data: entry.data, at: 0 });
}

function load<T>(url: string): Promise<T> {
  const entry = cache.get(url);
  if (entry?.promise) return entry.promise as Promise<T>;
  const promise = api.get<T>(url).then(
    (data) => {
      cache.set(url, { data, at: Date.now() });
      return data;
    },
    (err) => {
      cache.delete(url);
      throw err;
    },
  );
  cache.set(url, { ...(entry ?? { at: 0 }), promise });
  return promise;
}

/**
 * Tiny stale-while-revalidate GET hook with request de-duplication.
 * Pass `null` as the url to skip fetching.
 */
export function useApi<T>(url: string | null, options: { staleMs?: number } = {}) {
  const staleMs = options.staleMs ?? 30_000;
  const cached = url ? (cache.get(url)?.data as T | undefined) : undefined;
  const [data, setData] = useState<T | undefined>(cached);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState<boolean>(!!url && cached === undefined);
  const [version, setVersion] = useState(0);
  const urlRef = useRef(url);
  urlRef.current = url;

  useEffect(() => {
    if (!url) {
      setLoading(false);
      return;
    }
    const entry = cache.get(url);
    if (entry?.data !== undefined) setData(entry.data as T);
    const fresh = entry?.data !== undefined && Date.now() - entry.at < staleMs;
    if (fresh) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    if (entry?.data === undefined) setLoading(true);
    setError(null);
    load<T>(url).then(
      (d) => {
        if (!cancelled && urlRef.current === url) {
          setData(d);
          setLoading(false);
        }
      },
      (err) => {
        if (!cancelled && urlRef.current === url) {
          setError(err);
          setLoading(false);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [url, staleMs, version]);

  useEffect(() => {
    if (!url) return;
    const fn = () => setVersion((v) => v + 1);
    let set = listeners.get(url);
    if (!set) listeners.set(url, (set = new Set()));
    set.add(fn);
    return () => {
      set!.delete(fn);
    };
  }, [url]);

  const reload = useCallback(() => {
    if (urlRef.current) markStale(urlRef.current);
    setVersion((v) => v + 1);
  }, []);

  return { data: url ? data : undefined, error, loading, reload };
}
