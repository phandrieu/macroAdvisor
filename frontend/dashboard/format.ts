// Mise en forme des valeurs du dashboard : nombres selon l'unité, dates, ancienneté, variations.
// Module pur, testé par frontend/dashboard/format.test.ts.

const LOCALE = 'en-GB';

/** Suffixe court affiché après une valeur, selon le code d'unité de la base. */
export function unitSuffix(unit: string | null | undefined): string {
  switch (unit) {
    case 'pct':
    case 'pct_yield':
    case 'pct_per_year':
    case 'pct_yoy':
    case 'pct_qoq_saar':
    case 'diffusion_index_pct':
      return '%';
    case 'bp':
      return 'bp';
    case 'usd_per_bbl':
      return '$/bbl';
    case 'thousand_jobs':
      return 'k';
    case 'points':
      return 'pts';
    default:
      return '';
  }
}

/** Nombre de décimales lisibles pour une unité. */
export function decimals(unit: string | null | undefined): number {
  if (unit === 'bp' || unit === 'thousand_jobs') return 1;
  if (unit?.startsWith('index')) return 1;
  return 2;
}

export function formatValue(value: number | null | undefined, unit?: string | null, withUnit = true): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const text = value.toLocaleString(LOCALE, { minimumFractionDigits: decimals(unit), maximumFractionDigits: decimals(unit) });
  const suffix = withUnit ? unitSuffix(unit) : '';
  if (!suffix) return text;
  return suffix === '%' ? `${text}%` : `${text} ${suffix}`;
}

/**
 * Variation entre deux valeurs, dans l'unité qui a du sens pour un desk de taux :
 * points de base pour un taux en %, points pour bp et indices, % pour un prix.
 */
export function formatChange(from: number | null | undefined, to: number | null | undefined, unit?: string | null): { text: string; sign: -1 | 0 | 1 } | null {
  if (from === null || from === undefined || to === null || to === undefined) return null;
  const diff = to - from;
  const sign = diff > 0 ? 1 : diff < 0 ? -1 : 0;
  const plus = diff > 0 ? '+' : diff < 0 ? '−' : '±';
  const abs = Math.abs(diff);
  if (unitSuffix(unit) === '%' && unit !== 'pct_yoy' && unit !== 'diffusion_index_pct') {
    return { text: `${plus}${(abs * 100).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} bp`, sign };
  }
  if (unit === 'usd_per_bbl' && from !== 0) {
    return { text: `${plus}${Math.abs((diff / from) * 100).toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`, sign };
  }
  return { text: `${plus}${abs.toLocaleString(LOCALE, { maximumFractionDigits: decimals(unit) })}${unitSuffix(unit) ? ` ${unitSuffix(unit) === '%' ? 'pts' : unitSuffix(unit)}` : ''}`, sign };
}

export function formatDate(iso: string | null | undefined, withYear = true): string {
  if (!iso) return '—';
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
}

/** Instant de disponibilité au format « 14 Dec 11:15 UTC » : c'est le tampon de vintage. */
export function formatStamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const day = date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const time = date.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  return `${day} ${time} UTC`;
}

/** Ancienneté lisible : « 12 s », « 4 min », « 3 h », « 6 d ». */
export function formatAge(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h`;
  return `${Math.floor(seconds / 86_400)} d`;
}

const ZONES: Record<string, string> = { US: 'United States', EZ: 'Euro area', DE: 'Germany', IT: 'Italy', GLOBAL: 'Global' };
export const zoneName = (zone: string | null | undefined) => (zone ? ZONES[zone] ?? zone : '—');
/** Code court de zone pour les pastilles (trois lettres au plus, pour qu'elles aient toutes la même largeur). */
export const zoneCode = (zone: string | null | undefined) => (!zone ? '—' : zone === 'GLOBAL' ? 'GLB' : zone.slice(0, 3));

const REGIMES: Record<string, string> = {
  inflation: 'Inflation',
  croissance: 'Growth',
  credibilite_monetaire: 'Monetary policy',
  credibilite_fiscale: 'Fiscal',
  liquidite_systeme: 'Liquidity',
  risk_on_risk_off: 'Risk on / off',
  tous_benchmark: 'Benchmarks',
};
export const regimeName = (regime: string) => REGIMES[regime] ?? regime;

const FREQUENCIES: Record<string, string> = {
  continu: 'Intraday',
  quotidienne: 'Daily',
  mensuelle: 'Monthly',
  trimestrielle: 'Quarterly',
  irreguliere: 'Irregular',
};
export const frequencyName = (frequency: string | null | undefined) => (frequency ? FREQUENCIES[frequency] ?? frequency : '—');

/** Écart à la première valeur connue de la plage, dans l'unité de la série (mode « variation »). */
export function sinceStart(points: [string, number | null][]): [string, number | null][] {
  const first = points.find(([, v]) => v !== null)?.[1];
  if (first === undefined || first === null) return points.map(([d]) => [d, null]);
  return points.map(([d, v]) => [d, v === null ? null : v - first]);
}

/** Valeur découpée en chiffre et unité, pour afficher l'unité en plus petit à côté du chiffre. */
export function splitValue(value: number | null | undefined, unit?: string | null): { number: string; unit: string } {
  return { number: formatValue(value, unit, false), unit: value === null || value === undefined || !Number.isFinite(value) ? '' : unitSuffix(unit) };
}

/** Dernière valeur connue et la précédente : la variation « depuis la publication précédente » du bandeau. */
export function lastMove(points: [string, number | null][]): { last: number | null; previous: number | null } {
  const values = points.flatMap(([, v]) => (v === null ? [] : [v]));
  return { last: values.at(-1) ?? null, previous: values.at(-2) ?? null };
}

/** Message d'un graphique vide. Une lecture refusée (publication pas encore vérifiée) n'est pas une absence de données. */
export function emptyMessage(statuses: (string | undefined)[]): string {
  return statuses.includes('refused')
    ? 'Values withheld: a release of this series is still being checked.'
    : 'No values stored for this range. Try a longer one.';
}

/** Libellé court du bandeau : l'identifiant sans sa zone ni sa source (« US-UST-PAR10Y » → « PAR10Y »). */
export function tickerLabel(identifier: string | null | undefined, code: string): string {
  const parts = (identifier ?? '').split('-').filter(Boolean);
  return parts.length > 2 ? parts.slice(2).join('-') : identifier || code;
}

const TICKER_FREQUENCY: Record<string, number> = { continu: 0, quotidienne: 1, irreguliere: 2, mensuelle: 3, trimestrielle: 4 };

/** Ordre du bandeau : les séries de marché (intraday, quotidiennes) d'abord, puis les publications, par code. */
export function tickerOrder<T extends { code: string; frequency: string | null }>(series: T[]): T[] {
  const rank = (s: T) => TICKER_FREQUENCY[s.frequency ?? ''] ?? 9;
  return [...series].sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code));
}
