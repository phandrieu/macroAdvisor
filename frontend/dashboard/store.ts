// État du Desk partagé par la grille, le rail et la palette ⌘K : widgets (sauvegardés dans les cookies
// de session, voir layout.ts) et fenêtres ouvertes (palette, sélecteur de séries, invitations).

import { create } from 'zustand';
import {
  applyPositions, cookieLine, COOKIE_PREFIX, decodeLayoutCookies, DEFAULT_LAYOUT, encodeLayoutCookies, MAX_WIDGETS, newId, newWidget, parseCookies,
  placeWidget, type Widget, type WidgetKind,
} from './layout.ts';
import { hashOf, routeOf } from '../app/route.ts';

type Positions = Parameters<typeof applyPositions>[1];

type DeskState = {
  widgets: Widget[];
  /** Questions à poser dès l'ouverture d'un widget agent créé depuis la palette (« Ask the desk »). */
  pendingAsk: Record<string, string>;
  add: (kind: WidgetKind, options?: { series?: string[]; title?: string; prompt?: string; ask?: boolean }) => string | null;
  update: (id: string, patch: Partial<Widget>) => void;
  remove: (id: string) => void;
  move: (positions: Positions) => void;
  reset: () => void;
  takeAsk: (id: string) => string | undefined;
};

function loadLayout(): Widget[] {
  return typeof document === 'undefined' ? DEFAULT_LAYOUT : decodeLayoutCookies(document.cookie) ?? DEFAULT_LAYOUT;
}

function saveLayout(widgets: Widget[]) {
  const previous = Number(parseCookies(document.cookie)[`${COOKIE_PREFIX}.n`]) || 0;
  try {
    const cookies = encodeLayoutCookies(widgets, previous);
    for (const [name, value] of Object.entries(cookies)) document.cookie = cookieLine(name, value, location.protocol === 'https:');
  } catch {
    // layout trop gros pour des cookies : il reste en mémoire jusqu'à la fermeture
  }
}

export const useDesk = create<DeskState>((set, get) => ({
  widgets: loadLayout(),
  pendingAsk: {},
  add: (kind, options = {}) => {
    const { widgets } = get();
    if (widgets.length >= MAX_WIDGETS) return null;
    if (kind === 'stat' && !options.series?.[0]) return null;
    const id = newId(widgets.map((w) => w.id));
    set((state) => ({
      widgets: placeWidget(state.widgets, newWidget(kind, id, options)),
      pendingAsk: options.ask && options.prompt ? { ...state.pendingAsk, [id]: options.prompt } : state.pendingAsk,
    }));
    return id;
  },
  update: (id, patch) => set((state) => ({ widgets: state.widgets.map((w) => (w.id === id ? ({ ...w, ...patch } as Widget) : w)) })),
  remove: (id) => set((state) => ({ widgets: state.widgets.filter((w) => w.id !== id) })),
  move: (positions) => set((state) => ({ widgets: applyPositions(state.widgets, positions) })),
  reset: () => set({ widgets: DEFAULT_LAYOUT }),
  takeAsk: (id) => {
    const prompt = get().pendingAsk[id];
    if (prompt !== undefined) set((state) => ({ pendingAsk: Object.fromEntries(Object.entries(state.pendingAsk).filter(([k]) => k !== id)) }));
    return prompt;
  },
}));

// Sauvegarde différée : un glisser-déposer produit des dizaines de positions intermédiaires.
if (typeof document !== 'undefined') {
  let timer: ReturnType<typeof setTimeout> | undefined;
  useDesk.subscribe((state, previous) => {
    if (state.widgets === previous.widgets) return;
    clearTimeout(timer);
    timer = setTimeout(() => saveLayout(useDesk.getState().widgets), 300);
  });
}

/**
 * Fait défiler jusqu'au widget qui vient d'être ajouté, lui donne le focus et l'entoure un instant de l'accent.
 * Le widget peut mettre quelques images à apparaître (retour sur le Desk, grille mesurée, agent chargé à la demande) :
 * on le cherche pendant une seconde environ.
 */
export function revealWidget(id: string, tries = 60) {
  requestAnimationFrame(() => {
    const element = document.getElementById(`w-${id}`);
    if (!element) {
      if (tries > 0) revealWidget(id, tries - 1);
      return;
    }
    element.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    element.focus({ preventScroll: true });
    element.classList.add('just-added');
    setTimeout(() => element.classList.remove('just-added'), 1_800);
  });
}

/** Ajoute un widget depuis n'importe quelle vue : revient sur le Desk et l'amène à l'écran. Null si le Desk est plein. */
export function showNewWidget(kind: WidgetKind, options?: Parameters<DeskState['add']>[1]): string | null {
  const id = useDesk.getState().add(kind, options);
  if (id === null) return null;
  if (routeOf(location.hash) !== 'desk') location.hash = hashOf('desk'); // depuis l'Assistant ou la vue Regime
  revealWidget(id);
  return id;
}

// ---------- Fenêtres ----------

type UiState = {
  palette: boolean;
  picker: null | 'chart' | 'stat';
  invite: boolean;
  open: (patch: Partial<Omit<UiState, 'open'>>) => void;
};

export const useUi = create<UiState>((set) => ({
  palette: false,
  picker: null,
  invite: false,
  open: (patch) => set(patch),
}));
