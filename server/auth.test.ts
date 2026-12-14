// Tests des comptes : mots de passe, invitations à usage unique, sessions signées, limitation des essais, routes HTTP.
// Fichier de comptes temporaire, base simulée, aucun appel à Claude.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { Db } from '../mcp/tools.ts';
import {
  AuthFailure, createAccountStore, createLimiter, hashPassword, readCookie, SESSION_COOKIE, signSession, tokenHash, verifyPassword, verifySession,
} from './auth.ts';
import { createChatServer } from './chat.ts';

const tempStore = (now?: () => number) => createAccountStore(join(mkdtempSync(join(tmpdir(), 'madv-auth-')), 'accounts.json'), { now });
const PASSWORD = 'correct horse battery';

test('hashPassword / verifyPassword : scrypt salé, bon mot de passe seulement', async () => {
  const hash = await hashPassword(PASSWORD);
  assert.match(hash, /^scrypt\$32768\$8\$1\$/);
  assert.notEqual(hash, await hashPassword(PASSWORD), 'sel différent à chaque fois');
  assert.ok(await verifyPassword(PASSWORD, hash));
  assert.ok(!(await verifyPassword('correct horse battery!', hash)));
  assert.ok(!(await verifyPassword(PASSWORD, 'bcrypt$x')));
});

test('session signée : falsification et expiration refusées', () => {
  const token = signSession('secret', { u: 'ana', v: 1, e: 2_000 });
  assert.deepEqual(verifySession('secret', token, 1_000), { u: 'ana', v: 1, e: 2_000 });
  assert.equal(verifySession('secret', token, 2_000), null, 'expirée');
  assert.equal(verifySession('autre-secret', token, 1_000), null);
  const [, mac] = token.split('.');
  const forged = `${Buffer.from(JSON.stringify({ u: 'admin', v: 1, e: 9e15 })).toString('base64url')}.${mac}`;
  assert.equal(verifySession('secret', forged, 1_000), null);
  assert.equal(verifySession('secret', 'nimporte', 1_000), null);
});

test('fichier des comptes : créé en 0600, jeton jamais stocké en clair', () => {
  const store = tempStore();
  const { token } = store.createInvitation({ createdBy: 'cli', note: 'Ana' });
  const raw = readFileSync(store.file, 'utf8');
  assert.ok(!raw.includes(token));
  assert.ok(raw.includes(tokenHash(token)));
  assert.equal(statSync(store.file).mode & 0o777, 0o600);
});

test('invitation : crée un compte une seule fois, puis connexion', async () => {
  const store = tempStore();
  const { token } = store.createInvitation({ createdBy: 'cli' });
  assert.deepEqual(store.inspectInvitation(token)?.invitedBy, 'cli');
  const account = await store.redeem(token, { username: '  Ana.Lopez ', password: PASSWORD });
  assert.equal(account.username, 'ana.lopez');
  assert.equal(account.invitedBy, 'cli');
  assert.equal(store.inspectInvitation(token), null, 'lien consommé');
  await assert.rejects(store.redeem(token, { username: 'autre', password: PASSWORD }), (e: unknown) => e instanceof AuthFailure && e.code === 'invalid_invite');
  assert.equal((await store.authenticate('ANA.LOPEZ', PASSWORD))?.username, 'ana.lopez');
  assert.equal(await store.authenticate('ana.lopez', 'mauvais mot de passe'), null);
  assert.equal(await store.authenticate('inconnu', PASSWORD), null);
});

test('invitation : identifiant, mot de passe et doublon contrôlés sans consommer le lien', async () => {
  const store = tempStore();
  await store.redeem(store.createInvitation({ createdBy: 'cli' }).token, { username: 'ana', password: PASSWORD });
  const { token } = store.createInvitation({ createdBy: 'ana' });
  const code = (promise: Promise<unknown>) => promise.then(() => 'ok', (e: AuthFailure) => e.code);
  assert.equal(await code(store.redeem(token, { username: 'bob', password: 'court' })), 'weak_password');
  assert.equal(await code(store.redeem(token, { username: 'b', password: PASSWORD })), 'bad_username');
  assert.equal(await code(store.redeem(token, { username: 'ana', password: PASSWORD })), 'username_taken');
  assert.ok(store.inspectInvitation(token), 'le lien reste valable après une erreur de saisie');
  assert.equal((await store.redeem(token, { username: 'bob', password: PASSWORD })).invitedBy, 'ana');
});

