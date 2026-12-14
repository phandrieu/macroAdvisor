// Comptes du site : identifiant et mot de passe, invitations à usage unique, session par cookie signé.
//
// Les comptes vivent dans un fichier JSON (ACCOUNTS_FILE, data/local/accounts.json par défaut), réécrit
// de façon atomique, droits 0600. La base reste en lecture seule pour le serveur : aucun compte n'y est écrit.
//
// - Mot de passe : scrypt (sel aléatoire de 16 octets), comparaison en temps constant.
// - Invitation : jeton aléatoire de 32 octets dans le lien (#join/<jeton>) ; seul son SHA-256 est stocké.
//   Une invitation « join » crée un compte ; une invitation « reset » change le mot de passe d'un compte.
// - Session : cookie HttpOnly signé HMAC-SHA256 (identifiant, version de session, expiration).
//   Changer de mot de passe ou désactiver un compte incrémente la version : les anciens cookies ne valent plus rien.
//
// Routes (sous /api/chat pour passer par la règle Caddy existante) : voir handleAuth. Voir docs/auth.md.

import { createHash, createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type http from 'node:http';
import { dirname } from 'node:path';
import { z } from 'zod';

export const AUTH_PREFIX = '/api/chat/auth';
export const SESSION_COOKIE = 'madv_session';
export const SESSION_DAYS = 7;
export const MIN_PASSWORD = 12;
export const MAX_PENDING_INVITES = 20;
export const DEFAULT_INVITE_DAYS = 7;
export const MAX_INVITE_DAYS = 30;
export const DEFAULT_ACCOUNTS_FILE = 'data/local/accounts.json';

const SCRYPT = { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;
const scrypt = (password: string, salt: Buffer, length: number, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scryptCallback(password, salt, length, options, (error, key) => (error ? reject(error) : resolve(key))));

// ---------- Données ----------

export type Account = {
  username: string;
  passwordHash: string;
  createdAt: string;
  invitedBy: string | null;
  disabled: boolean;
  sessionVersion: number;
};

export type Invitation = {
  id: string;
  tokenHash: string;
  kind: 'join' | 'reset';
  /** Pour une invitation « reset » : le compte dont le mot de passe sera changé. */
  username: string | null;
  createdBy: string;
  note: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  usedBy: string | null;
  revokedAt: string | null;
};

type StoreData = { version: 1; secret: string; accounts: Account[]; invitations: Invitation[] };

export const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `Le mot de passe fait ${MIN_PASSWORD} caractères au moins.`;
  if (password.length > 200) return 'Mot de passe trop long (200 caractères au plus).';
  return null;
}

// ---------- Mots de passe ----------

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 32, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const key = await scrypt(password, Buffer.from(salt, 'base64url'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// Calculé une fois : un identifiant inconnu coûte autant qu'un mauvais mot de passe.
let dummyHash: Promise<string> | null = null;

// ---------- Jetons ----------

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

type SessionPayload = { u: string; v: number; e: number };

export function signSession(secret: string, payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${mac}`;
}

export function verifySession(secret: string, token: string, now = Date.now()): SessionPayload | null {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = createHmac('sha256', secret).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (typeof payload.u !== 'string' || typeof payload.v !== 'number' || typeof payload.e !== 'number') return null;
    return payload.e > now ? payload : null;
  } catch {
    return null;
  }
}

// ---------- Fichier des comptes ----------

export type AuthError = 'invalid_invite' | 'username_taken' | 'bad_username' | 'weak_password' | 'unknown_user' | 'too_many_invites';

export class AuthFailure extends Error {
  readonly code: AuthError;
  constructor(code: AuthError, message: string) {
    super(message);
    this.code = code;
  }
}

export type InvitationView = Omit<Invitation, 'tokenHash'> & { status: 'pending' | 'used' | 'expired' | 'revoked' };

function view(invitation: Invitation, now: number): InvitationView {
  const { tokenHash: _hidden, ...rest } = invitation;
  const status = invitation.usedAt ? 'used' : invitation.revokedAt ? 'revoked' : Date.parse(invitation.expiresAt) <= now ? 'expired' : 'pending';
  return { ...rest, status };
}

/**
 * Accès au fichier des comptes. Chaque opération relit le fichier puis le réécrit en entier :
 * la CLI et le serveur peuvent donc s'en servir en même temps (le fichier ne contient que quelques comptes).
 */
export function createAccountStore(file = process.env.ACCOUNTS_FILE ?? DEFAULT_ACCOUNTS_FILE, options: { now?: () => number } = {}) {
  const now = options.now ?? Date.now;

  function read(): StoreData {
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as StoreData;
      if (data.version === 1 && typeof data.secret === 'string' && Array.isArray(data.accounts) && Array.isArray(data.invitations)) return data;
      throw new Error(`Fichier des comptes illisible : ${file}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const fresh: StoreData = { version: 1, secret: randomBytes(32).toString('base64url'), accounts: [], invitations: [] };
      write(fresh);
      return fresh;
    }
  }

  function write(data: StoreData) {
    mkdirSync(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    chmodSync(temp, 0o600);
    renameSync(temp, file);
  }

  function mutate<T>(change: (data: StoreData) => T): T {
    const data = read();
    const result = change(data);
    write(data);
    return result;
  }

  const findValid = (data: StoreData, token: string) => {
    const hash = tokenHash(token);
    const invitation = data.invitations.find((item) => item.tokenHash === hash);
    return invitation && view(invitation, now()).status === 'pending' ? invitation : undefined;
  };

  return {
    file,
    secret: () => read().secret,

    accounts: () => read().accounts.map(({ passwordHash: _hidden, ...account }) => account),
    account: (username: string) => read().accounts.find((a) => a.username === normalizeUsername(username)),

    /** Crée une invitation. `token` permet d'enregistrer un jeton fourni (premier compte, AUTH_FIRST_INVITE). */
    createInvitation(input: { createdBy: string; days?: number; note?: string; kind?: 'join' | 'reset'; username?: string; token?: string }) {
      const token = input.token ?? newToken();
      const days = Math.min(MAX_INVITE_DAYS, Math.max(1, Math.round(input.days ?? DEFAULT_INVITE_DAYS)));
      return mutate((data) => {
        const kind = input.kind ?? 'join';
        let username: string | null = null;
        if (kind === 'reset') {
          username = normalizeUsername(input.username ?? '');
          if (!data.accounts.some((a) => a.username === username)) throw new AuthFailure('unknown_user', `Compte inconnu : ${username}`);
        }
        if (input.createdBy !== 'cli') {
          const pending = data.invitations.filter((i) => i.createdBy === input.createdBy && view(i, now()).status === 'pending').length;
          if (pending >= MAX_PENDING_INVITES) throw new AuthFailure('too_many_invites', `${MAX_PENDING_INVITES} invitations en attente au plus.`);
        }
        const invitation: Invitation = {
          id: randomBytes(6).toString('hex'),
          tokenHash: tokenHash(token),
          kind,
          username,
          createdBy: input.createdBy,
          note: (input.note ?? '').slice(0, 120),
          createdAt: new Date(now()).toISOString(),
          expiresAt: new Date(now() + days * 86_400_000).toISOString(),
          usedAt: null,
          usedBy: null,
          revokedAt: null,
        };
        data.invitations.push(invitation);
        return { token, invitation: view(invitation, now()) };
      });
    },

    /** Ce que la page d'invitation affiche : qui invite, pour quoi, jusqu'à quand. null si le lien ne vaut plus rien. */
    inspectInvitation(token: string) {
      const invitation = findValid(read(), token);
      return invitation ? { kind: invitation.kind, username: invitation.username, invitedBy: invitation.createdBy, expiresAt: invitation.expiresAt } : null;
    },

    invitations: (createdBy?: string) =>
      read().invitations.filter((i) => !createdBy || i.createdBy === createdBy).map((i) => view(i, now())).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),

    revokeInvitation(id: string, by?: string): boolean {
      return mutate((data) => {
        const invitation = data.invitations.find((i) => i.id === id && (!by || i.createdBy === by));
        if (!invitation || view(invitation, now()).status !== 'pending') return false;
        invitation.revokedAt = new Date(now()).toISOString();
        return true;
      });
    },

    /** Utilise une invitation : crée le compte (join) ou change le mot de passe (reset). Le lien ne sert qu'une fois. */
    async redeem(token: string, input: { username?: string; password: string }): Promise<Account> {
      const problem = passwordProblem(input.password);
      if (problem) throw new AuthFailure('weak_password', problem);
      const passwordHash = await hashPassword(input.password); // hors de mutate : le fichier n'est pas tenu pendant scrypt
      return mutate((data) => {
        const invitation = findValid(data, token);
        if (!invitation) throw new AuthFailure('invalid_invite', 'Ce lien a déjà servi, a expiré ou a été révoqué.');
        const stamp = new Date(now()).toISOString();
        let account: Account;
        if (invitation.kind === 'reset') {
          const found = data.accounts.find((a) => a.username === invitation.username);
          if (!found) throw new AuthFailure('unknown_user', 'Ce compte n’existe plus.');
          found.passwordHash = passwordHash;
          found.sessionVersion += 1;
          account = found;
        } else {
          const username = normalizeUsername(input.username ?? '');
          if (!USERNAME.test(username)) throw new AuthFailure('bad_username', 'Identifiant : 3 à 32 caractères, lettres minuscules, chiffres, point, tiret ou souligné.');
          if (data.accounts.some((a) => a.username === username)) throw new AuthFailure('username_taken', 'Cet identifiant est déjà pris.');
          account = { username, passwordHash, createdAt: stamp, invitedBy: invitation.createdBy, disabled: false, sessionVersion: 1 };
          data.accounts.push(account);
        }
        invitation.usedAt = stamp;
        invitation.usedBy = account.username;
        return account;
      });
    },

    /** Vérifie identifiant et mot de passe. Même durée de calcul si l'identifiant n'existe pas. */
    async authenticate(username: string, password: string): Promise<Account | null> {
      const account = read().accounts.find((a) => a.username === normalizeUsername(username));
      dummyHash ??= hashPassword('mot-de-passe-factice');
      const ok = await verifyPassword(password, account?.passwordHash ?? (await dummyHash));
      return ok && account && !account.disabled ? account : null;
    },

    setDisabled(username: string, disabled: boolean): boolean {
      return mutate((data) => {
        const account = data.accounts.find((a) => a.username === normalizeUsername(username));
        if (!account) return false;
        account.disabled = disabled;
        account.sessionVersion += 1;
        return true;
      });
    },

    issueSession(account: Account): string {
      return signSession(read().secret, { u: account.username, v: account.sessionVersion, e: now() + SESSION_DAYS * 86_400_000 });
    },

    /** Compte associé à un cookie de session, s'il est encore valable. */
    sessionAccount(token: string | undefined): Account | null {
      if (!token) return null;
      const data = read();
      const payload = verifySession(data.secret, token, now());
      if (!payload) return null;
      const account = data.accounts.find((a) => a.username === payload.u);
      return account && !account.disabled && account.sessionVersion === payload.v ? account : null;
    },

    /**
     * Premier compte en production : enregistre le jeton fourni (secret AUTH_FIRST_INVITE) comme invitation,
     * tant qu'aucun compte n'existe et qu'il n'est pas déjà enregistré. Sans effet ensuite.
     */
    seedFirstInvite(token: string | undefined): boolean {
      if (!token || token.length < 32) return false;
      const data = read();
      if (data.accounts.length > 0 || data.invitations.some((i) => i.tokenHash === tokenHash(token))) return false;
      this.createInvitation({ createdBy: 'cli', token, days: MAX_INVITE_DAYS, note: 'Premier compte (AUTH_FIRST_INVITE)' });
      return true;
    },
  };
}

export type AccountStore = ReturnType<typeof createAccountStore>;

// ---------- Limitation des essais ----------

/** Au plus `max` échecs par clé (adresse, identifiant) sur `windowMs` ; au-delà, on refuse sans vérifier. */
export function createLimiter(max = 8, windowMs = 15 * 60_000, now = Date.now) {
  const failures = new Map<string, number[]>();
  const recent = (key: string) => (failures.get(key) ?? []).filter((t) => now() - t < windowMs);
  return {
    blocked: (key: string) => recent(key).length >= max,
    fail(key: string) {
      failures.set(key, [...recent(key), now()]);
      if (failures.size > 10_000) failures.clear(); // borne la mémoire
    },
    reset: (key: string) => void failures.delete(key),
  };
}

// ---------- HTTP ----------

export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

/** Derrière Caddy, la requête arrive en HTTP avec X-Forwarded-Proto: https. */
const isHttps = (req: http.IncomingMessage) => req.headers['x-forwarded-proto'] === 'https' || process.env.COOKIE_SECURE === '1';

export function sessionCookie(req: http.IncomingMessage, value: string | null): string {
  const secure = isHttps(req) ? '; Secure' : '';
  if (value === null) return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure}`;
}

/** Refuse une requête qui modifie quelque chose depuis une autre origine (en plus de SameSite=Lax). */
export function sameOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // outils en ligne de commande, navigateurs anciens : le cookie SameSite suffit
  const host = req.headers['x-forwarded-host'] ?? req.headers.host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const Login = z.object({ username: z.string().min(1).max(64), password: z.string().min(1).max(200) });
const Redeem = z.object({ token: z.string().min(20).max(100), username: z.string().max(64).optional(), password: z.string().max(200) });
const NewInvite = z.object({ note: z.string().max(120).optional(), days: z.number().int().min(1).max(MAX_INVITE_DAYS).optional() });

type Json = (res: http.ServerResponse, status: number, body: unknown, headers?: Record<string, string>) => void;

export const publicAccount = (account: Account) => ({ username: account.username, invitedBy: account.invitedBy, createdAt: account.createdAt });

/**
 * Routes publiques ou authentifiées du compte, sous AUTH_PREFIX.
 *   POST login {username,password}   POST logout
 *   GET  invite?token=…               POST redeem {token, username?, password}
 *   GET  invitations                  POST invitations {note?, days?}   POST invitations/<id>/revoke
 * Renvoie false si la route est inconnue.
 */
export function handleAuth(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  context: { store: AccountStore; limiter: ReturnType<typeof createLimiter>; json: Json; readBody: (req: http.IncomingMessage) => Promise<string | null> },
): boolean {
  const { store, limiter, json, readBody } = context;
  const url = new URL(req.url ?? '/', 'http://localhost');
  const route = url.pathname.slice(AUTH_PREFIX.length);
  const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();

  const body = async <T>(schema: z.ZodType<T>): Promise<T | null> => {
    const raw = await readBody(req);
    if (raw === null) return null;
    try {
      return schema.parse(JSON.parse(raw || '{}'));
    } catch {
      return null;
    }
  };
  const run = (work: () => Promise<void>) =>
    void work().catch((error) => {
      if (error instanceof AuthFailure) return json(res, 400, { error: error.code, message: error.message });
      console.error('[auth]', error instanceof Error ? error.message : error);
      if (!res.headersSent) json(res, 500, { error: 'internal', message: 'Erreur interne.' });
    });

  if (req.method === 'POST' && !sameOrigin(req)) {
    json(res, 403, { error: 'origin', message: 'Origine refusée.' });
    return true;
  }

  if (req.method === 'POST' && route === '/login') {
    run(async () => {
      const input = await body(Login);
      if (!input) return json(res, 400, { error: 'invalid', message: 'Identifiant et mot de passe attendus.' });
      const keys = [`ip:${ip}`, `user:${normalizeUsername(input.username)}`];
      if (keys.some(limiter.blocked)) return json(res, 429, { error: 'rate_limited', message: 'Trop d’essais : réessayez dans quelques minutes.' });
      const account = await store.authenticate(input.username, input.password);
      if (!account) {
        keys.forEach(limiter.fail);
        return json(res, 401, { error: 'bad_credentials', message: 'Identifiant ou mot de passe incorrect.' });
      }
      keys.forEach(limiter.reset);
      json(res, 200, { user: publicAccount(account) }, { 'Set-Cookie': sessionCookie(req, store.issueSession(account)) });
    });
    return true;
  }

  if (req.method === 'POST' && route === '/logout') {
    json(res, 200, { status: 'ok' }, { 'Set-Cookie': sessionCookie(req, null) });
    return true;
  }

  if (req.method === 'GET' && route === '/invite') {
    const token = url.searchParams.get('token') ?? '';
    if (limiter.blocked(`invite:${ip}`)) {
      json(res, 429, { error: 'rate_limited', message: 'Trop d’essais : réessayez dans quelques minutes.' });
      return true;
    }
    const invitation = token ? store.inspectInvitation(token) : null;
    if (!invitation) limiter.fail(`invite:${ip}`);
    json(res, invitation ? 200 : 404, invitation ?? { error: 'invalid_invite', message: 'Ce lien a déjà servi, a expiré ou a été révoqué.' });
    return true;
  }

  if (req.method === 'POST' && route === '/redeem') {
    run(async () => {
      const input = await body(Redeem);
      if (!input) return json(res, 400, { error: 'invalid', message: 'Lien, identifiant et mot de passe attendus.' });
      if (limiter.blocked(`invite:${ip}`)) return json(res, 429, { error: 'rate_limited', message: 'Trop d’essais : réessayez dans quelques minutes.' });
      try {
        const account = await store.redeem(input.token, { username: input.username, password: input.password });
        json(res, 200, { user: publicAccount(account) }, { 'Set-Cookie': sessionCookie(req, store.issueSession(account)) });
      } catch (error) {
        if (error instanceof AuthFailure && error.code === 'invalid_invite') limiter.fail(`invite:${ip}`);
        throw error;
      }
    });
    return true;
  }

  // Le reste exige une session.
  if (route.startsWith('/invitations')) {
    const account = store.sessionAccount(readCookie(req.headers.cookie, SESSION_COOKIE));
    if (!account) {
      json(res, 401, { error: 'unauthenticated', message: 'Connectez-vous.' });
      return true;
    }
    if (req.method === 'GET' && route === '/invitations') {
      json(res, 200, { invitations: store.invitations(account.username) });
      return true;
    }
    if (req.method === 'POST' && route === '/invitations') {
      run(async () => {
        const input = await body(NewInvite);
        if (!input) return json(res, 400, { error: 'invalid', message: 'Note (120 caractères) et durée en jours attendues.' });
        const { token, invitation } = store.createInvitation({ createdBy: account.username, note: input.note, days: input.days });
        json(res, 201, { token, invitation });
      });
      return true;
    }
    const revoke = /^\/invitations\/([a-f0-9]{12})\/revoke$/.exec(route);
    if (req.method === 'POST' && revoke) {
      const ok = store.revokeInvitation(revoke[1], account.username);
      json(res, ok ? 200 : 404, ok ? { status: 'ok' } : { error: 'not_found', message: 'Invitation introuvable ou déjà utilisée.' });
      return true;
    }
  }
  return false;
}
