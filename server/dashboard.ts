// API du dashboard : catalogue des séries, courbes point-in-time et flux « live » des nouvelles valeurs.
//
// Les routes vivent sous /api/chat/dashboard pour passer par le même serveur, la même authentification
// et la même règle Caddy que le chat (flush_interval -1, donc le flux live n'est pas mis en tampon).
//
// GET /api/chat/dashboard/series                       catalogue (une ligne par série)
// GET /api/chat/dashboard/observations?series=&range=  valeurs connues aujourd'hui, en points [date, valeur]
// GET /api/chat/dashboard/yields                       dernière courbe souveraine de chaque pays (taux observés)
// GET /api/chat/dashboard/live                         flux SSE : versions des séries et du régime macro, toutes les 1,5 s
//
// Toutes les lectures passent par db.readOnly (rôle macro_agent_ro). Voir docs/dashboard.md.

import type http from 'node:http';
import { z } from 'zod';
import type { Db } from '../mcp/tools.ts';

export const DASHBOARD_PREFIX = '/api/chat/dashboard';
export const LIVE_INTERVAL_MS = 1_500;
export const MAX_LIVE_CLIENTS = 50;
export const MAX_POINTS = 5_000;

// ---------- Catalogue ----------

/** Colonnes utiles au sélecteur de courbes : identité, unité, fréquence, fraîcheur, avertissements. */
export type SeriesInfo = {
  code: string;
  identifier: string;
  name: string;
  geo_zone: string | null;
  unit_code: string | null;
  unit_label: string | null;
  frequency: string | null;
  quote_type: string | null;
  regimes: string[];
  priority: string | null;
  vintage_count: number;
  last_available_at: string | null;
  substitute: boolean;
  warnings: string[];
};

export async function listSeries(db: Db): Promise<SeriesInfo[]> {
  return db.readOnly(async (client) => {
    const { rows } = await client.query<Record<string, any>>(
      `SELECT code, identifier, name, geo_zone, unit_code, unit_label, frequency, quote_type::text AS quote_type,
              coalesce(regimes, '{}') AS regimes, priority::text AS priority,
              vintage_count::int AS vintage_count, last_available_at, coalesce(warnings, '{}') AS warnings
       FROM agent.series
       ORDER BY code`,
    );
    return rows.map((row) => ({
      ...row,
      last_available_at: row.last_available_at instanceof Date ? row.last_available_at.toISOString() : row.last_available_at,
      substitute: (row.warnings as string[]).some((w) => w.startsWith('Valeurs stockées = substitut')),
    })) as SeriesInfo[];
  });
}

// ---------- Courbes ----------

export const RANGES = ['1M', '3M', '6M', '1Y', '2Y', '5Y', '10Y', 'MAX'] as const;
export type Range = (typeof RANGES)[number];

export const ObservationsQuery = z.object({
  series: z.string().min(1).max(64),
  range: z.enum(RANGES).default('1Y'),
});

/** Première date de référence couverte par une plage, comptée depuis `today` (AAAA-MM-JJ). */
export function rangeStart(range: Range, today: string): string | null {
  if (range === 'MAX') return null;
  const months = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12, '2Y': 24, '5Y': 60, '10Y': 120 }[range];
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.toISOString().slice(0, 10);
}

export type SeriesData = {
  status: string;
  series: string;
  unit_code: string | null;
  as_of: string | null;
  /** Points [période, valeur], du plus ancien au plus récent. Valeur nulle = donnée manquante déclarée. */
  points: [string, number | null][];
  last: { period: string; value: number | null; available_at: string; vintage_id: number } | null;
  truncated: boolean;
  warnings: string[];
};

type ObservationRow = { period_start: string; value: number | string | null; unit_code: string | null; available_at: string; vintage_id: number };

