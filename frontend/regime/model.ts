// Moteur de régime côté front : types du résultat de get_regime (detail = full), vocabulaire affiché en anglais,
// mises en forme, adresses (#regime?as_of=…) et questions préparées pour l'agent.
// Aucun calcul de régime ici : le front montre ce que le moteur a stocké (engine.regime_run).
// Module pur, sans DOM : testé par model.test.ts.

export type Condition = {
  op: string;
  value: number | string; // seuil fixe, paramètre de rules.toml (pct_high…) ou autre signal (signal:us_neutral_low)
  actual: number | null;
  threshold: number | null;
  result: boolean | null; // null : inconnu (signal en abstention)
  signal: string;
};
export type Check = { state: string; outcome: boolean | null; conditions: Condition[] };
export type Dimension = {
  dimension: string;
  zone: string;
  state: string | null;
  trend: string | null;
  confidence: string;
  reason: string | null;
  tag?: string | null;
  checks?: Check[];
  trend_detail?: { signal: string; value: number | null; band: number | null } | null;
};
export type Zone = { label: string; quadrant: string | null; tags: string[]; abstained: string[]; low_confidence?: string[]; dimensions: Record<string, Dimension> };
export type Applied = { rule: string; score: number; chain: string; rationale: string; status: string };
export type Segment = {
  segment: string;
  label: string;
  zone: string;
  score: number | null;
  status: string; // ok | partial | abstain | blank
  applied: Applied[];
  overridden?: Applied[];
  undetermined: { rule: string; unknown: string[] }[];
  pending: { rule: string; missing: string[] }[];
  missing?: string[];
  raw_sum?: number | null;
};
export type Rule = {
  id: string;
  chain: string;
  group?: string;
  status: string; // active | proxy | pending_data
  fired: boolean | null;
  effects: { segment: string; score: number }[];
  rationale: string;
  conditions: Condition[];
  missing?: string[];
};
export type Signal = {
  id: string;
  ref?: string | null;
  zone?: string | null;
  value: number | null;
  unit: string | null;
  status: string;
  reason: string | null;
  sources?: string[];
  substitutes?: string[];
  last_period?: string | null;
  available_at?: string | null;
  age_days?: number | null;
  confidence?: string;
  reconstructed?: boolean | string[];
};
export type Comparison = { segment: string; horizon: string; reference_score: string | number; engine_score: number | null; source: string };
export type Regime = {
  status: string;
  as_of?: string;
  requested_as_of?: string;
  computed_at?: string;
  run_id?: number;
  rules_version?: string;
  warnings?: string[];
  advice?: string;
  zones?: Record<string, Zone>;
  segments?: Segment[];
  rules?: Rule[];
  signals?: Record<string, Signal>;
  comparison?: Comparison[] | null;
  disclaimer?: string;
};

// ---------- Vocabulaire ----------

export const ZONE_ORDER = ['US', 'EZ', 'GLOBAL'];
const ZONE_NAMES: Record<string, string> = { US: 'United States', EZ: 'Euro area', GLOBAL: 'Cross-market' };
export const zoneTitle = (zone: string) => ZONE_NAMES[zone] ?? zone;

/** Dimensions dans l'ordre d'affichage : les deux axes du quadrant d'abord. */
export const DIMENSIONS: [string, string][] = [
  ['croissance', 'Growth'],
  ['inflation', 'Inflation'],
  ['credibilite_monetaire', 'Monetary policy'],
  ['credibilite_fiscale', 'Fiscal credibility'],
  ['liquidite_systeme', 'System liquidity'],
  ['risk_on_risk_off', 'Risk on / off'],
];
const DIMENSION_NAMES = Object.fromEntries(DIMENSIONS);
export const dimensionName = (key: string) => DIMENSION_NAMES[key] ?? humanize(key);

const QUADRANTS: Record<string, string> = {
  Surchauffe: 'Overheating',
  Goldilocks: 'Goldilocks',
  'Goldilocks désinflationniste': 'Disinflationary goldilocks',
  Stagflation: 'Stagflation',
  Ralentissement: 'Slowdown',
  'Ralentissement désinflationniste': 'Disinflationary slowdown',
  Indéterminé: 'Undetermined',
};
/** Quadrant croissance × inflation (libellés de engine/rules.toml), en anglais ; « Undetermined » si absent. */
export const quadrantName = (quadrant: string | null | undefined) => (quadrant ? QUADRANTS[quadrant] ?? quadrant : 'Undetermined');

