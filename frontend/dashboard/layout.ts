// Modèle du dashboard : widgets, positions dans la grille et sauvegarde dans des cookies de session.
//
// Le layout tient dans des cookies sans date d'expiration : le navigateur les efface à la fermeture.
// Un cookie est limité à environ 4 Ko, donc le JSON (encodé en base64url, sûr dans un cookie) est découpé en morceaux de COOKIE_CHUNK caractères
// (madash.v1.0, madash.v1.1…) et le nombre de morceaux est écrit dans madash.v1.n.
// Module pur, sans DOM : testé par frontend/dashboard/layout.test.ts.

export const RANGES = ['1M', '3M', '6M', '1Y', '2Y', '5Y', '10Y', 'MAX'] as const;
export type Range = (typeof RANGES)[number];

export const MAX_SERIES_PER_CHART = 4;
export const MAX_WIDGETS = 24;
export const MAX_PROMPT = 400;
export const COOKIE_PREFIX = 'madash.v1';
export const COOKIE_CHUNK = 3_000;
export const MAX_CHUNKS = 8;
export const GRID_COLS = 12;

type Box = { id: string; x: number; y: number; w: number; h: number };

export type ChartWidget = Box & { kind: 'chart'; title: string; series: string[]; range: Range; delta: boolean };
export type StatWidget = Box & { kind: 'stat'; series: string; range: Range };
/** Widget agent : la conversation est un fil du compte (server/threads.ts), d'identifiant thread, ou desk-<id> s'il manque. */
export type AgentWidget = Box & { kind: 'agent'; title: string; prompt: string; thread?: string };
export type FeedWidget = Box & { kind: 'feed' };
export type RegimeWidget = Box & { kind: 'regime' }; // régime macro du moteur (frontend/regime/RegimeCard.tsx)
export type Widget = ChartWidget | StatWidget | AgentWidget | FeedWidget | RegimeWidget;
export type WidgetKind = Widget['kind'];

/** Taille par défaut et minimale de chaque type, en colonnes (sur 12) et en rangées. */
export const SIZES: Record<WidgetKind, { w: number; h: number; minW: number; minH: number }> = {
  chart: { w: 6, h: 9, minW: 3, minH: 6 },
  stat: { w: 3, h: 5, minW: 2, minH: 5 },
  agent: { w: 6, h: 11, minW: 4, minH: 7 },
  feed: { w: 4, h: 9, minW: 3, minH: 5 },
  regime: { w: 4, h: 11, minW: 3, minH: 8 },
};

export const DEFAULT_LAYOUT: Widget[] = [
  { kind: 'stat', id: 's1', x: 0, y: 0, w: 3, h: 5, series: 'D-1015', range: '1M' },  // US-UST-PAR10Y
  { kind: 'stat', id: 's2', x: 3, y: 0, w: 3, h: 5, series: 'D-1017', range: '1M' },  // IT-CALC-BTPBUND10Y
  { kind: 'stat', id: 's3', x: 6, y: 0, w: 3, h: 5, series: 'D-1011', range: '1M' },  // EZ-ECB-ESTR
  { kind: 'stat', id: 's4', x: 9, y: 0, w: 3, h: 5, series: 'D-1020', range: '1M' },  // GLOBAL-ICE-BRENT
  { kind: 'chart', id: 'c1', x: 0, y: 5, w: 8, h: 11, title: '10-year yields, US and Germany', series: ['D-1015', 'D-1012'], range: '1Y', delta: false },  // US-UST-PAR10Y ; DE-EUREX-FGBL
  { kind: 'regime', id: 'r1', x: 8, y: 5, w: 4, h: 11 },
  { kind: 'chart', id: 'c2', x: 0, y: 16, w: 4, h: 10, title: 'Policy rates', series: ['D-1009', 'D-1010'], range: '5Y', delta: false },  // US-FED-FFR ; EZ-ECB-DFR
  { kind: 'feed', id: 'f1', x: 4, y: 16, w: 4, h: 10 },
  { kind: 'agent', id: 'a1', x: 8, y: 16, w: 4, h: 10, title: 'Rates desk brief', prompt: "Summarise the latest moves in US and euro-area 10-year yields and the BTP–Bund spread over the past month, with sources and dates, and say how they fit the engine's current macro regime (get_regime)." },
];

