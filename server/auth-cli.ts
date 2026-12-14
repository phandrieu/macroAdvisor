// CLI des comptes : liens d'invitation, réinitialisation de mot de passe, liste et désactivation.
//
//   npm run auth -- invite [--days 7] [--note "Ana, desk taux"] [--base https://…]
//   npm run auth -- reset <identifiant> [--days 2]
//   npm run auth -- users
//   npm run auth -- invitations
//   npm run auth -- revoke <id>
//   npm run auth -- disable <identifiant> | enable <identifiant>
//   npm run auth -- token          jeton aléatoire, pour le secret AUTH_FIRST_INVITE
//
// Lit le même fichier que le serveur (ACCOUNTS_FILE). En production :
//   docker compose -f deploy/compose.prod.yml --env-file /srv/macroadvisor/.env exec chat node server/auth-cli.ts invite
// Voir docs/auth.md.

import { parseArgs } from 'node:util';
import { AuthFailure, createAccountStore, DEFAULT_INVITE_DAYS, newToken } from './auth.ts';

/** Lien à ouvrir dans le navigateur : la page d'invitation est une route du front (#join/<jeton>). */
export function inviteLink(base: string, token: string): string {
  return `${base.replace(/\/+$/, '')}/#join/${token}`;
}

export function runCli(argv: string[], out: (line: string) => void = console.log, env = process.env): number {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { days: { type: 'string' }, note: { type: 'string' }, base: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  const [command, arg] = positionals;
  const base = values.base ?? env.PUBLIC_URL ?? 'http://localhost:5173';
  const days = values.days ? Number(values.days) : undefined;
  if (days !== undefined && !(Number.isInteger(days) && days >= 1 && days <= 30)) {
    out('--days : un nombre entier de 1 à 30.');
    return 2;
  }

  if (command === 'token') {
    out(newToken());
    return 0;
  }

  const store = createAccountStore(env.ACCOUNTS_FILE);
  try {
    switch (command) {
      case 'invite': {
        const { token, invitation } = store.createInvitation({ createdBy: 'cli', days, note: values.note });
        out(inviteLink(base, token));
        out(`Usage unique, valable jusqu'au ${invitation.expiresAt} (id ${invitation.id}).`);
        return 0;
      }
      case 'reset': {
        if (!arg) break;
        const { token, invitation } = store.createInvitation({ createdBy: 'cli', kind: 'reset', username: arg, days: days ?? 2 });
        out(inviteLink(base, token));
        out(`Nouveau mot de passe pour ${invitation.username}, lien valable jusqu'au ${invitation.expiresAt}.`);
        return 0;
      }
      case 'users': {
        const accounts = store.accounts();
        if (!accounts.length) out(`Aucun compte dans ${store.file}.`);
        for (const a of accounts) out(`${a.username.padEnd(24)} ${a.disabled ? 'désactivé' : 'actif    '}  créé ${a.createdAt.slice(0, 10)}  invité par ${a.invitedBy ?? '—'}`);
        return 0;
      }
      case 'invitations': {
        const list = store.invitations();
        if (!list.length) out('Aucune invitation.');
        for (const i of list) {
          out(`${i.id}  ${i.kind.padEnd(5)} ${i.status.padEnd(8)} par ${i.createdBy.padEnd(16)} expire ${i.expiresAt.slice(0, 16)}  ${i.usedBy ? `→ ${i.usedBy}` : ''} ${i.note}`.trimEnd());
        }
        return 0;
      }
      case 'revoke':
        if (!arg) break;
        out(store.revokeInvitation(arg) ? `Invitation ${arg} révoquée.` : `Invitation ${arg} introuvable ou plus en attente.`);
        return 0;
      case 'disable':
      case 'enable':
        if (!arg) break;
        if (!store.setDisabled(arg, command === 'disable')) {
          out(`Compte inconnu : ${arg}`);
          return 1;
        }
        out(command === 'disable' ? `${arg} désactivé, ses sessions sont fermées.` : `${arg} réactivé.`);
        return 0;
    }
  } catch (error) {
    if (error instanceof AuthFailure) {
      out(error.message);
      return 1;
    }
    throw error;
  }

  out([
    'Usage : npm run auth -- <commande>',
    `  invite [--days ${DEFAULT_INVITE_DAYS}] [--note TEXTE] [--base URL]   lien de création de compte, usage unique`,
    '  reset <identifiant> [--days 2]                  lien pour choisir un nouveau mot de passe',
    '  users | invitations                             listes',
    '  revoke <id>                                     annule une invitation en attente',
    '  disable <identifiant> | enable <identifiant>    bloque ou rétablit un compte',
    '  token                                           jeton pour AUTH_FIRST_INVITE',
  ].join('\n'));
  return command && !values.help ? 2 : 0;
}

if (import.meta.main) process.exitCode = runCli(process.argv.slice(2));
