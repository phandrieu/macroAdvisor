// Modèle pur de l'onglet Back-test : types de agent.get_backtest (db/migrations/0012_backtest.sql), adresse
// (#backtest?from=AAAA-MM&to=AAAA-MM&zone=US&month=AAAA-MM-JJ), fenêtres prédéfinies, mise en forme des points de base,
// couleurs des quadrants, repli maximal, questions posées à l'agent. Sans DOM : testé par model.test.ts.

import { quadrantName } from '../regime/model.ts';

export type ZoneFilter = 'ALL' | 'US' | 'EZ';

export type PointSegment = {
  segment: string;
  score: number | null;
  status: string;
  level: number | null;
  next_level: number | null;
  move_bp: number | null;
  pnl_bp: number | null;
  cum_pnl_bp: number;
};
export type PointZone = {
  quadrant: string | null;
  tags: string[];
  abstained: string[];
  growth: string | null;
  inflation: string | null;
  growth_trend: string | null;
  inflation_trend: string | null;
};
export type BacktestPoint = {
  as_of: string;
  zones: Record<string, PointZone>;
  rules_fired: string[];
  warnings: number;
  reconstructed: boolean;
  segments: PointSegment[];
  pnl_bp: number | null;
  cum_pnl_bp: number;
};
export type Extreme = { as_of: string; pnl_bp: number };
export type SegmentStats = {
  segment: string;
  zone: string;
  label: string;
  market: string;
  direction: number;
  months: number;
  scored_months: number;
  abstained_months: number;
  active_months: number;
  hits: number;
  misses: number;
  hit_rate: number | null;
  pnl_bp: number;
  avg_abs_score: number | null;
  score_move_corr: number | null;
  market_move_bp: number;
  constant_long_bp: number;
  best: Extreme | null;
  worst: Extreme | null;
  max_drawdown_bp: number | null;
};
export type RegimeStats = { zone: string; quadrant: string; months: number; pnl_bp: number; hits: number; active: number };
export type Spell = { zone: string; quadrant: string; from: string; to: string; months: number };
export type RuleStats = { rule: string; chain: string; status: string; zones: string[]; months_fired: number; months_applied: number; pnl_bp: number | null };
export type Market = { segment: string; label: string; legs: [string, number][]; unit: string; direction: number };
export type Backtest = {
  status: 'ok' | 'no_data' | 'error';
  error?: string;
  advice?: string;
  backtest?: { backtest_id: number; computed_at: string; rules_version: string; code_version: string | null; step: string; first_as_of: string; last_as_of: string };
  window?: { from: string; to: string; zone: ZoneFilter; months: number };
  totals?: { pnl_bp: number; active_months: number; hits: number; misses: number; hit_rate: number | null; constant_long_bp: number };
  segments?: SegmentStats[];
  regimes?: RegimeStats[];
  spells?: Spell[];
  rules?: RuleStats[];
  points?: BacktestPoint[];
  method?: { grid: string; horizon: string; position: string; pnl: string; markets: Market[]; points: number; caveats: string[] };
  warnings?: string[];
  disclaimer?: string;
};

export const ZONES: { id: ZoneFilter; label: string; short: string }[] = [
  { id: 'ALL', label: 'All regions', short: 'All' },
  { id: 'US', label: 'United States', short: 'US' },
  { id: 'EZ', label: 'Euro area', short: 'Euro area' },
];
export const zoneLabel = (zone: string) => ZONES.find((z) => z.id === zone)?.label ?? zone;

// ---------- Adresse ----------

export type BacktestQuery = { from: string | null; to: string | null; zone: ZoneFilter; month: string | null };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/;

/** « 2022-06 » → « 2022-06-01 » (début) ; « 2022-06-30 » tel quel. */
export const monthStart = (month: string) => (DAY.test(month) ? month : `${month}-01`);

