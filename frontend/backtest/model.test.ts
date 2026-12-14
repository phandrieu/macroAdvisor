// Tests du modèle de l'onglet Back-test (frontend/backtest/model.ts) : adresse, fenêtres, mise en forme, repli maximal.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activePreset, apiQuery, assessPrompt, backtestHash, formatBp, formatLevel, formatRate, indexOfMonth, maxDrawdown,
  monthEnd, monthLabel, monthPrompt, parseBacktestHash, presetWindow, quadrantKey, quadrantLabel, quadrantStyle, screenDetail,
} from './model.ts';

test('adresse : lecture tolérante et aller-retour', () => {
  assert.deepEqual(parseBacktestHash('#backtest'), { from: null, to: null, zone: 'ALL', month: null });
  assert.deepEqual(parseBacktestHash('#backtest?from=2020-01&to=2022-12&zone=us&month=2022-06-30'), { from: '2020-01', to: '2022-12', zone: 'US', month: '2022-06-30' });
  assert.deepEqual(parseBacktestHash('#backtest?from=2020-13&zone=FR&month=juin'), { from: null, to: null, zone: 'ALL', month: null });
  const query = { from: '2020-01', to: '2022-12', zone: 'EZ' as const, month: '2021-03-31' };
  assert.equal(backtestHash(query), 'backtest?from=2020-01&to=2022-12&zone=EZ&month=2021-03-31');
  assert.deepEqual(parseBacktestHash(`#${backtestHash(query)}`), query);
  assert.equal(backtestHash({ zone: 'ALL' }), 'backtest');
});

test('fenêtre envoyée à l’API : du premier jour du premier mois au dernier jour du dernier', () => {
  assert.deepEqual(apiQuery({ from: '2020-01', to: '2024-02', zone: 'US', month: null }), { from: '2020-01-01', to: '2024-02-29', zone: 'US' });
  assert.deepEqual(apiQuery({ from: null, to: null, zone: 'ALL', month: null }), { zone: 'ALL' });
  assert.equal(monthEnd('2023-02'), '2023-02-28');
  assert.equal(monthEnd('2022-12-15'), '2022-12-31');
});

test('préréglages : les N derniers mois du back-test, ou tout quand la fenêtre dépasse', () => {
  assert.deepEqual(presetWindow('1Y', '2016-01-31', '2026-11-30'), { from: '2025-12', to: null });
  assert.deepEqual(presetWindow('3Y', '2016-01-31', '2026-11-30'), { from: '2023-12', to: null });
  assert.deepEqual(presetWindow('5Y', '2024-01-31', '2026-11-30'), { from: null, to: null });
  assert.deepEqual(presetWindow('ALL', '2016-01-31', '2026-11-30'), { from: null, to: null });
  assert.equal(activePreset({ from: '2023-12', to: null }, '2026-11-30'), '3Y');
  assert.equal(activePreset({ from: null, to: null }, '2026-11-30'), 'ALL');
  assert.equal(activePreset({ from: '2020-01', to: '2022-12' }, '2026-11-30'), null);
});

test('mise en forme : points de base signés avec un vrai signe moins, taux, niveaux, mois', () => {
  assert.equal(formatBp(103), '+103 bp');
  assert.equal(formatBp(-26.5), '−26.5 bp');
  assert.equal(formatBp(-621.94), '−622 bp');
  assert.equal(formatBp(1234.4), '+1,234 bp');
  assert.equal(formatBp(0), '0 bp');
  assert.equal(formatBp(12, false), '+12');
  assert.equal(formatBp(null), '—');
  assert.equal(formatRate(0.524), '52%');
  assert.equal(formatRate(null), '—');
  assert.equal(formatLevel(2.9812, '%'), '2.98%');
  assert.equal(formatLevel(-0.62, '%'), '−0.62%');
  assert.equal(formatLevel(172.4, 'bp'), '172 bp');
  assert.equal(monthLabel('2022-06-30'), 'Jun 2022');
});

test('quadrants : quatre familles, variantes désinflationnistes hachurées, indéterminé par défaut', () => {
  assert.equal(quadrantStyle('Goldilocks').color, quadrantStyle('Goldilocks désinflationniste').color);
  assert.equal(quadrantStyle('Goldilocks désinflationniste').hatch, true);
  assert.notEqual(quadrantStyle('Surchauffe').color, quadrantStyle('Stagflation').color);
  assert.equal(quadrantKey(null), 'Indéterminé');
  assert.equal(quadrantKey('Inconnu'), 'Indéterminé');
  assert.equal(quadrantLabel('Ralentissement désinflationniste'), 'Disinflationary slowdown');
  assert.equal(quadrantLabel('Indéterminé'), 'Undetermined');
});

test('repli maximal : depuis le plus haut, départ à zéro compris', () => {
  const pts = (cums: number[]) => cums.map((cum, i) => ({ as_of: `2020-0${i + 1}-28`, cum }));
  assert.deepEqual(maxDrawdown(pts([10, 5, 12, 2, 8])), { value: -10, peak: '2020-03-28', trough: '2020-04-28' });
  assert.deepEqual(maxDrawdown(pts([-4, -9, -1])), { value: -9, peak: null, trough: '2020-02-28' });
  assert.deepEqual(maxDrawdown(pts([1, 2, 3])), { value: 0, peak: null, trough: null });
});

test('indexOfMonth : mois exact, sinon la fin de mois précédente', () => {
  const points = [{ as_of: '2020-01-31' }, { as_of: '2020-02-29' }, { as_of: '2020-03-31' }];
  assert.equal(indexOfMonth(points, '2020-02-29'), 1);
  assert.equal(indexOfMonth(points, '2020-03-15'), 1);
  assert.equal(indexOfMonth(points, '2019-12-31'), -1);
  assert.equal(indexOfMonth(points, null), -1);
});

test('questions à l’agent et contexte d’écran : fenêtre, région et outil cités, aucun chiffre à modifier', () => {
  const ask = assessPrompt({ from: '2020-01-31', to: '2022-12-31', zone: 'US' });
  assert.match(ask, /get_backtest with from=2020-01-31, to=2022-12-31, zone=US/);
  assert.match(ask, /Jan 2020 to Dec 2022 \(United States\)/);
  assert.match(ask, /Do not change any number/);
  assert.match(assessPrompt(), /whole history \(all regions\): call get_backtest with zone=ALL\./);
  assert.match(monthPrompt('2022-06-30', 'EZ'), /month=2022-06-30.*Euro area|Euro area.*month=2022-06-30/s);
  const detail = screenDetail({ status: 'ok', window: { from: '2020-01-31', to: '2022-12-31', zone: 'US', months: 36 }, totals: { pnl_bp: 103, active_months: 10, hits: 6, misses: 4, hit_rate: 0.6, constant_long_bp: -20 } }, '2022-06-30');
  assert.equal(detail, 'United States, Jan 2020 to Dec 2022 (36 month-ends), +103 bp captured, hit rate 60%; month open: 2022-06-30');
  assert.equal(screenDetail({ status: 'no_data' }, null), 'no back-test loaded');
});
