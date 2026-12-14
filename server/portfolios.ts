// Portefeuilles enregistrés par compte (vue Portefeuille, frontend/portfolio/) : listes d'ISIN avec poids et libellés,
// favoris, et le fil de l'agent qui porte le dernier avis.
//
// Un fichier JSON par compte (<PORTFOLIOS_DIR>/<identifiant>.json). PORTFOLIOS_DIR vaut par défaut le dossier
// « portfolios » à côté du fichier des comptes : data/local/portfolios/ en local (ignoré par git), le volume
// « accounts » en production. Réécriture atomique, droits 0600. La base reste en lecture seule : rien n'y est écrit.
// Chaque ISIN est vérifié (forme et clé de contrôle, frontend/portfolio/isin.ts) avant d'être enregistré.
// Routes (sous /api/chat/portfolios) : voir handlePortfolios. Documentation : docs/portfolio.md.

import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type http from 'node:http';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { isValidIsin, normalizeIsin } from '../frontend/portfolio/isin.ts';
import { USERNAME } from './auth.ts';
import { THREAD_ID } from './threads.ts';

export const PORTFOLIOS_PREFIX = '/api/chat/portfolios';
export const MAX_PORTFOLIOS = 50;
export const MAX_POSITIONS = 200;
export const MAX_NAME = 80;
export const MAX_LABEL = 80;
export const PORTFOLIO_ID = /^[A-Za-z0-9_-]{6,64}$/;

export type StoredPosition = { isin: string; weight: number | null; label: string };
export type StoredPortfolio = {
  id: string;
  name: string;
  favorite: boolean;
  positions: StoredPosition[];
  adviceThreadId: string | null;
  adviceSignature: string | null;
  createdAt: string;
  updatedAt: string;
};
export type PortfolioSummary = Omit<StoredPortfolio, 'positions'> & { positions: number; isins: string[] };

type FileData = { version: 1; portfolios: StoredPortfolio[] };

/** Dossier des portefeuilles : PORTFOLIOS_DIR, sinon « portfolios » à côté du fichier des comptes. */
export function defaultPortfoliosDir(accountsFile: string): string {
  return process.env.PORTFOLIOS_DIR ?? join(dirname(accountsFile), 'portfolios');
}

// ---------- Validation ----------

const Position = z.object({
  isin: z.string().max(32).transform(normalizeIsin).refine(isValidIsin, 'ISIN invalide'),
  weight: z.number().finite().min(0).max(1e15).nullable().default(null),
  label: z.string().max(400).default('').transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL)),
});

/** Lignes d'un portefeuille : ISIN valides, au plus MAX_POSITIONS, chaque ISIN une seule fois. */
const Positions = z
  .array(Position)
  .max(MAX_POSITIONS)
  .refine((list) => new Set(list.map((p) => p.isin)).size === list.length, 'ISIN en double');

const Name = z.string().max(400).transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) || 'Untitled portfolio');

export const PortfolioBody = z.object({
  id: z.string().regex(PORTFOLIO_ID).optional(),
  name: Name,
  favorite: z.boolean().default(false),
  positions: Positions,
  adviceThreadId: z.string().regex(THREAD_ID).nullable().default(null),
  adviceSignature: z.string().max(64).nullable().default(null),
});
export const PortfolioPatch = z.object({
  name: Name.optional(),
  favorite: z.boolean().optional(),
  positions: Positions.optional(),
  adviceThreadId: z.string().regex(THREAD_ID).nullable().optional(),
  adviceSignature: z.string().max(64).nullable().optional(),
});

function summarize(portfolio: StoredPortfolio): PortfolioSummary {
  const { positions, ...rest } = portfolio;
  return { ...rest, positions: positions.length, isins: positions.slice(0, 6).map((p) => p.isin) };
}

export type PortfolioStore = ReturnType<typeof createPortfolioStore>;

