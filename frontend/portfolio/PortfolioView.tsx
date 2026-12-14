// Vue « Portfolio » (#portfolio, #portfolio?id=…) : saisir les ISIN auxquels on est exposé, voir l'aperçu
// (lignes, parts, répartition par zone d'enregistrement, régime et vues du moteur pour chaque zone), demander l'avis
// de l'agent, et enregistrer ses portefeuilles préférés sur le compte (server/portfolios.ts).
// De haut en bas : en-tête (nom, favori, enregistrer), saisie et portefeuilles enregistrés, chiffres clés, lignes,
// exposition au régime, avis de l'agent. Aucune donnée d'instrument : la base ne connaît pas les ISIN.
// La vue déclare au volet agent le portefeuille ouvert (useScreenContext).

import { FilePlus2, Plus, RotateCcw, Save, Sparkles, Star, Trash2, TriangleAlert, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import { askAgent, useScreenContext } from '../agent/store.ts';
import { newThreadId } from '../agent/model.ts';
import { ICON, Skeleton, SMALL_ICON } from '../dashboard/ui.tsx';
import { ScoreBar } from '../regime/parts.tsx';
import { useRegime } from '../regime/api.ts';
import { quadrantName, signedScore, type Regime } from '../regime/model.ts';
import { deletePortfolio, getPortfolio, patchPortfolio, PortfolioError, savePortfolio, usePortfolios } from './api.ts';
import { FUND_DOMICILES, isinZone } from './isin.ts';
import {
  advicePrompt, formatShare, formatWeight, fundDomiciled, MAX_LABEL, MAX_NAME, MAX_POSITIONS, mergePositions, parsePortfolioHash,
  parsePositions, parseWeight, portfolioHash, screenDetail, shares, ZONE_LABELS, zoneBreakdown,
  type ParseIssue, type Portfolio, type Position,
} from './model.ts';
import './portfolio.css';

// Le rendu des réponses de l'agent (OpenUI) n'est chargé qu'à la première ouverture de la vue.
const PortfolioAdvice = lazy(() => import('./PortfolioAdvice.tsx').then((m) => ({ default: m.PortfolioAdvice })));

/** Portefeuille affiché : enregistré (savedId) ou brouillon. */
type Draft = Omit<Portfolio, 'id' | 'createdAt' | 'updatedAt'> & { savedId: string | null; updatedAt: string | null };

const emptyDraft = (): Draft => ({
  savedId: null, name: '', favorite: false, positions: [], adviceThreadId: newThreadId('portfolio'), adviceSignature: null, updatedAt: null,
});
const fromPortfolio = (p: Portfolio): Draft => ({
  savedId: p.id, name: p.name, favorite: p.favorite, positions: p.positions,
  adviceThreadId: p.adviceThreadId ?? newThreadId('portfolio'), adviceSignature: p.adviceSignature, updatedAt: p.updatedAt,
});

function useHashId(): string | null {
  const [id, setId] = useState(() => parsePortfolioHash(location.hash));
  useEffect(() => {
    const onHash = () => setId(parsePortfolioHash(location.hash));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  return id;
}

const open = (id: string | null) => {
  location.hash = portfolioHash(id);
};

export function PortfolioView() {
  const hashId = useHashId();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<'ready' | 'loading' | 'saving' | 'error'>('ready');
  const [error, setError] = useState<string | null>(null);
  const saved = usePortfolios();
  const regime = useRegime(null);

  useEffect(() => {
    void usePortfolios.getState().refresh();
  }, []);

  // L'adresse choisit le portefeuille : #portfolio?id=… le relit sur le compte, #portfolio ouvre un brouillon vide
  // (sauf si le brouillon affiché vient d'être enregistré sous cet identifiant).
  useEffect(() => {
    if (hashId === null) {
      setDraft((d) => (d.savedId === null ? d : emptyDraft()));
      setDirty(false);
      return;
    }
    if (draft.savedId === hashId) return;
    let alive = true;
    setStatus('loading');
    setError(null);
    getPortfolio(hashId).then(
      (p) => alive && (setDraft(fromPortfolio(p)), setDirty(false), setStatus('ready')),
      (e: unknown) => alive && (setStatus('error'), setError(e instanceof PortfolioError && e.status === 404 ? 'This portfolio no longer exists on your account.' : e instanceof Error ? e.message : 'The portfolio could not be loaded.')),
    );
    return () => {
      alive = false;
    };
  }, [hashId]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  const save = async () => {
    setStatus('saving');
    setError(null);
    try {
      const p = await savePortfolio({
        ...(draft.savedId ? { id: draft.savedId } : {}),
        name: draft.name || 'Untitled portfolio', favorite: draft.favorite, positions: draft.positions,
        adviceThreadId: draft.adviceThreadId, adviceSignature: draft.adviceSignature,
      });
      usePortfolios.getState().upsert(p);
      setDraft(fromPortfolio(p));
      setDirty(false);
      setStatus('ready');
      if (hashId !== p.id) open(p.id);
    } catch (e) {
      setStatus('error');
      setError(e instanceof Error ? e.message : 'The portfolio could not be saved.');
    }
  };

  /** Change un champ déjà enregistré (favori, fil d'avis) sans toucher aux autres modifications en cours. */
  const patchSaved = async (id: string, patch: Parameters<typeof patchPortfolio>[1]) => {
    try {
      const p = await patchPortfolio(id, patch);
      usePortfolios.getState().upsert(p);
      setDraft((d) => (d.savedId === id ? { ...d, ...patch, updatedAt: p.updatedAt } : d));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The change could not be saved.');
    }
  };

  const toggleFavorite = () => {
    if (draft.savedId) void patchSaved(draft.savedId, { favorite: !draft.favorite });
    else edit({ favorite: !draft.favorite });
  };

  const remove = async (id: string, name: string) => {
    if (!confirm(`Delete the portfolio “${name}” from your account?`)) return;
    try {
      await deletePortfolio(id);
      usePortfolios.getState().drop(id);
      if (draft.savedId === id) {
        setDraft(emptyDraft());
        setDirty(false);
        open(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The portfolio could not be deleted.');
    }
  };

  const newPortfolio = () => {
    if (dirty && draft.positions.length > 0 && !confirm('Discard the unsaved changes to this portfolio?')) return;
    setDraft(emptyDraft());
    setDirty(false);
    open(null);
  };

  const detail = screenDetail(draft.name, draft.positions);
  useScreenContext({ origin: 'portfolio', label: 'Portfolio', detail });

  return (
    <div className="portfolio-page" aria-busy={status === 'loading' || status === 'saving'}>
      <header className="desk-head">
        <div className="desk-title pf-title">
          <p className="eyebrow">Exposure</p>
          <div className="pf-name">
            <input
              value={draft.name}
              maxLength={MAX_NAME}
              placeholder="Untitled portfolio"
              aria-label="Portfolio name"
              onChange={(e) => edit({ name: e.target.value })}
            />
            <button
              type="button"
              className={`icon-button${draft.favorite ? ' on' : ''}`}
              aria-pressed={draft.favorite}
              aria-label={draft.favorite ? 'Remove from favourites' : 'Add to favourites'}
              title={draft.favorite ? 'Favourite: listed first' : 'Mark as favourite'}
              onClick={toggleFavorite}
            >
              <Star {...ICON} fill={draft.favorite ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
          </div>
          <p className="desk-meta">
            <span><span className="num">{draft.positions.length}</span> position{draft.positions.length === 1 ? '' : 's'}</span>
            <span aria-hidden="true">·</span>
            <span>{status === 'saving' ? 'Saving…' : draft.savedId ? (dirty ? 'Unsaved changes' : 'Saved to your account') : 'Draft, not saved'}</span>
          </p>
        </div>
        <div className="desk-actions">
          <button type="button" className="button quiet" onClick={newPortfolio}>
            <FilePlus2 {...ICON} aria-hidden="true" /> New
          </button>
          <button type="button" className="button" disabled={draft.positions.length === 0} onClick={() => askAgent(advicePrompt(draft.name, draft.positions))} title="Open the agent panel with this portfolio">
            <Sparkles {...ICON} aria-hidden="true" /> Ask Claude
          </button>
          <button type="button" className="button primary" disabled={draft.positions.length === 0 || status === 'saving' || (!dirty && draft.savedId !== null)} onClick={() => void save()}>
            <Save {...ICON} aria-hidden="true" /> {draft.savedId ? 'Save' : 'Save to account'}
          </button>
        </div>
      </header>

      {error && (
        <div className="pf-error" role="alert">
          <TriangleAlert {...SMALL_ICON} aria-hidden="true" /> <span>{error}</span>
          <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => setError(null)}><X {...SMALL_ICON} /></button>
        </div>
      )}

      <div className="rg-grid pf-top">
        <EntryPanel positions={draft.positions} onAdd={(added) => edit({ positions: mergePositions(draft.positions, added) })} />
        <SavedPanel
          list={saved.list}
          status={saved.status}
          current={draft.savedId}
          onRetry={() => void saved.refresh()}
          onFavorite={(id, favorite) => void patchSaved(id, { favorite })}
          onRemove={(id, name) => void remove(id, name)}
          onOpen={(id) => {
            if (id === draft.savedId) return;
            if (dirty && draft.positions.length > 0 && !confirm('Discard the unsaved changes to this portfolio?')) return;
            open(id);
          }}
        />
      </div>

      {status === 'loading' ? (
        <div className="rg-panel pf-loading"><Skeleton lines={6} /></div>
      ) : (
        <Preview
          positions={draft.positions}
          regime={regime.data}
          regimeError={regime.status === 'error' ? regime.error : null}
          onRetryRegime={regime.retry}
          onChange={(positions) => edit({ positions })}
        />
      )}

      <Suspense fallback={<div className="rg-panel pf-loading" aria-label="Loading the agent"><Skeleton lines={3} /></div>}>
        <PortfolioAdvice
          threadId={draft.adviceThreadId!}
          name={draft.name}
          positions={draft.positions}
          adviceSignature={draft.adviceSignature}
          screen={`Portfolio — ${detail}`}
          onThread={(threadId, sig) => {
            setDraft((d) => ({ ...d, adviceThreadId: threadId, adviceSignature: sig }));
            if (draft.savedId) void patchSaved(draft.savedId, { adviceThreadId: threadId, adviceSignature: sig });
          }}
        />
      </Suspense>
    </div>
  );
}

// ---------- Saisie ----------

/** Zone de saisie : un ISIN par ligne, avec poids et libellé facultatifs ; collage depuis un tableur accepté. */
function EntryPanel({ positions, onAdd }: { positions: Position[]; onAdd: (positions: Position[]) => void }) {
  const [text, setText] = useState('');
  const [issues, setIssues] = useState<ParseIssue[]>([]);
  const [added, setAdded] = useState<number | null>(null);
  const preview = useMemo(() => parsePositions(text), [text]);
  const full = positions.length >= MAX_POSITIONS;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = parsePositions(text);
    setIssues(result.issues);
    setAdded(result.positions.length);
    if (result.positions.length) onAdd(result.positions);
    // Les lignes refusées restent dans la zone, pour être corrigées.
    setText(result.issues.map((i) => i.text).join('\n'));
  };

  return (
    <section className="rg-panel pf-entry" aria-labelledby="pf-entry-title">
      <header className="rg-head"><h2 id="pf-entry-title">Add ISINs</h2></header>
      <form onSubmit={submit}>
        <label className="sr-only" htmlFor="pf-entry-text">ISINs, one per line, with an optional weight and label</label>
        <textarea
          id="pf-entry-text"
          value={text}
          rows={6}
          spellCheck={false}
          placeholder={'One per line: ISIN, weight (optional), label (optional)\nUS912810TM08  25  UST 2053\nFR0013508470;15;OAT 2030\nIE00B4L5Y983\t10\tMSCI World ETF'}
          onChange={(e) => {
            setText(e.target.value);
            setAdded(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e);
          }}
        />
        <div className="pf-entry-bar">
          <span className="pf-entry-hint">
            {text.trim()
              ? <><span className="num">{preview.positions.length}</span> valid ISIN{preview.positions.length === 1 ? '' : 's'}{preview.issues.length ? <>, <span className="num">{preview.issues.length}</span> line{preview.issues.length === 1 ? '' : 's'} to fix</> : null}</>
              : added !== null
                ? <><span className="num">{added}</span> added</>
                : 'Paste from a spreadsheet, or type. ⌘↵ to add.'}
          </span>
          <button type="submit" className="button small primary" disabled={!preview.positions.length || full}>
            <Plus {...SMALL_ICON} aria-hidden="true" /> Add
          </button>
        </div>
      </form>
      {issues.length > 0 && (
        <ul className="pf-issues" aria-label="Lines not added">
          {issues.slice(0, 8).map((issue) => (
            <li key={issue.line}><span className="num">L{issue.line}</span> {issue.reason}</li>
          ))}
          {issues.length > 8 && <li>… and {issues.length - 8} more</li>}
        </ul>
      )}
      {full && <p className="pf-note">At most {MAX_POSITIONS} positions per portfolio.</p>}
    </section>
  );
}

// ---------- Portefeuilles enregistrés ----------

function SavedPanel({ list, status, current, onOpen, onFavorite, onRemove, onRetry }: {
  list: ReturnType<typeof usePortfolios.getState>['list'];
  status: ReturnType<typeof usePortfolios.getState>['status'];
  current: string | null;
  onOpen: (id: string) => void;
  onFavorite: (id: string, favorite: boolean) => void;
  onRemove: (id: string, name: string) => void;
  onRetry: () => void;
}) {
  return (
    <section className="rg-panel pf-saved" aria-labelledby="pf-saved-title">
      <header className="rg-head">
        <h2 id="pf-saved-title">Saved portfolios</h2>
        {list.length > 0 && <span className="rg-head-end pf-count num">{list.length}</span>}
      </header>
      {status === 'loading' || status === 'idle' ? (
        <div className="pf-pad"><Skeleton lines={3} /></div>
      ) : status === 'error' ? (
        <div className="pf-pad">
          <p className="inline-error" role="alert">Your portfolios could not be loaded.</p>
          <button type="button" className="button small" onClick={onRetry}><RotateCcw {...SMALL_ICON} aria-hidden="true" /> Retry</button>
        </div>
      ) : list.length === 0 ? (
        <p className="pf-pad pf-muted">Nothing saved yet. Save a portfolio to find it again on any device; star the ones you use most.</p>
      ) : (
        <ul className="pf-list">
          {list.map((p) => (
            <li key={p.id} className={p.id === current ? 'current' : undefined}>
              <button
                type="button"
                className={`icon-button${p.favorite ? ' on' : ''}`}
                aria-pressed={p.favorite}
                aria-label={p.favorite ? `Remove ${p.name} from favourites` : `Add ${p.name} to favourites`}
                onClick={() => onFavorite(p.id, !p.favorite)}
              >
                <Star {...SMALL_ICON} fill={p.favorite ? 'currentColor' : 'none'} aria-hidden="true" />
              </button>
              <button type="button" className="pf-list-open" aria-current={p.id === current ? 'true' : undefined} onClick={() => onOpen(p.id)}>
                <strong>{p.name}</strong>
                <span className="pf-muted">
                  <span className="num">{p.positions}</span> position{p.positions === 1 ? '' : 's'}
                  {p.isins.length > 0 && <> · <span className="num">{p.isins.slice(0, 3).join(' ')}</span>{p.positions > 3 ? ' …' : ''}</>}
                </span>
              </button>
              <button type="button" className="icon-button pf-list-remove" aria-label={`Delete ${p.name}`} onClick={() => onRemove(p.id, p.name)}>
                <Trash2 {...SMALL_ICON} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- Aperçu ----------

/** Vue du moteur pour une zone ISIN : quadrant et segments de la zone (US, EZ) ; rien pour les autres. */
function zoneView(regime: Regime | null, zone: string) {
  if (!regime || regime.status !== 'ok' || (zone !== 'US' && zone !== 'EZ')) return null;
  return {
    quadrant: regime.zones?.[zone]?.quadrant ?? null,
    segments: (regime.segments ?? []).filter((s) => s.zone === zone && s.status !== 'blank'),
  };
}

function Preview({ positions, regime, regimeError, onRetryRegime, onChange }: {
  positions: Position[];
  regime: Regime | null;
  regimeError: string | null;
  onRetryRegime: () => void;
  onChange: (positions: Position[]) => void;
}) {
  const split = shares(positions);
  const zones = zoneBreakdown(positions);
  const funds = fundDomiciled(positions);
  const share = (zone: string) => zones.find((z) => z.zone === zone)?.share ?? 0;
  const update = (index: number, patch: Partial<Position>) => onChange(positions.map((p, i) => (i === index ? { ...p, ...patch } : p)));

  if (positions.length === 0) {
    return (
      <section className="rg-panel pf-pad pf-intro">
        <h2>Preview</h2>
        <p className="pf-muted">
          Add the ISINs you are exposed to. The preview splits them by the country of the ISIN, shows the macro engine’s regime
          and fixed income views for the United States and the euro area, and the agent can review the portfolio against them.
        </p>
      </section>
    );
  }

  return (
    <>
      <div className="bt-kpis pf-kpis">
        <Kpi label="Positions" value={String(positions.length)} note={split.equal ? 'equal weights (none given)' : split.unweighted ? `${split.unweighted} without weight (counted 0)` : `total weight ${formatWeight(split.total)}`} />
        <Kpi label="United States" value={formatShare(share('US'))} note={quadrantNote(regime, 'US')} />
        <Kpi label="Euro area" value={formatShare(share('EZ'))} note={quadrantNote(regime, 'EZ')} />
        <Kpi label="International" value={formatShare(share('INTL'))} note="XS / EU prefixes" />
        <Kpi label="Other countries" value={formatShare(share('OTHER'))} note="no engine view" />
      </div>

      <section className="rg-panel pf-positions" aria-labelledby="pf-positions-title">
        <header className="rg-head">
          <h2 id="pf-positions-title">Positions</h2>
          <span className="rg-head-end">
            <button type="button" className="button small quiet" onClick={() => confirm('Remove every position?') && onChange([])}>Clear</button>
          </span>
        </header>
        <div className="pf-table-wrap">
          <table className="rg-table pf-table">
            <thead>
              <tr>
                <th scope="col">ISIN</th>
                <th scope="col">Label</th>
                <th scope="col">Zone</th>
                <th scope="col" className="num">Weight</th>
                <th scope="col" className="num">Share</th>
                <th scope="col">Engine view</th>
                <th scope="col"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {positions.map((p, i) => {
                const zone = isinZone(p.isin);
                const view = zoneView(regime, zone);
                return (
                  <tr key={p.isin}>
                    <th scope="row" className="num pf-isin">
                      {p.isin}
                      {FUND_DOMICILES.includes(p.isin.slice(0, 2)) && <span className="pf-tag" title="IE and LU are common fund domiciles: the actual exposure may be elsewhere">fund?</span>}
                    </th>
                    <td>
                      <input className="pf-cell" value={p.label} maxLength={MAX_LABEL} placeholder="—" aria-label={`Label of ${p.isin}`} onChange={(e) => update(i, { label: e.target.value })} />
                    </td>
                    <td>{p.isin.slice(0, 2) === zone ? zone : `${p.isin.slice(0, 2)} · ${zone === 'OTHER' ? 'other' : zone === 'INTL' ? 'intl' : zone}`}</td>
                    <td className="num">
                      <WeightInput value={p.weight} label={`Weight of ${p.isin}`} onChange={(weight) => update(i, { weight })} />
                    </td>
                    <td className="num">
                      <span className="pf-share"><i style={{ width: `${Math.min(100, split.shares[i] * 100)}%` }} /></span>
                      {formatShare(split.shares[i])}
                    </td>
                    <td className="pf-view">{view ? (view.quadrant ? quadrantName(view.quadrant) : 'Undetermined') : <span className="pf-muted">—</span>}</td>
                    <td>
                      <button type="button" className="icon-button" aria-label={`Remove ${p.isin}`} onClick={() => onChange(positions.filter((_, k) => k !== i))}>
                        <X {...SMALL_ICON} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="pf-note">
          Zone = country of the ISIN, where the security is registered; not necessarily its economic exposure.
          {funds > 0 && ` ${funds} position${funds === 1 ? ' has' : 's have'} an IE/LU prefix, common for funds.`}
        </p>
      </section>

      <section className="rg-panel pf-exposure" aria-labelledby="pf-exposure-title">
        <header className="rg-head">
          <h2 id="pf-exposure-title">Exposure to the engine’s views</h2>
          {regime?.as_of && <span className="rg-head-end pf-muted">regime as of <span className="num">{regime.as_of.slice(0, 10)}</span></span>}
        </header>
        {regimeError && !regime ? (
          <div className="pf-pad">
            <p className="inline-error" role="alert">{regimeError}</p>
            <button type="button" className="button small" onClick={onRetryRegime}><RotateCcw {...SMALL_ICON} aria-hidden="true" /> Retry</button>
          </div>
        ) : !regime ? (
          <div className="pf-pad"><Skeleton lines={3} /></div>
        ) : regime.status !== 'ok' ? (
          <p className="pf-pad pf-muted">The engine has no regime to show ({regime.status}).</p>
        ) : (
          <div className="pf-zones">
            {(['US', 'EZ'] as const).map((zone) => {
              const view = zoneView(regime, zone)!;
              return (
                <div key={zone} className={`pf-zone${share(zone) === 0 ? ' none' : ''}`}>
                  <p className="pf-zone-head">
                    <strong>{ZONE_LABELS[zone]}</strong>
                    <span className="num">{formatShare(share(zone))}</span>
                    <span className="pf-muted">{quadrantName(view.quadrant)}</span>
                  </p>
                  <ul className="pf-segments">
                    {view.segments.map((s) => (
                      <li key={s.segment}>
                        <span>{s.label}</span>
                        <ScoreBar score={s.score} />
                        <span className="num">{signedScore(s.score)}</span>
                      </li>
                    ))}
                    {view.segments.length === 0 && <li className="pf-muted">No segment view.</li>}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
        <p className="pf-note">Views on a −4…+4 scale (duration + = long, curve + = steepener, periphery + = BTP–Bund tightening). The agent maps your positions to them.</p>
      </section>
    </>
  );
}

function quadrantNote(regime: Regime | null, zone: 'US' | 'EZ'): string {
  if (!regime || regime.status !== 'ok') return 'regime not loaded';
  return quadrantName(regime.zones?.[zone]?.quadrant);
}

function Kpi({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="bt-kpi">
      <span className="bt-kpi-label">{label}</span>
      <span className="bt-kpi-value num">{value}</span>
      <span className="bt-kpi-note">{note}</span>
    </div>
  );
}

/** Poids modifiable : le texte saisi reste tel quel pendant la frappe, le nombre est validé en sortie de champ. */
function WeightInput({ value, label, onChange }: { value: number | null; label: string; onChange: (weight: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => setText(value === null ? '' : String(value)), [value]);
  const commit = () => {
    const parsed = text.trim() ? parseWeight(text) : null;
    if (parsed !== null && parsed < 0) return setText(value === null ? '' : String(value));
    if (text.trim() && parsed === null) return setText(value === null ? '' : String(value));
    if (parsed !== value) onChange(parsed);
  };
  return (
    <input
      className="pf-cell pf-weight num"
      inputMode="decimal"
      value={text}
      placeholder="—"
      aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
    />
  );
}

