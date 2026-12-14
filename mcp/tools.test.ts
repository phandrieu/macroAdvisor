// Tests des outils partagés (sans base) : sérialisation bornée et validation des arguments.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitPayload, runTool, summarizeRegime, TOOLS, type Db } from './tools.ts';

const neverCalled = {} as Db;

test('une réponse trop longue reste du JSON valide et dit ce qui a été coupé', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => ({ period_start: `2020-01-${i}`, value: '4.1234', vintage_id: i }));
  const text = fitPayload({ status: 'ok', warnings: ['substitut'], rows }, 20_000);
  assert.ok(text.length <= 20_000);
  const parsed = JSON.parse(text);
  assert.equal(parsed.status, 'ok');
  assert.deepEqual(parsed.warnings, ['substitut']);
  assert.equal(parsed.truncated.rows.total, 2000);
  assert.equal(parsed.rows.length, parsed.truncated.rows.kept);
  assert.ok(parsed.rows.length < 2000);
});

test('une réponse courte est inchangée', () => {
  assert.deepEqual(JSON.parse(fitPayload({ status: 'ok', rows: [1, 2] })), { status: 'ok', rows: [1, 2] });
});

test('sans tableau à couper, la réponse signale too_large au lieu de couper le JSON', () => {
  const parsed = JSON.parse(fitPayload({ status: 'ok', text: 'x'.repeat(1000) }, 100));
  assert.equal(parsed.status, 'too_large');
});

test('arguments invalides et outil inconnu renvoient une erreur JSON sans toucher la base', async () => {
  const bad = await runTool(neverCalled, 'get_revisions', { series: 'D-0154', period: 'novembre' });
  assert.equal(bad.isError, true);
  assert.equal(JSON.parse(bad.text).message, 'Arguments invalides');
  const unknown = await runTool(neverCalled, 'drop_table', {});
  assert.equal(unknown.isError, true);
});

test('get_regime lit agent.get_regime et résume sans perdre scores, abstentions ni avertissements', async () => {
  const stored = {
    status: 'ok', as_of: '2026-06-17T23:59:59+00:00', warnings: ['Substitut, pas la série du catalogue : D-0093'],
    zones: { US: { label: 'Stagflation', quadrant: 'Stagflation', tags: [], abstained: ['risk_on_risk_off'], low_confidence: [],
      dimensions: { inflation: { state: 'inflationniste', trend: 'hausse', confidence: 'normal', reason: null, checks: [{ big: true }] } } } },
    segments: [{ segment: 'us_duration', score: -1, status: 'ok', applied: [{ rule: 'C5-correlation-us', score: -1 }] }],
    rules: [{ id: 'C5-correlation-us', chain: '§3.5', status: 'active', fired: true, conditions: [{ big: true }] }],
    signals: { us_cpi_yoy: { value: 3.4, unit: '%', status: 'ok', last_period: '2026-05-01', sources: ['D-0002'] } },
  };
  const calls: unknown[][] = [];
  const db = { callJson: async (sql: string, params: unknown[]) => { calls.push([sql, params]); return stored; } } as unknown as Db;
  const short = JSON.parse((await runTool(db, 'get_regime', { as_of: '2026-06-17T23:59:59Z' })).text);
  assert.match(String(calls[0][0]), /agent\.get_regime/);
  assert.deepEqual(calls[0][1], ['2026-06-17T23:59:59Z']);
  assert.equal(short.segments[0].score, -1);
  assert.deepEqual(short.warnings, stored.warnings);
  assert.deepEqual(short.zones.US.abstained, ['risk_on_risk_off']);
  assert.equal(short.zones.US.dimensions.inflation.checks, undefined);
  assert.equal(short.rules[0].conditions, undefined);
  const full = JSON.parse((await runTool(db, 'get_regime', { detail: 'full' })).text);
  assert.deepEqual(full.rules[0].conditions, [{ big: true }]);
  assert.deepEqual(summarizeRegime({ status: 'no_data' }), { status: 'no_data' });
});

test('chaque outil a un nom unique et une description', () => {
  assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length);
  for (const t of TOOLS) assert.ok(t.description.length > 20, t.name);
});
