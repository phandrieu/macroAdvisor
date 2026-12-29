// Outils de lecture de la base, partagés par le serveur MCP (mcp/server.ts) et le chat (server/chat.ts).
//
// Chaque outil : un nom, une description pour le modèle, un schéma zod des arguments et un handler.
// Toutes les requêtes passent par readOnly() : transaction READ ONLY, rôle macro_agent_ro, 5 s au plus.

import pg from 'pg';
import { z } from 'zod';
import { guardSql } from './sql-guard.ts';

export const DEFAULT_URL = 'postgresql://macro:macro_dev@127.0.0.1:5433/macroadvisor';
export const MAX_ROWS = 500;
export const MAX_TEXT = 60_000;

// Les dates restent des chaînes ISO, les numeric gardent leur précision.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => value);
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

type Row = Record<string, unknown>;

export type Db = {
  pool: pg.Pool;
  readOnly: <T>(work: (client: pg.PoolClient) => Promise<T>) => Promise<T>;
  callJson: (sql: string, params: unknown[]) => Promise<unknown>;
};

export function createDb(applicationName: string, connectionString = process.env.AGENT_DATABASE_URL ?? process.env.DATABASE_URL ?? DEFAULT_URL): Db {
  const pool = new pg.Pool({ connectionString, max: 4, idleTimeoutMillis: 30_000, application_name: applicationName });

  async function readOnly<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query("SET LOCAL statement_timeout = '5s'");
      await client.query('SET LOCAL ROLE macro_agent_ro');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async function callJson(sql: string, params: unknown[]): Promise<unknown> {
    return readOnly(async (client) => (await client.query<{ result: unknown }>(sql, params)).rows[0]?.result);
  }

  return { pool, readOnly, callJson };
}

/**
 * Sérialise une réponse en JSON valide de MAX_TEXT caractères au plus.
 * Si c'est trop long, le plus grand tableau (rows, results…) est coupé de moitié jusqu'à ce que ça tienne,
 * et `truncated` dit ce qui a été retiré. Le JSON reste toujours lisible par le client.
 */
export function fitPayload(payload: unknown, maxText = MAX_TEXT): string {
  let text = JSON.stringify(payload, null, 1);
  if (text.length <= maxText) return text;
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return JSON.stringify({ status: 'too_large', message: `Réponse de ${text.length} caractères : affinez la requête.` });
  }
  const copy: Record<string, unknown> = structuredClone(payload as Record<string, unknown>);
  const totals: Record<string, number> = {};
  while (text.length > maxText) {
    const [field, list] = Object.entries(copy)
      .filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]) && entry[1].length > 1)
      .sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length)[0] ?? [];
    if (!field || !list) {
      return JSON.stringify({ status: 'too_large', message: `Réponse de ${text.length} caractères : affinez la requête.` });
    }
    totals[field] ??= list.length;
    copy[field] = list.slice(0, Math.ceil(list.length / 2));
    copy.truncated = Object.fromEntries(Object.entries(totals).map(([name, total]) => [
      name, { kept: (copy[name] as unknown[]).length, total, advice: 'Réponse coupée : réduisez la période ou le nombre de lignes.' },
    ]));
    text = JSON.stringify(copy, null, 1);
  }
  return text;
}

/**
 * Version courte du régime pour le modèle : sans les conditions détaillées de chaque état.
 * Les signaux gardent valeur, unité, statut, raison d'abstention, période, disponibilité et sources.
 */
