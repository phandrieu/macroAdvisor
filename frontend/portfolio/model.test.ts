// Tests de la vue Portefeuille sans DOM : clé de contrôle ISIN, zones, lecture d'une saisie, parts, signature,
// question à l'agent et adresse (frontend/portfolio/isin.ts, model.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isinCheckDigit, isinZone, isValidIsin, normalizeIsin } from './isin.ts';
import {
  advicePrompt, formatShare, fundDomiciled, MAX_POSITIONS, mergePositions, parsePortfolioHash, parsePositions, parseWeight,
  portfolioHash, positionsText, screenDetail, shares, signature, sortPortfolios, zoneBreakdown, type Position,
} from './model.ts';

// ISIN dont la clé de contrôle est juste (actions et obligations connues, plus quelques corps complétés par leur clé).
const APPLE = 'US0378331005';
const UST = 'US912810TM09';
const TOTAL = 'FR0000120271';
const BUND = 'DE0001102580';
const ETF = 'IE00B4L5Y983';
const EUROBOND = 'XS2462324232';
const NESTLE = 'CH0038863350';

test('isin : clé de contrôle (Luhn sur les lettres converties), normalisation, refus', () => {
  for (const isin of [APPLE, UST, TOTAL, BUND, ETF, NESTLE, 'GB0002634946', 'JP3633400001']) assert.ok(isValidIsin(isin), isin);
  assert.equal(isinCheckDigit('US037833100'), 5);
  assert.equal(normalizeIsin(' us 0378-331005 '), APPLE);
  assert.ok(isValidIsin('us0378331005'));
  assert.ok(!isValidIsin('US0378331006'), 'mauvaise clé');
  assert.ok(!isValidIsin('US037833100'), 'trop court');
  assert.ok(!isValidIsin('120378331005'), 'pays absent');
  assert.ok(!isValidIsin('US037833100X'), 'clé non numérique');
});

test('isinZone : US, zone euro, international (XS, EU), autre', () => {
  assert.equal(isinZone(APPLE), 'US');
  assert.equal(isinZone(TOTAL), 'EZ');
  assert.equal(isinZone(ETF), 'EZ');
  assert.equal(isinZone(EUROBOND), 'INTL');
  assert.equal(isinZone(NESTLE), 'OTHER');
  assert.equal(isinZone('GB0002634946'), 'OTHER');
});

test('parseWeight : décimales à virgule ou à point, pourcentages, séparateurs de milliers', () => {
  assert.equal(parseWeight('12,5'), 12.5);
  assert.equal(parseWeight('12.5%'), 12.5);
  assert.equal(parseWeight('1 000 000'), 1_000_000);
  assert.equal(parseWeight("1'250.75"), 1250.75);
  assert.equal(parseWeight('OAT'), null);
  assert.equal(parseWeight(''), null);
});

test('parsePositions : séparateurs libres, en-tête ignoré, doublons fusionnés, lignes fautives signalées', () => {
  const text = [
    'ISIN;Weight;Name',
    `${UST}  25  UST 2053`,
    `${TOTAL};15,5;TotalEnergies`,
    `${ETF}\t10\tMSCI World ETF`,
    `${BUND};;Bund 2030`,
    `${APPLE} 2 Apple 2030`,
    `${UST} 5`,
    'US0378331006 10 Apple (mauvaise clé)',
    'pas d’ISIN ici',
    '',
  ].join('\n');
  const { positions, issues } = parsePositions(text);
  assert.deepEqual(positions, [
    { isin: UST, weight: 30, label: 'UST 2053' },
    { isin: TOTAL, weight: 15.5, label: 'TotalEnergies' },
    { isin: ETF, weight: 10, label: 'MSCI World ETF' },
    { isin: BUND, weight: null, label: 'Bund 2030' },
    { isin: APPLE, weight: 2, label: 'Apple 2030' },
  ]);
  assert.deepEqual(issues.map((i) => [i.line, i.reason]), [
    [8, 'US0378331006: check digit does not match'],
    [9, 'No ISIN on this line'],
  ]);
});

test('parsePositions : un mot de 12 lettres ne masque pas l’ISIN valide de la ligne ; au plus MAX_POSITIONS', () => {
  assert.deepEqual(parsePositions(`Microelectro ${APPLE}`).positions, [{ isin: APPLE, weight: null, label: 'Microelectro' }]);
  // MAX_POSITIONS + 2 ISIN valides distincts : construits en calculant la clé.
  const many = Array.from({ length: MAX_POSITIONS + 2 }, (_, i) => {
    const body = `US${String(i).padStart(9, '0')}`;
    return `${body}${isinCheckDigit(body)}`;
  });
  const result = parsePositions(many.join('\n'));
  assert.equal(result.positions.length, MAX_POSITIONS);
  assert.equal(result.issues.length, 2);
});

