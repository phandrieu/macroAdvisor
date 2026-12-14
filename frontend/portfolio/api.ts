// Accès réseau de la vue Portefeuille : portefeuilles enregistrés sur le compte (api/chat/portfolios,
// server/portfolios.ts), avec le cookie de session ; un 401 ramène au formulaire de connexion (useAuth.expired).
// usePortfolios garde la liste du compte, partagée par la vue et la palette ⌘K.

import { create } from 'zustand';
import { useAuth } from '../dashboard/api.ts';
import { sortPortfolios, type Portfolio, type PortfolioSummary, type Position } from './model.ts';

export class PortfolioError extends Error {
  constructor(readonly status: number, message?: string) {
    super(status === 401 ? 'Your session has expired.' : message ?? `The portfolios could not be loaded (HTTP ${status}).`);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(new URL(`api/chat/portfolios${path}`, document.baseURI), {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  if (res.status === 401) useAuth.getState().expired();
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null;
    throw new PortfolioError(res.status, res.status === 409 ? body?.error : res.status === 400 ? `The server refused the portfolio: ${body?.error ?? 'invalid'}` : undefined);
  }
  return res.json() as Promise<T>;
}

const one = (id: string) => `/${encodeURIComponent(id)}`;

export type PortfolioInput = { id?: string; name: string; favorite: boolean; positions: Position[]; adviceThreadId: string | null; adviceSignature: string | null };

export const listPortfolios = () => call<{ portfolios: PortfolioSummary[] }>('').then((r) => r.portfolios);
export const getPortfolio = (id: string) => call<Portfolio>(one(id));
export const savePortfolio = (input: PortfolioInput) => call<Portfolio>('', { method: 'POST', body: JSON.stringify(input) });
export const patchPortfolio = (id: string, patch: Partial<Omit<PortfolioInput, 'id'>>) =>
  call<Portfolio>(one(id), { method: 'PATCH', body: JSON.stringify(patch) });
export const deletePortfolio = (id: string) => call<{ status: string }>(one(id), { method: 'DELETE' });

const toSummary = (p: Portfolio): PortfolioSummary => ({ ...p, positions: p.positions.length, isins: p.positions.slice(0, 6).map((x) => x.isin) });

type ListState = {
  list: PortfolioSummary[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  refresh: () => Promise<void>;
  /** Met à jour la liste après un enregistrement, sans relire le serveur. */
  upsert: (portfolio: Portfolio) => void;
  drop: (id: string) => void;
};

export const usePortfolios = create<ListState>((set, get) => ({
  list: [],
  status: 'idle',
  refresh: async () => {
    if (get().status === 'idle') set({ status: 'loading' });
    try {
      set({ list: await listPortfolios(), status: 'ready' });
    } catch {
      set({ status: 'error' });
    }
  },
  upsert: (portfolio) => set((s) => ({ list: sortPortfolios([...s.list.filter((p) => p.id !== portfolio.id), toSummary(portfolio)]) })),
  drop: (id) => set((s) => ({ list: s.list.filter((p) => p.id !== id) })),
}));
