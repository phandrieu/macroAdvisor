// Tests du modèle du dashboard : validation des widgets venus des cookies, découpage en cookies de session, placement.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agentThread, applyPositions, deskSummary, COOKIE_CHUNK, COOKIE_PREFIX, cookieLine, decodeLayoutCookies, DEFAULT_LAYOUT, encodeLayoutCookies, MAX_SERIES_PER_CHART,
  newId, newWidget, placeWidget, sanitizeLayout, sanitizeWidget, SIZES, type Widget,
} from './layout.ts';

const header = (cookies: Record<string, string>) => Object.entries(cookies).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');

test('aller-retour cookies : le layout par défaut revient à l’identique', () => {
  const cookies = encodeLayoutCookies(DEFAULT_LAYOUT);
  assert.deepEqual(decodeLayoutCookies(`theme=dark; ${header(cookies)}`), DEFAULT_LAYOUT);
});

test('gros layout : découpé en morceaux de moins de 4 Ko, relu en entier', () => {
  const big: Widget[] = Array.from({ length: 24 }, (_, i) => ({
    kind: 'agent', id: `a${i}`, x: 0, y: i * 10, w: 6, h: 10, title: `Agent ${i}`, prompt: 'Résumé des taux — « points de base » '.repeat(10).slice(0, 400),
  }));
  const cookies = encodeLayoutCookies(big);
  const chunks = Number(cookies[`${COOKIE_PREFIX}.n`]);
  assert.ok(chunks > 1);
  for (let i = 0; i < chunks; i++) assert.ok(cookies[`${COOKIE_PREFIX}.${i}`].length <= COOKIE_CHUNK);
  assert.deepEqual(decodeLayoutCookies(header(cookies)), big);
});

test('moins de morceaux qu’avant : les anciens sont effacés', () => {
  const cookies = encodeLayoutCookies(DEFAULT_LAYOUT.slice(0, 1), 3);
  assert.equal(cookies[`${COOKIE_PREFIX}.1`], '');
  assert.equal(cookies[`${COOKIE_PREFIX}.2`], '');
  assert.match(cookieLine(`${COOKIE_PREFIX}.1`, '', true), /Max-Age=0/);
});

test('cookie de session : ni Expires ni Max-Age, Secure en HTTPS', () => {
  const line = cookieLine('madash.v1.0', 'abc', true);
  assert.equal(line, 'madash.v1.0=abc; Path=/; SameSite=Lax; Secure');
  assert.doesNotMatch(cookieLine('madash.v1.0', 'abc', false), /Secure|Expires|Max-Age/);
});

test('cookies absents, incomplets ou illisibles : null (retour au layout par défaut)', () => {
  assert.equal(decodeLayoutCookies(''), null);
  assert.equal(decodeLayoutCookies(`${COOKIE_PREFIX}.n=2; ${COOKIE_PREFIX}.0=WyJ`), null);
  assert.equal(decodeLayoutCookies(`${COOKIE_PREFIX}.n=1; ${COOKIE_PREFIX}.0=WyJ`), null, 'JSON tronqué');
  assert.equal(decodeLayoutCookies(`${COOKIE_PREFIX}.n=1; ${COOKIE_PREFIX}.0=%%%`), null, 'base64 invalide');
  assert.equal(decodeLayoutCookies(`${COOKIE_PREFIX}.n=99`), null);
});

test('sanitizeWidget : cookie modifié à la main, valeurs bornées et champs inconnus écartés', () => {
  assert.equal(sanitizeWidget({ kind: 'script', id: 'x' }), null);
  assert.equal(sanitizeWidget({ kind: 'feed', id: '<img>' }), null);
  assert.deepEqual(sanitizeWidget({ kind: 'regime', id: 'r', x: 99, w: 1, h: 2, extra: 'ignoré' }), { kind: 'regime', id: 'r', x: 9, y: 0, w: 3, h: 8 });
  assert.equal(sanitizeWidget({ kind: 'stat', id: 's', series: 'D-0001; DROP' }), null);
  const chart = sanitizeWidget({ kind: 'chart', id: 'c', x: 50, y: -3, w: 99, h: 1, title: 'x'.repeat(200), series: ['D-1', 'D-1', 'D-2', 'D-3', 'D-4', 'D-5', 42], range: '7Y', delta: 'yes', evil: true });
  assert.ok(chart && chart.kind === 'chart');
  assert.equal(chart.w, 12);
  assert.equal(chart.x, 0);
  assert.equal(chart.y, 0);
  assert.equal(chart.h, 6);
  assert.equal(chart.title.length, 80);
  assert.deepEqual(chart.series, ['D-1', 'D-2', 'D-3', 'D-4'].slice(0, MAX_SERIES_PER_CHART));
  assert.equal(chart.range, '1Y');
  assert.equal(chart.delta, false);
  assert.ok(!('evil' in chart));
});

