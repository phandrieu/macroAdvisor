// Fils de conversation avec l'agent, rangés par compte : chacun retrouve son historique sur tous ses appareils.
//
// Un fichier JSON par compte (<THREADS_DIR>/<identifiant>.json). THREADS_DIR vaut par défaut le dossier « threads »
// à côté du fichier des comptes : data/local/threads/ en local (ignoré par git), le volume « accounts » en production.
// Chaque fichier est réécrit de façon atomique, droits 0600. La base reste en lecture seule : rien n'y est écrit.
//
// Le serveur de chat écrit lui-même chaque tour (question, réponse OpenUI Lang, outils appelés, erreur) quand la
// réponse se termine (server/chat.ts) : le front ne peut ni écrire dans le fil d'un autre compte, ni inventer une réponse.
// Routes (sous /api/chat/threads) : voir handleThreads. Documentation : docs/chatbot.md.

import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type http from 'node:http';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { USERNAME } from './auth.ts';

export const THREADS_PREFIX = '/api/chat/threads';
export const MAX_THREADS = 200;
export const MAX_THREAD_TURNS = 60;
export const MAX_ANSWER_CHARS = 120_000;
export const MAX_PROMPT_CHARS = 8_000;
export const MAX_TITLE = 120;
export const THREAD_ID = /^[A-Za-z0-9_-]{6,64}$/;
export const ORIGINS = ['panel', 'assistant', 'desk', 'regime', 'backtest', 'portfolio'] as const;
export type Origin = (typeof ORIGINS)[number];

export type StoredTurn = { prompt: string; answer: string; tools: string[]; error: string | null; at: string; context?: string };
export type StoredThread = { id: string; title: string; origin: Origin; createdAt: string; updatedAt: string; turns: StoredTurn[] };
export type ThreadSummary = Omit<StoredThread, 'turns'> & { turns: number; preview: string };

type FileData = { version: 1; threads: StoredThread[] };

/** Dossier des fils : THREADS_DIR, sinon « threads » à côté du fichier des comptes. */
export function defaultThreadsDir(accountsFile: string): string {
  return process.env.THREADS_DIR ?? join(dirname(accountsFile), 'threads');
}

/** Titre d'un fil : première ligne de la première question, espaces resserrés, 80 caractères au plus. */
export function titleFrom(prompt: string): string {
  const line = prompt.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  const text = line.replace(/\s+/g, ' ');
  if (!text) return 'New conversation';
  return text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text;
}

function summarize(thread: StoredThread): ThreadSummary {
  const { turns, ...rest } = thread;
  const last = turns.at(-1);
  return { ...rest, turns: turns.length, preview: last ? last.prompt.replace(/\s+/g, ' ').slice(0, 140) : '' };
}

export type ThreadStore = ReturnType<typeof createThreadStore>;

/**
 * Accès aux fils d'un compte. Chaque opération relit puis réécrit le fichier du compte (quelques centaines de Ko au
 * plus) : les opérations sont synchrones, donc jamais entrelacées dans le serveur.
 */
