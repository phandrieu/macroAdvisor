// Serveur MCP de la base du Rate Strategist.
//
// Expose aux agents (Claude Code, Claude Desktop, tout client MCP) les fonctions du schéma
// `agent` de PostgreSQL, plus une requête SQL de lecture encadrée.
// Transport stdio : le client lance `node mcp/server.ts`.
//
// Connexion : AGENT_DATABASE_URL (login lecture seule créé par `python3 -m db agent-user`),
// sinon DATABASE_URL. Dans les deux cas, chaque requête s'exécute dans une transaction
// READ ONLY, sous le rôle macro_agent_ro, avec un délai maximal de 5 secondes.

import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import pg from 'pg';
import { z } from 'zod';
import { guardSql } from './sql-guard.ts';

try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {
  // Pas de .env : on garde l'environnement tel quel.
}

const DEFAULT_URL = 'postgresql://macro:macro_dev@127.0.0.1:5433/macroadvisor';
const MAX_ROWS = 500;
const MAX_TEXT = 60_000;

const pool = new pg.Pool({
  connectionString: process.env.AGENT_DATABASE_URL ?? process.env.DATABASE_URL ?? DEFAULT_URL,
  max: 4,
  idleTimeoutMillis: 30_000,
  application_name: 'macroadvisor-mcp',
});

// Les dates restent des chaînes ISO, les numeric gardent leur précision.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => value);
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

type Row = Record<string, unknown>;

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
  return readOnly(async (client) => {
    const { rows } = await client.query<{ result: unknown }>(sql, params);
    return rows[0]?.result;
  });
}

function reply(payload: unknown) {
  let text = JSON.stringify(payload, null, 1);
  if (text.length > MAX_TEXT) {
    text = `${text.slice(0, MAX_TEXT)}\n… [réponse tronquée à ${MAX_TEXT} caractères : affinez la requête]`;
  }
  return { content: [{ type: 'text' as const, text }] };
}

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ status: 'error', message, advice: "Ne pas inventer de valeur : signaler l'erreur ou reformuler." }) }],
  };
}

function tool<T>(handler: (args: T) => Promise<unknown>) {
  return async (args: T) => {
    try {
      return reply(await handler(args));
    } catch (error) {
      return failure(error);
    }
  };
}

const seriesRef = z.string().min(1).describe("Code court (D-0001), identifiant (US-BLS-CPI-HEA-SA) ou code officiel (CPIAUCSL, PAYEMS, DGS10…).");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date au format AAAA-MM-JJ');
const readOnlyHint = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const server = new McpServer(
  { name: 'macroadvisor-db', version: '1.0.0' },
  {
    instructions: [
      'Base PostgreSQL du Rate Strategist : catalogue de 22 séries macro et de taux, revue quantitative, valeurs point-in-time.',
      'Commencez par `overview`, puis `search` ou `list_series`, puis `describe_series`.',
      'Les valeurs se lisent avec `get_observations` à une date `as_of` : seule l’information disponible à cette date est renvoyée.',
      'Chaque réponse porte `status` et `warnings`. Si status ≠ ok ou si une donnée manque, dites-le et abstenez-vous plutôt que d’estimer.',
      'Rappelez l’unité, le type de valeur (quote_type), la date de disponibilité et la source de chaque chiffre cité.',
      'Les régimes et réactions de marché sont des hypothèses rapportées, pas des relations causales validées.',
    ].join('\n'),
  },
);

server.registerTool('overview', {
  title: 'Vue d’ensemble',
  description: 'Contenu de la base, mode d’emploi, volumes, erreurs certaines de la revue, questions ouvertes, résultats envisagés. À appeler en premier.',
  annotations: readOnlyHint,
}, tool(async () => callJson('SELECT agent.overview() AS result', [])));

server.registerTool('search', {
  title: 'Recherche plein texte',
  description: 'Cherche dans les séries, constats (F…), anciennes critiques (Q…), recommandations (RR…), données supplémentaires (AD…), revue par série, réactions de marché citées et note de revue. Français, accents ignorés, syntaxe web ("expression exacte", OR, -exclu).',
  inputSchema: { query: z.string().min(2), limit: z.number().int().min(1).max(100).default(20) },
  annotations: readOnlyHint,
}, tool(async ({ query, limit }: { query: string; limit: number }) =>
  readOnly(async (client) => {
    const { rows } = await client.query('SELECT * FROM agent.search($1, $2)', [query, limit]);
    return { status: rows.length ? 'ok' : 'no_data', results: rows };
  })));

