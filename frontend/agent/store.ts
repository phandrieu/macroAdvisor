// État du volet agent (à droite, sur toutes les vues sauf Assistant) : ouvert ou non, largeur, fil affiché,
// liste des fils du compte, contexte d'écran, question en attente d'envoi.
// Ouvert/fermé et largeur restent dans ce navigateur (localStorage) ; les fils sont sur le compte (server/threads.ts).
// askAgent ouvre le volet sur un nouveau fil et pose la question : c'est l'entrée des boutons « Ask Claude ».

import { useEffect } from 'react';
import { create } from 'zustand';
import { deleteThread, listThreads, renameThread } from './api.ts';
import { clampWidth, newThreadId, PANEL_DEFAULT, type Origin, type ThreadSummary } from './model.ts';

const STORAGE_KEY = 'madv.agent';

/** Ce que la vue ouverte montre, en une ligne : envoyé à l'agent avec la question si l'utilisateur le laisse actif. */
export type Screen = { origin: Origin; label: string; detail: string };

type AgentState = {
  open: boolean;
  width: number;
  pane: 'chat' | 'history';
  threadId: string;
  threads: ThreadSummary[];
  listStatus: 'idle' | 'loading' | 'ready' | 'error';
  screen: Screen | null;
  shareScreen: boolean;
  pending: { threadId: string; prompt: string } | null;
  focusTick: number;
  toggle: (open?: boolean) => void;
  setWidth: (width: number) => void;
  showHistory: (show: boolean) => void;
  newThread: () => void;
  openThread: (id: string) => void;
  refresh: () => Promise<void>;
  rename: (id: string, title: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  setScreen: (screen: Screen | null) => void;
  setShareScreen: (share: boolean) => void;
  takePending: (threadId: string) => string | null;
};

function saved(): { open: boolean; width: number } {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return { open: value.open === true, width: typeof value.width === 'number' ? value.width : PANEL_DEFAULT };
  } catch {
    return { open: false, width: PANEL_DEFAULT };
  }
}

function persist(state: { open: boolean; width: number }) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ open: state.open, width: state.width }));
  } catch {
    // stockage refusé : l'état vit seulement dans l'onglet
  }
}

export const useAgent = create<AgentState>((set, get) => ({
  ...saved(),
  pane: 'chat',
  threadId: newThreadId('panel'),
  threads: [],
  listStatus: 'idle',
  screen: null,
  shareScreen: true,
  pending: null,
  focusTick: 0,

  toggle: (open) => {
    const next = open ?? !get().open;
    set((s) => ({ open: next, focusTick: next ? s.focusTick + 1 : s.focusTick }));
    persist(get());
  },
  setWidth: (width) => {
    set({ width: clampWidth(width, innerWidth) });
    persist(get());
  },
  showHistory: (show) => {
    set({ pane: show ? 'history' : 'chat' });
    if (show) void get().refresh();
  },
  newThread: () => set((s) => ({ threadId: newThreadId('panel'), pane: 'chat', focusTick: s.focusTick + 1 })),
  openThread: (id) => set((s) => ({ threadId: id, pane: 'chat', focusTick: s.focusTick + 1 })),

  refresh: async () => {
    if (get().listStatus === 'idle') set({ listStatus: 'loading' });
    try {
      set({ threads: await listThreads(), listStatus: 'ready' });
    } catch {
      set({ listStatus: 'error' });
    }
  },
  rename: async (id, title) => {
    const updated = await renameThread(id, title);
    set((s) => ({ threads: s.threads.map((t) => (t.id === id ? updated : t)) }));
  },
  remove: async (id) => {
    await deleteThread(id);
    set((s) => ({ threads: s.threads.filter((t) => t.id !== id), ...(s.threadId === id ? { threadId: newThreadId('panel') } : {}) }));
  },

  setScreen: (screen) => set({ screen }),
  setShareScreen: (shareScreen) => set({ shareScreen }),
  takePending: (threadId) => {
    const pending = get().pending;
    if (!pending || pending.threadId !== threadId) return null;
    set({ pending: null });
    return pending.prompt;
  },
}));

/** Ouvre le volet sur un nouveau fil et y pose la question (boutons « Ask Claude », palette ⌘K). */
export function askAgent(prompt: string) {
  const threadId = newThreadId('panel');
  useAgent.setState((s) => ({ open: true, pane: 'chat', threadId, pending: { threadId, prompt }, focusTick: s.focusTick + 1 }));
  persist(useAgent.getState());
}

/** Déclare ce que montre la vue (tant qu'elle est affichée) : le volet le rappelle et peut l'envoyer à l'agent. */
export function useScreenContext(screen: Screen | null) {
  const key = screen ? `${screen.origin}|${screen.label}|${screen.detail}` : '';
  useEffect(() => {
    useAgent.getState().setScreen(screen);
    return () => {
      if (useAgent.getState().screen?.label === screen?.label) useAgent.getState().setScreen(null);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
