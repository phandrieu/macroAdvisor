// Tests de la palette ⌘K : recherche sans accents, ordre des groupes, question libre, navigation qui boucle.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPalette, flatten, fold, step, type Command, type PaletteSeries } from './palette.ts';

const series: PaletteSeries[] = [
  { code: 'D-0234', identifier: 'IT-CALC-BTPBUND10Y', name: 'Spread BTP-Bund 10 ans', geo_zone: 'IT', unit_label: 'points de base', frequency: 'continu', substitute: false },
  { code: 'D-0263', identifier: 'EZ-BCE-DFR', name: 'Taux de la facilité de dépôt (DFR)', geo_zone: 'EZ', unit_label: '% par an', frequency: 'irreguliere', substitute: false },
  { code: 'D-0381', identifier: 'DE-EUREX-FGBL', name: 'Contrat Euro-Bund Futures', geo_zone: 'DE', unit_label: '% du nominal', frequency: 'continu', substitute: true },
];
const commands: Command[] = [
  { id: 'chart', title: 'Add a chart', keywords: 'new widget plot' },
  { id: 'assistant', title: 'Go to Assistant', keywords: 'chat' },
];

test('fold : accents et casse ignorés', () => {
  assert.equal(fold('Facilité de DÉPÔT'), 'facilite de depot');
});

test('sans saisie : les commandes puis quelques séries, pas de question', () => {
  const groups = buildPalette('', series, commands);
  assert.deepEqual(groups.map((g) => g.label), ['Commands', 'Series']);
  assert.equal(groups[1].items.length, 3);
});

test('saisie : tous les mots doivent correspondre, la question à l’agent reste en dernier', () => {
  const bund = buildPalette('bund', series, commands);
  assert.deepEqual(bund.map((g) => g.label), ['Series', 'Ask the agent']);
  assert.deepEqual(bund[0].items.map((i) => i.id), ['series:D-0234', 'series:D-0381']);
  assert.deepEqual(buildPalette('depot ez', series, commands)[0].items.map((i) => i.id), ['series:D-0263']);
  assert.deepEqual(buildPalette('add chart', series, commands)[0].items.map((i) => i.id), ['cmd:chart']);
});

test('question libre : seule l’entrée « Ask the agent » reste, avec la saisie exacte', () => {
  const groups = buildPalette('  What moved the curve today?  ', series, commands);
  assert.deepEqual(flatten(groups), [{ type: 'ask', id: 'ask', query: 'What moved the curve today?' }]);
  assert.deepEqual(buildPalette('x', [], []), []);
  assert.deepEqual(buildPalette('What moved the curve today?', series, commands, 8, false), [], 'vue Assistant : pas de question libre');
});

test('step : la sélection boucle dans les deux sens', () => {
  assert.equal(step(0, -1, 4), 3);
  assert.equal(step(3, 1, 4), 0);
  assert.equal(step(1, 1, 0), 0);
});
