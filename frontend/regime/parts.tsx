// Pièces d'affichage du régime, partagées par la vue Regime et le widget du Desk : barre divergente −4…+4,
// ligne de segment (avec les règles appliquées), panneau de zone (quadrant, dimensions et leur « pourquoi »),
// ligne de condition (valeur observée, seuil, signal source et date de disponibilité).

import { Check, CircleHelp, Sparkles, X } from 'lucide-react';
import { useCatalog } from '../dashboard/api.ts';
import { formatDate, zoneCode } from '../dashboard/format.ts';
import { SMALL_ICON } from '../dashboard/ui.tsx';
import {
  DIMENSIONS, decisiveCheck, describeCondition, formatNumber, formatSignalValue, quadrantName, ruleStatusName, segmentPrompt,
  segmentStatusName, signedScore, stateName, tagName, trendOf, unitName, zoneTitle,
  type Condition, type Dimension, type Segment, type Signal, type Zone,
} from './model.ts';

/** Barre divergente : centre = 0, bleu vers la droite (+), orange vers la gauche (−). Le score est écrit à côté. */
export function ScoreBar({ score }: { score: number | null }) {
  const width = score === null ? 0 : (Math.min(4, Math.abs(score)) / 4) * 50;
  return (
    <span className={`dbar${score === null ? ' none' : ''}`} aria-hidden="true">
      {width > 0 && <i className={score! < 0 ? 'neg' : 'pos'} style={{ left: `${score! < 0 ? 50 - width : 50}%`, width: `${width}%` }} />}
    </span>
  );
}

export function Trend({ trend }: { trend: string | null | undefined }) {
  const t = trendOf(trend);
  if (!t) return <span className="trend none">—</span>;
  return <span className={`trend ${t.tone}`} title={`Momentum ${t.text}`}><span aria-hidden="true">{t.glyph}</span> {t.text}</span>;
}

/** Sources d'un signal : codes du catalogue (nom au survol) ou entrées publiques du moteur (input:…). */
function Sources({ codes }: { codes: string[] | undefined }) {
  const byCode = useCatalog((s) => s.byCode);
  if (!codes?.length) return null;
  return (
    <span className="sources">
      {codes.map((code) => (
        <code key={code} title={byCode.get(code)?.name ?? (code.startsWith('input:') ? 'Public input of the engine (engine.input_observation)' : '')}>{code.replace(/^input:/, '')}</code>
      ))}
    </span>
  );
}

export function SignalMeta({ signal }: { signal: Signal }) {
  return (
    <span className="signal-meta">
      <Sources codes={signal.sources} />
      {signal.last_period && <span>period {formatDate(signal.last_period)}</span>}
      {signal.available_at && <span>known {formatDate(signal.available_at)}</span>}
      {signal.substitutes?.length ? <span className="tag proxy" title={signal.substitutes.join('\n')}>proxy</span> : null}
      {signal.confidence === 'low' && <span className="tag low">low confidence</span>}
    </span>
  );
}

const MARK = { true: Check, false: X, unknown: CircleHelp } as const;
const MARK_TEXT = { true: 'holds', false: 'does not hold', unknown: 'unknown' } as const;

/** Une condition : ✓/✗/? , signal, valeur observée, opérateur, seuil (et d'où vient le seuil), source et dates. */
export function ConditionLine({ condition, signals }: { condition: Condition; signals: Record<string, Signal> }) {
  const d = describeCondition(condition);
  const signal = signals[condition.signal];
  const unit = signal?.unit;
  const Mark = MARK[d.result];
  return (
    <li className={`cond ${d.result}`}>
      <span className="cond-mark" role="img" aria-label={MARK_TEXT[d.result]}><Mark size={12} strokeWidth={2.2} /></span>
      <span className="cond-main">
        <code className="cond-signal">{condition.signal}</code>
        <span className="num cond-test">
          {unit ? formatSignalValue(condition.actual, unit) : d.actual} {d.op} {unit ? formatSignalValue(condition.threshold, unit) : d.threshold}
        </span>
        {d.basis && <span className="cond-basis">{d.basis}</span>}
      </span>
      {signal && <SignalMeta signal={signal} />}
    </li>
  );
}

/** Une dimension et son « pourquoi » : chaque état testé dans l'ordre jusqu'au premier vrai, avec ses conditions. */
function DimensionRow({ name, dimension, signals }: { name: string; dimension: Dimension | undefined; signals: Record<string, Signal> }) {
  if (!dimension) return null;
  const decisive = decisiveCheck(dimension);
  const checks = decisive ? (dimension.checks ?? []).slice(0, (dimension.checks ?? []).indexOf(decisive) + 1) : [];
  const momentum = dimension.trend_detail;
  return (
    <li className="dim">
      <details>
        <summary>
          <span className="dim-name">{name}</span>
          {dimension.state ? <span className="dim-state">{stateName(dimension.state)}</span> : <span className="dim-state muted">Abstains</span>}
          <Trend trend={dimension.trend} />
          <span className="dim-flags">
            {dimension.tag && <span className="tag accent">{tagName(dimension.tag)}</span>}
            {dimension.confidence === 'low' && <span className="tag low">low conf.</span>}
          </span>
        </summary>
        <div className="dim-body">
          {!dimension.state ? (
            <p className="muted">The engine abstains: {dimension.reason ?? 'a signal is missing'}. Nothing is estimated in its place.</p>
          ) : (
            <ol className="checks">
              {checks.map((check) => (
                <li key={check.state} className={check === decisive ? 'held' : 'failed'}>
                  <p className="check-head">
                    <span className="check-state">{stateName(check.state)}</span>
                    <span className="check-outcome">{check === decisive ? (check.conditions.length ? 'holds' : 'default state') : 'does not hold'}</span>
                  </p>
                  {check.conditions.length > 0 && (
                    <ul className="conds">{check.conditions.map((c, i) => <ConditionLine key={i} condition={c} signals={signals} />)}</ul>
                  )}
                </li>
              ))}
            </ol>
          )}
          {momentum && momentum.value !== null && (
            <p className="momentum">
              Momentum: <code>{momentum.signal}</code> <span className="num">{formatNumber(momentum.value)}</span> against a usual move of{' '}
              <span className="num">±{formatNumber(momentum.band)}</span>{unitName(signals[momentum.signal]?.unit) ? ` ${unitName(signals[momentum.signal]?.unit)}` : ''}.
            </p>
          )}
        </div>
      </details>
    </li>
  );
}