test('mergePositions et positionsText : un ISIN existant prend le nouveau poids, aller-retour en texte', () => {
  const current: Position[] = [{ isin: UST, weight: 10, label: 'UST' }];
  const merged = mergePositions(current, [{ isin: UST, weight: 20, label: '' }, { isin: TOTAL, weight: null, label: 'TTE' }]);
  assert.deepEqual(merged, [{ isin: UST, weight: 20, label: 'UST' }, { isin: TOTAL, weight: null, label: 'TTE' }]);
  assert.equal(current[0].weight, 10, 'pas de mutation');
  assert.deepEqual(parsePositions(positionsText(merged)).positions, merged);
});

test('shares : poids positifs, parts égales sans poids, lignes sans poids comptées 0', () => {
  assert.deepEqual(shares([]), { shares: [], total: 0, unweighted: 0, equal: false });
  const equal = shares([{ isin: UST, weight: null, label: '' }, { isin: TOTAL, weight: null, label: '' }]);
  assert.deepEqual(equal.shares, [0.5, 0.5]);
  assert.ok(equal.equal);
  const mixed = shares([{ isin: UST, weight: 30, label: '' }, { isin: TOTAL, weight: 10, label: '' }, { isin: BUND, weight: null, label: '' }]);
  assert.deepEqual(mixed.shares, [0.75, 0.25, 0]);
  assert.equal(mixed.total, 40);
  assert.equal(mixed.unweighted, 1);
});

test('zoneBreakdown, fundDomiciled, formatShare', () => {
  const positions: Position[] = [
    { isin: UST, weight: 50, label: '' }, { isin: TOTAL, weight: 20, label: '' }, { isin: ETF, weight: 20, label: '' }, { isin: NESTLE, weight: 10, label: '' },
  ];
  assert.deepEqual(zoneBreakdown(positions).map((z) => [z.zone, z.share.toFixed(2), z.count]), [['US', '0.50', 1], ['EZ', '0.40', 2], ['OTHER', '0.10', 1]]);
  assert.equal(fundDomiciled(positions), 1);
  assert.equal(formatShare(0.125), '12.5%');
  assert.equal(formatShare(null), '—');
});

test('signature : indépendante de l’ordre, change avec un poids ou un libellé', () => {
  const a: Position[] = [{ isin: UST, weight: 1, label: 'x' }, { isin: TOTAL, weight: 2, label: '' }];
  assert.equal(signature(a), signature([...a].reverse()));
  assert.notEqual(signature(a), signature([{ ...a[0], weight: 3 }, a[1]]));
  assert.notEqual(signature(a), signature([{ ...a[0], label: 'y' }, a[1]]));
});

test('advicePrompt et screenDetail : lignes, zones, parts, consignes (régime, pas de données inventées)', () => {
  const positions: Position[] = [{ isin: UST, weight: 3, label: 'UST | 2053' }, { isin: TOTAL, weight: 1, label: '' }];
  const prompt = advicePrompt('  Core bonds ', positions);
  assert.match(prompt, /"Core bonds" \(2 positions\)/);
  assert.match(prompt, new RegExp(`\\| ${UST} \\| US \\| 75\\.0% \\| UST / 2053 \\|`));
  assert.match(prompt, new RegExp(`\\| ${TOTAL} \\| EZ \\| 25\\.0% \\| — \\|`));
  assert.match(prompt, /get_regime/);
  assert.match(prompt, /do not invent/);
  assert.match(prompt, /not personalised investment advice/);
  assert.match(advicePrompt('', [{ isin: UST, weight: null, label: '' }]), /equal weights assumed/);
  assert.equal(screenDetail('x', []), 'empty portfolio');
  assert.equal(screenDetail('Core', positions), `Core: 2 positions (US 75.0%, EZ 25.0%); ${UST} ${TOTAL}`);
});

test('adresse #portfolio?id=… et tri des portefeuilles (favoris puis récents)', () => {
  assert.equal(parsePortfolioHash('#portfolio'), null);
  assert.equal(parsePortfolioHash('#portfolio?id=abc-123456'), 'abc-123456');
  assert.equal(parsePortfolioHash('#portfolio?id=../x'), null);
  assert.equal(portfolioHash(null), 'portfolio');
  assert.equal(parsePortfolioHash(`#${portfolioHash('abc-123456')}`), 'abc-123456');
  const list = [
    { id: 'a', favorite: false, updatedAt: '2026-12-14T10:00:00Z' },
    { id: 'b', favorite: true, updatedAt: '2026-12-01T10:00:00Z' },
    { id: 'c', favorite: false, updatedAt: '2026-12-14T11:00:00Z' },
  ];
  assert.deepEqual(sortPortfolios(list).map((p) => p.id), ['b', 'c', 'a']);
});