export function summarizeRegime(result: unknown): unknown {
  if (!result || typeof result !== 'object' || (result as Row).status !== 'ok') return result;
  const r = result as Record<string, any>;
  const zones = Object.fromEntries(Object.entries(r.zones ?? {}).map(([zone, z]: [string, any]) => [zone, {
    label: z.label, quadrant: z.quadrant, tags: z.tags, abstained: z.abstained, low_confidence: z.low_confidence,
    dimensions: Object.fromEntries(Object.entries(z.dimensions ?? {}).map(([name, d]: [string, any]) => [name, {
      state: d.state, trend: d.trend, confidence: d.confidence, reason: d.reason,
    }])),
  }]));
  const signals = Object.fromEntries(Object.entries(r.signals ?? {}).map(([id, s]: [string, any]) => [id, {
    value: s.value, unit: s.unit, status: s.status, reason: s.reason ?? undefined, last_period: s.last_period,
    available_at: s.available_at, sources: s.sources, substitutes: s.substitutes, ref: s.ref,
  }]));
  const rules = (r.rules ?? []).map((rule: any) => ({
    id: rule.id, chain: rule.chain, status: rule.status, fired: rule.fired, unknown: rule.unknown, missing: rule.missing,
  }));
  return { ...r, zones, signals, rules };
}

/** Arguments du back-test : fenêtre (dates incluses), région, ou un mois en détail. */
export type BacktestArgs = { from?: string; to?: string; zone?: 'ALL' | 'US' | 'EZ'; month?: string };

/**
 * Lit le dernier back-test du moteur : agent.get_backtest (fenêtre, région) ou, avec `month`,
 * agent.get_backtest_point (régime complet de cette fin de mois et issue des vues). Résultat brut, non coupé :
 * l'onglet Back-test l'affiche en entier ; l'outil le résume pour le modèle (summarizeBacktest).
 */
export function queryBacktest(db: Db, a: BacktestArgs): Promise<unknown> {
  if (a.month) return db.callJson('SELECT agent.get_backtest_point($1::date) AS result', [a.month]);
  return db.callJson('SELECT agent.get_backtest($1::date, $2::date, $3) AS result', [a.from ?? null, a.to ?? null, a.zone ?? 'ALL']);
}

/**
 * Version du back-test pour le modèle.
 * - summary : sans le détail mois par mois (segments, quadrants, épisodes, règles actives, méthode, mises en garde) ;
 * - months  : ajoute une ligne compacte par mois (quadrants, vues, points de base captés, cumul) ;
 * - full    : tout, coupé par fitPayload si besoin.
 * Un mois en détail (month) est résumé comme un régime (summarizeRegime), avec l'issue de chaque vue.
 */
export function summarizeBacktest(result: unknown, detail: 'summary' | 'months' | 'full' = 'summary'): unknown {
  if (!result || typeof result !== 'object' || (result as Row).status !== 'ok' || detail === 'full') return result;
  const r = result as Record<string, any>;
  if (r.source === 'backtest') return summarizeRegime(result);
  const points: any[] = r.points ?? [];
  const rules = (r.rules ?? []).filter((rule: any) => rule.months_fired > 0 || rule.months_applied > 0);
  const out: Record<string, unknown> = { ...r, rules, rules_never_fired: (r.rules ?? []).filter((rule: any) => !(rule.months_fired > 0)).map((rule: any) => rule.rule) };
  delete out.points;
  if (detail === 'months') {
    out.months = points.map((p) => ({
      as_of: p.as_of,
      quadrants: Object.fromEntries(Object.entries(p.zones ?? {}).map(([zone, z]: [string, any]) => [zone, z.quadrant ?? 'Indéterminé'])),
      views: Object.fromEntries((p.segments ?? []).map((s: any) => [s.segment, s.score])),
      pnl_bp: p.pnl_bp, cum_pnl_bp: p.cum_pnl_bp,
    }));
  } else {
    out.months_omitted = points.length;
    out.advice = 'detail = "months" pour une ligne par mois ; month = AAAA-MM-JJ pour le régime complet d’une fin de mois.';
  }
  return out;
}

const seriesRef = z.string().min(1).describe('Code court (D-1001), identifiant (US-BLS-CPI-HEA-SA) ou code officiel (CPIAUCSL, PAYEMS, DGS10…).');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date au format AAAA-MM-JJ');

