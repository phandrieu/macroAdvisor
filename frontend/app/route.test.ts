// Tests des routes : #assistant, #regime (avec ou sans date) et le Desk ; les anciennes adresses mènent au Desk.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashOf, routeOf } from './route.ts';

test('routeOf : #assistant, #regime avec ou sans date, sinon le Desk', () => {
  assert.equal(routeOf('#assistant'), 'assistant');
  assert.equal(routeOf('#regime'), 'regime');
  assert.equal(routeOf('#regime?as_of=2026-06-17'), 'regime');
  for (const hash of ['', '#', '#dashboard', '#investment', '#research/AAPL', '#join/abc', '#regimes']) assert.equal(routeOf(hash), 'desk');
});

test('hashOf : aller-retour avec routeOf', () => {
  for (const route of ['desk', 'assistant', 'regime'] as const) assert.equal(routeOf(`#${hashOf(route)}`), route);
});
