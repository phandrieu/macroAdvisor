// Modèle pur de la vue Portefeuille (#portfolio) : lecture d'une saisie d'ISIN (collée ou tapée), lignes, poids,
// répartition par zone, signature des lignes (pour savoir si l'avis de l'agent porte sur la version affichée),
// question préparée pour l'agent et contexte d'écran. Sans DOM : testé par frontend/portfolio/model.test.ts.
// Aucune donnée d'instrument ici : la base ne connaît pas les ISIN ; on ne montre que ce que l'ISIN et la saisie disent.

import { FUND_DOMICILES, ISIN_SHAPE, isinZone, isValidIsin, normalizeIsin, type IsinZone } from './isin.ts';

export const MAX_POSITIONS = 200;
export const MAX_LABEL = 80;
export const MAX_NAME = 80;

/** Une ligne : ISIN, poids saisi (pourcentage ou montant, au choix de l'utilisateur ; null = non renseigné), libellé libre. */
export type Position = { isin: string; weight: number | null; label: string };

/** Portefeuille enregistré sur le compte (server/portfolios.ts). adviceThreadId : fil de l'agent qui porte l'avis. */
export type Portfolio = {
  id: string;
  name: string;
  favorite: boolean;
  positions: Position[];
  adviceThreadId: string | null;
  adviceSignature: string | null;
  createdAt: string;
  updatedAt: string;
};
export type PortfolioSummary = Omit<Portfolio, 'positions'> & { positions: number; isins: string[] };

// ---------- Saisie ----------

export type ParseIssue = { line: number; text: string; reason: string };
export type ParseResult = { positions: Position[]; issues: ParseIssue[] };

