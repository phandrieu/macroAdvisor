// Lecture du back-test pour l'onglet Back-test : GET api/chat/backtest (fenêtre, région) et api/chat/backtest/point
// (un mois en détail), avec le cookie de session. Le flux live porte une version « backtest » (dernier back-test
// stocké) : quand le moteur en enregistre un nouveau, la version change et l'écran relit. Petit cache partagé.

import { useEffect, useState } from 'react';
import { useAuth, useLive } from '../dashboard/api.ts';
import type { Regime } from '../regime/model.ts';
import { apiQuery, type Backtest, type BacktestQuery } from './model.ts';

export const BACKTEST_KEY = 'backtest'; // clé du back-test dans les versions du flux live (server/dashboard.ts)

/** Un mois du back-test : le régime complet de ce jour-là (même format que la vue Regime) et l'issue des vues. */
export type BacktestMonth = Regime & {
  source?: 'backtest';
  month?: string;
  backtest_id?: number;
  outcomes?: { segment: string; score: number | null; market: string; direction: number; level: number | null; next_level: number | null; move_bp: number | null; pnl_bp: number | null; applied: { rule: string; score: number }[] }[];
};

export class BacktestError extends Error {
  constructor(readonly status: number) {
    super(status === 401 ? 'Your session has expired.' : `The back-test could not be loaded (HTTP ${status}).`);
  }
}

async function getJson<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(path, document.baseURI);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  const res = await fetch(url);
  if (res.status === 401) useAuth.getState().expired();
  if (!res.ok) throw new BacktestError(res.status);
  return res.json() as Promise<T>;
}

const cache = new Map<string, Promise<unknown>>();
const MAX_CACHED = 24;

function load<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  let pending = cache.get(key) as Promise<T> | undefined;
  if (!pending) {
    pending = fetcher();
    cache.set(key, pending);
    pending.catch(() => cache.delete(key)); // une erreur n'est pas gardée : « Retry » relance la requête
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  }
  return pending;
}

type State<T> = { status: 'loading' | 'ready' | 'error'; data: T | null; error: string | null; key: string };

function useCached<T>(key: string | null, fetcher: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State<T>>({ status: 'loading', data: null, error: null, key: key ?? '' });
  useEffect(() => {
    if (key === null) {
      setState({ status: 'ready', data: null, error: null, key: '' });
      return;
    }
    let alive = true;
    setState((s) => (s.key === key && s.status === 'ready' ? s : { ...s, status: 'loading', error: null }));
    load(key, fetcher).then(
      (data) => alive && setState({ status: 'ready', data, error: null, key }),
      (error: unknown) => alive && setState((s) => ({ ...s, status: 'error', error: error instanceof Error ? error.message : 'The back-test could not be loaded.', key })),
    );
    return () => {
      alive = false;
    };
  }, [key, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reloading: state.status === 'loading' && state.data !== null, retry: () => setAttempt((n) => n + 1) };
}

/** Back-test sur la fenêtre et la région demandées ; garde l'affichage précédent pendant un rechargement. */
export function useBacktest(query: BacktestQuery) {
  const version = useLive((s) => s.versions[BACKTEST_KEY] ?? '');
  const lastChange = useLive((s) => s.lastChange);
  const params = apiQuery(query);
  const key = `bt|${params.from ?? ''}|${params.to ?? ''}|${params.zone}|${version}`;
  const result = useCached(key, () => getJson<Backtest>('api/chat/backtest', params));
  return { ...result, changedAt: lastChange?.codes.includes(BACKTEST_KEY) ? lastChange.receivedAt : null };
}

/** Un mois du back-test (fin de mois AAAA-MM-JJ), ou rien si aucun mois n'est ouvert. */
export function useBacktestMonth(month: string | null) {
  const version = useLive((s) => s.versions[BACKTEST_KEY] ?? '');
  return useCached(month ? `pt|${month}|${version}` : null, () => getJson<BacktestMonth>('api/chat/backtest/point', { as_of: month! }));
}