/** Réduit la réponse de agent.get_observations (lignes complètes, plus récentes d'abord) à des points ordonnés. */
export function compactObservations(result: any): SeriesData {
  const rows: ObservationRow[] = Array.isArray(result?.rows) ? result.rows : [];
  const ordered = [...rows].sort((a, b) => a.period_start.localeCompare(b.period_start));
  const toNumber = (value: ObservationRow['value']) => (value === null || value === undefined ? null : Number(value));
  const latest = ordered.at(-1);
  return {
    status: String(result?.status ?? 'error'),
    series: String(result?.series ?? ''),
    unit_code: latest?.unit_code ?? null,
    as_of: result?.as_of ?? null,
    points: ordered.map((row) => [row.period_start, toNumber(row.value)]),
    last: latest ? { period: latest.period_start, value: toNumber(latest.value), available_at: latest.available_at, vintage_id: Number(latest.vintage_id) } : null,
    truncated: Boolean(result?.truncated),
    warnings: Array.isArray(result?.warnings) ? result.warnings : [],
  };
}

export async function getSeriesData(db: Db, query: z.infer<typeof ObservationsQuery>, today: string): Promise<SeriesData> {
  const result = await db.callJson(
    'SELECT agent.get_observations($1, now(), $2::date, NULL, $3) AS result',
    [query.series, rangeStart(query.range, today), MAX_POINTS],
  );
  return compactObservations(result);
}

// ---------- Live ----------

/** Version d'une série : nombre de vintages visibles et dernier vintage. Change dès qu'une valeur arrive. */
export type Versions = Record<string, string>;

/** Clé du régime macro dans les versions : nombre de calculs et dernier calcul stocké par le moteur (engine.regime_run). */
export const REGIME_KEY = 'regime';
export const BACKTEST_KEY = 'backtest';

export async function readVersions(db: Db): Promise<Versions> {
  return db.readOnly(async (client) => {
    const { rows } = await client.query<{ code: string; n: string; last_vintage: string }>(
      'SELECT code, n, last_vintage FROM agent.series_version',
    );
    const versions: Versions = Object.fromEntries(rows.map((row) => [row.code, `${row.n}:${row.last_vintage}`]));
    // Le régime change quand le moteur stocke un calcul. Une base sans le moteur (migration 0011 absente) garde le flux des séries.
    const { rows: [engine] } = await client.query<{ ready: boolean }>(`SELECT to_regclass('engine.regime_run') IS NOT NULL AS ready`);
    if (engine?.ready) {
      const { rows: [run] } = await client.query<{ n: string; last_run: string | null }>('SELECT count(*) AS n, max(run_id) AS last_run FROM engine.regime_run');
      if (run?.last_run) versions[REGIME_KEY] = `${run.n}:${run.last_run}`;
    }
    // Le back-test change quand le moteur en stocke un nouveau (migration 0012).
    const { rows: [backtest] } = await client.query<{ ready: boolean }>(`SELECT to_regclass('engine.backtest_run') IS NOT NULL AS ready`);
    if (backtest?.ready) {
      const { rows: [run] } = await client.query<{ n: string; last_run: string | null }>('SELECT count(*) AS n, max(backtest_id) AS last_run FROM engine.backtest_run');
      if (run?.last_run) versions[BACKTEST_KEY] = `${run.n}:${run.last_run}`;
    }
    return versions;
  });
}

/** Codes dont la version a changé (ou est apparue, ou a disparu) entre deux relevés. */
export function changedCodes(before: Versions, after: Versions): string[] {
  const codes = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...codes].filter((code) => before[code] !== after[code]).sort();
}

export type LiveEvent =
  | { type: 'versions'; at: string; versions: Versions; changed: string[] }
  | { type: 'tick'; at: string }
  | { type: 'error'; at: string; message: string };

/**
 * Un seul relevé en base toutes les `intervalMs`, partagé par tous les clients connectés.
 * Le relevé ne tourne que tant qu'au moins un client écoute. Chaque client reçoit d'abord l'état courant,
 * puis un `tick` à chaque relevé (preuve que le flux vit) et un `versions` quand une série change.
 */
