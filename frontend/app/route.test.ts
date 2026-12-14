// Tests des routes : seules #assistant et le Desk existent ; les anciennes adresses mènent au Desk.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashOf, routeOf } from './route.ts';

test('routeOf : #assistant, sinon le Desk', () => {
  assert.equal(routeOf('#assistant'), 'assistant');
  for (const hash of ['', '#', '#dashboard', '#investment', '#research/AAPL', '#join/abc']) assert.equal(routeOf(hash), 'desk');
});

test('hashOf : aller-retour avec routeOf', () => {
  for (const route of ['desk', 'assistant'] as const) assert.equal(routeOf(`#${hashOf(route)}`), route);
});