server.registerTool('list_series', {
  title: 'Lister les séries',
  description: 'Liste filtrable des séries (une ligne par série) : unité, fréquence, révisions, droits d’usage, nombre de vintages stockés, avertissements.',
  inputSchema: {
    geo_zone: z.enum(['US', 'EZ', 'DE', 'IT', 'GLOBAL']).optional(),
    regime: z.enum(['inflation', 'croissance', 'credibilite_monetaire', 'credibilite_fiscale', 'liquidite_systeme', 'risk_on_risk_off', 'tous_benchmark']).optional(),
    priority: z.enum(['tres_eleve', 'eleve', 'moyen', 'a_scorer', 'non_score']).optional(),
    with_values_only: z.boolean().default(false).describe('Seulement les séries qui ont des valeurs stockées.'),
  },
  annotations: readOnlyHint,
}, tool(async (args: { geo_zone?: string; regime?: string; priority?: string; with_values_only: boolean }) =>
  readOnly(async (client) => {
    const { rows } = await client.query<Row>(
      `SELECT * FROM agent.series
       WHERE ($1::text IS NULL OR geo_zone = $1)
         AND ($2::text IS NULL OR $2 = ANY (regimes))
         AND ($3::text IS NULL OR priority::text = $3)
         AND (NOT $4 OR vintage_count > 0)
       ORDER BY code`,
      [args.geo_zone ?? null, args.regime ?? null, args.priority ?? null, args.with_values_only],
    );
    return { status: rows.length ? 'ok' : 'no_data', count: rows.length, series: rows };
  })));

server.registerTool('describe_series', {
  title: 'Fiche série',
  description: 'Fiche complète : définition, unité, calendrier, politique de révision, fournisseur et droits, codes officiels, liens, séries liées, cellules à vérifier, constats de revue, résultats envisagés.',
  inputSchema: { series: seriesRef },
  annotations: readOnlyHint,
}, tool(async ({ series }: { series: string }) => callJson('SELECT agent.describe_series($1) AS result', [series])));

server.registerTool('get_observations', {
  title: 'Valeurs point-in-time',
  description: 'Valeurs d’une série telles qu’elles étaient connues à `as_of` (dernier vintage publié avant ou à cette date), les plus récentes d’abord. Sans `as_of`, renvoie l’état actuel. status = no_data si rien n’était connu.',
  inputSchema: {
    series: seriesRef,
    as_of: z.string().datetime({ offset: true }).optional().describe('Instant de décision, ISO 8601 avec fuseau (2026-11-07T00:00:00Z).'),
    start: isoDate.optional().describe('Première période de référence.'),
    end: isoDate.optional().describe('Dernière période de référence.'),
    limit: z.number().int().min(1).max(5000).default(500),
  },
  annotations: readOnlyHint,
}, tool(async (a: { series: string; as_of?: string; start?: string; end?: string; limit: number }) =>
  callJson('SELECT agent.get_observations($1, coalesce($2::timestamptz, now()), $3::date, $4::date, $5) AS result',
    [a.series, a.as_of ?? null, a.start ?? null, a.end ?? null, a.limit])));

server.registerTool('get_revisions', {
  title: 'Historique des révisions',
  description: 'Toutes les publications successives d’une même période de référence (première estimation, révisions, republications), avec leur date de disponibilité.',
  inputSchema: { series: seriesRef, period: isoDate.describe('Début de la période (premier jour du mois pour une série mensuelle).') },
  annotations: readOnlyHint,
}, tool(async ({ series, period }: { series: string; period: string }) =>
  callJson('SELECT agent.get_revisions($1, $2::date) AS result', [series, period])));

server.registerTool('get_surprises', {
  title: 'Surprises vs consensus',
  description: 'Surprise S = A − C⁻ : première publication moins dernier consensus relevé avant la publication.',
  inputSchema: { series: seriesRef, start: isoDate.optional(), end: isoDate.optional() },
  annotations: readOnlyHint,
}, tool(async (a: { series: string; start?: string; end?: string }) =>
  callJson('SELECT agent.get_surprises($1, $2::date, $3::date) AS result', [a.series, a.start ?? null, a.end ?? null])));