const STATES: Record<string, string> = {
  solide: 'Solid', faible: 'Weak',
  hyperinflationniste: 'Hyperinflationary', inflationniste: 'Inflationary', normal: 'Normal', normale: 'Normal', deflationniste: 'Deflationary',
  accommodante: 'Accommodative', neutre: 'Neutral', restrictive: 'Restrictive', en_retard: 'Behind the curve',
  calme: 'Calm', tension: 'Stress',
};
export const stateName = (state: string) => STATES[state] ?? humanize(state);

const TAGS: Record<string, string> = {
  'Fed en retard': 'Fed behind the curve',
  'BCE en retard': 'ECB behind the curve',
  'politique restrictive': 'Restrictive policy',
  'tension sur la prime de terme': 'Term-premium stress',
  fragmentation: 'Fragmentation',
  'tension de liquidité': 'Liquidity stress',
};
export const tagName = (tag: string) => TAGS[tag] ?? tag;

/** Momentum d'une dimension : flèche et mot, pour ne pas reposer sur la seule couleur. */
export function trendOf(trend: string | null | undefined): { glyph: string; text: string; tone: 'up' | 'down' | 'flat' } | null {
  if (trend === 'hausse') return { glyph: '↑', text: 'rising', tone: 'up' };
  if (trend === 'baisse') return { glyph: '↓', text: 'falling', tone: 'down' };
  if (trend === 'stable') return { glyph: '→', text: 'stable', tone: 'flat' };
  return null;
}

const SEGMENT_STATUS: Record<string, string> = { ok: 'Computed', partial: 'Partial', abstain: 'Abstains', blank: 'Needs data' };
export const segmentStatusName = (status: string) => SEGMENT_STATUS[status] ?? status;

const RULE_STATUS: Record<string, string> = { active: 'Active', proxy: 'Proxy', pending_data: 'Pending data' };
export const ruleStatusName = (status: string) => RULE_STATUS[status] ?? status;

/** Issue d'une règle : déclenchée, non déclenchée, indéterminée (une condition inconnue) ou en attente de données. */
export function ruleOutcome(rule: Pick<Rule, 'fired' | 'status'>): { key: 'fired' | 'quiet' | 'unknown' | 'pending'; text: string } {
  if (rule.status === 'pending_data') return { key: 'pending', text: 'Pending data' };
  if (rule.fired === true) return { key: 'fired', text: 'Fired' };
  if (rule.fired === false) return { key: 'quiet', text: 'Not fired' };
  return { key: 'unknown', text: 'Undetermined' };
}

const UNITS: Record<string, string> = {
  pb: 'bp', pp: 'pp', percentile: 'pctl', points: 'pts', solde: 'balance',
  "milliers d'emplois par mois": 'k jobs/month',
  'indice (100 = moyenne de long terme)': 'index (100 = mean)',
  '% t/t annualisé': '% q/q ann.',
  '% annualisé (log)': '% ann. (log)',
};
export const unitName = (unit: string | null | undefined) => (unit ? UNITS[unit] ?? unit : '');

const OPS: Record<string, string> = { '>=': '≥', '<=': '≤', '>': '>', '<': '<', '==': '=', '!=': '≠' };

const humanize = (key: string) => {
  const text = key.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// ---------- Nombres ----------

const numberFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

/** Nombre signé avec un vrai signe moins ; « — » si absent. */
export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return numberFormat.format(value).replace('-', '−');
}

/** Valeur avec son unité : 3.68 %, 94.5 index…, 12 pctl. */
export function formatSignalValue(value: number | null | undefined, unit: string | null | undefined): string {
  const number = formatNumber(value);
  if (number === '—') return number;
  const u = unitName(unit);
  return u === '%' ? `${number}%` : u ? `${number} ${u}` : number;
}

/** Vue d'un segment sur l'échelle −4…+4 : +2, −1, 0, — (pas de vue). */
export function signedScore(score: number | null | undefined): string {
  if (score === null || score === undefined) return '—';
  return `${score > 0 ? '+' : score < 0 ? '−' : ''}${Math.abs(score)}`;
}

