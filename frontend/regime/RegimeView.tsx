// Vue « Regime » (#regime, #regime?as_of=AAAA-MM-JJ) : le dernier régime calculé par le moteur (engine/), ou celui
// d'une date passée. Trois questions, dans l'ordre : quel régime (quadrant par zone), pourquoi (dimensions, conditions,
// signaux datés), quelles vues obligataires (−4…+4 par segment, règles appliquées). Puis toutes les règles, tous les
// signaux, la comparaison avec des vues de référence, les avertissements. Aucun calcul ici.
// « Ask Claude » ouvre le volet agent (frontend/agent/) sur un nouveau fil : l'agent lit le même résultat par l'outil
// get_regime. La vue déclare au volet la date affichée (useScreenContext). RegimeBody sert aussi au back-test (un mois).

import { RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { askAgent, useScreenContext } from '../agent/store.ts';
import { formatDate, zoneCode } from '../dashboard/format.ts';
import { ICON, Segmented, Skeleton, SMALL_ICON } from '../dashboard/ui.tsx';
import { Stamp } from '../dashboard/widgets.tsx';
import { useRegime } from './api.ts';
import {
  asOfFromHash, explainPrompt, ZONE_ORDER, formatSignalValue, regimeHash, ruleOutcome, segmentsByZone, signedScore,
  zonesInOrder, zoneTitle, type Regime, type Rule, type Signal,
} from './model.ts';
import { ConditionLine, RuleStatus, SegmentRow, SignalMeta, ZonePanel } from './parts.tsx';
import './regime.css';

function useAsOf(): string | null {
  const [asOf, setAsOf] = useState(() => asOfFromHash(location.hash));
  useEffect(() => {
    const onHash = () => setAsOf(asOfFromHash(location.hash));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  return asOf;
}

export function RegimeView() {
  const asOf = useAsOf();
  const regime = useRegime(asOf);
  const data = regime.data;
  const ask = (prompt: string) => askAgent(prompt);

  useScreenContext({
    origin: 'regime',
    label: 'Macro regime',
    detail: data?.status === 'ok'
      ? `${asOf ? `as of ${asOf}` : 'latest run'} (run #${data.run_id}, rules v${data.rules_version}) · ${zonesInOrder(data.zones).map(([zone, z]) => `${zone} ${z.label}`).join(' · ')}`
      : asOf ? `as of ${asOf}` : 'latest run',
  });

  return (
    <div className="regime-page" aria-busy={regime.status === 'loading'}>
      <header className="desk-head regime-top">
        <div className="desk-title">
          <p className="eyebrow">Engine</p>
          <h1>Macro regime</h1>
          <p className="desk-meta">
            {data?.status === 'ok' ? (
              <>
                <span>as of <span className="num">{formatDate(data.as_of)}</span></span>
                <span aria-hidden="true">·</span>
                <span>rules <span className="num">v{data.rules_version}</span></span>
                <span aria-hidden="true">·</span>
                <span>run <span className="num">#{data.run_id}</span></span>
                <span aria-hidden="true">·</span>
                <Stamp key={regime.changedAt ?? 0} at={data.computed_at} fresh={regime.changedAt !== null} prefix="Computed" />
              </>
            ) : (
              <span>Deterministic rules (engine/rules.toml), read point-in-time</span>
            )}
          </p>
        </div>
        <div className="desk-actions">
          <DateForm asOf={asOf} />
          <button type="button" className="button primary" onClick={() => ask(explainPrompt(asOf))} disabled={data?.status !== 'ok'}>
            <Sparkles {...ICON} aria-hidden="true" /> Ask Claude
          </button>
        </div>
      </header>

      {regime.status === 'error' && !data ? (
        <div className="rg-message">
          <p className="inline-error" role="alert">{regime.error}</p>
          <button type="button" className="button" onClick={regime.retry}><RotateCcw {...SMALL_ICON} aria-hidden="true" /> Retry</button>
        </div>
      ) : !data ? (
        <div className="rg-grid" aria-label="Loading the regime"><div className="rg-panel"><Skeleton lines={8} /></div><div className="rg-panel"><Skeleton lines={8} /></div></div>
      ) : data.status !== 'ok' ? (
        <NoRegime data={data} asOf={asOf} />
      ) : (
        <RegimeBody data={data} asOf={asOf} onAsk={ask} reloading={regime.reloading} />
      )}
    </div>
  );
}

/** Choix de la date de décision : seul ce qui était connu à cette date compte. */
function DateForm({ asOf }: { asOf: string | null }) {
  const today = new Date().toISOString().slice(0, 10);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('as_of') ?? '');
    location.hash = regimeHash(value || null);
  };
  return (
    <form className="as-of" onSubmit={submit}>
      <label>
        <span>As of</span>
        <input key={asOf ?? 'latest'} type="date" name="as_of" defaultValue={asOf ?? ''} max={today} />
      </label>
      <button type="submit" className="button">Show</button>
      {asOf && <a className="button quiet" href={`#${regimeHash(null)}`}>Latest</a>}
    </form>
  );
}

function NoRegime({ data, asOf }: { data: Regime; asOf: string | null }) {
  return (
    <div className="rg-message empty">
      <h2>No regime computed {asOf ? `on or before ${asOf}` : 'yet'}</h2>
      <p>The engine stores one run every 6 hours in production. Nothing is estimated without a run.</p>
      {data.advice && <p className="muted">{data.advice}</p>}
      {asOf && <a className="button" href={`#${regimeHash(null)}`}>Show the latest run</a>}
    </div>
  );
}

export function RegimeBody({ data, asOf, onAsk, reloading }: { data: Regime; asOf: string | null; onAsk: (prompt: string, title: string) => void; reloading: boolean }) {
  const signals = data.signals ?? {};
  return (
    <div className={reloading ? 'rg-body reloading' : 'rg-body'}>
      <div className="rg-grid">
        {zonesInOrder(data.zones).map(([zone, z]) => <ZonePanel key={zone} zone={zone} data={z} signals={signals} />)}
      </div>

      <section className="rg-panel" aria-labelledby="rg-views">
        <header className="rg-head">
          <h2 id="rg-views">Fixed income views</h2>
          <span className="w-note">−4 underweight · 0 neutral · +4 overweight</span>
        </header>
        <div className="seg-scale" aria-hidden="true"><span>−4</span><span>0</span><span>+4</span></div>
        {segmentsByZone(data.segments ?? []).map(([zone, segments]) => (
          <div key={zone} className="seg-group">
            <h3><span className="zone-chip">{zoneCode(zone)}</span> {zoneTitle(zone)}</h3>
            <ul className="segs">{segments.map((s) => <SegmentRow key={s.segment} segment={s} asOf={asOf} onAsk={onAsk} />)}</ul>
          </div>
        ))}
      </section>

      <div className="rg-grid">
        <RulesPanel rules={data.rules ?? []} signals={signals} />
        <SignalsPanel signals={signals} />
      </div>

      {data.comparison?.length ? (
        <section className="rg-panel" aria-labelledby="rg-comparison">
          <header className="rg-head"><h2 id="rg-comparison">Reference views</h2><span className="w-note">control only, not the engine's result</span></header>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Reference views">
            <table className="rg-table">
              <thead><tr><th scope="col">Segment</th><th scope="col">Horizon</th><th scope="col" className="num">Reference</th><th scope="col" className="num">Engine</th></tr></thead>
              <tbody>
                {data.comparison.map((c) => (
                  <tr key={`${c.segment}-${c.horizon}`}>
                    <th scope="row">{c.segment}</th><td>{c.horizon}</td>
                    <td className="num">{signedScore(Number(c.reference_score))}</td><td className="num">{signedScore(c.engine_score)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="rg-foot">{data.comparison[0].source}</p>
        </section>
      ) : null}

      {data.warnings?.length ? (
        <section className="rg-panel" aria-labelledby="rg-warnings">
          <header className="rg-head"><TriangleAlert {...SMALL_ICON} className="warn-icon" aria-hidden="true" /><h2 id="rg-warnings">Warnings</h2><span className="w-note">{data.warnings.length}</span></header>
          <ul className="rg-warnings">{data.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </section>
      ) : null}

      {data.disclaimer && <p className="rg-disclaimer">{data.disclaimer}</p>}
    </div>
  );
}

type RuleFilter = 'fired' | 'all';

/** Toutes les règles d'implication : déclenchées d'abord ; le détail montre conditions et justification. */
function RulesPanel({ rules, signals }: { rules: Rule[]; signals: Record<string, Signal> }) {
  const [filter, setFilter] = useState<RuleFilter>('fired');
  const fired = rules.filter((r) => r.fired === true);
  const shown = filter === 'fired' ? fired : rules;
  return (
    <section className="rg-panel" aria-labelledby="rg-rules">
      <header className="rg-head">
        <h2 id="rg-rules">Rules</h2>
        <span className="w-note">{fired.length} of {rules.length} fired</span>
        <span className="rg-head-end">
          <Segmented<RuleFilter> label="Rules shown" size="s" value={filter} onChange={setFilter} options={[{ value: 'fired', label: 'Fired' }, { value: 'all', label: 'All' }]} />
        </span>
      </header>
      {shown.length === 0 ? (
        <p className="rg-foot">No rule fired at this date.</p>
      ) : (
        <ul className="rules">
          {shown.map((rule) => {
            const outcome = ruleOutcome(rule);
            return (
              <li key={rule.id} className={`rule ${outcome.key}`}>
                <details>
                  <summary>
                    <span className={`rule-mark ${outcome.key}`}>{outcome.text}</span>
                    <code>{rule.id}</code>
                    <span className="rule-chain">{rule.chain}</span>
                    <RuleStatus status={rule.status} />
                    <span className="rule-effects num">
                      {rule.effects.map((e) => `${e.segment} ${signedScore(e.score)}`).join(' · ')}
                    </span>
                  </summary>
                  <div className="rule-body">
                    <p className="rationale">{rule.rationale}</p>
                    {rule.conditions.length > 0 && <ul className="conds">{rule.conditions.map((c, i) => <ConditionLine key={i} condition={c} signals={signals} />)}</ul>}
                    {rule.missing?.length ? <p className="muted">Missing data: {rule.missing.join(', ')}.</p> : null}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Tous les signaux du calcul : valeur, unité, période, date de disponibilité, sources. */
function SignalsPanel({ signals }: { signals: Record<string, Signal> }) {
  const all = useMemo(() => Object.values(signals).sort((a, b) => (a.zone ?? '').localeCompare(b.zone ?? '') || a.id.localeCompare(b.id)), [signals]);
  const zones = [...new Set(all.map((s) => s.zone ?? 'GLOBAL'))].sort((a, b) => ZONE_ORDER.indexOf(a) - ZONE_ORDER.indexOf(b));
  const [zone, setZone] = useState('all');
  const shown = zone === 'all' ? all : all.filter((s) => (s.zone ?? 'GLOBAL') === zone);
  const abstaining = all.filter((s) => s.status !== 'ok').length;
  return (
    <section className="rg-panel" aria-labelledby="rg-signals">
      <header className="rg-head">
        <h2 id="rg-signals">Signals</h2>
        <span className="w-note">{all.length}{abstaining ? ` · ${abstaining} abstaining` : ''}</span>
        <span className="rg-head-end">
          <Segmented label="Zone" size="s" value={zone} onChange={setZone} options={[{ value: 'all', label: 'All' }, ...zones.map((z) => ({ value: z, label: zoneCode(z) }))]} />
        </span>
      </header>
      <div className="table-scroll signals-scroll" tabIndex={0} role="region" aria-label="Signals">
        <table className="rg-table signals-table">
          <colgroup><col className="c-signal" /><col className="c-value" /><col /></colgroup>
          <thead><tr><th scope="col">Signal</th><th scope="col" className="num">Value</th><th scope="col">Source and dates</th></tr></thead>
          <tbody>
            {shown.map((s) => (
              <tr key={s.id} className={s.status === 'ok' ? '' : 'abstain'}>
                <th scope="row"><code>{s.id}</code>{s.ref && <span className="signal-ref">{s.ref}</span>}</th>
                <td className="num">{s.status === 'ok' ? formatSignalValue(s.value, s.unit) : <span className="muted" title={s.reason ?? ''}>abstains</span>}</td>
                <td><SignalMeta signal={s} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

