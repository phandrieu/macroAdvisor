// Tests de l'historique des fils par compte (server/threads.ts) : fichier par compte, limites, routes, isolement.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { Db } from '../mcp/tools.ts';
import { SESSION_COOKIE } from './auth.ts';
import { createChatServer, type StreamTurn } from './chat.ts';
import { testAccounts } from './testing.ts';
import { createThreadStore, MAX_THREAD_TURNS, MAX_THREADS, titleFrom } from './threads.ts';

const turn = (prompt: string) => ({ prompt, answer: `root = TextContent("${prompt}")`, tools: ['get_regime'], error: null });

test('titleFrom : première ligne non vide, espaces resserrés, 80 caractères au plus', () => {
  assert.equal(titleFrom('\n  Quel   régime ?\nsuite'), 'Quel régime ?');
  assert.equal(titleFrom('   '), 'New conversation');
  const long = titleFrom('a'.repeat(200));
  assert.equal(long.length, 80);
  assert.ok(long.endsWith('…'));
});

test('store : création idempotente, tours ajoutés, titre tiré de la question, renommage, suppression', () => {
  let clock = Date.parse('2026-12-14T10:00:00Z');
  const store = createThreadStore(mkdtempSync(join(tmpdir(), 'macroadvisor-threads-')), { now: () => (clock += 1_000) });
  const created = store.create('macro', { id: 'fil-000001', origin: 'regime' });
  assert.deepEqual({ title: created.title, origin: created.origin, turns: created.turns }, { title: 'New conversation', origin: 'regime', turns: 0 });
  assert.equal(store.create('macro', { id: 'fil-000001', title: 'autre' }).title, 'New conversation');   // déjà là
  store.appendTurn('macro', 'fil-000001', turn('Pourquoi Surchauffe ?'));
  store.appendTurn('macro', 'fil-000002', turn('Et la zone euro ?'), 'panel');
  const list = store.list('macro');
  assert.deepEqual(list.map((t) => [t.id, t.title, t.turns]), [['fil-000002', 'Et la zone euro ?', 1], ['fil-000001', 'Pourquoi Surchauffe ?', 1]]);
  assert.equal(list[0].preview, 'Et la zone euro ?');
  assert.equal(store.get('macro', 'fil-000001')?.turns[0].tools[0], 'get_regime');
  assert.equal(store.rename('macro', 'fil-000001', '  Régime US  ')?.title, 'Régime US');
  assert.equal(store.rename('macro', 'inconnu-01', 'x'), null);
  assert.equal(store.remove('macro', 'fil-000002'), true);
  assert.equal(store.remove('macro', 'fil-000002'), false);
  assert.deepEqual(store.list('macro').map((t) => t.id), ['fil-000001']);
  assert.deepEqual(store.list('autre-compte'), []);
  assert.throws(() => store.list('../accounts'), /Identifiant invalide/);
});

test('store : fichier 0600 par compte, au plus MAX_THREADS fils et MAX_THREAD_TURNS tours', () => {
  const dir = mkdtempSync(join(tmpdir(), 'macroadvisor-threads-'));
  let clock = 0;
  const store = createThreadStore(dir, { now: () => (clock += 1_000) });
  for (let i = 0; i < MAX_THREAD_TURNS + 5; i++) store.appendTurn('macro', 'long-thread', turn(`q${i}`));
  const thread = store.get('macro', 'long-thread')!;
  assert.equal(thread.turns.length, MAX_THREAD_TURNS);
  assert.equal(thread.turns[0].prompt, 'q5');
  assert.equal(thread.title, 'q0');
  for (let i = 0; i < MAX_THREADS + 3; i++) store.create('macro', { id: `fil-${String(i).padStart(6, '0')}` });
  const ids = store.list('macro').map((t) => t.id);
  assert.equal(ids.length, MAX_THREADS);
  assert.ok(!ids.includes('long-thread'), 'le plus ancien part en premier');
  const file = join(dir, 'macro.json');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).version, 1);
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
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat/threads`;
});
after(() => server.close());

const as = (cookie: string, init: RequestInit = {}) => ({ ...init, headers: { cookie, 'content-type': 'application/json', ...(init.headers ?? {}) } });

test('routes : session exigée ; créer, lister, ouvrir, renommer, supprimer', async () => {
  assert.equal((await fetch(base)).status, 401);
  const created = await fetch(base, as(accounts.cookie, { method: 'POST', body: JSON.stringify({ id: 'fil-alice-1', title: 'Back-test US\nsuite', origin: 'backtest' }) }));
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json().then((t: any) => [t.id, t.title, t.origin]), ['fil-alice-1', 'Back-test US', 'backtest']);
  assert.equal((await fetch(base, as(accounts.cookie, { method: 'POST', body: '{"origin":"ailleurs"}' }))).status, 400);
  const list = await (await fetch(base, as(accounts.cookie))).json() as { threads: { id: string }[] };
  assert.deepEqual(list.threads.map((t) => t.id), ['fil-alice-1']);
  assert.equal((await fetch(`${base}/fil-alice-1`, as(accounts.cookie))).status, 200);
  assert.equal((await fetch(`${base}/..%2Faccounts`, as(accounts.cookie))).status, 404);
  const renamed = await fetch(`${base}/fil-alice-1`, as(accounts.cookie, { method: 'PATCH', body: JSON.stringify({ title: 'Duration US' }) }));
  assert.equal((await renamed.json() as { title: string }).title, 'Duration US');
  assert.equal((await fetch(`${base}/fil-alice-1`, as(accounts.cookie, { method: 'PATCH', body: '{"title":""}' }))).status, 400);
  assert.equal((await fetch(`${base}/fil-alice-1`, as(accounts.cookie, { method: 'DELETE' }))).status, 200);
  assert.equal((await fetch(`${base}/fil-alice-1`, as(accounts.cookie, { method: 'DELETE' }))).status, 404);
});

test('routes : chaque compte ne voit et ne modifie que ses fils', async () => {
  await fetch(base, as(accounts.cookie, { method: 'POST', body: JSON.stringify({ id: 'fil-alice-2' }) }));
  const bobList = await (await fetch(base, as(bobCookie))).json() as { threads: unknown[] };
  assert.deepEqual(bobList.threads, []);
  assert.equal((await fetch(`${base}/fil-alice-2`, as(bobCookie))).status, 404);
  assert.equal((await fetch(`${base}/fil-alice-2`, as(bobCookie, { method: 'DELETE' }))).status, 404);
  assert.equal((await fetch(`${base}/fil-alice-2`, as(accounts.cookie))).status, 200);
});