const NUMBER = /^[-+]?\d[\d\s'’]*(?:[.,]\d+)?%?$/;

/** « 12,5 % », « 1 000 000 », « 2.5 » → nombre ; null si ce n'est pas un nombre. */
export function parseWeight(text: string): number | null {
  const raw = text.trim();
  if (!NUMBER.test(raw)) return null;
  const value = Number(raw.replace(/%$/, '').replace(/[\s'’]/g, '').replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/**
 * Lit une saisie : une ligne par position, séparateurs libres (tabulation, point-virgule, virgule suivie d'un espace,
 * espaces). Sur chaque ligne : l'ISIN (n'importe où), un nombre éventuel (le poids), le reste en libellé.
 * Une ligne d'en-tête ou vide est ignorée ; une ligne sans ISIN valide est signalée. Un même ISIN est fusionné
 * (poids additionnés). Au plus MAX_POSITIONS lignes.
 */
export function parsePositions(text: string): ParseResult {
  const positions: Position[] = [];
  const issues: ParseIssue[] = [];
  const index = new Map<string, Position>();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const cells = line.split(/\t|;|,\s|\s{2,}|\|/).map((c) => c.trim()).filter(Boolean);
    const tokens = cells.length > 1 ? cells : line.split(/\s+/);
    // L'ISIN : de préférence une cellule ou un mot qui en est un valide, sinon le premier qui en a la forme
    // (signalé ensuite pour sa clé de contrôle).
    const shaped = (t: string) => /^[A-Za-z]{2}[A-Za-z0-9\s-]{10,14}$/.test(t) && ISIN_SHAPE.test(normalizeIsin(t));
    const valid = tokens.findIndex((t) => shaped(t) && isValidIsin(t));
    const found = valid >= 0 ? valid : tokens.findIndex(shaped);
    if (found < 0) {
      if (i === 0 && /isin/i.test(line)) return; // en-tête
      issues.push({ line: i + 1, text: line, reason: 'No ISIN on this line' });
      return;
    }
    const isin = normalizeIsin(tokens[found]);
    if (!isValidIsin(isin)) {
      issues.push({ line: i + 1, text: line, reason: `${isin}: check digit does not match` });
      return;
    }
    const rest = tokens.filter((_, k) => k !== found);
    const weightAt = rest.findIndex((t) => parseWeight(t) !== null);
    const weight = weightAt >= 0 ? parseWeight(rest[weightAt]) : null;
    const label = rest.filter((_, k) => k !== weightAt).join(' ').replace(/\s+/g, ' ').slice(0, MAX_LABEL);
    const existing = index.get(isin);
    if (existing) {
      existing.weight = existing.weight === null && weight === null ? null : (existing.weight ?? 0) + (weight ?? 0);
      if (!existing.label && label) existing.label = label;
      return;
    }
    if (positions.length >= MAX_POSITIONS) {
      issues.push({ line: i + 1, text: line, reason: `More than ${MAX_POSITIONS} positions` });
      return;
    }
    const position = { isin, weight, label };
    positions.push(position);
    index.set(isin, position);
  });
  return { positions, issues };
}

/** Ajoute des lignes à un portefeuille : un ISIN déjà présent prend le nouveau poids et le libellé s'il en manque un. */
export function mergePositions(current: Position[], added: Position[]): Position[] {
  const next = current.map((p) => ({ ...p }));
  for (const position of added) {
    const existing = next.find((p) => p.isin === position.isin);
    if (existing) {
      if (position.weight !== null) existing.weight = position.weight;
      if (position.label) existing.label = position.label;
    } else if (next.length < MAX_POSITIONS) next.push({ ...position });
  }
  return next;
}

/** Ramène des lignes en texte (une par ligne, tabulations) : pour les modifier en bloc ou les copier. */
export const positionsText = (positions: Position[]) =>
  positions.map((p) => [p.isin, p.weight ?? '', p.label].join('\t').trimEnd()).join('\n');

// ---------- Poids et zones ----------

/**
 * Part de chaque ligne dans le total (0..1). Poids positifs seulement ; si aucun poids n'est renseigné, parts égales.
 * Une ligne sans poids alors que d'autres en ont compte pour 0 (et `unweighted` le signale).
 */
export function shares(positions: Position[]): { shares: number[]; total: number; unweighted: number; equal: boolean } {
  const weights = positions.map((p) => (p.weight !== null && p.weight > 0 ? p.weight : 0));
  const total = weights.reduce((a, b) => a + b, 0);
  if (positions.length === 0) return { shares: [], total: 0, unweighted: 0, equal: false };
  if (total === 0) return { shares: positions.map(() => 1 / positions.length), total: 0, unweighted: 0, equal: true };
  return {
    shares: weights.map((w) => w / total),
    total,
    unweighted: positions.filter((p) => p.weight === null || p.weight <= 0).length,
    equal: false,
  };
}

export const ZONE_ORDER: IsinZone[] = ['US', 'EZ', 'INTL', 'OTHER'];
export const ZONE_LABELS: Record<IsinZone, string> = { US: 'United States', EZ: 'Euro area', INTL: 'International (XS/EU)', OTHER: 'Other countries' };

/** Répartition par zone d'enregistrement de l'ISIN : part et nombre de lignes, zones vides omises. */
export function zoneBreakdown(positions: Position[]): { zone: IsinZone; share: number; count: number }[] {
  const { shares: parts } = shares(positions);
  const totals = new Map<IsinZone, { share: number; count: number }>();
  positions.forEach((p, i) => {
    const zone = isinZone(p.isin);
    const entry = totals.get(zone) ?? { share: 0, count: 0 };
    entry.share += parts[i];
    entry.count += 1;
    totals.set(zone, entry);
  });
  return ZONE_ORDER.filter((z) => totals.has(z)).map((zone) => ({ zone, ...totals.get(zone)! }));
}

/** Lignes dont le préfixe est un domicile de fonds courant (IE, LU) : leur exposition réelle peut être ailleurs. */
export const fundDomiciled = (positions: Position[]) => positions.filter((p) => FUND_DOMICILES.includes(p.isin.slice(0, 2))).length;

/** Part en pourcentage, une décimale : « 12.5% » ; « — » sans valeur. */
export function formatShare(share: number | null | undefined): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return '—';
  return `${(share * 100).toFixed(1)}%`;
}

/** Poids saisi tel quel, sans zéros inutiles : « 12.5 », « 1,000,000 », « — ». */
export function formatWeight(weight: number | null): string {
  if (weight === null) return '—';
  return new Intl.NumberFormat('en-GB', { maximumFractionDigits: 4 }).format(weight).replace('-', '−');
}

// ---------- Avis de l'agent ----------

/** Signature des lignes (ISIN, poids, libellé), indépendante de l'ordre : l'avis porte-t-il sur ces lignes-là ? */
export function signature(positions: Position[]): string {
  const text = positions
    .map((p) => `${p.isin}:${p.weight ?? ''}:${p.label}`)
    .sort()
    .join('|');
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${positions.length}-${hash.toString(36)}`;
}

/**
 * Question envoyée à l'agent pour l'avis : les lignes (ISIN, zone, part, libellé), puis ce qu'on attend de lui.
 * L'agent lit le régime et les vues par segment avec ses outils ; il n'a aucune donnée sur les titres eux-mêmes.
 */
export function advicePrompt(name: string, positions: Position[]): string {
  const { shares: parts, equal } = shares(positions);
  const rows = positions.map((p, i) => `| ${p.isin} | ${isinZone(p.isin)} | ${formatShare(parts[i])} | ${p.label.replace(/\|/g, '/') || '—'} |`);
  return [
    `Review my portfolio "${name.trim() || 'Untitled'}" (${positions.length} positions${equal ? ', no weights given: equal weights assumed' : ''}).`,
    '',
    '| ISIN | Zone (ISIN prefix) | Share | My label |',
    '|---|---|---|---|',
    ...rows,
    '',
    'Call get_regime first. Map each position to the engine\'s regions and fixed income segments when its label or ISIN prefix allows it, and say when it does not (the database has no data on the securities themselves: do not invent issuers, maturities or prices; IE/LU prefixes are often fund domiciles).',
    'Then give: (1) how the portfolio is exposed to the current regime, region by region; (2) the positions or exposures that go with or against the engine\'s views, with the rules behind them; (3) a few concrete things to review, with the arguments against; (4) the caveats.',
    'Keep the engine\'s scores unchanged and state that this is a reading of the macro engine, not personalised investment advice.',
  ].join('\n');
}

/** Ce que la vue montre, en une ligne, pour le volet agent. */
export function screenDetail(name: string, positions: Position[]): string {
  if (positions.length === 0) return 'empty portfolio';
  const zones = zoneBreakdown(positions).map((z) => `${z.zone} ${formatShare(z.share)}`).join(', ');
  const isins = positions.slice(0, 12).map((p) => p.isin).join(' ');
  return `${name.trim() || 'Untitled'}: ${positions.length} positions (${zones}); ${isins}${positions.length > 12 ? ' …' : ''}`;
}

// ---------- Adresse ----------

const PORTFOLIO_ID = /^[A-Za-z0-9_-]{6,64}$/;

/** #portfolio?id=… : portefeuille enregistré ouvert, ou null (brouillon). */
export function parsePortfolioHash(hash: string): string | null {
  const id = new URLSearchParams(hash.split('?')[1] ?? '').get('id');
  return id && PORTFOLIO_ID.test(id) ? id : null;
}

export const portfolioHash = (id: string | null) => (id ? `portfolio?id=${encodeURIComponent(id)}` : 'portfolio');

/** Portefeuilles enregistrés : favoris d'abord, puis les plus récemment modifiés. */
export function sortPortfolios<T extends { favorite: boolean; updatedAt: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt.localeCompare(a.updatedAt));
}
