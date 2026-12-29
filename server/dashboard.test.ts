// Tests de l'API du dashboard, sans base réelle : la base est simulée, aucun appel à Claude.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import type { Db } from '../mcp/tools.ts';
import { createChatServer, type StreamTurn } from './chat.ts';
import { testAccounts } from './testing.ts';
import { changedCodes, compactObservations, createLiveHub, rangeStart, readVersions, BACKTEST_KEY, REGIME_KEY, type LiveEvent, type Versions } from './dashboard.ts';

const accounts = await testAccounts();
const auth = accounts.cookie;

test('rangeStart : plages comptées en mois depuis aujourd’hui', () => {
  assert.equal(rangeStart('1M', '2026-12-14'), '2026-11-14');
  assert.equal(rangeStart('1Y', '2026-12-14'), '2025-12-14');
  assert.equal(rangeStart('10Y', '2026-12-14'), '2016-12-14');
  assert.equal(rangeStart('MAX', '2026-12-14'), null);
});

test('compactObservations : points du plus ancien au plus récent, valeurs numériques, dernière valeur', () => {
  const data = compactObservations({
    status: 'ok',
    series: 'D-1017 IT-CALC-BTPBUND10Y',
    as_of: '2026-12-14T12:00:00Z',
    truncated: false,
    warnings: ['Valeur estimée'],
    rows: [
      { period_start: '2026-12-14', value: '102.3', unit_code: 'bp', available_at: '2026-12-14T11:15:09Z', vintage_id: 30047 },
      { period_start: '2026-12-10', value: 102, unit_code: 'bp', available_at: '2026-12-10T22:00:00Z', vintage_id: 30045 },
      { period_start: '2026-12-11', value: null, unit_code: 'bp', available_at: '2026-12-11T22:00:00Z', vintage_id: 30046 },
    ],
  });
  assert.deepEqual(data.points, [['2026-12-10', 102], ['2026-12-11', null], ['2026-12-14', 102.3]]);
  assert.deepEqual(data.last, { period: '2026-12-14', value: 102.3, available_at: '2026-12-14T11:15:09Z', vintage_id: 30047 });
  assert.equal(data.unit_code, 'bp');
  assert.deepEqual(data.warnings, ['Valeur estimée']);
});

test('compactObservations : réponse sans lignes, statut conservé et aucune valeur inventée', () => {
  const data = compactObservations({ status: 'no_data', series: 'D-1001', rows: [] });
  assert.equal(data.status, 'no_data');
  assert.deepEqual(data.points, []);
  assert.equal(data.last, null);
});

test('changedCodes : séries nouvelles, modifiées ou disparues', () => {
  assert.deepEqual(changedCodes({ a: '1:1', b: '2:2', c: '1:9' }, { a: '1:1', b: '3:5', d: '1:1' }), ['b', 'c', 'd']);
  assert.deepEqual(changedCodes({ a: '1:1' }, { a: '1:1' }), []);
});

test('createLiveHub : un seul relevé partagé, tick sans changement, versions quand une série change, arrêt sans client', async () => {
  let reads = 0;
  let state: Versions = { 'D-1001': '1:1' };
  const hub = createLiveHub(async () => {
    reads++;
    return { ...state };
  }, 20);
  const first: LiveEvent[] = [];
  const second: LiveEvent[] = [];
  const stopFirst = hub.subscribe((e) => first.push(e));
  const stopSecond = hub.subscribe((e) => second.push(e));
  await new Promise((r) => setTimeout(r, 50));
  state = { 'D-1001': '2:7' };
  await new Promise((r) => setTimeout(r, 50));
  stopFirst();
  stopSecond();
  const readsAtStop = reads;
  await new Promise((r) => setTimeout(r, 60));

  assert.equal(first[0].type, 'versions');
  assert.ok(first.some((e) => e.type === 'tick'), 'un tick prouve que le flux vit');
  const change = first.find((e) => e.type === 'versions' && e.changed.length);
  assert.ok(change && change.type === 'versions');
  assert.deepEqual(change.changed, ['D-1001']);
  assert.ok(second.some((e) => e.type === 'versions' && e.changed.includes('D-1001')), 'les deux clients reçoivent le changement');
  // Deux clients, mais un seul relevé par intervalle : environ 100 ms / 20 ms, pas le double.
  assert.ok(readsAtStop <= 8, `${readsAtStop} relevés pour deux clients`);
  assert.equal(reads, readsAtStop, 'plus aucun relevé sans client');
  assert.equal(hub.size, 0);
});

