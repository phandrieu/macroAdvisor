// Connexion et création de compte. Le formulaire de connexion protège toute l'application (Desk et Assistant) ;
// la page #join/<jeton> crée un compte (ou change un mot de passe) à partir d'un lien d'invitation.

import { ArrowRight } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { postAuth, useAuth, type User } from '../dashboard/api.ts';
import { formatDate } from '../dashboard/format.ts';
import { ICON } from '../dashboard/ui.tsx';
import { BrandMark } from './Rail.tsx';

const MIN_PASSWORD = 12;

/** Affiche `children` une fois connecté ; sinon le formulaire de connexion ou la page d'invitation. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { status, check } = useAuth();
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    void check();
    const onHash = () => setHash(location.hash);
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, [check]);

  const join = /^#join\/([\w-]{20,100})$/.exec(hash);
  if (join) return <Join token={join[1]} />;
  if (status === 'checking') return <div className="auth-shell" aria-busy="true" />;
  if (status === 'signed-out') return <Login />;
  return <>{children}</>;
}

function Shell({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div className="auth-shell">
      <section className="auth-aside">
        <p className="brand"><BrandMark /> macroAdvisor</p>
        {aside}
        <div className="auth-foot">
          <CurveMark />
          <p>Point-in-time rates and macro series · read-only agent · accounts by invitation</p>
        </div>
      </section>
      <main className="auth-panel">{children}</main>
    </div>
  );
}

/** Marque graphique : une courbe des taux tracée d'un trait, dans l'esprit du site. */
function CurveMark() {
  return (
    <svg className="curve-mark" viewBox="0 0 320 120" aria-hidden="true">
      <path d="M4 104 C 40 70, 70 58, 110 52 S 190 40, 230 36 S 290 30, 316 28" />
      {[4, 56, 110, 170, 230, 316].map((x, i) => (
        <circle key={x} cx={x} cy={[104, 63, 52, 43, 36, 28][i]} r={2.5} />
      ))}
    </svg>
  );
}

function Login() {
  const signedIn = useAuth((s) => s.signedIn);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const { user } = await postAuth<{ user: User }>('login', { username: form.get('username'), password: form.get('password') });
      signedIn(user);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell aside={<p className="auth-lede">Rates and macro series as they were known, the moment they became known.</p>}>
      <form className="auth-form" onSubmit={submit}>
        <h1>Sign in</h1>
        <p className="muted">Accounts are by invitation. Ask a colleague for a link.</p>
        <label>
          User name
          <input name="username" autoComplete="username" required autoFocus spellCheck={false} />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'} <ArrowRight {...ICON} />
        </button>
      </form>
    </Shell>
  );
}

type InviteInfo = { kind: 'join' | 'reset'; username: string | null; invitedBy: string; expiresAt: string };

function Join({ token }: { token: string }) {
  const signedIn = useAuth((s) => s.signedIn);
  const [info, setInfo] = useState<InviteInfo | null | 'loading' | 'down'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setInfo('loading');
    // 404 = lien invalide ; toute autre erreur (serveur arrêté, proxy en 502…) = serveur injoignable, le lien reste valable.
    fetch(`api/chat/auth/invite?token=${encodeURIComponent(token)}`)
      .then(async (res) => (res.ok ? setInfo((await res.json()) as InviteInfo) : setInfo(res.status === 404 ? null : 'down')))
      .catch(() => setInfo('down'));
  }, [token, attempt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (password !== form.get('confirm')) return setError('The two passwords differ.');
    setBusy(true);
    setError('');
    try {
      const { user } = await postAuth<{ user: User }>('redeem', { token, username: form.get('username') ?? undefined, password });
      history.replaceState(null, '', `${location.pathname}#dashboard`); // le lien ne sert plus : on l'enlève de la barre d'adresse
      dispatchEvent(new HashChangeEvent('hashchange'));
      signedIn(user);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (info === 'loading') return <Shell aside={null}><div className="auth-form" aria-busy="true" /></Shell>;
  if (info === 'down') {
    return (
      <Shell aside={<p className="auth-lede">Your invitation is still valid.</p>}>
        <div className="auth-form">
          <h1>The server is not answering</h1>
          <p className="muted">The account server could not be reached, so the link could not be checked. It has not been used. Try again in a moment.</p>
          <button type="button" className="button primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </div>
      </Shell>
    );
  }
  if (!info) {
    return (
      <Shell aside={<p className="auth-lede">Invitation links work once and expire.</p>}>
        <div className="auth-form">
          <h1>This link no longer works</h1>
          <p className="muted">It was already used, it expired, or it was revoked. Ask the person who invited you for a new one.</p>
          <a className="button" href="#dashboard">Go to sign in</a>
        </div>
      </Shell>
    );
  }

  const reset = info.kind === 'reset';
  return (
    <Shell aside={<p className="auth-lede">{reset ? 'Choose a new password.' : <>You were invited by <strong>{info.invitedBy === 'cli' ? 'an administrator' : info.invitedBy}</strong>.</>}</p>}>
      <form className="auth-form" onSubmit={submit}>
        <h1>{reset ? `New password for ${info.username}` : 'Create your account'}</h1>
        <p className="muted">This link works once, until {formatDate(info.expiresAt)}.</p>
        {!reset && (
          <label>
            User name
            <input name="username" autoComplete="username" required autoFocus spellCheck={false} pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,31}" minLength={3} maxLength={32} />
            <span className="hint">3 to 32 characters: letters, digits, dot, dash or underscore.</span>
          </label>
        )}
        <label>
          Password
          <input name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} autoFocus={reset} />
          <span className="hint">At least {MIN_PASSWORD} characters. A short sentence works well.</span>
        </label>
        <label>
          Confirm password
          <input name="confirm" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? 'Saving…' : reset ? 'Save password' : 'Create account'} <ArrowRight {...ICON} />
        </button>
      </form>
    </Shell>
  );
}
