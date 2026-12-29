// Tests de mise en forme : unités, variations en points de base, dates UTC, lecture SSE.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyMessage, formatAge, formatChange, formatDate, formatStamp, formatValue, lastMove, sinceStart, splitValue, tickerLabel, tickerOrder, unitSuffix, zoneCode } from './format.ts';
import { createSseParser } from './sse.ts';

test('emptyMessage : une lecture refusée ne passe pas pour une absence de données', () => {
  assert.match(emptyMessage(['ok', 'refused']), /withheld/);
  assert.match(emptyMessage(['no_data', undefined]), /No values stored/);
});

test('formatValue : décimales et suffixe selon l’unité, tiret pour une valeur absente', () => {
  assert.equal(formatValue(4.1834, 'pct_yield'), '4.18%');
  assert.equal(formatValue(102.3, 'bp'), '102.3 bp');
  assert.equal(formatValue(73.456, 'usd_per_bbl'), '73.46 $/bbl');
  assert.equal(formatValue(1234.5, 'thousand_jobs'), '1,234.5 k');
  assert.equal(formatValue(null, 'bp'), '—');
  assert.equal(formatValue(4.18, 'pct_yield', false), '4.18');
  assert.equal(unitSuffix('index_1982_84'), '');
});

test('formatChange : un taux varie en points de base, un prix en %, un spread en bp', () => {
  assert.deepEqual(formatChange(4.1, 4.235, 'pct_yield'), { text: '+13.5 bp', sign: 1 });
  assert.deepEqual(formatChange(2.0, 1.75, 'pct_per_year'), { text: '−25 bp', sign: -1 });
  assert.deepEqual(formatChange(80, 76, 'usd_per_bbl'), { text: '−5.0%', sign: -1 });
  assert.deepEqual(formatChange(102, 102.3, 'bp'), { text: '+0.3 bp', sign: 1 });
  assert.deepEqual(formatChange(2.4, 2.4, 'pct_yoy'), { text: '±0 pts', sign: 0 });
  assert.equal(formatChange(null, 1, 'bp'), null);
});

test('dates : jour en UTC, tampon de vintage, ancienneté', () => {
  assert.equal(formatDate('2026-12-14'), '14 Dec 2026');
  assert.equal(formatDate('2026-12-14', false), '14 Dec');
  assert.equal(formatStamp('2026-12-14T11:15:09.296Z'), '14 Dec 11:15 UTC');
  const now = Date.parse('2026-12-14T12:00:00Z');
  assert.equal(formatAge('2026-12-14T11:59:48Z', now), '12 s');
  assert.equal(formatAge('2026-12-14T11:15:00Z', now), '45 min');
  assert.equal(formatAge('2026-12-10T12:00:00Z', now), '4 d');
});

test('sinceStart : écart à la première valeur connue', () => {
  assert.deepEqual(sinceStart([['a', null], ['b', 4], ['c', 4.5], ['d', null]]), [['a', null], ['b', 0], ['c', 0.5], ['d', null]]);
  assert.deepEqual(sinceStart([['a', null]]), [['a', null]]);
});

test('createSseParser : événements coupés n’importe où, commentaires et blocs illisibles ignorés', () => {
  const events: unknown[] = [];
  const push = createSseParser((e) => events.push(e));
  push('retry: 2000\n\n: commentaire\n\nda');
  push('ta: {"type":"tick",');
  push('"at":"x"}\r\n\r\ndata: pas du json\n\ndata: {"n":1}\n');
  push('\n');
  assert.deepEqual(events, [{ type: 'tick', at: 'x' }, { n: 1 }]);
});

test('splitValue : chiffre et unité séparés, rien à côté d’une valeur absente', () => {
  assert.deepEqual(splitValue(4.1834, 'pct_yield'), { number: '4.18', unit: '%' });
  assert.deepEqual(splitValue(102.3, 'bp'), { number: '102.3', unit: 'bp' });
  assert.deepEqual(splitValue(null, 'bp'), { number: '—', unit: '' });
});

test('lastMove : dernière valeur et précédente, trous ignorés', () => {
  assert.deepEqual(lastMove([['a', 1], ['b', null], ['c', 2], ['d', null]]), { last: 2, previous: 1 });
  assert.deepEqual(lastMove([['a', 3]]), { last: 3, previous: null });
  assert.deepEqual(lastMove([]), { last: null, previous: null });
});

test('bandeau : libellé court tiré de l’identifiant, séries de marché en tête', () => {
  assert.equal(tickerLabel('US-UST-PAR10Y', 'D-1015'), 'PAR10Y');
  assert.equal(tickerLabel('US-BLS-CPI-HEA-SA', 'D-1001'), 'CPI-HEA-SA');
  assert.equal(tickerLabel('FFR', 'D-1009'), 'FFR');
  assert.equal(tickerLabel(null, 'D-1009'), 'D-1009');
  const order = tickerOrder([
    { code: 'D-1001', frequency: 'mensuelle' },
    { code: 'D-1015', frequency: 'quotidienne' },
    { code: 'D-1017', frequency: 'continu' },
    { code: 'D-1009', frequency: 'irreguliere' },
  ]).map((s) => s.code);
  assert.deepEqual(order, ['D-1017', 'D-1015', 'D-1009', 'D-1001']);
});

test('zoneCode : trois lettres au plus, tiret si la zone manque', () => {
  assert.equal(zoneCode('US'), 'US');
  assert.equal(zoneCode('GLOBAL'), 'GLB');
  assert.equal(zoneCode(null), '—');
});
