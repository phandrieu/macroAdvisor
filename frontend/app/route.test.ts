// Tests des routes : #assistant, #regime (avec ou sans date), #backtest (avec ou sans fenêtre), #portfolio (avec ou sans identifiant) et le Desk ; les anciennes adresses mènent au Desk.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashOf, routeOf } from './route.ts';

test('routeOf : #assistant, #regime avec ou sans date, #backtest avec ou sans fenêtre, sinon le Desk', () => {
  assert.equal(routeOf('#assistant'), 'assistant');
  assert.equal(routeOf('#regime'), 'regime');
  assert.equal(routeOf('#regime?as_of=2026-06-17'), 'regime');
  assert.equal(routeOf('#backtest'), 'backtest');
  assert.equal(routeOf('#backtest?from=2020-01-31&to=2022-12-31&zone=US'), 'backtest');
  assert.equal(routeOf('#portfolio'), 'portfolio');
  assert.equal(routeOf('#portfolio?id=0b1c2d3e-aaaa'), 'portfolio');
  for (const hash of ['', '#', '#dashboard', '#investment', '#research/AAPL', '#join/abc', '#regimes', '#backtests', '#portfolios']) assert.equal(routeOf(hash), 'desk');
});

test('hashOf : aller-retour avec routeOf', () => {
  for (const route of ['desk', 'assistant', 'regime', 'backtest', 'portfolio'] as const) assert.equal(routeOf(`#${hashOf(route)}`), route);
});