test('readVersions : versions du régime et du back-test quand le moteur les a stockés, rien sans moteur ou sans calcul', async () => {
  const dbWith = (engine: boolean, run: { n: string; last_run: string | null }, backtest: boolean | { n: string; last_run: string | null } = false) => ({
    readOnly: async (work: (client: unknown) => Promise<unknown>) => work({
      query: async (sql: string) => {
        if (sql.includes('FROM agent.series_version')) return { rows: [{ code: 'D-1001', n: '3', last_vintage: '42' }] };
        if (sql.includes("to_regclass('engine.regime_run')")) return { rows: [{ ready: engine }] };
        if (sql.includes("to_regclass('engine.backtest_run')")) return { rows: [{ ready: backtest !== false }] };
        if (sql.includes('FROM engine.regime_run')) return { rows: [run] };
        if (sql.includes('FROM engine.backtest_run') && typeof backtest === 'object') return { rows: [backtest] };
        throw new Error(`requête inattendue : ${sql}`);
      },
    }),
  }) as unknown as Db;
  assert.deepEqual(await readVersions(dbWith(true, { n: '2', last_run: '7' })), { 'D-1001': '3:42', [REGIME_KEY]: '2:7' });
  assert.deepEqual(await readVersions(dbWith(true, { n: '0', last_run: null })), { 'D-1001': '3:42' });
  assert.deepEqual(await readVersions(dbWith(false, { n: '2', last_run: '7' })), { 'D-1001': '3:42' });
  assert.deepEqual(await readVersions(dbWith(true, { n: '2', last_run: '7' }, { n: '1', last_run: '4' })), { 'D-1001': '3:42', [REGIME_KEY]: '2:7', [BACKTEST_KEY]: '1:4' });
  assert.deepEqual(await readVersions(dbWith(true, { n: '2', last_run: '7' }, { n: '0', last_run: null })), { 'D-1001': '3:42', [REGIME_KEY]: '2:7' });
  assert.deepEqual(changedCodes({ 'D-1001': '3:42', [REGIME_KEY]: '2:7' }, { 'D-1001': '3:42', [REGIME_KEY]: '3:8' }), [REGIME_KEY]);
});

test('createLiveHub : une panne de base devient un événement error, pas une exception', async () => {
  const hub = createLiveHub(async () => {
    throw new Error('connexion refusée');
  }, 20);
  const events: LiveEvent[] = [];
  const stop = hub.subscribe((e) => events.push(e));
  const originalError = console.error;
  console.error = () => undefined;
  await new Promise((r) => setTimeout(r, 30));
  console.error = originalError;
  stop();
  assert.ok(events.length > 0);
  assert.ok(events.every((e) => e.type === 'error'));
});

// ---------- Routes HTTP, base simulée ----------

let versions: Versions = { 'D-1017': '10:100' };
const queries: { sql: string; params: unknown[] }[] = [];

const fakeDb = {
  pool: {},
  readOnly: async (work: (client: unknown) => Promise<unknown>) => work({
    query: async (sql: string) => {
      if (sql.includes('agent.sovereign_yields')) {
        return { rows: [{ country: 'DE', day: '2026-12-11', received_at: new Date('2026-12-12T06:00:00Z'), points: [[2, 1.5], [10, 2.5]] }] };
      }
      if (sql.includes('FROM agent.series_version')) {
        return { rows: Object.entries(versions).map(([code, version]) => ({ code, n: version.split(':')[0], last_vintage: version.split(':')[1] })) };
      }
      if (sql.includes('FROM agent.series')) {
        return { rows: [{ code: 'D-1017', identifier: 'IT-CALC-BTPBUND10Y', name: 'Spread BTP-Bund 10 ans', geo_zone: 'IT', unit_code: 'bp', unit_label: 'Points de base', frequency: 'continu', quote_type: 'computed', regimes: ['risk_on_risk_off'], priority: 'non_score', vintage_count: 10, last_available_at: new Date('2026-12-14T11:15:09Z'), warnings: ['Valeurs stockées = substitut, pas la série du catalogue : test.'] }] };
      }
      if (sql.includes('to_regclass')) return { rows: [{ ready: false }] }; // base sans moteur de régime
      throw new Error(`requête inattendue : ${sql}`);
    },
  }),
  callJson: async (sql: string, params: unknown[]) => {
    queries.push({ sql, params });
    return { status: 'ok', series: 'D-1017 IT-CALC-BTPBUND10Y', rows: [{ period_start: '2026-12-14', value: '102.3', unit_code: 'bp', available_at: '2026-12-14T11:15:09Z', vintage_id: 30047 }], warnings: [] };
  },
} as unknown as Db;