/** Barre divergente : demi-largeur proportionnelle au score, partant du centre (0). null sans vue. */
export function barGeometry(score: number | null | undefined): { left: number; width: number } | null {
  if (score === null || score === undefined) return null;
  const clamped = Math.max(-4, Math.min(4, score));
  const width = (Math.abs(clamped) / 4) * 50;
  return { left: clamped < 0 ? 50 - width : 50, width };
}

/** Une condition lisible : valeur observée, opérateur, seuil, et d'où vient le seuil. */
export function describeCondition(condition: Condition): { actual: string; op: string; threshold: string; basis: string | null; result: 'true' | 'false' | 'unknown' } {
  const basis = typeof condition.value === 'string'
    ? condition.value.startsWith('signal:') ? `signal ${condition.value.slice(7)}` : `rule parameter ${condition.value}`
    : null;
  return {
    actual: formatNumber(condition.actual),
    op: OPS[condition.op] ?? condition.op,
    threshold: formatNumber(condition.threshold ?? (typeof condition.value === 'number' ? condition.value : null)),
    basis,
    result: condition.result === true ? 'true' : condition.result === false ? 'false' : 'unknown',
  };
}

/** Le test qui a fixé l'état d'une dimension (le premier vrai), à montrer comme « pourquoi ». */
export function decisiveCheck(dimension: Dimension): Check | null {
  if (!dimension.state) return null;
  return dimension.checks?.find((check) => check.outcome === true && check.state === dimension.state) ?? null;
}

// ---------- Regroupements ----------

/** Segments par zone, dans l'ordre US, zone euro, transversal. */
export function segmentsByZone(segments: Segment[]): [string, Segment[]][] {
  const zones = [...new Set(segments.map((s) => s.zone))].sort((a, b) => rank(a) - rank(b));
  return zones.map((zone) => [zone, segments.filter((s) => s.zone === zone)]);
}
const rank = (zone: string) => (ZONE_ORDER.indexOf(zone) + 1 || ZONE_ORDER.length + 1);

export function zonesInOrder(zones: Record<string, Zone> | undefined): [string, Zone][] {
  return Object.entries(zones ?? {}).sort(([a], [b]) => rank(a) - rank(b));
}

/** Résumé du Desk : segments qui ont une vue, et nombre de segments encore sans données. */
export function deskSummary(segments: Segment[] | undefined): { scored: Segment[]; blank: number } {
  const list = segments ?? [];
  return { scored: list.filter((s) => s.status !== 'blank'), blank: list.filter((s) => s.status === 'blank').length };
}

// ---------- Adresses ----------

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Date demandée dans l'adresse (#regime?as_of=AAAA-MM-JJ) ; null pour le dernier calcul ou une date invalide. */
export function asOfFromHash(hash: string): string | null {
  const query = hash.split('?')[1];
  if (!query) return null;
  const value = new URLSearchParams(query).get('as_of');
  return value && DAY.test(value) ? value : null;
}

export const regimeHash = (asOf: string | null) => (asOf && DAY.test(asOf) ? `regime?as_of=${asOf}` : 'regime');

// ---------- Questions pour l'agent ----------

const when = (asOf: string | null | undefined) => (asOf ? ` as of ${asOf}` : '');

/** Question « explique le régime » : l'agent lit get_regime, n'en change aucun score et donne les arguments contraires. */
export function explainPrompt(asOf?: string | null): string {
  return `Explain the macro regime computed by the engine${when(asOf)} for the US and the euro area: the quadrant and tags of each zone, the rules that fired with the signals behind them (values, units, dates, sources), the fixed income views, and the main counter-arguments. Use get_regime; do not change any score.`;
}

/** Question sur un segment : pourquoi cette vue, et ce qui la ferait changer. */
export function segmentPrompt(segment: Pick<Segment, 'label' | 'score' | 'status'>, asOf?: string | null): string {
  const view = segment.score === null ? `no view (${segmentStatusName(segment.status).toLowerCase()})` : `a view of ${signedScore(segment.score)} on the −4…+4 scale`;
  return `Why does the engine give ${segment.label} ${view}${when(asOf)}? Walk through the rules applied and their signals with dates, say what data would change it, and give the counter-arguments. Use get_regime; do not change any score.`;
}
