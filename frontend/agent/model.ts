// Modèle pur de l'agent : fils enregistrés par compte (même format que server/threads.ts), regroupement par date,
// recherche, libellés des outils, historique envoyé à /api/chat. Sans DOM : testé par frontend/agent/model.test.ts.

export const ORIGINS = ['panel', 'assistant', 'desk', 'regime', 'backtest', 'portfolio'] as const;
export type Origin = (typeof ORIGINS)[number];

export type Turn = { prompt: string; answer: string; tools: string[]; error: string | null; at: string; context?: string };
export type ThreadSummary = { id: string; title: string; origin: Origin; createdAt: string; updatedAt: string; turns: number; preview: string };
export type Thread = { id: string; title: string; origin: Origin; createdAt: string; updatedAt: string; turns: Turn[] };

export const ORIGIN_LABELS: Record<Origin, string> = {
  panel: 'Panel',
  assistant: 'Assistant',
  desk: 'Desk',
  regime: 'Regime',
  backtest: 'Back-test',
  portfolio: 'Portfolio',
};

/** Nom court de chaque outil de mcp/tools.ts, affiché pendant que l'agent lit la base. */
export const TOOL_LABELS: Record<string, string> = {
  overview: 'database overview',
  search: 'search',
  list_series: 'series list',
  describe_series: 'series sheet',
  get_observations: 'values',
  get_change: 'change',
  get_revisions: 'revisions',
  get_surprises: 'surprises',
  get_review_item: 'review item',
  get_regime: 'macro regime',
  get_backtest: 'back-test',
  describe_schema: 'schema',
  run_sql: 'SQL query',
};

/** Outils appelés pendant un tour, dans l'ordre du premier appel, avec leur nombre d'appels. */
export function toolSummary(tools: string[]): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const tool of tools) counts.set(tool, (counts.get(tool) ?? 0) + 1);
  return [...counts].map(([tool, count]) => ({ label: TOOL_LABELS[tool] ?? tool, count }));
}

/** Identifiant de fil accepté par le serveur (6 à 64 caractères : lettres, chiffres, tiret, souligné). */
export const THREAD_ID = /^[A-Za-z0-9_-]{6,64}$/;
export const newThreadId = (prefix = 'thread') => `${prefix}-${crypto.randomUUID()}`;

/** Historique au format OpenAI pour /api/chat : les tours précédents, réponses vides ou en erreur exclues. */
export function historyMessages(turns: Turn[]): { id: string; role: 'user' | 'assistant'; content: string }[] {
  return turns.flatMap((t, i) => [
    { id: `u${i}`, role: 'user' as const, content: t.prompt },
    ...(t.answer ? [{ id: `a${i}`, role: 'assistant' as const, content: t.answer }] : []),
  ]);
}

const DAY = 86_400_000;
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Fils groupés par date de dernière activité (heure locale), les plus récents d'abord ; groupes vides omis. */
export function groupThreads<T extends { updatedAt: string }>(threads: T[], now = new Date()): { label: string; threads: T[] }[] {
  const today = startOfDay(now);
  const groups: { label: string; from: number; threads: T[] }[] = [
    { label: 'Today', from: today, threads: [] },
    { label: 'Yesterday', from: today - DAY, threads: [] },
    { label: 'Previous 7 days', from: today - 7 * DAY, threads: [] },
    { label: 'Previous 30 days', from: today - 30 * DAY, threads: [] },
    { label: 'Older', from: -Infinity, threads: [] },
  ];
  const sorted = [...threads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const thread of sorted) {
    const at = Date.parse(thread.updatedAt);
    (groups.find((g) => at >= g.from) ?? groups.at(-1)!).threads.push(thread);
  }
  return groups.filter((g) => g.threads.length > 0).map(({ label, threads: list }) => ({ label, threads: list }));
}

/** « now », « 5 min », « 3 h », puis la date courte (« 12 Mar », « 12 Mar 2025 » une autre année). */
export function relativeTime(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const minutes = Math.round((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes} min`;
  if (startOfDay(at) === startOfDay(now)) return `${Math.floor(minutes / 60)} h`;
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', ...(at.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) };
  return at.toLocaleDateString('en-GB', options);
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Fils dont le titre ou l'aperçu contient tous les mots de la recherche (sans accents ni casse). */
export function filterThreads<T extends { title: string; preview: string }>(threads: T[], query: string): T[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return threads;
  return threads.filter((t) => terms.every((term) => fold(`${t.title} ${t.preview}`).includes(term)));
}

export const PANEL_MIN = 340;
export const PANEL_MAX = 720;
export const PANEL_DEFAULT = 420;

/** Largeur du volet bornée : 340 à 720 px, en laissant au moins 480 px à la vue. */
export function clampWidth(width: number, viewport: number): number {
  const max = Math.max(PANEL_MIN, Math.min(PANEL_MAX, viewport - 480));
  return Math.round(Math.min(max, Math.max(PANEL_MIN, Number.isFinite(width) ? width : PANEL_DEFAULT)));
}

/**
 * Messages d'un fil au format canonique d'OpenUI (onglet Assistant) : question puis réponse de chaque tour.
 * Un tour sans réponse (erreur, arrêt) ne garde que la question : sa réponse n'est pas un programme OpenUI.
 */
export function threadMessages(thread: Pick<Thread, 'id' | 'turns'>): { id: string; role: 'user' | 'assistant'; content: string }[] {
  return thread.turns.flatMap((t, i) => [
    { id: `${thread.id}-u${i}`, role: 'user' as const, content: t.prompt },
    ...(t.answer ? [{ id: `${thread.id}-a${i}`, role: 'assistant' as const, content: t.answer }] : []),
  ]);
}