// ---------- Validation ----------

const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, n));
};
const isRange = (value: unknown): value is Range => typeof value === 'string' && (RANGES as readonly string[]).includes(value);
const seriesCode = (value: unknown) => (typeof value === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(value) ? value : null);
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
const THREAD = /^[A-Za-z0-9_-]{6,64}$/; // même règle que server/threads.ts (THREAD_ID)

/** Ce que montre le Desk, en une ligne, pour le contexte d'écran du volet agent. */
export function deskSummary(widgets: Widget[]): string {
  const name = (w: Widget) => {
    switch (w.kind) {
      case 'chart': return `chart ${w.title || w.series.join(' / ') || 'empty'} (${w.range})`;
      case 'stat': return `key figure ${w.series} (${w.range})`;
      case 'feed': return 'release feed';
      case 'regime': return 'macro regime panel';
      case 'agent': return `agent "${w.title}"`;
    }
  };
  return `${widgets.length} widget${widgets.length === 1 ? '' : 's'}: ${[...widgets].sort((a, b) => a.y - b.y || a.x - b.x).map(name).join('; ')}`.slice(0, 400);
}

/** Fil du compte où vit la conversation d'un widget agent. */
export const agentThread = (widget: Pick<AgentWidget, 'id' | 'thread'>) => widget.thread ?? `desk-${widget.id}`;

/** Valide un widget venu d'un cookie (donc modifiable par l'utilisateur) ; renvoie null s'il est inutilisable. */
export function sanitizeWidget(raw: unknown): Widget | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const kind = r.kind;
  if (kind !== 'chart' && kind !== 'stat' && kind !== 'agent' && kind !== 'feed' && kind !== 'regime') return null;
  const id = typeof r.id === 'string' && /^[a-z0-9]{1,12}$/.test(r.id) ? r.id : null;
  if (!id) return null;
  const size = SIZES[kind];
  const w = clampInt(r.w, size.minW, GRID_COLS, size.w);
  const box = { id, x: clampInt(r.x, 0, GRID_COLS - w, 0), y: clampInt(r.y, 0, 500, 0), w, h: clampInt(r.h, size.minH, 40, size.h) };
  switch (kind) {
    case 'chart': {
      const series = (Array.isArray(r.series) ? r.series : []).map(seriesCode).filter((s): s is string => s !== null);
      return { ...box, kind, title: text(r.title, 80), series: [...new Set(series)].slice(0, MAX_SERIES_PER_CHART), range: isRange(r.range) ? r.range : '1Y', delta: r.delta === true };
    }
    case 'stat': {
      const series = seriesCode(r.series);
      return series ? { ...box, kind, series, range: isRange(r.range) ? r.range : '1M' } : null;
    }
    case 'agent':
      return {
        ...box, kind, title: text(r.title, 80) || 'Agent', prompt: text(r.prompt, MAX_PROMPT),
        ...(typeof r.thread === 'string' && THREAD.test(r.thread) ? { thread: r.thread } : {}),
      };
    case 'feed':
    case 'regime':
      return { ...box, kind };
  }
}

export function sanitizeLayout(raw: unknown): Widget[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const widgets: Widget[] = [];
  for (const item of raw.slice(0, MAX_WIDGETS)) {
    const widget = sanitizeWidget(item);
    if (widget && !seen.has(widget.id)) {
      seen.add(widget.id);
      widgets.push(widget);
    }
  }
  return widgets;
}

// ---------- Cookies ----------