export type ToolDef = {
  name: string;
  title: string;
  description: string;
  input: z.ZodRawShape;
  run: (db: Db, args: any) => Promise<unknown>;
};

export const INSTRUCTIONS = [
  'Base PostgreSQL du Rate Strategist : catalogue de 22 séries macro et de taux, revue quantitative, valeurs point-in-time récupérées des API publiques.',
  'Commencez par `overview`, puis `search` ou `list_series`, puis `describe_series`.',
  'Les valeurs se lisent avec `get_observations` à une date `as_of` : seule l’information disponible à cette date est renvoyée.',
  'Chaque réponse porte `status` et `warnings`. Si status ≠ ok ou si une donnée manque, dites-le et abstenez-vous plutôt que d’estimer.',
  'Certaines séries sont alimentées par un substitut (warnings, describe_series.source) : ne le présentez jamais comme la série du catalogue.',
  'Une variation se lit avec `get_change` : les deux niveaux viennent de la même publication. Ne soustrayez pas vous-même deux niveaux.',
  'Rappelez l’unité, le type de valeur (quote_type), la date de disponibilité et la source de chaque chiffre cité.',
  'Nommez toujours une série par son code et son identifiant (D-1015 US-UST-PAR10Y), jamais par le code seul ; `list_series` donne l’identifiant.',
  'Les régimes et réactions de marché sont des hypothèses rapportées, pas des relations causales validées.',
  'Pour le régime macro (US, zone euro) et les vues par segment obligataire, appelez `get_regime` : le calcul est déterministe (engine/rules.toml). Expliquez-le à partir des règles appliquées et des signaux, avec leurs dates ; ne modifiez aucun score, ne comblez aucune abstention, et donnez aussi les arguments contraires.',
  'Pour juger la stratégie du moteur sur le passé, appelez `get_backtest` (fenêtre, région) : régime recalculé point-in-time à chaque fin de mois et points de base captés par ses vues le mois suivant. Rappelez la méthode et les mises en garde (ni portage ni coûts, proxys de marché, règles écrites après la période) ; ce n’est ni une performance d’investissement ni un conseil.',
].join('\n');