/** « 2022-06 » ou une date de juin → « 2022-06-30 », dernier jour du mois. */
export function monthEnd(month: string): string {
  const [y, m] = month.slice(0, 7).split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month.slice(0, 7)}-${String(last).padStart(2, '0')}`;
}

/** Lecture de #backtest?from=AAAA-MM&to=AAAA-MM&zone=US&month=AAAA-MM-JJ ; toute valeur invalide est ignorée. */
export function parseBacktestHash(hash: string): BacktestQuery {
  const query = new URLSearchParams(hash.split('?')[1] ?? '');
  const from = query.get('from');
  const to = query.get('to');
  const zone = (query.get('zone') ?? 'ALL').toUpperCase();
  const month = query.get('month');
  return {
    from: from && MONTH.test(from) ? from : null,
    to: to && MONTH.test(to) ? to : null,
    zone: zone === 'US' || zone === 'EZ' ? zone : 'ALL',
    month: month && DAY.test(month) ? month : null,
  };
}

export function backtestHash(query: Partial<BacktestQuery>): string {
  const params = new URLSearchParams();
  if (query.from) params.set('from', query.from.slice(0, 7));
  if (query.to) params.set('to', query.to.slice(0, 7));
  if (query.zone && query.zone !== 'ALL') params.set('zone', query.zone);
  if (query.month) params.set('month', query.month);
  const text = params.toString();
  return text ? `backtest?${text}` : 'backtest';
}

/** Paramètres de api/chat/backtest : la fenêtre en jours (début du premier mois, fin du dernier). */
export function apiQuery(query: BacktestQuery): { from?: string; to?: string; zone: ZoneFilter } {
  return {
    ...(query.from ? { from: monthStart(query.from) } : {}),
    ...(query.to ? { to: monthEnd(query.to) } : {}),
    zone: query.zone,
  };
}

// ---------- Fenêtres prédéfinies ----------

export const PRESETS = [
  { id: '1Y', label: '1Y', months: 12 },
  { id: '3Y', label: '3Y', months: 36 },
  { id: '5Y', label: '5Y', months: 60 },
  { id: 'ALL', label: 'All', months: null },
] as const;
export type PresetId = (typeof PRESETS)[number]['id'];

const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** Fenêtre d'un préréglage : les N derniers mois du back-test (ou tout), en mois AAAA-MM. */
export function presetWindow(preset: PresetId, first: string, last: string): { from: string | null; to: string | null } {
  const spec = PRESETS.find((p) => p.id === preset);
  if (!spec || spec.months === null) return { from: null, to: null };
  const to = last.slice(0, 7);
  const from = addMonths(to, -(spec.months - 1));
  return { from: from < first.slice(0, 7) ? null : from, to: null };
}

/** Préréglage correspondant à la fenêtre demandée, s'il y en a un. */
export function activePreset(query: Pick<BacktestQuery, 'from' | 'to'>, last: string | undefined): PresetId | null {
  if (!query.from && !query.to) return 'ALL';
  if (!last || query.to) return null;
  const to = last.slice(0, 7);
  return PRESETS.find((p) => p.months !== null && query.from === addMonths(to, -(p.months - 1)))?.id ?? null;
}

// ---------- Mise en forme ----------

const MINUS = '−';
const signed = (text: string, value: number) => (value > 0 ? `+${text}` : value < 0 ? `${MINUS}${text}` : text);

/** Points de base avec signe : « +103 bp », « −26.5 bp » (une décimale sous 100 en valeur absolue). */
export function formatBp(value: number | null | undefined, unit = true): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const v = Number(value);
  const abs = Math.abs(v);
  const text = abs >= 100 ? Math.round(abs).toLocaleString('en-US') : abs.toFixed(1).replace(/\.0$/, '');
  const shown = text === '0' ? '0' : signed(text, v);
  return unit ? `${shown} bp` : shown;
}

export const formatRate = (rate: number | null | undefined) => (rate === null || rate === undefined ? '—' : `${Math.round(Number(rate) * 100)}%`);

/** Niveau d'un proxy : % avec deux décimales, ou pb arrondis pour un écart. */
export function formatLevel(value: number | null | undefined, unit: string): string {
  if (value === null || value === undefined) return '—';
  const v = Number(value);
  const text = unit === 'bp' ? `${Math.round(Math.abs(v))} bp` : `${Math.abs(v).toFixed(2)}%`;
  return v < 0 ? `${MINUS}${text}` : text;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** « 2022-06-30 » → « Jun 2022 ». */
export const monthLabel = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

// ---------- Quadrants ----------

/**
 * Couleur d'un quadrant : quatre familles validées en mode sombre (scripts/validate_palette.js du skill dataviz,
 * toutes paires, surface #13171a : écart CVD 12,2, vision normale 20,7). Les variantes « désinflationnistes »
 * gardent la teinte de leur famille avec des hachures ; un mois indéterminé est gris. Le nom est toujours écrit.
 */
export const QUADRANT_STYLE: Record<string, { color: string; hatch: boolean }> = {
  Goldilocks: { color: '#137738', hatch: false },
  'Goldilocks désinflationniste': { color: '#137738', hatch: true },
  Surchauffe: { color: '#b59a26', hatch: false },
  Stagflation: { color: '#dd74a0', hatch: false },
  Ralentissement: { color: '#6466bb', hatch: false },
  'Ralentissement désinflationniste': { color: '#6466bb', hatch: true },
  Indéterminé: { color: '#3a4347', hatch: true },
};
export const QUADRANT_ORDER = ['Surchauffe', 'Goldilocks', 'Goldilocks désinflationniste', 'Ralentissement', 'Ralentissement désinflationniste', 'Stagflation', 'Indéterminé'];
export const quadrantKey = (quadrant: string | null | undefined) => (quadrant && QUADRANT_STYLE[quadrant] ? quadrant : 'Indéterminé');
export const quadrantStyle = (quadrant: string | null | undefined) => QUADRANT_STYLE[quadrantKey(quadrant)];
export const quadrantLabel = (quadrant: string | null | undefined) => quadrantName(quadrant === 'Indéterminé' ? null : quadrant);

// ---------- Séries dérivées ----------

/** Repli maximal d'une suite de cumuls (pic, y compris le départ à 0, puis creux) : valeur ≤ 0 et dates. */
export function maxDrawdown(points: { as_of: string; cum: number }[]): { value: number; peak: string | null; trough: string | null } {
  let peak = 0;
  let peakAt: string | null = null;
  let worst = { value: 0, peak: null as string | null, trough: null as string | null };
  for (const p of points) {
    if (p.cum > peak) {
      peak = p.cum;
      peakAt = p.as_of;
    }
    const dd = p.cum - peak;
    if (dd < worst.value) worst = { value: Math.round(dd * 10) / 10, peak: peakAt, trough: p.as_of };
  }
  return worst;
}

/** Indice du mois le plus proche d'une date (ou -1). */
export function indexOfMonth(points: { as_of: string }[], day: string | null): number {
  if (!day) return -1;
  const exact = points.findIndex((p) => p.as_of === day);
  if (exact >= 0) return exact;
  const before = points.filter((p) => p.as_of <= day);
  return before.length ? before.length - 1 : -1;
}

// ---------- Agent ----------

const windowText = (w: { from: string; to: string }) => `${monthLabel(w.from)} to ${monthLabel(w.to)}`;

/** Question « Ask Claude » : juger la stratégie sur la fenêtre et la région affichées, ou sur tout le back-test (palette). */
export function assessPrompt(w?: { from: string; to: string; zone: ZoneFilter }): string {
  const call = w
    ? `Assess the macro engine's back-test from ${windowText(w)} (${zoneLabel(w.zone)}): call get_backtest with from=${w.from}, to=${w.to}, zone=${w.zone}. `
    : "Assess the macro engine's back-test over its whole history (all regions): call get_backtest with zone=ALL. ";
  return call
    + 'Which segments and regimes added or lost basis points, which rules drove it, how it compares with a constant +4 view, and the main caveats. '
    + 'Do not change any number and do not present it as investment performance.';
}

/** Question sur un mois : pourquoi ces vues ce mois-là, et ce qui s'est passé ensuite. */
export function monthPrompt(month: string, zone: ZoneFilter): string {
  return `In the engine's back-test, explain the month ending ${month} (${zoneLabel(zone)}): call get_backtest with month=${month}. `
    + 'Why did the engine hold these views with the information available that day, and what did the market do over the following month? Do not change any score.';
}

/** Ligne de contexte pour le volet agent : ce que l'écran montre. */
export function screenDetail(data: Backtest, month: string | null): string {
  if (data.status !== 'ok' || !data.window) return 'no back-test loaded';
  const w = data.window;
  const total = data.totals ? `, ${formatBp(data.totals.pnl_bp)} captured, hit rate ${formatRate(data.totals.hit_rate)}` : '';
  return `${zoneLabel(w.zone)}, ${windowText(w)} (${w.months} month-ends)${total}${month ? `; month open: ${month}` : ''}`;
}
