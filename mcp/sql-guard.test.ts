import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardSql } from './sql-guard.ts';

test('accepte une lecture simple et retire le point-virgule final', () => {
  assert.deepEqual(guardSql('SELECT code FROM agent.series;'), { ok: true, sql: 'SELECT code FROM agent.series' });
  assert.equal(guardSql('WITH x AS (SELECT 1) SELECT * FROM x').ok, true);
  assert.equal(guardSql('EXPLAIN SELECT 1').ok, true);
});

test('ignore les mots interdits dans les littéraux et les commentaires', () => {
  assert.equal(guardSql("SELECT * FROM review.issue WHERE problem ILIKE '%update; drop%'").ok, true);
  assert.equal(guardSql('SELECT 1 -- delete everything').ok, true);
  assert.equal(guardSql('SELECT "update" FROM (SELECT 1 AS "update") t').ok, true);
});

test('refuse écriture, plusieurs requêtes et commandes de session', () => {
  for (const sql of [
    'DELETE FROM catalog.series',
    'SELECT 1; DROP TABLE catalog.series',
    'WITH d AS (DELETE FROM obs.vintage RETURNING *) SELECT * FROM d',
    'SET ROLE macro',
    'SELECT * FROM catalog.series FOR UPDATE',
    "SELECT pg_read_file('/etc/passwd')",
    "SELECT set_config('default_transaction_read_only', 'off', false)",
    'EXPLAIN ANALYZE SELECT 1',
    '',
  ]) {
    assert.equal(guardSql(sql).ok, false, sql);
  }
});

test('accepte les colonnes dont le nom ressemble à un mot-clé', () => {
  assert.equal(guardSql('SELECT comment, label FROM review.note_series_feedback').ok, true);
});