/** Panneau d'une zone : quadrant croissance × inflation, tags, puis les six dimensions. */
export function ZonePanel({ zone, data, signals }: { zone: string; data: Zone; signals: Record<string, Signal> }) {
  const growth = data.dimensions.croissance;
  const inflation = data.dimensions.inflation;
  const headingId = `regime-zone-${zone}`;
  return (
    <section className="rg-panel rg-zone" aria-labelledby={headingId}>
      <header className="rg-head">
        <span className="zone-chip">{zoneCode(zone)}</span>
        <h2 id={headingId}>{zoneTitle(zone)}</h2>
        {data.abstained.length > 0 && <span className="w-note">{data.abstained.length} abstaining</span>}
      </header>
      <div className="rg-quadrant">
        <p className="quadrant">{quadrantName(data.quadrant)}</p>
        <p className="quadrant-axes">
          <span>Growth {growth?.state ? stateName(growth.state).toLowerCase() : 'abstains'} <Trend trend={growth?.trend} /></span>
          <span>Inflation {inflation?.state ? stateName(inflation.state).toLowerCase() : 'abstains'} <Trend trend={inflation?.trend} /></span>
        </p>
        {data.tags.length > 0 && <p className="rg-tags">{data.tags.map((tag) => <span key={tag} className="tag accent">{tagName(tag)}</span>)}</p>}
      </div>
      <ul className="dims">
        {DIMENSIONS.map(([key, name]) => <DimensionRow key={key} name={name} dimension={data.dimensions[key]} signals={signals} />)}
      </ul>
    </section>
  );
}

/** Ligne de segment : libellé, statut, barre, score, règles ; le détail s'ouvre au clic (ou Entrée). */
export function SegmentRow({ segment, asOf, onAsk }: { segment: Segment; asOf: string | null; onAsk: (prompt: string, title: string) => void }) {
  const { applied, overridden = [], undetermined, pending, missing = [] } = segment;
  return (
    <li className={`seg seg-${segment.status}`}>
      <details>
        <summary>
          <span className="seg-label">
            {segment.label}
            {segment.status !== 'ok' && <span className={`tag st-${segment.status}`}>{segmentStatusName(segment.status)}</span>}
          </span>
          <ScoreBar score={segment.score} />
          <span className={`seg-score num${segment.score === null ? ' muted' : ''}`}>{signedScore(segment.score)}</span>
          <span className="seg-rules">
            {segment.status === 'blank'
              ? <span className="muted">Data to add: {missing.join(', ')}</span>
              : applied.length
                ? applied.map((a) => <span key={a.rule} className="rule-chip" title={a.rationale}>{a.rule} <b className="num">{signedScore(a.score)}</b></span>)
                : <span className="muted">{segment.status === 'abstain' ? 'No rule computable' : 'No rule fired'}</span>}
          </span>
        </summary>
        <div className="seg-body">
          {applied.length > 0 && (
            <ul className="applied">
              {applied.map((a) => (
                <li key={a.rule}>
                  <p>
                    <b className="num">{signedScore(a.score)}</b> <code>{a.rule}</code> <span className="muted">{a.chain}</span>
                    {a.status === 'proxy' && <span className="tag proxy">proxy</span>}
                  </p>
                  <p className="rationale">{a.rationale}</p>
                </li>
              ))}
            </ul>
          )}
          {overridden.length > 0 && <p className="muted">Outweighed in the same group: {overridden.map((a) => `${a.rule} (${signedScore(a.score)})`).join(', ')}.</p>}
          {undetermined.length > 0 && <p className="muted">Undetermined: {undetermined.map((u) => `${u.rule} (unknown: ${u.unknown.join(', ')})`).join('; ')}.</p>}
          {pending.length > 0 && <p className="muted">Pending data: {pending.map((p) => `${p.rule} (missing: ${p.missing.join(', ')})`).join('; ')}.</p>}
          {segment.status === 'blank' && <p className="muted">This segment has no view until these series are in the catalogue: {missing.join(', ')}.</p>}
          <button type="button" className="button quiet small" onClick={() => onAsk(segmentPrompt(segment, asOf), `Why ${segment.label} ${signedScore(segment.score)}`)}>
            <Sparkles {...SMALL_ICON} aria-hidden="true" /> Ask Claude why
          </button>
        </div>
      </details>
    </li>
  );
}

/** Statut d'une règle en clair, pour les listes de règles. */
export const RuleStatus = ({ status }: { status: string }) =>
  status === 'active' ? null : <span className={`tag ${status === 'proxy' ? 'proxy' : 'low'}`}>{ruleStatusName(status)}</span>;