/** Accès aux portefeuilles d'un compte. Opérations synchrones : relire, modifier, réécrire le fichier du compte. */
export function createPortfolioStore(dir: string, options: { now?: () => number } = {}) {
  const now = options.now ?? Date.now;

  function fileOf(username: string): string {
    if (!USERNAME.test(username)) throw new Error(`Identifiant invalide : ${username}`);
    return join(dir, `${username}.json`);
  }

  function read(username: string): FileData {
    try {
      const data = JSON.parse(readFileSync(fileOf(username), 'utf8')) as FileData;
      if (data.version === 1 && Array.isArray(data.portfolios)) return data;
      throw new Error(`Fichier de portefeuilles illisible : ${fileOf(username)}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, portfolios: [] };
      throw error;
    }
  }

  function write(username: string, data: FileData) {
    const file = fileOf(username);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    data.portfolios.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, `${JSON.stringify(data)}\n`, { mode: 0o600 });
    chmodSync(temp, 0o600);
    renameSync(temp, file);
  }

  return {
    dir,

    /** Résumés, favoris d'abord puis les plus récents. */
    list: (username: string): PortfolioSummary[] =>
      read(username).portfolios
        .map(summarize)
        .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt.localeCompare(a.updatedAt)),

    get: (username: string, id: string): StoredPortfolio | null => read(username).portfolios.find((p) => p.id === id) ?? null,

    /**
     * Crée un portefeuille ; avec un identifiant déjà présent pour ce compte, le remplace (enregistrer deux fois le même
     * brouillon ne crée pas de doublon). Refuse au-delà de MAX_PORTFOLIOS : null.
     */
    save(username: string, input: z.output<typeof PortfolioBody>): StoredPortfolio | null {
      const data = read(username);
      const stamp = new Date(now()).toISOString();
      const existing = input.id ? data.portfolios.find((p) => p.id === input.id) : undefined;
      if (!existing && data.portfolios.length >= MAX_PORTFOLIOS) return null;
      const portfolio: StoredPortfolio = {
        id: existing?.id ?? input.id ?? crypto.randomUUID(),
        name: input.name,
        favorite: input.favorite,
        positions: input.positions,
        adviceThreadId: input.adviceThreadId,
        adviceSignature: input.adviceSignature,
        createdAt: existing?.createdAt ?? stamp,
        updatedAt: stamp,
      };
      data.portfolios = [...data.portfolios.filter((p) => p.id !== portfolio.id), portfolio];
      write(username, data);
      return portfolio;
    },

    update(username: string, id: string, patch: z.output<typeof PortfolioPatch>): StoredPortfolio | null {
      const data = read(username);
      const portfolio = data.portfolios.find((p) => p.id === id);
      if (!portfolio) return null;
      for (const key of ['name', 'favorite', 'positions', 'adviceThreadId', 'adviceSignature'] as const) {
        if (patch[key] !== undefined) (portfolio as Record<string, unknown>)[key] = patch[key];
      }
      portfolio.updatedAt = new Date(now()).toISOString();
      write(username, data);
      return portfolio;
    },

    remove(username: string, id: string): boolean {
      const data = read(username);
      const before = data.portfolios.length;
      data.portfolios = data.portfolios.filter((p) => p.id !== id);
      if (data.portfolios.length === before) return false;
      write(username, data);
      return true;
    },

    /** Supprime tous les portefeuilles d'un compte (tests, ou compte supprimé à la main). */
    clear(username: string) {
      rmSync(fileOf(username), { force: true });
    },
  };
}

// ---------- Routes ----------

type Json = (res: http.ServerResponse, status: number, body: unknown) => void;

/** Premier message d'erreur de validation, lisible : « positions.2.isin : ISIN invalide ». */
function issueText(error: unknown): string {
  if (error instanceof z.ZodError && error.issues[0]) {
    const issue = error.issues[0];
    return `${issue.path.join('.') || 'corps'} : ${issue.message}`;
  }
  return 'JSON attendu';
}

/**
 * Routes des portefeuilles du compte connecté (la session est vérifiée avant, dans server/chat.ts) :
 *   GET    /api/chat/portfolios         liste (résumés, favoris d'abord)
 *   POST   /api/chat/portfolios         enregistre { id?, name, favorite?, positions, adviceThreadId?, adviceSignature? }
 *   GET    /api/chat/portfolios/<id>    portefeuille complet
 *   PATCH  /api/chat/portfolios/<id>    modifie les champs donnés (nom, favori, lignes, avis)
 *   DELETE /api/chat/portfolios/<id>    supprime
 * Renvoie false si la route n'est pas la sienne.
 */
export function handlePortfolios(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  options: { store: PortfolioStore; username: string; json: Json; readBody: (req: http.IncomingMessage) => Promise<string | null> },
): boolean {
  const path = (req.url ?? '/').split('?')[0];
  if (path !== PORTFOLIOS_PREFIX && !path.startsWith(`${PORTFOLIOS_PREFIX}/`)) return false;
  const { store, username, json } = options;
  const id = path === PORTFOLIOS_PREFIX ? null : decodeURIComponent(path.slice(PORTFOLIOS_PREFIX.length + 1));
  if (id !== null && !PORTFOLIO_ID.test(id)) return json(res, 404, { error: 'Portefeuille introuvable' }), true;

  const withBody = async <S extends z.ZodType>(schema: S, then: (body: z.output<S>) => void) => {
    const raw = await options.readBody(req);
    if (raw === null) return json(res, 413, { error: 'Requête trop volumineuse' });
    let body: z.output<S>;
    try {
      body = schema.parse(JSON.parse(raw || '{}'));
    } catch (error) {
      return json(res, 400, { error: `Corps invalide (${issueText(error)})` });
    }
    then(body);
  };
  const fail = (error: unknown) => {
    console.error('[portfolios]', error);
    if (!res.headersSent) json(res, 500, { error: 'Erreur interne' });
  };

  try {
    if (id === null) {
      if (req.method === 'GET') return json(res, 200, { portfolios: store.list(username) }), true;
      if (req.method === 'POST') {
        void withBody(PortfolioBody, (body) => {
          const saved = store.save(username, body);
          json(res, saved ? 201 : 409, saved ?? { error: `Au plus ${MAX_PORTFOLIOS} portefeuilles par compte : supprimez-en un.` });
        }).catch(fail);
        return true;
      }
      return json(res, 405, { error: 'Méthode non permise' }), true;
    }
    if (req.method === 'GET') {
      const portfolio = store.get(username, id);
      return json(res, portfolio ? 200 : 404, portfolio ?? { error: 'Portefeuille introuvable' }), true;
    }
    if (req.method === 'PATCH') {
      void withBody(PortfolioPatch, (body) => {
        const portfolio = store.update(username, id, body);
        json(res, portfolio ? 200 : 404, portfolio ?? { error: 'Portefeuille introuvable' });
      }).catch(fail);
      return true;
    }
    if (req.method === 'DELETE') {
      const removed = store.remove(username, id);
      return json(res, removed ? 200 : 404, removed ? { status: 'ok' } : { error: 'Portefeuille introuvable' }), true;
    }
    return json(res, 405, { error: 'Méthode non permise' }), true;
  } catch (error) {
    fail(error);
    return true;
  }
}
