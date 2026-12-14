// Tests de la CLI des comptes, sur un fichier temporaire.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createAccountStore } from './auth.ts';
import { inviteLink, runCli } from './auth-cli.ts';

const setup = () => {
  const env = { ACCOUNTS_FILE: join(mkdtempSync(join(tmpdir(), 'madv-cli-')), 'accounts.json'), PUBLIC_URL: 'https://example.test/' };
  const lines: string[] = [];
  const run = (...args: string[]) => {
    lines.length = 0;
    return runCli(args, (line) => lines.push(line), env);
  };
  return { env, lines, run };
};

test('inviteLink : route #join du front, sans double barre', () => {
  assert.equal(inviteLink('https://example.test/', 'abc'), 'https://example.test/#join/abc');
});

test('invite : lien utilisable une fois, puis le compte apparaît dans users', async () => {
  const { env, lines, run } = setup();
  assert.equal(run('invite', '--note', 'Ana', '--days', '3'), 0);
  const token = /#join\/([\w-]+)$/.exec(lines[0])?.[1];
  assert.ok(token, lines[0]);
  assert.ok(lines[0].startsWith('https://example.test/#join/'));
  const store = createAccountStore(env.ACCOUNTS_FILE);
  await store.redeem(token, { username: 'ana', password: 'un-mot-de-passe-long' });
  run('users');
  assert.match(lines[0], /^ana\s+actif/);
  run('invitations');
  assert.match(lines[0], /used/);
  assert.match(lines[0], /→ ana/);
});

test('reset, disable, enable, revoke : messages et codes de sortie', async () => {
  const { env, lines, run } = setup();
  assert.equal(run('reset', 'personne'), 1);
  assert.match(lines[0], /Compte inconnu/);
  const store = createAccountStore(env.ACCOUNTS_FILE);
  await store.redeem(store.createInvitation({ createdBy: 'cli' }).token, { username: 'ana', password: 'un-mot-de-passe-long' });
  assert.equal(run('reset', 'ana'), 0);
  assert.match(lines[1], /Nouveau mot de passe pour ana/);
  assert.equal(run('disable', 'ana'), 0);
  assert.equal(store.account('ana')?.disabled, true);
  assert.equal(run('enable', 'ana'), 0);
  assert.equal(store.account('ana')?.disabled, false);
  const { invitation } = store.createInvitation({ createdBy: 'cli' });
  run('revoke', invitation.id);
  assert.match(lines[0], /révoquée/);
});

test('arguments invalides : aide et code 2', () => {
  const { lines, run } = setup();
  assert.equal(run('invite', '--days', '90'), 2);
  assert.equal(run('nimporte'), 2);
  assert.match(lines[0], /Usage/);
  assert.equal(run('token'), 0);
  assert.equal(lines[0].length, 43);
});
