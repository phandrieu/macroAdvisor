// Tests des outils partagés (sans base) : sérialisation bornée et validation des arguments.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitPayload, runTool, TOOLS, type Db } from './tools.ts';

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

test('chaque outil a un nom unique et une description', () => {
  assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length);
  for (const t of TOOLS) assert.ok(t.description.length > 20, t.name);
});