test('sanitizeLayout : identifiants en double écartés', () => {
  const widgets = sanitizeLayout([{ kind: 'feed', id: 'f' }, { kind: 'feed', id: 'f' }, { kind: 'agent', id: 'a', prompt: 'p' }]);
  assert.deepEqual(widgets?.map((w) => w.id), ['f', 'a']);
  assert.equal(sanitizeLayout({}), null);
});

test('placeWidget : nouveau widget sous le contenu ; applyPositions garde la référence sans changement', () => {
  const placed = placeWidget(DEFAULT_LAYOUT, { kind: 'feed', id: 'z', w: 4, h: 9 });
  assert.deepEqual(placed.at(-1), { kind: 'feed', id: 'z', w: 4, h: 9, x: 0, y: 26 });
  const same = applyPositions(DEFAULT_LAYOUT, DEFAULT_LAYOUT.map(({ id: i, x, y, w, h }) => ({ i, x, y, w, h })));
  assert.equal(same, DEFAULT_LAYOUT);
  const moved = applyPositions(DEFAULT_LAYOUT, [{ i: 'f1', x: 0, y: 30, w: 12, h: 5 }]);
  assert.deepEqual(moved.find((w) => w.id === 'f1'), { kind: 'feed', id: 'f1', x: 0, y: 30, w: 12, h: 5 });
});

test('newId : jamais un identifiant déjà pris', () => {
  const values = [0.5, 0.5, 0.25];
  const random = () => values.shift() ?? Math.random();
  const first = newId([], () => 0.5);
  assert.notEqual(newId([first], random), first);
});

test('newWidget : réglages par défaut de chaque type, textes bornés', () => {
  assert.deepEqual(newWidget('chart', 'a', { series: ['D-1', 'D-2', 'D-3', 'D-4', 'D-5'] }), { id: 'a', ...pick(SIZES.chart), kind: 'chart', title: '', series: ['D-1', 'D-2', 'D-3', 'D-4'], range: '1Y', delta: false });
  assert.deepEqual(newWidget('stat', 'b', { series: ['D-9'] }), { id: 'b', ...pick(SIZES.stat), kind: 'stat', series: 'D-9', range: '1M' });
  const agent = newWidget('agent', 'c', { title: 'x'.repeat(200), prompt: 'y'.repeat(900) });
  assert.equal(agent.kind === 'agent' && agent.title.length, 80);
  assert.equal(agent.kind === 'agent' && agent.prompt.length, 400);
  assert.equal(newWidget('agent', 'd').kind === 'agent' && (newWidget('agent', 'd') as { title: string }).title, 'Agent');
});

test('widget agent : fil du compte gardé s’il est valide, desk-<id> sinon', () => {
  const thread = 'desk-0b6f1c2e-4d7a-4c55-9f3e-2a1b0c9d8e7f';
  const kept = sanitizeWidget({ kind: 'agent', id: 'a1', prompt: 'p', thread });
  assert.equal(kept?.kind === 'agent' && kept.thread, thread);
  assert.equal(kept?.kind === 'agent' && agentThread(kept), thread);
  for (const bad of ['../../etc', 'abc', 'x'.repeat(65), 42]) {
    const widget = sanitizeWidget({ kind: 'agent', id: 'a2', prompt: 'p', thread: bad });
    assert.ok(widget && !('thread' in widget), String(bad));
    assert.equal(widget?.kind === 'agent' && agentThread(widget), 'desk-a2');
  }
  const created = newWidget('agent', 'c', { thread });
  assert.equal(created.kind === 'agent' && created.thread, thread);
  assert.ok(!('thread' in newWidget('agent', 'c', { thread: 'bad id' })));
});

function pick(size: { w: number; h: number }) {
  return { w: size.w, h: size.h };
}

test('deskSummary : widgets dans l’ordre de lecture, en une ligne bornée', () => {
  const widgets = sanitizeLayout([
    { kind: 'feed', id: 'f', x: 6, y: 0 },
    { kind: 'chart', id: 'c', x: 0, y: 0, title: '', series: ['D-0397', 'D-0381'], range: '3M' },
    { kind: 'agent', id: 'a', x: 0, y: 12, title: 'Brief', prompt: 'p' },
  ])!;
  assert.equal(deskSummary(widgets), '3 widgets: chart D-0397 / D-0381 (3M); release feed; agent "Brief"');
  assert.equal(deskSummary([]), '0 widgets: ');
  assert.ok(deskSummary(Array.from({ length: 24 }, (_, i) => ({ kind: 'agent', id: `a${i}`, x: 0, y: i, w: 6, h: 10, title: 'x'.repeat(80), prompt: '' }) as Widget)).length <= 400);
});