export const TOOLS: ToolDef[] = [
  {
    name: 'overview',
    title: 'Vue d’ensemble',
    description: 'Contenu de la base, mode d’emploi, volumes, erreurs certaines de la revue, questions ouvertes, résultats envisagés. À appeler en premier.',
    input: {},
    run: (db) => db.callJson('SELECT agent.overview() AS result', []),
  },
  {
    name: 'search',
    title: 'Recherche plein texte',
    description: 'Cherche dans les séries, constats (F…), anciennes critiques (Q…), recommandations (RR…), données supplémentaires (AD…), revue par série, réactions de marché citées et note de revue. Français, accents ignorés, syntaxe web ("expression exacte", OR, -exclu).',
    input: { query: z.string().min(2), limit: z.number().int().min(1).max(100).default(20) },
    run: (db, { query, limit }: { query: string; limit: number }) => db.readOnly(async (client) => {
      const { rows } = await client.query('SELECT * FROM agent.search($1, $2)', [query, limit ?? 20]);
      return { status: rows.length ? 'ok' : 'no_data', results: rows };
    }),
  },
  {
    name: 'list_series',
    title: 'Lister les séries',
    description: 'Liste filtrable des séries (une ligne par série) : unité, fréquence, révisions, droits d’usage, nombre de vintages stockés, avertissements.',
    input: {
      geo_zone: z.enum(['US', 'EZ', 'DE', 'IT', 'GLOBAL']).optional(),
      regime: z.enum(['inflation', 'croissance', 'credibilite_monetaire', 'credibilite_fiscale', 'liquidite_systeme', 'risk_on_risk_off', 'tous_benchmark']).optional(),
      priority: z.enum(['tres_eleve', 'eleve', 'moyen', 'a_scorer', 'non_score']).optional(),
      with_values_only: z.boolean().default(false).describe('Seulement les séries qui ont des valeurs stockées.'),
    },
    run: (db, a: { geo_zone?: string; regime?: string; priority?: string; with_values_only?: boolean }) => db.readOnly(async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT * FROM agent.series
         WHERE ($1::text IS NULL OR geo_zone = $1)
           AND ($2::text IS NULL OR $2 = ANY (regimes))
           AND ($3::text IS NULL OR priority::text = $3)
           AND (NOT $4 OR vintage_count > 0)
         ORDER BY code`,
        [a.geo_zone ?? null, a.regime ?? null, a.priority ?? null, a.with_values_only ?? false],
      );
      return { status: rows.length ? 'ok' : 'no_data', count: rows.length, series: rows };
    }),
  },
  {
    name: 'describe_series',
    title: 'Fiche série',
    description: 'Fiche complète : définition, unité, calendrier, politique de révision, fournisseur et droits, codes officiels, liens, séries liées, cellules à vérifier, constats de revue, résultats envisagés, route d’ingestion (direct ou substitut) et valeurs stockées.',
    input: { series: seriesRef },
    run: (db, { series }: { series: string }) => db.callJson('SELECT agent.describe_series($1) AS result', [series]),
  },
  {
    name: 'get_observations',
    title: 'Valeurs point-in-time',
    description: 'Valeurs d’une série telles qu’elles étaient connues à `as_of` (dernier vintage publié avant ou à cette date), les plus récentes d’abord. Sans `as_of`, renvoie l’état actuel. status = no_data si rien n’était connu. Pour une série quotidienne, préciser start/end ou un petit limit.',
    input: {
      series: seriesRef,
      as_of: z.string().datetime({ offset: true }).optional().describe('Instant de décision, ISO 8601 avec fuseau (2026-11-07T00:00:00Z).'),
      start: isoDate.optional().describe('Première période de référence.'),
      end: isoDate.optional().describe('Dernière période de référence.'),
      limit: z.number().int().min(1).max(5000).default(100),
    },
    run: (db, a: { series: string; as_of?: string; start?: string; end?: string; limit?: number }) =>
      db.callJson('SELECT agent.get_observations($1, coalesce($2::timestamptz, now()), $3::date, $4::date, $5) AS result',
        [a.series, a.as_of ?? null, a.start ?? null, a.end ?? null, a.limit ?? 100]),
  },
  {
    name: 'get_change',
    title: 'Variation à publication commune',
    description: 'Variation d’un mois par rapport à lag mois avant (1 = mensuelle, 3 = trois mois, 12 = un an), en niveau et en %, les deux niveaux venant de la même publication. À utiliser pour toute variation d’une série mensuelle, plutôt que de soustraire deux niveaux. same_release = false : la source ne garde pas les versions, le dire. percent est nul pour un taux ou un solde. estimate = 1 : variation telle qu’annoncée la première fois (month obligatoire). status = no_result ou refused : donner reason, sans chiffre.',
    input: {
      series: seriesRef,
      month: isoDate.optional().describe('Premier jour du mois visé. Défaut : le plus récent connu.'),
      lag: z.number().int().min(1).max(120).default(1),
      as_of: z.string().datetime({ offset: true }).optional().describe('Instant de décision, ISO 8601 avec fuseau. Défaut : maintenant.'),
      estimate: z.number().int().min(1).max(3).optional().describe('1re, 2e ou 3e estimation : séries stockées par publications complètes seulement.'),
    },
    run: (db, a: { series: string; month?: string; lag?: number; as_of?: string; estimate?: number }) =>
      db.callJson('SELECT agent.get_change($1, $2, $3::date, coalesce($4::timestamptz, now()), $5) AS result',
        [a.series, a.lag ?? 1, a.month ?? null, a.as_of ?? null, a.estimate ?? null]),
  },
  {
    name: 'get_revisions',
    title: 'Historique des révisions',
    description: 'Toutes les publications successives d’une même période de référence (première estimation, révisions, republications), avec leur date de disponibilité.',
    input: { series: seriesRef, period: isoDate.describe('Début de la période (premier jour du mois pour une série mensuelle).') },
    run: (db, { series, period }: { series: string; period: string }) =>
      db.callJson('SELECT agent.get_revisions($1, $2::date) AS result', [series, period]),
  },
  {
    name: 'get_surprises',
    title: 'Surprises vs consensus',
    description: 'Surprise S = A − C⁻ : première publication moins dernier consensus relevé avant la publication.',
    input: { series: seriesRef, start: isoDate.optional(), end: isoDate.optional() },
    run: (db, a: { series: string; start?: string; end?: string }) =>
      db.callJson('SELECT agent.get_surprises($1, $2::date, $3::date) AS result', [a.series, a.start ?? null, a.end ?? null]),
  },
  {
    name: 'get_review_item',
    title: 'Élément de revue',
    description: 'Ouvre un élément de la revue quantitative par identifiant : constat F001…F032, ancienne critique Q001…Q050, recommandation RR001…RR144, donnée supplémentaire AD01…AD30, preuve SYST-…, protocole V01…, document SRC01….',
    input: { id: z.string().min(2).max(40) },
    run: (db, { id }: { id: string }) => db.callJson('SELECT agent.review_item($1) AS result', [id]),
  },
  {
    name: 'get_regime',
    title: 'Régime macro et vues par segment',
    description: 'Dernier régime calculé par le moteur déterministe à `as_of` ou avant : étiquette par zone (US, EZ : quadrant croissance × inflation, tags, dimensions abstenues), état et momentum de chaque dimension, signaux avec valeur, unité, source et date de disponibilité, règles appliquées ou indéterminées, vue de −4 à +4 par segment obligataire, avertissements, et comparaison avec les vues de référence du même jour. status = no_data si aucun calcul n’existe.',
    input: {
      as_of: z.string().datetime({ offset: true }).optional().describe('Instant de décision, ISO 8601 avec fuseau. Défaut : maintenant.'),
      detail: z.enum(['summary', 'full']).default('summary').describe('summary : sans le détail des conditions ni la liste complète des signaux.'),
    },
    run: async (db, a: { as_of?: string; detail?: 'summary' | 'full' }) => {
      const result = await db.callJson('SELECT agent.get_regime(coalesce($1::timestamptz, now())) AS result', [a.as_of ?? null]);
      return (a.detail ?? 'summary') === 'full' ? result : summarizeRegime(result);
    },
  },
  {
    name: 'get_backtest',
    title: 'Back-test du moteur de régime',
    description: 'Dernier back-test du moteur : régime recalculé point-in-time à chaque fin de mois depuis 2016, vue de −4 à +4 par segment (duration, courbe, périphériques) et points de base captés le mois suivant (score / 4 × sens × variation du proxy, sans portage ni coûts). Par segment : mois actifs, taux de réussite, pb captés, pire repli, corrélation vue/variation, comparaison avec une vue +4 constante. Aussi : pb captés par quadrant, épisodes de régime, activité et contribution des règles, méthode et mises en garde. `month` ouvre une fin de mois en détail (signaux, règles, segments, issue). status = no_data si aucun back-test n’existe.',
    input: {
      from: isoDate.optional().describe('Début de la fenêtre (AAAA-MM-JJ, inclus). Défaut : début du back-test.'),
      to: isoDate.optional().describe('Fin de la fenêtre (AAAA-MM-JJ, incluse). Défaut : dernière fin de mois calculée.'),
      zone: z.enum(['ALL', 'US', 'EZ']).default('ALL').describe('Région : ALL, US ou EZ (zone euro).'),
      month: isoDate.optional().describe('Une fin de mois à ouvrir en détail (ou la précédente). Ignore from, to et zone.'),
      detail: z.enum(['summary', 'months', 'full']).default('summary').describe('summary : sans le détail mensuel ; months : une ligne par mois ; full : tout.'),
    },
    run: async (db, a: BacktestArgs & { detail?: 'summary' | 'months' | 'full' }) => summarizeBacktest(await queryBacktest(db, a), a.detail ?? 'summary'),
  },
  {
    name: 'describe_schema',
    title: 'Structure de la base',
    description: 'Tables, colonnes, types et commentaires. Filtrer par schéma (ref, catalog, obs, quant, review, agent, engine) et/ou table. À utiliser avant `run_sql`.',
    input: {
      schema: z.enum(['ref', 'catalog', 'obs', 'quant', 'review', 'agent', 'engine']).optional(),
      table: z.string().max(63).optional(),
    },
    run: (db, { schema, table }: { schema?: string; table?: string }) => db.readOnly(async (client) => {
      const { rows } = await client.query<Row>(
        `SELECT schema_name, table_name, table_comment,
                json_agg(json_build_object('column', column_name, 'type', udt_name, 'comment', column_comment)) AS columns
         FROM agent.schema_guide
         WHERE ($1::text IS NULL OR schema_name = $1) AND ($2::text IS NULL OR table_name = $2)
         GROUP BY schema_name, table_name, table_comment
         ORDER BY schema_name, table_name`,
        [schema ?? null, table ?? null],
      );
      if (!schema && !table) {
        return { status: 'ok', tables: rows.map(({ schema_name, table_name, table_comment }) => ({ schema_name, table_name, table_comment })) };
      }
      return { status: rows.length ? 'ok' : 'not_found', tables: rows };
    }),
  },
  {
    name: 'run_sql',
    title: 'Requête SQL en lecture',
    description: `Exécute une requête de lecture (SELECT/WITH) sous le rôle lecture seule, 5 s au plus, ${MAX_ROWS} lignes au plus. Préférer les outils dédiés ; pour les valeurs, utiliser obs.observations_as_of(series_id, as_of) afin de rester point-in-time : les tables brutes obs.observation et obs.vintage ne sont pas lisibles.`,
    input: { sql: z.string().min(1) },
    run: async (db, { sql }: { sql: string }) => {
      const guard = guardSql(sql);
      if (!guard.ok) return { status: 'rejected', reason: guard.reason };
      return db.readOnly(async (client) => {
        const result = await client.query<Row>(`SELECT * FROM (${guard.sql}) AS q LIMIT ${MAX_ROWS + 1}`);
        return {
          status: result.rows.length ? 'ok' : 'no_data',
          columns: result.fields.map((f) => f.name),
          row_count: Math.min(result.rows.length, MAX_ROWS),
          truncated: result.rows.length > MAX_ROWS,
          rows: result.rows.slice(0, MAX_ROWS),
        };
      });
    },
  },
];

/** Exécute un outil et renvoie toujours du JSON valide (réponse, ou erreur sans valeur inventée). */
export async function runTool(db: Db, name: string, args: unknown): Promise<{ text: string; isError: boolean }> {
  const def = TOOLS.find((t) => t.name === name);
  if (!def) return { text: JSON.stringify({ status: 'error', message: `Outil inconnu : ${name}` }), isError: true };
  const parsed = z.object(def.input).safeParse(args ?? {});
  if (!parsed.success) {
    return { text: JSON.stringify({ status: 'error', message: 'Arguments invalides', issues: parsed.error.issues }), isError: true };
  }
  try {
    return { text: fitPayload(await def.run(db, parsed.data)), isError: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { text: JSON.stringify({ status: 'error', message, advice: "Ne pas inventer de valeur : signaler l'erreur ou reformuler." }), isError: true };
  }
}
