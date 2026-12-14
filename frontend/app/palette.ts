// Palette ⌘K : recherche dans les commandes et le catalogue, plus « Ask the agent » pour une question libre
// (posée dans le volet agent ; absente sur la vue Assistant, qui a sa propre saisie).
// Module pur, sans DOM : testé par frontend/app/palette.test.ts. L'affichage est dans CommandPalette.tsx.

export type PaletteSeries = {
  code: string;
  identifier: string;
  name: string;
  geo_zone: string | null;
  unit_label: string | null;
  frequency: string | null;
  substitute: boolean;
};

export type Command = { id: string; title: string; hint?: string; keywords?: string };

export type PaletteItem =
  | { type: 'command'; id: string; command: Command }
  | { type: 'series'; id: string; series: PaletteSeries }
  | { type: 'ask'; id: 'ask'; query: string };

export type PaletteGroup = { label: string; items: PaletteItem[] };

/** Minuscules sans accents, pour chercher « euro » dans « Euro-Bund » ou « depot » dans « dépôt ». */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const words = (query: string) => fold(query).split(/\s+/).filter(Boolean);
const matches = (haystack: string, terms: string[]) => {
  const folded = fold(haystack);
  return terms.every((term) => folded.includes(term));
};

/**
 * Groupes affichés pour une saisie. Sans saisie : les commandes, puis quelques séries.
 * Avec saisie : les commandes et les séries qui contiennent tous les mots, puis la question à l'agent (si ask).
 */
export function buildPalette(query: string, series: PaletteSeries[], commands: Command[], maxSeries = 8, ask = true): PaletteGroup[] {
  const terms = words(query);
  const commandItems = commands
    .filter((c) => !terms.length || matches(`${c.title} ${c.keywords ?? ''}`, terms))
    .map((command): PaletteItem => ({ type: 'command', id: `cmd:${command.id}`, command }));
  const seriesItems = series
    .filter((s) => !terms.length || matches(`${s.code} ${s.identifier} ${s.name} ${s.unit_label ?? ''} ${s.geo_zone ?? ''}`, terms))
    .slice(0, terms.length ? maxSeries : Math.min(maxSeries, 6))
    .map((s): PaletteItem => ({ type: 'series', id: `series:${s.code}`, series: s }));
  const groups: PaletteGroup[] = [
    { label: 'Commands', items: commandItems },
    { label: 'Series', items: seriesItems },
  ];
  const question = query.trim();
  if (ask && question.length >= 2) groups.push({ label: 'Ask the agent', items: [{ type: 'ask', id: 'ask', query: question }] });
  return groups.filter((g) => g.items.length > 0);
}

/** Tous les éléments dans l'ordre d'affichage : la navigation au clavier passe d'un groupe à l'autre. */
export const flatten = (groups: PaletteGroup[]) => groups.flatMap((g) => g.items);

/** Indice suivant ou précédent, en bouclant. */
export function step(index: number, delta: number, count: number): number {
  if (count === 0) return 0;
  return (((index + delta) % count) + count) % count;
}
