// Tests des portefeuilles enregistrés par compte (server/portfolios.ts) : fichier par compte, validation des ISIN,
// favoris, limites, routes et isolement entre comptes. Sans Claude ni base.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { Db } from '../mcp/tools.ts';
import { SESSION_COOKIE } from './auth.ts';
import { createChatServer, type StreamTurn } from './chat.ts';
import { createPortfolioStore, MAX_PORTFOLIOS, PortfolioBody } from './portfolios.ts';
import { testAccounts } from './testing.ts';

const UST = 'US912810TM09';
const TOTAL = 'FR0000120271';
const body = (input: Record<string, unknown>) => PortfolioBody.parse(input);

test('validation : ISIN normalisés et vérifiés, doublons refusés, nom et libellés resserrés', () => {
  const parsed = body({ name: '  Core   bonds ', positions: [{ isin: ' us 912810tm09 ', weight: 25, label: '  UST\n2053 ' }] });
  assert.deepEqual(parsed.positions, [{ isin: UST, weight: 25, label: 'UST 2053' }]);
  assert.equal(parsed.name, 'Core bonds');
  assert.equal(body({ name: '', positions: [] }).name, 'Untitled portfolio');
  assert.deepEqual(body({ name: 'x', positions: [{ isin: TOTAL }] }).positions[0], { isin: TOTAL, weight: null, label: '' });
  assert.throws(() => body({ name: 'x', positions: [{ isin: 'US912810TM08' }] }), /ISIN invalide/);
  assert.throws(() => body({ name: 'x', positions: [{ isin: UST }, { isin: UST.toLowerCase() }] }), /ISIN en double/);
  assert.throws(() => body({ name: 'x', positions: [{ isin: UST, weight: -1 }] }));
  assert.throws(() => body({ name: 'x', positions: [], adviceThreadId: '../x' }));
});

test('store : enregistrer, remplacer sous le même identifiant, modifier, favoris d’abord, supprimer', () => {
  let clock = Date.parse('2026-12-14T10:00:00Z');
  const dir = mkdtempSync(join(tmpdir(), 'macroadvisor-portfolios-'));
  const store = createPortfolioStore(dir, { now: () => (clock += 1_000) });
  const a = store.save('macro', body({ name: 'A', positions: [{ isin: UST, weight: 1 }] }))!;
  const b = store.save('macro', body({ name: 'B', positions: [{ isin: TOTAL }] }))!;
  assert.deepEqual(store.list('macro').map((p) => p.name), ['B', 'A']);
  const again = store.save('macro', body({ id: a.id, name: 'A2', positions: [], favorite: true }))!;
  assert.equal(again.id, a.id);
  assert.equal(again.createdAt, a.createdAt);
  assert.deepEqual(store.list('macro').map((p) => [p.name, p.favorite, p.positions]), [['A2', true, 0], ['B', false, 1]]);
  assert.deepEqual(store.list('macro')[1].isins, [TOTAL]);
  const patched = store.update('macro', b.id, { favorite: true, adviceThreadId: 'portfolio-abc123', adviceSignature: '1-x' })!;
  assert.deepEqual([patched.name, patched.favorite, patched.adviceThreadId, patched.positions.length], ['B', true, 'portfolio-abc123', 1]);
  assert.equal(store.list('macro')[0].id, b.id, 'favori le plus récent d’abord');
  assert.equal(store.update('macro', 'inconnu-01', { favorite: true }), null);
  assert.equal(store.remove('macro', a.id), true);
  assert.equal(store.remove('macro', a.id), false);
  assert.deepEqual(store.list('autre-compte'), []);
  assert.throws(() => store.list('../accounts'), /Identifiant invalide/);
  const file = join(dir, 'macro.json');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).version, 1);
});

test('store : au plus MAX_PORTFOLIOS par compte, remplacer reste possible', () => {
  const store = createPortfolioStore(mkdtempSync(join(tmpdir(), 'macroadvisor-portfolios-')));
  let first = '';
  for (let i = 0; i < MAX_PORTFOLIOS; i++) {
    const p = store.save('macro', body({ name: `P${i}`, positions: [] }))!;
    first ||= p.id;
  }
  assert.equal(store.save('macro', body({ name: 'trop', positions: [] })), null);
  assert.ok(store.save('macro', body({ id: first, name: 'remplacé', positions: [] })));
});

// ---------- Routes, avec deux comptes sur le même serveur ----------