test('invitation expirée ou révoquée : refusée', async () => {
  let clock = Date.parse('2026-12-14T00:00:00Z');
  const store = tempStore(() => clock);
  const expiring = store.createInvitation({ createdBy: 'cli', days: 1 });
  const revoked = store.createInvitation({ createdBy: 'cli' });
  assert.ok(store.revokeInvitation(revoked.invitation.id));
  clock += 86_400_000 + 1;
  assert.equal(store.inspectInvitation(expiring.token), null);
  assert.equal(store.inspectInvitation(revoked.token), null);
  assert.deepEqual(store.invitations().map((i) => i.status).sort(), ['expired', 'revoked']);
});

test('reset : change le mot de passe et invalide les anciennes sessions', async () => {
  const store = tempStore();
  const account = await store.redeem(store.createInvitation({ createdBy: 'cli' }).token, { username: 'ana', password: PASSWORD });
  const oldSession = store.issueSession(account);
  assert.equal(store.sessionAccount(oldSession)?.username, 'ana');
  const { token } = store.createInvitation({ createdBy: 'cli', kind: 'reset', username: 'ana' });
  assert.equal(store.inspectInvitation(token)?.kind, 'reset');
  await store.redeem(token, { password: 'un tout nouveau mot de passe' });
  assert.equal(store.sessionAccount(oldSession), null);
  assert.equal(await store.authenticate('ana', PASSWORD), null);
  assert.ok(await store.authenticate('ana', 'un tout nouveau mot de passe'));
  assert.throws(() => store.createInvitation({ createdBy: 'cli', kind: 'reset', username: 'personne' }), AuthFailure);
});

test('compte désactivé : plus de connexion ni de session', async () => {
  const store = tempStore();
  const account = await store.redeem(store.createInvitation({ createdBy: 'cli' }).token, { username: 'ana', password: PASSWORD });
  const session = store.issueSession(account);
  assert.ok(store.setDisabled('ana', true));
  assert.equal(store.sessionAccount(session), null);
  assert.equal(await store.authenticate('ana', PASSWORD), null);
  store.setDisabled('ana', false);
  assert.ok(await store.authenticate('ana', PASSWORD));
});

test('invitations en attente plafonnées pour un compte, pas pour la CLI', async () => {
  const store = tempStore();
  await store.redeem(store.createInvitation({ createdBy: 'cli' }).token, { username: 'ana', password: PASSWORD });
  for (let i = 0; i < 20; i++) store.createInvitation({ createdBy: 'ana' });
  assert.throws(() => store.createInvitation({ createdBy: 'ana' }), (e: unknown) => e instanceof AuthFailure && e.code === 'too_many_invites');
  for (let i = 0; i < 25; i++) store.createInvitation({ createdBy: 'cli' });
});

test('premier compte : AUTH_FIRST_INVITE enregistré une fois, ignoré dès qu’un compte existe', async () => {
  const store = tempStore();
  const token = 'x'.repeat(43);
  assert.equal(store.seedFirstInvite('trop-court'), false);
  assert.equal(store.seedFirstInvite(token), true);
  assert.equal(store.seedFirstInvite(token), false, 'pas de doublon au redémarrage');
  await store.redeem(token, { username: 'ana', password: PASSWORD });
  assert.equal(store.seedFirstInvite('y'.repeat(43)), false);
});