server.registerTool('get_review_item', {
  title: 'Élément de revue',
  description: 'Ouvre un élément de la revue quantitative par identifiant : constat F001…F032, ancienne critique Q001…Q050, recommandation RR001…RR144, donnée supplémentaire AD01…AD30, preuve SYST-…, protocole V01…, document SRC01….',
  inputSchema: { id: z.string().min(2).max(40) },
  annotations: readOnlyHint,
}, tool(async ({ id }: { id: string }) => callJson('SELECT agent.review_item($1) AS result', [id])));

server.registerTool('describe_schema', {
  title: 'Structure de la base',
  description: 'Tables, colonnes, types et commentaires. Filtrer par schéma (ref, catalog, obs, quant, review, agent) et/ou table. À utiliser avant `run_sql`.',
  inputSchema: {
    schema: z.enum(['ref', 'catalog', 'obs', 'quant', 'review', 'agent']).optional(),
    table: z.string().max(63).optional(),
  },
  annotations: readOnlyHint,
}, tool(async ({ schema, table }: { schema?: string; table?: string }) =>
  readOnly(async (client) => {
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
  })));

server.registerTool('run_sql', {
  title: 'Requête SQL en lecture',
  description: `Exécute une requête de lecture (SELECT/WITH) sous le rôle lecture seule, 5 s au plus, ${MAX_ROWS} lignes au plus. Préférer les outils dédiés ; pour les valeurs, utiliser obs.observations_as_of(series_id, as_of) afin de rester point-in-time.`,
  inputSchema: { sql: z.string().min(1) },
  annotations: readOnlyHint,
}, tool(async ({ sql }: { sql: string }) => {
  const guard = guardSql(sql);
  if (!guard.ok) return { status: 'rejected', reason: guard.reason };
  return readOnly(async (client) => {
    const result = await client.query<Row>(`SELECT * FROM (${guard.sql}) AS q LIMIT ${MAX_ROWS + 1}`);
    const truncated = result.rows.length > MAX_ROWS;
    return {
      status: result.rows.length ? 'ok' : 'no_data',
      columns: result.fields.map((f) => f.name),
      row_count: Math.min(result.rows.length, MAX_ROWS),
      truncated,
      rows: result.rows.slice(0, MAX_ROWS),
    };
  });
}));

server.registerResource(
  'series',
  new ResourceTemplate('macroadvisor://series/{code}', {
    list: async () => {
      const rows = await readOnly(async (client) => (await client.query<Row>('SELECT code, identifier, name FROM agent.series ORDER BY code')).rows);
      return {
        resources: rows.map((r) => ({
          uri: `macroadvisor://series/${r.code}`,
          name: `${r.code} ${r.identifier}`,
          description: String(r.name),
          mimeType: 'application/json',
        })),
      };
    },
  }),
  { title: 'Fiche série', description: 'Fiche JSON complète d’une série du catalogue.', mimeType: 'application/json' },
  async (uri, { code }) => ({
    contents: [{
      uri: uri.href,
      mimeType: 'application/json',
      text: JSON.stringify(await callJson('SELECT agent.describe_series($1) AS result', [String(code)]), null, 1),
    }],
  }),
);

server.registerPrompt('analyse_point_in_time', {
  title: 'Analyse point-in-time',
  description: 'Cadre une question sur une série en respectant la disponibilité de l’information.',
  argsSchema: { series: z.string(), as_of: z.string(), question: z.string() },
}, ({ series, as_of, question }) => ({
  messages: [{
    role: 'user',
    content: {
      type: 'text',
      text: [
        `Question : ${question}`,
        `Série : ${series}. Date de décision : ${as_of}.`,
        '1. Appelle describe_series et lis warnings, unité, quote_type et politique de révision.',
        '2. Appelle get_observations avec as_of. N’utilise aucune valeur publiée après cette date.',
        '3. Si une donnée manque ou si status ≠ ok, dis-le et abstiens-toi de chiffrer.',
        '4. Cite chaque chiffre avec son unité, sa période, sa date de disponibilité et son vintage.',
        '5. Sépare les constats, les hypothèses (régimes, réactions citées) et ce qui resterait à tester.',
      ].join('\n'),
    },
  }],
}));

const transport = new StdioServerTransport();
await server.connect(transport);

const shutdown = async () => {
  await server.close().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
