// Lecture du régime pour la vue Regime et le widget du Desk : GET api/chat/regime (cookie de session).
// Le flux live du Desk porte une version « regime » (dernier calcul stocké) : quand le moteur enregistre un
// nouveau calcul, la version change et les écrans relisent le régime. Un cache partagé évite les doubles requêtes.

import { useEffect, useState } from 'react';
import { useAuth, useLive } from '../dashboard/api.ts';
import type { Regime } from './model.ts';

export const REGIME_KEY = 'regime'; // clé du régime dans les versions du flux live (server/dashboard.ts)

const cache = new Map<string, Promise<Regime>>();
const MAX_CACHED = 20;

export class RegimeError extends Error {
  constructor(readonly status: number) {
    super(status === 401 ? 'Your session has expired.' : `The regime could not be loaded (HTTP ${status}).`);
  }
}

async function fetchRegime(asOf: string | null): Promise<Regime> {
  const url = new URL('api/chat/regime', document.baseURI);
  if (asOf) url.searchParams.set('as_of', asOf);
  const res = await fetch(url);
  if (res.status === 401) useAuth.getState().expired();
  if (!res.ok) throw new RegimeError(res.status);
  return res.json() as Promise<Regime>;
}

function load(key: string, asOf: string | null): Promise<Regime> {
  let pending = cache.get(key);
  if (!pending) {
    pending = fetchRegime(asOf);
    cache.set(key, pending);
    pending.catch(() => cache.delete(key)); // une erreur n'est pas gardée : « Retry » relance la requête
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  }
  return pending;
}

type RegimeState = { status: 'loading' | 'ready' | 'error'; data: Regime | null; error: string | null; key: string };

/**
 * Régime à une date (AAAA-MM-JJ) ou le dernier calcul (null). Pendant un rechargement, l'écran garde le résultat
 * précédent (`reloading`) au lieu de clignoter. `changedAt` : instant où le flux live a annoncé un nouveau calcul.
 */
export function useRegime(asOf: string | null) {
  const version = useLive((s) => s.versions[REGIME_KEY] ?? '');
  const lastChange = useLive((s) => s.lastChange);
  const [attempt, setAttempt] = useState(0);
  const key = `${asOf ?? 'latest'}|${version}`;
  const [state, setState] = useState<RegimeState>({ status: 'loading', data: null, error: null, key });

  useEffect(() => {
    let alive = true;
    setState((s) => (s.key === key && s.status === 'ready' ? s : { ...s, status: 'loading', error: null }));
    load(key, asOf).then(
      (data) => alive && setState({ status: 'ready', data, error: null, key }),
      (error: unknown) => alive && setState((s) => ({ ...s, status: 'error', error: error instanceof Error ? error.message : 'The regime could not be loaded.', key })),
    );
    return () => {
      alive = false;
    };
  }, [key, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const changedAt = lastChange?.codes.includes(REGIME_KEY) ? lastChange.receivedAt : null;
  return {
    ...state,
    reloading: state.status === 'loading' && state.data !== null,
    changedAt,
    retry: () => setAttempt((n) => n + 1),
  };
}
