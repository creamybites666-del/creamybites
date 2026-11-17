import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../services/api';
import type { Player } from '../services/types';
import { invalidate } from './useApi';

interface PlayerContextValue {
  player: Player | null;
  /** True until the first /guest/me request resolves. */
  loading: boolean;
  savePlayer: (input: { nickname: string; avatar: string }) => Promise<Player>;
  updatePlayer: (input: Partial<{ nickname: string; avatar: string }>) => Promise<Player>;
  deletePlayer: () => Promise<void>;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [player, setPlayer] = useState<Player | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ player: Player | null }>('/api/guest/me')
      .then((r) => !cancelled && setPlayer(r.player))
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const savePlayer = useCallback(async (input: { nickname: string; avatar: string }) => {
    const r = await api.post<{ player: Player }>('/api/guest', input);
    setPlayer(r.player);
    invalidate('/api/home', '/api/leaderboard', '/api/challenges', '/api/games/');
    return r.player;
  }, []);

  const updatePlayer = useCallback(async (input: Partial<{ nickname: string; avatar: string }>) => {
    const r = await api.patch<{ player: Player }>('/api/guest/me', input);
    setPlayer(r.player);
    invalidate('/api/home', '/api/leaderboard', '/api/guest/me/profile');
    return r.player;
  }, []);

  const deletePlayer = useCallback(async () => {
    await api.delete('/api/guest/me');
    setPlayer(null);
    invalidate('/api/');
  }, []);

  const value = useMemo(
    () => ({ player, loading, savePlayer, updatePlayer, deletePlayer }),
    [player, loading, savePlayer, updatePlayer, deletePlayer],
  );
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}
