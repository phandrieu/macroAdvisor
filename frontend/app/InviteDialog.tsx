// Inviter un collègue : crée un lien de création de compte à usage unique et liste les invitations envoyées.

import { Check, Copy, Link2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { postAuth } from '../dashboard/api.ts';
import { formatDate } from '../dashboard/format.ts';
import { Dialog, ICON, Segmented } from '../dashboard/ui.tsx';

type Invitation = { id: string; note: string; createdAt: string; expiresAt: string; usedBy: string | null; status: 'pending' | 'used' | 'expired' | 'revoked' };

export const joinLink = (token: string) => `${location.origin}${location.pathname}#join/${token}`;

export function InviteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [list, setList] = useState<Invitation[] | null>(null);
  const [note, setNote] = useState('');
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = () =>
    fetch('api/chat/auth/invitations')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((body: { invitations: Invitation[] }) => setList(body.invitations), () => setList([]));

  useEffect(() => {
    if (!open) return;
    setLink('');
    setError('');
    setCopied(false);
    void refresh();
  }, [open]);

  async function create() {
    setBusy(true);
    setError('');
    try {
      const { token } = await postAuth<{ token: string }>('invitations', { note: note.trim() || undefined, days: Number(days) });
      setLink(joinLink(token));
      setNote('');
      setCopied(false);
      void refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false); // presse-papiers refusé : le lien reste sélectionnable dans le champ
    }
  }

  async function revoke(id: string) {
    await postAuth(`invitations/${id}/revoke`, {}).catch(() => undefined);
    void refresh();
  }

  return (
    <Dialog open={open} onClose={onClose} title="Invite a colleague" subtitle="The link creates one account, once. Send it privately.">
      <div className="invite-form">
        <label>
          Who is it for? <span className="muted">(optional, only you see it)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="e.g. Rates desk, London" />
        </label>
        <div className="invite-row">
          <span className="label">Valid for</span>
          <Segmented label="Valid for" value={days} options={[{ value: '1', label: '1 day' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }] as const} onChange={setDays} />
          <button type="button" className="button primary" onClick={() => void create()} disabled={busy}>
            <Link2 {...ICON} /> {busy ? 'Creating…' : 'Create link'}
          </button>
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        {link && (
          <div className="invite-link">
            <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invitation link" />
            <button type="button" className="button" onClick={() => void copy()}>
              {copied ? <Check {...ICON} /> : <Copy {...ICON} />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
      </div>

      <h3 className="section-title">Your invitations</h3>
      {list === null ? (
        <p className="muted">Loading…</p>
      ) : list.length === 0 ? (
        <p className="muted">None yet. Links you create appear here with their status.</p>
      ) : (
        <ul className="invite-list">
          {list.map((i) => (
            <li key={i.id}>
              <span className={`status ${i.status}`}>{i.status}</span>
              <span className="invite-note">{i.note || <span className="muted">No note</span>}</span>
              <span className="muted num">{i.status === 'used' ? `→ ${i.usedBy}` : i.status === 'pending' ? `until ${formatDate(i.expiresAt, false)}` : formatDate(i.createdAt, false)}</span>
              {i.status === 'pending' && <button type="button" className="link" onClick={() => void revoke(i.id)}>Revoke</button>}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
