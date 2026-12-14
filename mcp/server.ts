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
import { z } from 'zod';
import { createDb, INSTRUCTIONS, runTool, TOOLS } from './tools.ts';

try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {
  // Pas de .env : on garde l'environnement tel quel.
}

type Row = Record<string, unknown>;

const db = createDb('macroadvisor-mcp');
const { pool, readOnly, callJson } = db;
const readOnlyHint = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const server = new McpServer({ name: 'macroadvisor-db', version: '1.1.0' }, { instructions: INSTRUCTIONS });

// Les outils sont définis une seule fois dans tools.ts, pour le serveur MCP et pour le chat.
for (const def of TOOLS) {
  server.registerTool(def.name, {
    title: def.title,
    description: def.description,
    inputSchema: def.input,
    annotations: readOnlyHint,
  }, async (args: unknown) => {
    const { text, isError } = await runTool(db, def.name, args);
    return { content: [{ type: 'text' as const, text }], ...(isError ? { isError: true } : {}) };
  });
}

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
