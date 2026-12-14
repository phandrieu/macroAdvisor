// Tests du modèle de la vue Regime (sans navigateur) : vocabulaire, barre divergente, conditions, regroupements,
// adresses et questions préparées pour l'agent.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  asOfFromHash, barGeometry, decisiveCheck, describeCondition, deskSummary, dimensionName, explainPrompt, formatSignalValue,
  quadrantName, regimeHash, ruleOutcome, segmentPrompt, segmentsByZone, signedScore, stateName, tagName, trendOf, zonesInOrder,
  type Dimension, type Segment,
} from './model.ts';

const segment = (id: string, zone: string, score: number | null, status = 'ok'): Segment =>
  ({ segment: id, label: id, zone, score, status, applied: [], undetermined: [], pending: [] });

test('vocabulaire du moteur en anglais, avec repli sur le texte brut', () => {
  assert.equal(quadrantName('Surchauffe'), 'Overheating');
  assert.equal(quadrantName('Ralentissement désinflationniste'), 'Disinflationary slowdown');
  assert.equal(quadrantName(null), 'Undetermined');
  assert.equal(quadrantName('Nouveau quadrant'), 'Nouveau quadrant');
  assert.equal(stateName('en_retard'), 'Behind the curve');
  assert.equal(stateName('etat_inconnu'), 'Etat inconnu');
  assert.equal(dimensionName('credibilite_fiscale'), 'Fiscal credibility');
  assert.equal(tagName('BCE en retard'), 'ECB behind the curve');
  assert.deepEqual(trendOf('hausse'), { glyph: '↑', text: 'rising', tone: 'up' });
  assert.equal(trendOf(null), null);
});

test('score signé et barre divergente : demi-largeur proportionnelle, rien sans vue', () => {
  assert.equal(signedScore(-2), '−2');
  assert.equal(signedScore(3), '+3');
  assert.equal(signedScore(0), '0');
  assert.equal(signedScore(null), '—');
  assert.deepEqual(barGeometry(-2), { left: 25, width: 25 });
  assert.deepEqual(barGeometry(4), { left: 50, width: 50 });
  assert.deepEqual(barGeometry(9), { left: 50, width: 50 }); // borné à l'échelle
  assert.deepEqual(barGeometry(0), { left: 50, width: 0 });
  assert.equal(barGeometry(null), null);
});

test('valeurs et conditions : unité traduite, seuil fixe, paramètre ou autre signal, issue inconnue', () => {
  assert.equal(formatSignalValue(3.677011, '%'), '3.68%');
  assert.equal(formatSignalValue(-12.5, 'pb'), '−12.5 bp');
  assert.equal(formatSignalValue(null, '%'), '—');
  assert.deepEqual(describeCondition({ op: '>=', value: 3, actual: 3.677011, threshold: 3, result: true, signal: 'us_cpi_yoy' }),
    { actual: '3.68', op: '≥', threshold: '3', basis: null, result: 'true' });
  assert.equal(describeCondition({ op: '<', value: 'signal:us_neutral_low', actual: 1.36, threshold: 0.99, result: false, signal: 'x' }).basis, 'signal us_neutral_low');
  assert.equal(describeCondition({ op: '>=', value: 'pct_high', actual: null, threshold: 84, result: null, signal: 'x' }).result, 'unknown');
});

test('le test décisif est le premier vrai pour l’état retenu ; aucun si la dimension s’abstient', () => {
  const dim: Dimension = {
    dimension: 'inflation', zone: 'US', state: 'inflationniste', trend: 'hausse', confidence: 'normal', reason: null,
    checks: [
      { state: 'hyperinflationniste', outcome: false, conditions: [] },
      { state: 'inflationniste', outcome: true, conditions: [{ op: '>=', value: 3, actual: 3.7, threshold: 3, result: true, signal: 'us_cpi_yoy' }] },
    ],
  };
  assert.equal(decisiveCheck(dim)?.state, 'inflationniste');
  assert.equal(decisiveCheck({ ...dim, state: null, reason: 'aucune série' }), null);
});

test('regroupements : zones dans l’ordre US, EZ, transversal ; résumé du Desk', () => {
  const segments = [segment('usd_vs_eur', 'GLOBAL', null, 'blank'), segment('eu_duration', 'EZ', -1), segment('us_duration', 'US', -2), segment('us_hy', 'US', null, 'blank')];
  assert.deepEqual(segmentsByZone(segments).map(([zone, list]) => [zone, list.length]), [['US', 2], ['EZ', 1], ['GLOBAL', 1]]);
  assert.deepEqual(deskSummary(segments), { scored: [segments[1], segments[2]], blank: 2 });
  assert.deepEqual(zonesInOrder({ EZ: {} as never, US: {} as never }).map(([zone]) => zone), ['US', 'EZ']);
  assert.equal(ruleOutcome({ fired: true, status: 'proxy' }).key, 'fired');
  assert.equal(ruleOutcome({ fired: false, status: 'active' }).key, 'quiet');
  assert.equal(ruleOutcome({ fired: null, status: 'pending_data' }).key, 'pending');
  assert.equal(ruleOutcome({ fired: null, status: 'active' }).key, 'unknown');
});

test('adresses : date validée, sinon le dernier calcul', () => {
  assert.equal(asOfFromHash('#regime?as_of=2026-06-17'), '2026-06-17');
  assert.equal(asOfFromHash('#regime'), null);
  assert.equal(asOfFromHash('#regime?as_of=17/06/2026'), null);
  assert.equal(regimeHash('2026-06-17'), 'regime?as_of=2026-06-17');
  assert.equal(regimeHash(null), 'regime');
});

test("questions pour l'agent : get_regime, date, aucun score modifié", () => {
  assert.match(explainPrompt(), /get_regime; do not change any score/);
  assert.match(explainPrompt('2026-06-17'), /as of 2026-06-17/);
  assert.match(segmentPrompt({ label: 'US duration', score: -2, status: 'ok' }), /US duration a view of −2 on the −4…\+4 scale/);
  assert.match(segmentPrompt({ label: 'US HY', score: null, status: 'blank' }), /no view \(needs data\)/);
});
