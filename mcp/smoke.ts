// Test de bout en bout du serveur MCP : lance `node mcp/server.ts` comme le ferait un client,
// liste les outils et appelle chacun d'eux. Nécessite la base démarrée et chargée.
//   npm run mcp:smoke

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('./server.ts', import.meta.url))],
  env: { ...process.env } as Record<string, string>,
});
const client = new Client({ name: 'macroadvisor-smoke', version: '1.0.0' });
await client.connect(transport);

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text: string }[];
  const payload = JSON.parse(content[0].text);
  console.log(`✓ ${name}(${JSON.stringify(args)}) → status=${payload.status}`);
  return { payload, isError: Boolean(result.isError) };
}

const { tools } = await client.listTools();
console.log(`outils : ${tools.map((t) => t.name).join(', ')}`);
assert.equal(tools.length, 13);

assert.equal((await call('overview')).payload.series_count, 22);
assert.equal((await call('search', { query: 'settlement exécutable' })).payload.status, 'ok');
assert.equal((await call('list_series', { regime: 'inflation' })).payload.count > 0, true);
assert.equal((await call('describe_series', { series: 'PAYEMS' })).payload.series.code, 'D-1007');
assert.equal((await call('describe_series', { series: 'XYZ' })).payload.status, 'not_found');
assert.ok(['ok', 'no_data'].includes((await call('get_observations', { series: 'D-1001', as_of: '2026-11-07T00:00:00Z' })).payload.status));
assert.ok(['ok', 'no_data'].includes((await call('get_revisions', { series: 'D-1007', period: '2026-10-01' })).payload.status));
assert.ok(['ok', 'no_result'].includes((await call('get_change', { series: 'D-1007', lag: 1 })).payload.status));
assert.equal((await call('run_sql', { sql: 'SELECT count(*) FROM obs.observation' })).payload.status, 'error');
assert.ok(['ok', 'no_data'].includes((await call('get_surprises', { series: 'D-1001' })).payload.status));
assert.equal((await call('get_review_item', { id: 'F001' })).payload.status, 'ok');
assert.equal((await call('describe_schema', { schema: 'obs', table: 'consensus' })).payload.status, 'ok');
assert.equal((await call('describe_schema', { schema: 'obs', table: 'vintage' })).payload.status, 'not_found');
assert.equal((await call('describe_schema', { schema: 'engine', table: 'regime_run' })).payload.status, 'ok');
assert.ok(['ok', 'no_data'].includes((await call('get_regime', { as_of: '2026-06-17T23:59:59Z' })).payload.status));
assert.ok(['ok', 'no_data'].includes((await call('get_backtest', { zone: 'US', from: '2020-01-01', to: '2022-12-31' })).payload.status));
assert.ok(['ok', 'no_data'].includes((await call('get_backtest', { month: '2022-06-30' })).payload.status));
assert.equal((await call('run_sql', { sql: 'SELECT code, unit_code FROM agent.series ORDER BY code LIMIT 3' })).payload.row_count, 3);
assert.equal((await call('run_sql', { sql: 'DELETE FROM catalog.series' })).payload.status, 'rejected');
const write = await call('run_sql', { sql: "SELECT * FROM (VALUES (1)) v WHERE pg_catalog.current_setting('transaction_read_only') = 'on'" });
assert.equal(write.payload.row_count, 1, 'la transaction doit être en lecture seule');

const resources = await client.listResources();
assert.equal(resources.resources.length, 22);
const prompt = await client.getPrompt({ name: 'analyse_point_in_time', arguments: { series: 'D-1001', as_of: '2026-11-07', question: 'Le momentum accélère-t-il ?' } });
assert.ok(prompt.messages.length === 1);
console.log(`✓ ressources : ${resources.resources.length}, prompt : analyse_point_in_time`);

await client.close();
console.log('Serveur MCP : OK');
