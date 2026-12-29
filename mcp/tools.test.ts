// Tests des outils partagés (sans base) : sérialisation bornée et validation des arguments.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitPayload, runTool, summarizeBacktest, summarizeRegime, TOOLS, type Db } from './tools.ts';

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
  const bad = await runTool(neverCalled, 'get_revisions', { series: 'D-1007', period: 'novembre' });
  assert.equal(bad.isError, true);
  assert.equal(JSON.parse(bad.text).message, 'Arguments invalides');
  const unknown = await runTool(neverCalled, 'drop_table', {});
  assert.equal(unknown.isError, true);
});

test('get_regime lit agent.get_regime et résume sans perdre scores, abstentions ni avertissements', async () => {
  const stored = {
    status: 'ok', as_of: '2026-06-17T23:59:59+00:00', warnings: ['Substitut, pas la série du catalogue : D-1008'],
    zones: { US: { label: 'Stagflation', quadrant: 'Stagflation', tags: [], abstained: ['risk_on_risk_off'], low_confidence: [],
      dimensions: { inflation: { state: 'inflationniste', trend: 'hausse', confidence: 'normal', reason: null, checks: [{ big: true }] } } } },
    segments: [{ segment: 'us_duration', score: -1, status: 'ok', applied: [{ rule: 'C5-correlation-us', score: -1 }] }],
    rules: [{ id: 'C5-correlation-us', chain: '§3.5', status: 'active', fired: true, conditions: [{ big: true }] }],
    signals: { us_cpi_yoy: { value: 3.4, unit: '%', status: 'ok', last_period: '2026-05-01', sources: ['D-1002'] } },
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

test('get_backtest lit agent.get_backtest (fenêtre, région) ou agent.get_backtest_point (un mois), et résume sans perdre les chiffres', async () => {
  const stored = {
    status: 'ok', window: { from: '2020-01-31', to: '2020-03-31', zone: 'US', months: 3 },
    totals: { pnl_bp: 12.5, hit_rate: 0.6 }, warnings: ['3 mois sur 3 utilisent des valeurs reconstituées après coup (pas captées en direct).'],
    segments: [{ segment: 'us_duration', pnl_bp: 12.5, hits: 2, active_months: 2 }],
    rules: [{ rule: 'C5-correlation-us', months_fired: 2, months_applied: 2, pnl_bp: 10 }, { rule: 'R-jamais', months_fired: 0, months_applied: 0, pnl_bp: null }],
    points: [
      { as_of: '2020-01-31', zones: { US: { quadrant: 'Goldilocks' } }, segments: [{ segment: 'us_duration', score: 2 }], pnl_bp: 5, cum_pnl_bp: 5 },
      { as_of: '2020-02-29', zones: { US: { quadrant: null } }, segments: [{ segment: 'us_duration', score: -1 }], pnl_bp: 7.5, cum_pnl_bp: 12.5 },
    ],
  };
  const calls: unknown[][] = [];
  const db = { callJson: async (sql: string, params: unknown[]) => { calls.push([sql, params]); return stored; } } as unknown as Db;
  const short = JSON.parse((await runTool(db, 'get_backtest', { from: '2020-01-01', to: '2020-03-31', zone: 'US' })).text);
  assert.match(String(calls[0][0]), /agent\.get_backtest\(/);
  assert.deepEqual(calls[0][1], ['2020-01-01', '2020-03-31', 'US']);
  assert.equal(short.totals.pnl_bp, 12.5);
  assert.deepEqual(short.warnings, stored.warnings);
  assert.equal(short.points, undefined);
  assert.equal(short.months_omitted, 2);
  assert.deepEqual(short.rules.map((r: { rule: string }) => r.rule), ['C5-correlation-us']);
  assert.deepEqual(short.rules_never_fired, ['R-jamais']);
  const months = JSON.parse((await runTool(db, 'get_backtest', { detail: 'months' })).text);
  assert.deepEqual(calls[1][1], [null, null, 'ALL']);
  assert.deepEqual(months.months[1], { as_of: '2020-02-29', quadrants: { US: 'Indéterminé' }, views: { us_duration: -1 }, pnl_bp: 7.5, cum_pnl_bp: 12.5 });
  await runTool(db, 'get_backtest', { month: '2022-06-30' });
  assert.match(String(calls[2][0]), /agent\.get_backtest_point/);
  assert.deepEqual(calls[2][1], ['2022-06-30']);
  assert.equal((await runTool(db, 'get_backtest', { zone: 'FR' })).isError, true);
  assert.deepEqual(summarizeBacktest({ status: 'no_data' }), { status: 'no_data' });
});

test('get_change passe la série, l’écart, le mois, la date et l’estimation à agent.get_change', async () => {
  const calls: unknown[][] = [];
  const db = { callJson: async (sql: string, params: unknown[]) => { calls.push([sql, params]); return { status: 'no_result', reason: 'test' }; } } as unknown as Db;
  const answer = JSON.parse((await runTool(db, 'get_change', { series: 'D-1007', month: '2021-01-01', lag: 3, estimate: 1 })).text);
  assert.equal(answer.reason, 'test');
  assert.match(String(calls[0][0]), /agent\.get_change\(/);
  assert.deepEqual(calls[0][1], ['D-1007', 3, '2021-01-01', null, 1]);
  assert.equal((await runTool(db, 'get_change', { series: 'D-1007', lag: 0 })).isError, true);
});

test('chaque outil a un nom unique et une description', () => {
  assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length);
  for (const t of TOOLS) assert.ok(t.description.length > 20, t.name);
});
