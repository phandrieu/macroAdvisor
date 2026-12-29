// Accès aux données du dashboard : compte connecté (partagé avec l'onglet Assistant), appels authentifiés,
// catalogue des séries, courbes en cache et flux live. Les données viennent de server/dashboard.ts.

import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { Range } from './layout.ts';
import { HttpError, readSse } from './sse.ts';
import type { YieldCurve } from './yields.ts';

const BASE = 'api/chat/dashboard';

export type SeriesInfo = {
  code: string;
  identifier: string;
  name: string;
  geo_zone: string | null;
  unit_code: string | null;
  unit_label: string | null;
  frequency: string | null;
  quote_type: string | null;
  regimes: string[];
  priority: string | null;
  vintage_count: number;
  last_available_at: string | null;
  substitute: boolean;
  warnings: string[];
};

export type SeriesData = {
  status: string;
  series: string;
  unit_code: string | null;
  as_of: string | null;
  points: [string, number | null][];
  last: { period: string; value: number | null; available_at: string; vintage_id: number } | null;
  truncated: boolean;
  warnings: string[];
};

// ---------- Compte ----------

export type User = { username: string; invitedBy: string | null; createdAt: string };
type AuthState = { status: 'checking' | 'signed-in' | 'signed-out'; user: User | null; check: () => Promise<void>; signedIn: (user: User) => void; signOut: () => Promise<void>; expired: () => void };

/** Session par cookie HttpOnly (server/auth.ts) : le front ne voit jamais le jeton, il demande seulement qui est connecté. */
export const useAuth = create<AuthState>((set) => ({
  status: 'checking',
  user: null,
  check: async () => {
    try {
      const res = await fetch('api/chat/session');
      if (res.ok) return set({ status: 'signed-in', user: ((await res.json()) as { user: User }).user });
    } catch {
      // serveur injoignable : on présente le formulaire, qui dira si la connexion échoue
    }
    set({ status: 'signed-out', user: null });
  },
  signedIn: (user) => set({ status: 'signed-in', user }),
  signOut: async () => {
    await fetch('api/chat/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => undefined);
    set({ status: 'signed-out', user: null });
  },
  expired: () => set({ status: 'signed-out', user: null }),
}));

export type ApiError = { error: string; message: string };

/** Messages du serveur (en français) traduits pour l'interface, qui est en anglais. */
const AUTH_MESSAGES: Record<string, string> = {
  bad_credentials: 'Wrong user name or password.',
  rate_limited: 'Too many attempts. Wait a few minutes and try again.',
  invalid_invite: 'This link was already used, expired or was revoked.',
  username_taken: 'This user name is taken.',
  bad_username: 'User name: 3 to 32 characters, letters, digits, dot, dash or underscore.',
  weak_password: 'The password needs at least 12 characters.',
  too_many_invites: 'You have 20 pending invitations. Revoke one first.',
  origin: 'Request refused by the server (origin).',
};

/** POST JSON vers les routes de compte ; renvoie le corps ou lève le message d'erreur du serveur. */
export async function postAuth<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`api/chat/auth/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Server unreachable. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => ({}))) as T & Partial<ApiError>;
  if (!res.ok && !data.error && res.status >= 500) throw new Error('The account server is not answering. Try again in a moment.');
  if (!res.ok) throw new Error((data.error && AUTH_MESSAGES[data.error]) || `Request failed (${res.status}).`);
  return data;
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${BASE}/${path}`, { signal });
  if (res.status === 401) useAuth.getState().expired();
  if (!res.ok) throw new HttpError(res.status);
  return res.json() as Promise<T>;
}

/** Dernière courbe complète de chaque État (panneau « Sovereign yields »). */
export const getYields = () => getJson<{ curves: YieldCurve[] }>('yields').then((body) => body.curves);

// ---------- Catalogue ----------

type CatalogState = { status: 'idle' | 'loading' | 'ready' | 'error'; series: SeriesInfo[]; byCode: Map<string, SeriesInfo>; load: () => Promise<void> };

export const useCatalog = create<CatalogState>((set, get) => ({
  status: 'idle',
  series: [],
  byCode: new Map(),
  load: async () => {
    if (get().status === 'loading') return;
    set({ status: 'loading' });
    try {
      const { series } = await getJson<{ series: SeriesInfo[] }>('series');
      set({ status: 'ready', series, byCode: new Map(series.map((s) => [s.code, s])) });
    } catch {
      set({ status: 'error' });
    }
  },
}));

