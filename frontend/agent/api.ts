// Accès réseau de l'agent : fils du compte (api/chat/threads, server/threads.ts) et réponses en flux (api/chat).
// Le cookie de session part tout seul ; un 401 ramène au formulaire de connexion (useAuth.expired).
// Le serveur enregistre lui-même chaque tour dans le fil : le front ne fait que lire, renommer et supprimer.
// Aussi : l'adaptateur de stockage d'OpenUI, pour que l'onglet Assistant montre le même historique que le volet.

import type { ThreadStorage } from '@openuidev/react-ui';
import { useAuth } from '../dashboard/api.ts';
import { readSse } from '../dashboard/sse.ts';
import { historyMessages, threadMessages, type Origin, type Thread, type ThreadSummary, type Turn } from './model.ts';

export class ThreadsError extends Error {
  constructor(readonly status: number) {
    super(status === 401 ? 'Your session has expired.' : `Conversations could not be loaded (HTTP ${status}).`);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(new URL(`api/chat/threads${path}`, document.baseURI), {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  if (res.status === 401) useAuth.getState().expired();
  if (!res.ok) throw new ThreadsError(res.status);
  return res.json() as Promise<T>;
}

const one = (id: string) => `/${encodeURIComponent(id)}`;

export const listThreads = () => call<{ threads: ThreadSummary[] }>('').then((r) => r.threads);

/** Fil complet, ou null s'il n'existe pas (encore) pour ce compte. */
export async function getThread(id: string): Promise<Thread | null> {
  try {
    return await call<Thread>(one(id));
  } catch (error) {
    if (error instanceof ThreadsError && error.status === 404) return null;
    throw error;
  }
}

export const createThread = (body: { id?: string; title?: string; origin?: Origin }) =>
  call<ThreadSummary>('', { method: 'POST', body: JSON.stringify(body) });
export const renameThread = (id: string, title: string) => call<ThreadSummary>(one(id), { method: 'PATCH', body: JSON.stringify({ title }) });
export const deleteThread = (id: string) => call<{ status: string }>(one(id), { method: 'DELETE' });

export type AskEvent = { type: string; delta?: string; toolCallName?: string; message?: string };

/**
 * Pose une question dans un fil : historique des tours précédents + question, contexte d'écran éventuel (champ AG-UI
 * `context`), origine du fil. Les événements AG-UI arrivent un par un dans onEvent.
 */
export function streamAnswer(
  input: { threadId: string; origin: Origin; turns: Turn[]; prompt: string; screen: string | null; signal: AbortSignal },
  onEvent: (event: AskEvent) => void,
): Promise<void> {
  const messages = [...historyMessages(input.turns), { id: `u${input.turns.length}`, role: 'user', content: input.prompt }];
  return readSse(
    'api/chat',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        threadId: input.threadId,
        runId: crypto.randomUUID(),
        origin: input.origin,
        messages,
        ...(input.screen ? { context: [{ description: 'Screen', value: input.screen }] } : {}),
      }),
      signal: input.signal,
    },
    (raw) => onEvent(raw as AskEvent),
  );
}

type OpenUiMessages = Awaited<ReturnType<ThreadStorage['getMessages']>>;
const textOf = (content: unknown) =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.map((p) => (p && typeof p === 'object' && 'text' in p ? String(p.text) : '')).join('') : '';

/** Stockage des fils pour AgentInterface (onglet Assistant) : les mêmes fils que le volet, rangés sur le compte. */
export const assistantStorage: ThreadStorage = {
  async listThreads() {
    const threads = await listThreads();
    return { threads: threads.map((t) => ({ id: t.id, title: t.title, createdAt: t.updatedAt })) };
  },
  async createThread(first) {
    const t = await createThread({ title: textOf(first.content), origin: 'assistant' });
    return { id: t.id, title: t.title, createdAt: t.createdAt };
  },
  async getMessages(id) {
    const thread = await getThread(id);
    return (thread ? threadMessages(thread) : []) as OpenUiMessages;
  },
  async updateThread(thread) {
    const t = await renameThread(thread.id, thread.title);
    return { id: t.id, title: t.title, createdAt: t.updatedAt };
  },
  async deleteThread(id) {
    await deleteThread(id);
  },
};
