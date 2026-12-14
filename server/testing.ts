// Aide aux tests du serveur : un fichier de comptes temporaire avec un compte et son cookie de session.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccountStore, SESSION_COOKIE } from './auth.ts';

export async function testAccounts(username = 'macro', password = 'un-mot-de-passe-long') {
  const dir = mkdtempSync(join(tmpdir(), 'macroadvisor-auth-'));
  const store = createAccountStore(join(dir, 'accounts.json'));
  const { token } = store.createInvitation({ createdBy: 'cli' });
  const account = await store.redeem(token, { username, password });
  return { store, dir, username, password, cookie: `${SESSION_COOKIE}=${store.issueSession(account)}` };
}