export function createThreadStore(dir: string, options: { now?: () => number } = {}) {
  const now = options.now ?? Date.now;

  function fileOf(username: string): string {
    if (!USERNAME.test(username)) throw new Error(`Identifiant invalide : ${username}`);
    return join(dir, `${username}.json`);
  }

  function read(username: string): FileData {
    try {
      const data = JSON.parse(readFileSync(fileOf(username), 'utf8')) as FileData;
      if (data.version === 1 && Array.isArray(data.threads)) return data;
      throw new Error(`Fichier de fils illisible : ${fileOf(username)}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, threads: [] };
      throw error;
    }
  }

  function write(username: string, data: FileData) {
    const file = fileOf(username);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    // Les plus récents d'abord ; au-delà de MAX_THREADS, les plus anciens partent.
    data.threads.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    data.threads = data.threads.slice(0, MAX_THREADS);
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, `${JSON.stringify(data)}\n`, { mode: 0o600 });
    chmodSync(temp, 0o600);
    renameSync(temp, file);
  }

  function newThread(input: { id?: string; title?: string; origin?: Origin }): StoredThread {
    const stamp = new Date(now()).toISOString();
    return {
      id: input.id ?? crypto.randomUUID(),
      title: (input.title?.trim() || 'New conversation').slice(0, MAX_TITLE),
      origin: input.origin ?? 'panel',
      createdAt: stamp,
      updatedAt: stamp,
      turns: [],
    };
  }

  return {
    dir,

    list: (username: string): ThreadSummary[] =>
      read(username).threads.map(summarize).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),

    get: (username: string, id: string): StoredThread | null => read(username).threads.find((t) => t.id === id) ?? null,

    /** Crée un fil vide ; si l'identifiant existe déjà pour ce compte, renvoie le fil existant. */
    create(username: string, input: { id?: string; title?: string; origin?: Origin } = {}): ThreadSummary {
      const data = read(username);
      const existing = input.id ? data.threads.find((t) => t.id === input.id) : undefined;
      if (existing) return summarize(existing);
      const thread = newThread(input);
      data.threads.push(thread);
      write(username, data);
      return summarize(thread);
    },

    rename(username: string, id: string, title: string): ThreadSummary | null {
      const data = read(username);
      const thread = data.threads.find((t) => t.id === id);
      if (!thread) return null;
      thread.title = title.trim().slice(0, MAX_TITLE) || thread.title;
      write(username, data);
      return summarize(thread);
    },

    remove(username: string, id: string): boolean {
      const data = read(username);
      const before = data.threads.length;
      data.threads = data.threads.filter((t) => t.id !== id);
      if (data.threads.length === before) return false;
      write(username, data);
      return true;
    },

    /** Ajoute un tour à un fil (créé au besoin, titré par la question). Garde les MAX_THREAD_TURNS derniers tours. */
    appendTurn(username: string, id: string, turn: Omit<StoredTurn, 'at'> & { at?: string }, origin: Origin = 'panel'): ThreadSummary {
      const data = read(username);
      let thread = data.threads.find((t) => t.id === id);
      if (!thread) {
        thread = newThread({ id, title: titleFrom(turn.prompt), origin });
        data.threads.push(thread);
      } else if (thread.turns.length === 0 && thread.title === 'New conversation') {
        thread.title = titleFrom(turn.prompt);
      }
      thread.turns.push({
        prompt: turn.prompt.slice(0, MAX_PROMPT_CHARS),
        answer: turn.answer.slice(0, MAX_ANSWER_CHARS),
        tools: turn.tools.slice(0, 40),
        error: turn.error,
        at: turn.at ?? new Date(now()).toISOString(),
        ...(turn.context ? { context: turn.context.slice(0, 1_000) } : {}),
      });
      thread.turns = thread.turns.slice(-MAX_THREAD_TURNS);
      thread.updatedAt = new Date(now()).toISOString();
      write(username, data);
      return summarize(thread);
    },

    /** Supprime tous les fils d'un compte (tests, ou compte supprimé à la main). */
    clear(username: string) {
      rmSync(fileOf(username), { force: true });
    },
  };
}

// ---------- Routes ----------

const CreateBody = z.object({
  id: z.string().regex(THREAD_ID).optional(),
  title: z.string().max(400).optional(),
  origin: z.enum(ORIGINS).optional(),
});
const RenameBody = z.object({ title: z.string().trim().min(1).max(MAX_TITLE) });

type Json = (res: http.ServerResponse, status: number, body: unknown) => void;

/**
 * Routes des fils du compte connecté (la session est vérifiée avant, dans server/chat.ts) :
 *   GET    /api/chat/threads         liste (résumés, plus récents d'abord)
 *   POST   /api/chat/threads         crée un fil vide { id?, title?, origin? }
 *   GET    /api/chat/threads/<id>    fil complet (tours)
 *   PATCH  /api/chat/threads/<id>    renomme { title }
 *   DELETE /api/chat/threads/<id>    supprime
 * Renvoie false si la route n'est pas la sienne.
 */
export function handleThreads(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  options: { store: ThreadStore; username: string; json: Json; readBody: (req: http.IncomingMessage) => Promise<string | null> },
): boolean {
  const path = (req.url ?? '/').split('?')[0];
  if (path !== THREADS_PREFIX && !path.startsWith(`${THREADS_PREFIX}/`)) return false;
  const { store, username, json } = options;
  const id = path === THREADS_PREFIX ? null : decodeURIComponent(path.slice(THREADS_PREFIX.length + 1));
  if (id !== null && !THREAD_ID.test(id)) return json(res, 404, { error: 'Fil introuvable' }), true;

  const withBody = async <T>(schema: z.ZodType<T>, then: (body: T) => void) => {
    const raw = await options.readBody(req);
    if (raw === null) return json(res, 413, { error: 'Requête trop volumineuse' });
    let body: T;
    try {
      body = schema.parse(JSON.parse(raw || '{}'));
    } catch {
      return json(res, 400, { error: 'Corps invalide' });
    }
    then(body);
  };
  const fail = (error: unknown) => {
    console.error('[threads]', error);
    if (!res.headersSent) json(res, 500, { error: 'Erreur interne' });
  };

  try {
    if (id === null) {
      if (req.method === 'GET') return json(res, 200, { threads: store.list(username) }), true;
      if (req.method === 'POST') {
        void withBody(CreateBody, (body) => json(res, 201, store.create(username, { ...body, title: body.title ? titleFrom(body.title) : undefined }))).catch(fail);
        return true;
      }
      return json(res, 405, { error: 'Méthode non permise' }), true;
    }
    if (req.method === 'GET') {
      const thread = store.get(username, id);
      return json(res, thread ? 200 : 404, thread ?? { error: 'Fil introuvable' }), true;
    }
    if (req.method === 'PATCH') {
      void withBody(RenameBody, (body) => {
        const thread = store.rename(username, id, body.title);
        json(res, thread ? 200 : 404, thread ?? { error: 'Fil introuvable' });
      }).catch(fail);
      return true;
    }
    if (req.method === 'DELETE') {
      const removed = store.remove(username, id);
      return json(res, removed ? 200 : 404, removed ? { status: 'ok' } : { error: 'Fil introuvable' }), true;
    }
    return json(res, 405, { error: 'Méthode non permise' }), true;
  } catch (error) {
    fail(error);
    return true;
  }
}