// ---------- Live ----------

export type LiveStatus = 'connecting' | 'live' | 'retrying' | 'offline';
type LiveState = { status: LiveStatus; lastTick: string | null; versions: Record<string, string>; lastChange: { at: string; codes: string[]; receivedAt: number } | null; message: string };

export const useLive = create<LiveState>(() => ({ status: 'connecting', lastTick: null, versions: {}, lastChange: null, message: '' }));

type LiveEvent =
  | { type: 'versions'; at: string; versions: Record<string, string>; changed: string[] }
  | { type: 'tick'; at: string }
  | { type: 'error'; at: string; message: string };

/** Garde le flux live ouvert tant que le dashboard est monté ; reconnexion avec attente croissante. */
export function connectLive(): () => void {
  const abort = new AbortController();
  let delay = 1_000;
  (async () => {
    while (!abort.signal.aborted) {
      try {
        useLive.setState({ status: useLive.getState().lastTick ? 'retrying' : 'connecting' });
        await readSse(`${BASE}/live`, { signal: abort.signal }, (raw) => {
          const event = raw as LiveEvent;
          delay = 1_000;
          if (event.type === 'error') return useLive.setState({ status: 'retrying', message: event.message, lastTick: event.at });
          if (event.type === 'tick') return useLive.setState({ status: 'live', lastTick: event.at, message: '' });
          useLive.setState((state) => ({
            status: 'live',
            lastTick: event.at,
            message: '',
            versions: event.versions,
            lastChange: event.changed.length ? { at: event.at, codes: event.changed, receivedAt: Date.now() } : state.lastChange,
          }));
        });
      } catch (error) {
        if (abort.signal.aborted) return;
        if (error instanceof HttpError && error.status === 401) return useAuth.getState().expired();
      }
      if (abort.signal.aborted) return;
      useLive.setState({ status: navigator.onLine === false ? 'offline' : 'retrying' });
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 15_000);
    }
  })();
  return () => abort.abort();
}

// ---------- Courbes ----------

type Entry = { version: string; data?: SeriesData; error?: boolean; promise?: Promise<void> };
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function ensure(code: string, range: Range, version: string) {
  const key = `${code}|${range}`;
  const entry = cache.get(key);
  if (entry && entry.version === version && (entry.data || entry.promise || entry.error)) return;
  const next: Entry = { version, data: entry?.data }; // on garde l'ancienne courbe pendant le rechargement
  next.promise = getJson<SeriesData>(`observations?series=${encodeURIComponent(code)}&range=${range}`)
    .then((data) => {
      if (cache.get(key) === next) cache.set(key, { version, data });
    })
    .catch(() => {
      if (cache.get(key) === next) cache.set(key, { version, data: next.data, error: true });
    })
    .finally(notify);
  cache.set(key, next);
}

export type SeriesResult = { data?: SeriesData; loading: boolean; error: boolean; fresh: boolean };

/**
 * Courbes d'une ou plusieurs séries sur une plage. Rechargées seules quand le flux live annonce
 * une nouvelle version de la série. `fresh` reste vrai quelques secondes après l'arrivée d'une valeur.
 */
export function useSeries(codes: string[], range: Range): SeriesResult[] {
  const versions = useLive((s) => s.versions);
  const lastChange = useLive((s) => s.lastChange);
  const [, force] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const listener = () => force((n) => n + 1);
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);

  const key = codes.map((code) => `${code}:${versions[code] ?? ''}`).join(',');
  useEffect(() => {
    codes.forEach((code) => ensure(code, range, versions[code] ?? ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, range]);

  const changedHere = lastChange && codes.some((code) => lastChange.codes.includes(code));
  useEffect(() => {
    if (!changedHere) return;
    setNow(Date.now());
    const timer = setTimeout(() => setNow(Date.now()), 4_000);
    return () => clearTimeout(timer);
  }, [changedHere, lastChange?.receivedAt]);
  const fresh = Boolean(changedHere && lastChange && now - lastChange.receivedAt < 4_000);

  return codes.map((code) => {
    const entry = cache.get(`${code}|${range}`);
    return { data: entry?.data, loading: Boolean(entry?.promise) || !entry, error: Boolean(entry?.error), fresh };
  });
}