const accounts = await testAccounts('alice');
const { token } = accounts.store.createInvitation({ createdBy: 'cli' });
const bob = await accounts.store.redeem(token, { username: 'bob', password: 'un-autre-mot-de-passe' });
const bobCookie = `${SESSION_COOKIE}=${accounts.store.issueSession(bob)}`;
const fakeDb = { callJson: async () => ({}), readOnly: async () => ({}), pool: {} } as unknown as Db;
const neverCalled: StreamTurn = async () => { throw new Error('pas de Claude dans ces tests'); };
const server = createChatServer({ streamTurn: neverCalled, db: fakeDb, accounts: accounts.store });
let base = '';
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat/portfolios`;
});
after(() => server.close());

const as = (cookie: string, init: RequestInit = {}) => ({ ...init, headers: { cookie, 'content-type': 'application/json', ...(init.headers ?? {}) } });

test('routes : session exigée ; enregistrer, lister, ouvrir, marquer favori, supprimer', async () => {
  assert.equal((await fetch(base)).status, 401);
  const created = await fetch(base, as(accounts.cookie, { method: 'POST', body: JSON.stringify({ name: 'Core', positions: [{ isin: UST, weight: 60, label: 'UST' }, { isin: TOTAL, weight: 40 }] }) }));
  assert.equal(created.status, 201);
  const portfolio = await created.json() as { id: string; positions: unknown[]; favorite: boolean };
  assert.equal(portfolio.positions.length, 2);
  assert.equal(portfolio.favorite, false);
  const list = await (await fetch(base, as(accounts.cookie))).json() as { portfolios: { id: string; positions: number }[] };
  assert.deepEqual(list.portfolios.map((p) => [p.id, p.positions]), [[portfolio.id, 2]]);
  assert.equal((await fetch(`${base}/${portfolio.id}`, as(accounts.cookie))).status, 200);
  assert.equal((await fetch(`${base}/..%2Faccounts`, as(accounts.cookie))).status, 404);
  const starred = await fetch(`${base}/${portfolio.id}`, as(accounts.cookie, { method: 'PATCH', body: JSON.stringify({ favorite: true }) }));
  assert.deepEqual(await starred.json().then((p: any) => [p.favorite, p.positions.length, p.name]), [true, 2, 'Core']);
  assert.equal((await fetch(`${base}/${portfolio.id}`, as(accounts.cookie, { method: 'DELETE' }))).status, 200);
  assert.equal((await fetch(`${base}/${portfolio.id}`, as(accounts.cookie, { method: 'DELETE' }))).status, 404);
});

test('routes : ISIN invalide refusé (400, chemin de l’erreur), méthode inconnue (405)', async () => {
  const bad = await fetch(base, as(accounts.cookie, { method: 'POST', body: JSON.stringify({ name: 'x', positions: [{ isin: 'US912810TM08' }] }) }));
  assert.equal(bad.status, 400);
  assert.match((await bad.json() as { error: string }).error, /positions\.0\.isin : ISIN invalide/);
  assert.equal((await fetch(base, as(accounts.cookie, { method: 'POST', body: 'pas du json' }))).status, 400);
  assert.equal((await fetch(base, as(accounts.cookie, { method: 'PUT', body: '{}' }))).status, 405);
});

test('routes : chaque compte ne voit et ne modifie que ses portefeuilles', async () => {
  const created = await (await fetch(base, as(accounts.cookie, { method: 'POST', body: JSON.stringify({ name: 'Alice', positions: [{ isin: UST }] }) }))).json() as { id: string };
  const bobList = await (await fetch(base, as(bobCookie))).json() as { portfolios: unknown[] };
  assert.deepEqual(bobList.portfolios, []);
  assert.equal((await fetch(`${base}/${created.id}`, as(bobCookie))).status, 404);
  assert.equal((await fetch(`${base}/${created.id}`, as(bobCookie, { method: 'PATCH', body: '{"favorite":true}' }))).status, 404);
  assert.equal((await fetch(`${base}/${created.id}`, as(bobCookie, { method: 'DELETE' }))).status, 404);
  // Bob qui réutilise l'identifiant d'Alice crée son propre portefeuille, sans toucher à celui d'Alice.
  await fetch(base, as(bobCookie, { method: 'POST', body: JSON.stringify({ id: created.id, name: 'Bob', positions: [] }) }));
  const alice = await (await fetch(`${base}/${created.id}`, as(accounts.cookie))).json() as { name: string };
  assert.equal(alice.name, 'Alice');
});