export function createLiveHub(read: () => Promise<Versions>, intervalMs = LIVE_INTERVAL_MS) {
  const clients = new Set<(event: LiveEvent) => void>();
  let current: Versions | null = null;
  let timer: NodeJS.Timeout | null = null;
  let polling = false;
  let failing = false;

  const broadcast = (event: LiveEvent) => clients.forEach((send) => send(event));

  async function poll() {
    if (polling) return; // un relevé lent ne doit pas s'empiler sur le suivant
    polling = true;
    const at = new Date().toISOString();
    try {
      const next = await read();
      failing = false;
      const changed = current ? changedCodes(current, next) : Object.keys(next).sort();
      const first = current === null;
      current = next;
      if (changed.length || first) broadcast({ type: 'versions', at, versions: next, changed: first ? [] : changed });
      else broadcast({ type: 'tick', at });
    } catch (error) {
      if (!failing) console.error('[dashboard] relevé des versions :', error instanceof Error ? error.message : error);
      failing = true;
      broadcast({ type: 'error', at, message: 'Base injoignable : nouvel essai dans un instant.' });
    } finally {
      polling = false;
    }
  }

  return {
    get size() {
      return clients.size;
    },
    subscribe(send: (event: LiveEvent) => void): () => void {
      clients.add(send);
      if (current) send({ type: 'versions', at: new Date().toISOString(), versions: current, changed: [] });
      if (!timer) {
        void poll();
        timer = setInterval(() => void poll(), intervalMs);
      }
      return () => {
        clients.delete(send);
        if (clients.size === 0 && timer) {
          clearInterval(timer);
          timer = null;
          current = null; // à la reconnexion, on repart d'un état frais
        }
      };
    },
    close() {
      clients.clear();
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}

export type LiveHub = ReturnType<typeof createLiveHub>;

// ---------- Routage ----------

// ---------- Taux souverains ----------

export type YieldCurve = { country: string; day: string; received_at: string; points: [maturity: number, yieldPct: number][] };

/**
 * Une courbe par pays, dont tous les points sont du même jour : on ne mélange pas deux clôtures. Le jour retenu est,
 * sur les 14 derniers jours reçus, celui qui a le plus de maturités, puis le plus récent.
 */
export async function latestYields(db: Db): Promise<YieldCurve[]> {
  return db.readOnly(async (client) => {
    const { rows } = await client.query<Record<string, any>>(
      `WITH days AS (
         SELECT country, day, count(*) AS n, max(day) OVER (PARTITION BY country) AS newest
         FROM agent.sovereign_yields GROUP BY country, day
       ), chosen AS (
         SELECT DISTINCT ON (country) country, day FROM days WHERE day > newest - 14 ORDER BY country, n DESC, day DESC
       )
       SELECT y.country, y.day::text AS day, max(y.received_at) AS received_at,
              json_agg(json_build_array(y.maturity_years, y.yield_pct) ORDER BY y.maturity_years) AS points
       FROM agent.sovereign_yields y JOIN chosen USING (country, day)
       GROUP BY y.country, y.day ORDER BY y.country`,
    );
    return rows.map((row) => ({ ...row, received_at: row.received_at instanceof Date ? row.received_at.toISOString() : row.received_at })) as YieldCurve[];
  });
}

/** Traite une requête déjà authentifiée sous DASHBOARD_PREFIX. Renvoie false si la route est inconnue. */
export function handleDashboard(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  context: { db: Db; hub: LiveHub; today: () => string; json: (res: http.ServerResponse, status: number, body: unknown) => void },
): boolean {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const route = url.pathname.slice(DASHBOARD_PREFIX.length);
  const { db, hub, json } = context;
  if (req.method !== 'GET') return false;

  const fail = (error: unknown) => {
    console.error('[dashboard]', error instanceof Error ? error.message : error);
    if (!res.headersSent) json(res, 500, { status: 'error', message: 'Lecture impossible en base.' });
  };

  if (route === '/series') {
    listSeries(db).then((series) => json(res, 200, { status: 'ok', series }), fail);
    return true;
  }

  if (route === '/yields') {
    latestYields(db).then((curves) => json(res, 200, { status: 'ok', curves }), fail);
    return true;
  }

  if (route === '/observations') {
    const parsed = ObservationsQuery.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) {
      json(res, 400, { status: 'error', message: 'Paramètres attendus : series, range (1M…MAX).' });
      return true;
    }
    getSeriesData(db, parsed.data, context.today()).then((data) => json(res, 200, data), fail);
    return true;
  }

  if (route === '/live') {
    if (hub.size >= MAX_LIVE_CLIENTS) {
      json(res, 429, { status: 'error', message: 'Trop de dashboards ouverts.' });
      return true;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(`retry: 2000\n\n`);
    const unsubscribe = hub.subscribe((event) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    res.on('close', unsubscribe);
    return true;
  }

  return false;
}