test('limiteur : bloque après max échecs, se libère après la fenêtre ou une réussite', () => {
  let clock = 0;
  const limiter = createLimiter(3, 1_000, () => clock);
  for (let i = 0; i < 3; i++) limiter.fail('k');
  assert.ok(limiter.blocked('k'));
  clock = 1_001;
  assert.ok(!limiter.blocked('k'));
  limiter.fail('k');
  limiter.reset('k');
  assert.ok(!limiter.blocked('k'));
});

// ---------- Routes HTTP ----------

const store = tempStore();
const fakeDb = { pool: {}, readOnly: async () => ({}), callJson: async () => ({}) } as unknown as Db;
const server = createChatServer({ streamTurn: async () => { throw new Error('pas de Claude'); }, db: fakeDb, accounts: store });
let base = '';
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}/api/chat/auth/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const cookieOf = (res: Response) => {
  const value = readCookie(res.headers.get('set-cookie') ?? '', SESSION_COOKIE);
  return value ? `${SESSION_COOKIE}=${value}` : '';
};

test('HTTP : lien d’invitation → compte → cookie HttpOnly → invitations du compte → déconnexion', async () => {
  const { token } = store.createInvitation({ createdBy: 'cli' });
  const inspected = await fetch(`${base}/api/chat/auth/invite?token=${token}`);
  assert.equal(inspected.status, 200);
  assert.equal(((await inspected.json() as any) as any).kind, 'join');

  const created = await post('redeem', { token, username: 'carla', password: PASSWORD });
  assert.equal(created.status, 200);
  const setCookie = created.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.doesNotMatch(setCookie, /Secure/, 'pas de Secure en HTTP local');
  const cookie = cookieOf(created);

  const session = await fetch(`${base}/api/chat/session`, { headers: { cookie } });
  assert.equal((await session.json() as any).user.username, 'carla');

  const invite = await post('invitations', { note: 'Pour Dan' }, { cookie });
  assert.equal(invite.status, 201);
  const { token: danToken, invitation } = (await invite.json()) as any;
  assert.equal(invitation.createdBy, 'carla');
  assert.equal(invitation.status, 'pending');
  assert.ok(!('tokenHash' in invitation));
  const list = await (await fetch(`${base}/api/chat/auth/invitations`, { headers: { cookie } })).json() as any;
  assert.equal(list.invitations[0].note, 'Pour Dan');

  const dan = await post('redeem', { token: danToken, username: 'dan', password: PASSWORD });
  assert.equal(((await dan.json() as any) as any).user.invitedBy, 'carla');

  const out = await post('logout', {}, { cookie });
  assert.match(out.headers.get('set-cookie') ?? '', /Max-Age=0/);
});

test('HTTP : connexion, cookie Secure derrière HTTPS, mauvais mot de passe puis blocage', async () => {
  await store.redeem(store.createInvitation({ createdBy: 'cli' }).token, { username: 'erin', password: PASSWORD });
  const ok = await post('login', { username: 'erin', password: PASSWORD }, { 'x-forwarded-proto': 'https' });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('set-cookie') ?? '', /; Secure/);
  for (let i = 0; i < 8; i++) assert.equal((await post('login', { username: 'erin', password: 'faux mot de passe' })).status, 401);
  assert.equal((await post('login', { username: 'erin', password: PASSWORD })).status, 429, 'bloqué même avec le bon mot de passe');
});

test('HTTP : routes protégées sans session, autre origine refusée, lien invalide', async () => {
  assert.equal((await fetch(`${base}/api/chat/auth/invitations`)).status, 401);
  assert.equal((await post('invitations', {})).status, 401);
  assert.equal((await fetch(`${base}/api/chat/session`)).status, 401);
  assert.equal((await fetch(`${base}/api/chat/session`, { headers: { cookie: `${SESSION_COOKIE}=faux.jeton` } })).status, 401);
  assert.equal((await post('login', { username: 'erin', password: PASSWORD }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(`${base}/api/chat/auth/invite?token=${'z'.repeat(43)}`)).status, 404);
  assert.equal((await post('redeem', { token: 'z'.repeat(43), username: 'zed', password: PASSWORD })).status, 400);
});
