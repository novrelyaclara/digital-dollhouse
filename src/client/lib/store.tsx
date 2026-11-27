import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { get, setUnauthorizedHandler } from './api.ts';
import type { Me, ProcessOutcome } from './types.ts';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error' | 'xp';
  text: string;
}

export interface Celebration {
  id: number;
  title: string;
  body: string;
  icon: string;
}

interface AppState {
  me: Me | null;
  loading: boolean;
  setMe: (me: Me | null) => void;
  reloadMe: () => Promise<void>;
  /** Increments after any mutation that can change game state; views refetch on change. */
  version: number;
  bump: () => void;
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  celebrations: Celebration[];
  dismissCelebration: (id: number) => void;
  /** Show the visible consequences of a processed event. */
  celebrate: (outcome: ProcessOutcome | null | undefined) => void;
  /** Room objects that just upgraded, for a sparkle animation. */
  recentUpgrades: string[];
  reducedMotion: boolean;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [celebrations, setCelebrations] = useState<Celebration[]>([]);
  const [recentUpgrades, setRecentUpgrades] = useState<string[]>([]);
  const nextId = useRef(1);

  const reloadMe = useCallback(async () => {
    try {
      setMe(await get<Me>('/api/me'));
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => setMe(null));
    void reloadMe();
  }, [reloadMe]);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = nextId.current++;
    setToasts((t) => [...t.slice(-4), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 4200);
  }, []);

  const celebrate = useCallback(
    (o: ProcessOutcome | null | undefined) => {
      if (!o || o.duplicate) return;
      const xp = o.xp.reduce((s, x) => s + x.amount, 0);
      if (xp > 0) toast(`+${xp} XP`, 'xp');
      const capped = o.xp.filter((x) => x.amount < x.requested);
      if (capped.length) toast('Daily XP cap reached for a track — progress still counts!', 'info');
      for (const q of o.questsCompleted) toast(`Quest complete: ${q.title}`, 'success');
      if (o.upgrades.length) {
        setRecentUpgrades(o.upgrades.map((u) => u.objectKey));
        setTimeout(() => setRecentUpgrades([]), 4000);
        for (const u of o.upgrades) toast(`Your ${u.objectKey.replace('_', ' ')} grew to level ${u.toLevel}!`, 'success');
      }
      const add: Celebration[] = [];
      for (const a of o.achievements) add.push({ id: nextId.current++, title: `Achievement: ${a.name}`, body: a.rewardItemId ? 'You unlocked a new item — find it in Collections.' : 'Keep going!', icon: '🏆' });
      if (o.levelUp) add.push({ id: nextId.current++, title: `Level ${o.levelUp.to}!`, body: 'Your life is levelling up.', icon: '⭐' });
      if (add.length) setCelebrations((c) => [...c, ...add]);
    },
    [toast],
  );

  const reducedMotion =
    (me?.preferences.reducedMotion ?? false) || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const theme = me?.preferences.theme ?? 'light';
    const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.motion = reducedMotion ? 'reduced' : 'full';
  }, [me?.preferences.theme, reducedMotion]);

  const value = useMemo<AppState>(
    () => ({
      me,
      loading,
      setMe,
      reloadMe,
      version,
      bump: () => setVersion((v) => v + 1),
      toasts,
      toast,
      celebrations,
      dismissCelebration: (id) => setCelebrations((c) => c.filter((x) => x.id !== id)),
      celebrate,
      recentUpgrades,
      reducedMotion,
    }),
    [me, loading, reloadMe, version, toasts, toast, celebrations, celebrate, recentUpgrades, reducedMotion],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

/** Fetch data and refetch whenever the global version changes. */
export function useData<T>(path: string | null, deps: unknown[] = []): { data: T | null; error: string | null; reload: () => void; setData: (d: T) => void } {
  const { version } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    get<T>(path)
      .then((d) => {
        if (alive) {
          setData(d);
          setError(null);
        }
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, version, tick, ...deps]);
  return { data, error, reload: () => setTick((t) => t + 1), setData };
}

export function useHashRoute(): [string, (to: string) => void] {
  const read = () => (location.hash.replace(/^#\/?/, '') || 'room').split('?')[0]!;
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return [route, (to: string) => (location.hash = `/${to}`)];
}