/** base64url de l'UTF-8 : 4/3 de la taille, contre ×3 pour l'encodage pourcent du JSON. */
function toBase64Url(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): string {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

/** Les cookies à écrire (nom → valeur encodée). Une valeur vide efface le morceau. */
export function encodeLayoutCookies(widgets: Widget[], previousChunks = 0): Record<string, string> {
  const value = toBase64Url(JSON.stringify(widgets));
  const chunks: string[] = [];
  for (let i = 0; i < value.length; i += COOKIE_CHUNK) chunks.push(value.slice(i, i + COOKIE_CHUNK));
  if (chunks.length > MAX_CHUNKS) throw new Error('Layout trop volumineux pour des cookies.');
  const cookies: Record<string, string> = { [`${COOKIE_PREFIX}.n`]: String(chunks.length) };
  chunks.forEach((chunk, i) => (cookies[`${COOKIE_PREFIX}.${i}`] = chunk));
  for (let i = chunks.length; i < previousChunks; i++) cookies[`${COOKIE_PREFIX}.${i}`] = '';
  return cookies;
}

export function parseCookies(header: string): Record<string, string> {
  const jar: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) jar[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return jar;
}

/** Relit le layout depuis l'en-tête `document.cookie`. null si absent ou illisible (on repart alors du défaut). */
export function decodeLayoutCookies(header: string): Widget[] | null {
  const jar = parseCookies(header);
  const count = Number(jar[`${COOKIE_PREFIX}.n`]);
  if (!Number.isInteger(count) || count < 1 || count > MAX_CHUNKS) return null;
  let value = '';
  for (let i = 0; i < count; i++) {
    const chunk = jar[`${COOKIE_PREFIX}.${i}`];
    if (!chunk) return null;
    value += chunk;
  }
  try {
    return sanitizeLayout(JSON.parse(fromBase64Url(value)));
  } catch {
    return null;
  }
}

/** Ligne Set-Cookie côté navigateur : cookie de session (sans Expires ni Max-Age), effacé à la fermeture. */
export function cookieLine(name: string, value: string, secure: boolean): string {
  const base = `${name}=${value}; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`;
  return value ? base : `${base}; Max-Age=0`;
}

// ---------- Placement ----------

export function newId(existing: Iterable<string>, random = Math.random): string {
  const taken = new Set(existing);
  for (;;) {
    const id = random().toString(36).slice(2, 10);
    if (id && /^[a-z0-9]{1,12}$/.test(id) && !taken.has(id)) return id;
  }
}

/** Ajoute un widget sous le contenu existant, sur toute la largeur disponible à gauche. */
export type UnplacedWidget = Widget extends infer W ? (W extends Widget ? Omit<W, 'x' | 'y'> : never) : never;

export function placeWidget(widgets: Widget[], widget: UnplacedWidget): Widget[] {
  const bottom = widgets.reduce((max, w) => Math.max(max, w.y + w.h), 0);
  return [...widgets, { ...widget, x: 0, y: bottom } as Widget];
}

/** Nouveau widget d'un type, avec ses réglages par défaut (sans position : voir placeWidget). */
export function newWidget(kind: WidgetKind, id: string, options: { series?: string[]; title?: string; prompt?: string; thread?: string } = {}): UnplacedWidget {
  const { w, h } = SIZES[kind];
  const series = (options.series ?? []).slice(0, MAX_SERIES_PER_CHART);
  switch (kind) {
    case 'chart': return { id, w, h, kind, title: (options.title ?? '').slice(0, 80), series, range: '1Y', delta: false };
    case 'stat': return { id, w, h, kind, series: series[0] ?? '', range: '1M' };
    case 'agent': return {
      id, w, h, kind, title: (options.title || 'Agent').slice(0, 80), prompt: (options.prompt ?? '').slice(0, MAX_PROMPT),
      ...(options.thread && THREAD.test(options.thread) ? { thread: options.thread } : {}),
    };
    case 'feed': return { id, w, h, kind };
    case 'regime': return { id, w, h, kind };
  }
}

/** Applique les positions renvoyées par la grille (drag ou redimensionnement) sans toucher aux réglages. */
export function applyPositions(widgets: Widget[], positions: readonly { i: string; x: number; y: number; w: number; h: number }[]): Widget[] {
  const byId = new Map(positions.map((p) => [p.i, p]));
  let changed = false;
  const next = widgets.map((widget) => {
    const p = byId.get(widget.id);
    if (!p || (p.x === widget.x && p.y === widget.y && p.w === widget.w && p.h === widget.h)) return widget;
    changed = true;
    return { ...widget, x: p.x, y: p.y, w: p.w, h: p.h };
  });
  return changed ? next : widgets;
}