const noClaude: StreamTurn = async () => {
  throw new Error('Claude ne doit pas être appelé');
};

let base = '';
const server = createChatServer({ streamTurn: noClaude, db: fakeDb, accounts: accounts.store, today: () => '2026-12-14', liveIntervalMs: 20 });
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

test('les routes du dashboard exigent une session', async () => {
  for (const path of ['series', 'observations?series=D-1017', 'yields', 'live']) {
    assert.equal((await fetch(`${base}/api/chat/dashboard/${path}`)).status, 401, path);
  }
});

test('series : catalogue avec indicateur de substitut', async () => {
  const res = await fetch(`${base}/api/chat/dashboard/series`, { headers: { cookie: auth } });
  assert.equal(res.status, 200);
  const body = (await res.json()) as any;
  assert.equal(body.series[0].code, 'D-1017');
  assert.equal(body.series[0].substitute, true);
  assert.equal(body.series[0].last_available_at, '2026-12-14T11:15:09.000Z');
});

test('yields : une courbe par pays, avec son jour et sa date de réception', async () => {
  const res = await fetch(`${base}/api/chat/dashboard/yields`, { headers: { cookie: auth } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok', curves: [{ country: 'DE', day: '2026-12-11', received_at: '2026-12-12T06:00:00.000Z', points: [[2, 1.5], [10, 2.5]] }] });
});

test('observations : plage traduite en date de début, réponse compacte', async () => {
  const res = await fetch(`${base}/api/chat/dashboard/observations?series=D-1017&range=3M`, { headers: { cookie: auth } });
  assert.equal(res.status, 200);
  const body = (await res.json()) as any;
  assert.deepEqual(body.points, [['2026-12-14', 102.3]]);
  assert.deepEqual(queries.at(-1)?.params, ['D-1017', '2026-09-14', 5000]);
  assert.match(queries.at(-1)?.sql ?? '', /agent\.get_observations/);
});

test('observations : paramètres invalides refusés sans requête', async () => {
  const before = queries.length;
  assert.equal((await fetch(`${base}/api/chat/dashboard/observations?range=3M`, { headers: { cookie: auth } })).status, 400);
  assert.equal((await fetch(`${base}/api/chat/dashboard/observations?series=D-1017&range=3W`, { headers: { cookie: auth } })).status, 400);
  assert.equal(queries.length, before);
});

test('route inconnue ou méthode non GET : 404', async () => {
  assert.equal((await fetch(`${base}/api/chat/dashboard/nope`, { headers: { cookie: auth } })).status, 404);
  assert.equal((await fetch(`${base}/api/chat/dashboard/series`, { method: 'POST', headers: { cookie: auth } })).status, 404);
});

test('live : flux SSE avec l’état initial puis la série qui change', async () => {
  const abort = new AbortController();
  const res = await fetch(`${base}/api/chat/dashboard/live`, { headers: { cookie: auth }, signal: abort.signal });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const events: LiveEvent[] = [];
  let buffer = '';
  setTimeout(() => {
    versions = { 'D-1017': '11:101' };
  }, 60);
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline && !events.some((e) => e.type === 'versions' && e.changed.includes('D-1017'))) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() ?? '';
    for (const chunk of chunks) if (chunk.startsWith('data: ')) events.push(JSON.parse(chunk.slice(6)));
  }
  abort.abort();
  assert.equal(events[0].type, 'versions');
  assert.deepEqual(events[0].type === 'versions' && events[0].versions, { 'D-1017': '10:100' });
  const change = events.find((e) => e.type === 'versions' && e.changed.length);
  assert.ok(change && change.type === 'versions');
  assert.deepEqual(change.versions, { 'D-1017': '11:101' });
});
