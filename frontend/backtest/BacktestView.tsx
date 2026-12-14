// Vue « Back-test » (#backtest?from=AAAA-MM&to=AAAA-MM&zone=US&month=AAAA-MM-JJ) : la stratégie du moteur rejouée fin de
// mois par fin de mois, avec la seule information connue à chaque date, et ce que ses vues auraient capté le mois suivant.
// De haut en bas : période et région, chiffres clés, cumul et régimes, un mois en détail (vues, issue, régime complet),
// petits multiples par segment (marché, vue, cumul), régimes et règles, méthode. Aucun calcul de stratégie ici :
// tout vient de agent.get_backtest (db/migrations/0012_backtest.sql), que l'agent lit aussi par l'outil get_backtest.
// « Ask Claude » ouvre le volet agent ; la vue lui déclare la fenêtre, la région et le mois ouverts (useScreenContext).

import { ChevronLeft, ChevronRight, RotateCcw, Sparkles, TriangleAlert, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { askAgent, useScreenContext } from '../agent/store.ts';
import { zoneCode } from '../dashboard/format.ts';
import { ICON, Segmented, Skeleton, SMALL_ICON } from '../dashboard/ui.tsx';
import { Stamp } from '../dashboard/widgets.tsx';
import { signedScore, zoneTitle } from '../regime/model.ts';
import { RegimeBody } from '../regime/RegimeView.tsx';
import { useBacktest, useBacktestMonth } from './api.ts';
import { CumulativeChart, makeX, QuadrantLegend, RegimeBands, SegmentChart, useWidth, type Pointer } from './charts.tsx';
import {
  activePreset, assessPrompt, backtestHash, formatBp, formatLevel, formatRate, maxDrawdown, monthLabel, monthPrompt,
  parseBacktestHash, presetWindow, PRESETS, QUADRANT_ORDER, quadrantKey, quadrantLabel, quadrantStyle, screenDetail, ZONES,
  type Backtest, type BacktestPoint, type BacktestQuery, type Market, type PresetId, type RegimeStats, type RuleStats,
  type SegmentStats, type ZoneFilter,
} from './model.ts';
import './backtest.css';

/** Fenêtre, région et mois demandés par l'adresse, suivis au fil des changements de #backtest?…. */
function useQuery(): BacktestQuery {
  const [query, setQuery] = useState(() => parseBacktestHash(location.hash));
  useEffect(() => {
    const onHash = () => setQuery(parseBacktestHash(location.hash));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  return query;
}

/** Change l'adresse (donc la vue) : fenêtre, région, mois ouvert. */
const go = (query: Partial<BacktestQuery>) => {
  location.hash = backtestHash(query);
};

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Réponse exploitable : statut ok, fenêtre et mois présents. */
type Ok = Backtest & { window: NonNullable<Backtest['window']>; points: BacktestPoint[] };
const isOk = (data: Backtest | null): data is Ok => data?.status === 'ok' && Boolean(data.window) && Array.isArray(data.points);

/** Onglet Back-test : en-tête, période et région, puis le corps selon l'état (chargement, erreur, vide, prêt). */
export function BacktestView() {
  const query = useQuery();
  const backtest = useBacktest(query);
  const data = backtest.data;
  const ok = isOk(data) ? data : null;

  useScreenContext({ origin: 'backtest', label: 'Back-test', detail: data ? screenDetail(data, query.month) : 'loading' });

  return (
    <div className="backtest-page" aria-busy={backtest.status === 'loading'}>
      <header className="desk-head bt-top">
        <div className="desk-title">
          <p className="eyebrow">Engine</p>
          <h1>Back-test</h1>
          <p className="desk-meta">
            {ok?.backtest && ok.window ? (
              <>
                <span><span className="num">{ok.window.months}</span> month-ends</span>
                <span aria-hidden="true">·</span>
                <span className="num">{monthLabel(ok.window.from)} – {monthLabel(ok.window.to)}</span>
                <span aria-hidden="true">·</span>
                <span>rules <span className="num">v{ok.backtest.rules_version}</span></span>
                <span aria-hidden="true">·</span>
                <span>back-test <span className="num">#{ok.backtest.backtest_id}</span></span>
                <span aria-hidden="true">·</span>
                <Stamp key={backtest.changedAt ?? 0} at={ok.backtest.computed_at} fresh={backtest.changedAt !== null} prefix="Computed" />
              </>
            ) : (
              <span>The engine's views replayed month-end by month-end, with only what was known on each date</span>
            )}
          </p>
        </div>
        <div className="desk-actions">
          <button
            type="button"
            className="button primary"
            disabled={!ok}
            onClick={() => ok?.window && askAgent(assessPrompt({ from: ok.window.from, to: ok.window.to, zone: ok.window.zone }))}
          >
            <Sparkles {...ICON} aria-hidden="true" /> Ask Claude
          </button>
        </div>
      </header>

      <Controls query={query} data={data} />

      {backtest.status === 'error' && !data ? (
        <div className="rg-message">
          <p className="inline-error" role="alert">{backtest.error}</p>
          <button type="button" className="button" onClick={backtest.retry}><RotateCcw {...SMALL_ICON} aria-hidden="true" /> Retry</button>
        </div>
      ) : !data ? (
        <div className="bt-loading" aria-label="Loading the back-test">
          <div className="bt-kpis">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="bt-kpi"><Skeleton lines={2} /></div>)}</div>
          <div className="rg-panel"><Skeleton lines={8} /></div>
        </div>
      ) : !ok ? (
        <NoBacktest data={data} query={query} />
      ) : (
        <Body data={ok} query={query} reloading={backtest.reloading} />
      )}
    </div>
  );
}

// ---------- Période et région ----------

/** Région (All, US, Euro area), fenêtres prédéfinies et choix de deux mois ; tout passe par l'adresse. */
function Controls({ query, data }: { query: BacktestQuery; data: Backtest | null }) {
  const first = data?.backtest?.first_as_of;
  const last = data?.backtest?.last_as_of;
  const preset = activePreset(query, last);
  const shownFrom = query.from ?? data?.window?.from?.slice(0, 7) ?? '';
  const shownTo = query.to ?? data?.window?.to?.slice(0, 7) ?? '';

  const pick = (id: PresetId) => {
    if (!first || !last) return go({ zone: query.zone });
    go({ ...presetWindow(id, first, last), zone: query.zone });
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    let from = String(form.get('from') ?? '') || null;
    let to = String(form.get('to') ?? '') || null;
    if (from && to && from > to) [from, to] = [to, from];
    go({ from, to, zone: query.zone });
  };

  return (
    <div className="bt-controls" role="toolbar" aria-label="Back-test window and region">
      <div className="bt-control">
        <span className="bt-control-label" id="bt-region">Region</span>
        <Segmented<ZoneFilter> label="Region" value={query.zone} onChange={(zone) => go({ ...query, zone, month: query.month })} options={ZONES.map((z) => ({ value: z.id, label: z.short }))} />
      </div>
      <div className="bt-control">
        <span className="bt-control-label">Period</span>
        <Segmented<PresetId | ''> label="Period" value={preset ?? ''} onChange={(id) => id && pick(id)} options={PRESETS.map((p) => ({ value: p.id, label: p.label }))} />
      </div>
      <form className="bt-range" onSubmit={submit} key={`${shownFrom}|${shownTo}`}>
        <label>
          <span>From</span>
          <input type="month" name="from" defaultValue={shownFrom} min={first?.slice(0, 7)} max={last?.slice(0, 7)} pattern="\d{4}-\d{2}" placeholder="YYYY-MM" />
        </label>
        <label>
          <span>To</span>
          <input type="month" name="to" defaultValue={shownTo} min={first?.slice(0, 7)} max={last?.slice(0, 7)} pattern="\d{4}-\d{2}" placeholder="YYYY-MM" />
        </label>
        <button type="submit" className="button">Apply</button>
      </form>
    </div>
  );
}

/** Aucun back-test, aucune fin de mois dans la fenêtre, ou région refusée : dire pourquoi et comment en sortir. */
function NoBacktest({ data, query }: { data: Backtest; query: BacktestQuery }) {
  if (data.status === 'error') {
    return (
      <div className="rg-message">
        <p className="inline-error" role="alert">{data.error}</p>
        <a className="button" href={`#${backtestHash({})}`}>Show the whole back-test</a>
      </div>
    );
  }
  const windowed = query.from || query.to;
  return (
    <div className="rg-message empty">
      <h2>{data.backtest ? 'No month-end in this window' : 'No back-test computed yet'}</h2>
      <p>
        {data.backtest
          ? `The back-test covers ${monthLabel(data.backtest.first_as_of)} to ${monthLabel(data.backtest.last_as_of)}.`
          : 'The engine replays its rules at every month-end once a day in production (python -m engine backtest). Nothing is estimated without it.'}
      </p>
      {data.warnings?.map((w) => <p key={w} className="muted">{w}</p>)}
      {windowed && data.backtest && <a className="button" href={`#${backtestHash({ zone: query.zone })}`}>Show the whole back-test</a>}
    </div>
  );
}

// ---------- Corps ----------

/** Corps prêt : survol partagé par tous les graphiques, mois ouvert (défilement jusqu'au détail après un clic). */
function Body({ data, query, reloading }: { data: Ok; query: BacktestQuery; reloading: boolean }) {
  const points = data.points;
  const zones = data.window.zone === 'ALL' ? ['US', 'EZ'] : [data.window.zone];
  const markets = useMemo(() => new Map((data.method?.markets ?? []).map((m) => [m.segment, m])), [data.method]);
  const [hover, setHover] = useState<number | null>(null);
  const selected = query.month ? points.findIndex((p) => p.as_of === query.month) : -1;
  const monthRef = useRef<HTMLElement>(null);
  const scrollNext = useRef(false);

  const select = (i: number, scroll = true) => {
    const month = points[i]?.as_of;
    if (!month) return;
    scrollNext.current = scroll;
    go({ ...query, month });
  };
  useEffect(() => {
    if (!scrollNext.current || selected < 0) return;
    scrollNext.current = false;
    monthRef.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [selected]);

  const pointer: Pointer = { hover, selected, onHover: setHover, onSelect: (i) => select(i) };

  return (
    <div className={reloading ? 'bt-body reloading' : 'bt-body'}>
      <Kpis data={data} />
      <Overview data={data} zones={zones} pointer={pointer} />
      {selected >= 0 && (
        <MonthPanel
          ref={monthRef}
          point={points[selected]}
          zone={data.window.zone}
          zones={zones}
          segments={data.segments ?? []}
          markets={markets}
          onPrev={selected > 0 ? () => select(selected - 1, false) : undefined}
          onNext={selected < points.length - 1 ? () => select(selected + 1, false) : undefined}
          onClose={() => go({ ...query, month: null })}
        />
      )}
      <section className="rg-panel bt-segments" aria-labelledby="bt-segments">
        <header className="rg-head">
          <h2 id="bt-segments">Segments</h2>
          <span className="w-note">market proxy · engine view −4…+4 · basis points captured</span>
        </header>
        <div className="bt-multiples">
          {(data.segments ?? []).map((s) => (
            <SegmentPanel key={s.segment} stats={s} market={markets.get(s.segment)} points={points} pointer={pointer} />
          ))}
        </div>
      </section>
      <div className="rg-grid">
        <RegimesPanel regimes={data.regimes ?? []} />
        <RulesPanel rules={data.rules ?? []} />
      </div>
      <MethodPanel data={data} />
    </div>
  );
}

// ---------- Chiffres clés ----------

/** Une tuile de chiffre clé : libellé, valeur en chasse fixe, note. */
function Kpi({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="bt-kpi">
      <p className="bt-kpi-label">{label}</p>
      <p className="bt-kpi-value num">{value}</p>
      {children && <p className="bt-kpi-note">{children}</p>}
    </div>
  );
}

/** Chiffres clés de la fenêtre : captés, taux de réussite, mois actifs, pire repli, référence +4. */
function Kpis({ data }: { data: Ok }) {
  const t = data.totals;
  const dd = useMemo(() => maxDrawdown(data.points.map((p) => ({ as_of: p.as_of, cum: Number(p.cum_pnl_bp) }))), [data.points]);
  if (!t) return null;
  const edge = Number(t.pnl_bp) - Number(t.constant_long_bp);
  return (
    <div className="bt-kpis" role="group" aria-label="Key figures">
      <Kpi label="Captured" value={formatBp(t.pnl_bp)}>score / 4 × next-month move, no carry or costs</Kpi>
      <Kpi label="Hit rate" value={formatRate(t.hit_rate)}>
        <span className="num">{t.hits}</span> right · <span className="num">{t.misses}</span> wrong
      </Kpi>
      <Kpi label="Active" value={String(t.active_months)}>segment-months with a view other than 0</Kpi>
      <Kpi label="Max drawdown" value={formatBp(dd.value)}>
        {dd.peak && dd.trough ? <>{monthLabel(dd.peak)} → {monthLabel(dd.trough)}</> : dd.trough ? <>start → {monthLabel(dd.trough)}</> : 'never below its peak'}
      </Kpi>
      <Kpi label="Constant +4 view" value={formatBp(t.constant_long_bp)}>
        engine <span className="num">{formatBp(edge)}</span> {edge >= 0 ? 'ahead' : 'behind'}
      </Kpi>
    </div>
  );
}

// ---------- Cumul et régimes ----------

type View = 'chart' | 'table';

/** Cumul capté et régimes par zone, avec la lecture du mois survolé ; ou la même chose en tableau. */
function Overview({ data, zones, pointer }: { data: Ok; zones: string[]; pointer: Pointer }) {
  const [view, setView] = useState<View>('chart');
  const [ref, width] = useWidth<HTMLDivElement>();
  const points = data.points;
  const x = makeX(points.length, width);
  const shown = pointer.hover ?? (pointer.selected >= 0 ? pointer.selected : points.length - 1);
  const p = points[shown];
  const quadrants = useMemo(() => {
    const present = new Set((data.spells ?? []).map((s) => quadrantKey(s.quadrant)));
    return QUADRANT_ORDER.filter((q) => present.has(q));
  }, [data.spells]);

  return (
    <section className="rg-panel bt-overview" aria-labelledby="bt-overview">
      <header className="rg-head">
        <h2 id="bt-overview">Cumulative captured</h2>
        <span className="w-note">all {data.window.zone === 'ALL' ? '' : `${zoneCode(data.window.zone)} `}segments, by decision month</span>
        <span className="rg-head-end">
          <Segmented<View> label="Show as" size="s" value={view} onChange={setView} options={[{ value: 'chart', label: 'Chart' }, { value: 'table', label: 'Table' }]} />
        </span>
      </header>
      {view === 'table' ? (
        <MonthlyTable data={data} zones={zones} pointer={pointer} />
      ) : (
        <>
          <p className="bt-readout" aria-live="polite">
            {p && (
              <>
                <strong className="num">{monthLabel(p.as_of)}</strong>
                <span>cumulative <span className="num strong">{formatBp(p.cum_pnl_bp)}</span></span>
                <span>this month's views {p.pnl_bp === null ? <span className="muted">not measured yet (next month-end)</span> : <span className="num strong">{formatBp(p.pnl_bp)}</span>}</span>
                {zones.map((zone) => (
                  <span key={zone} className="bt-readout-zone">
                    <span className="zone-chip">{zoneCode(zone)}</span>
                    <Swatch quadrant={p.zones[zone]?.quadrant ?? null} />
                    {quadrantLabel(p.zones[zone]?.quadrant)}
                  </span>
                ))}
                {p.reconstructed && <span className="tag low" title="Some inputs of this month were reconstructed after the fact, not captured live.">reconstructed</span>}
              </>
            )}
          </p>
          <div ref={ref} className="bt-plot">
            {width > 0 && (
              <>
                <CumulativeChart x={x} points={points} pointer={pointer} />
                <RegimeBands x={x} points={points} spells={data.spells ?? []} zones={zones} pointer={pointer} zoneName={zoneCode} />
              </>
            )}
          </div>
          <div className="bt-plot-foot">
            <QuadrantLegend quadrants={quadrants} />
            <span className="w-note">Hover or use ←/→ to read a month · click or Enter to open it</span>
          </div>
        </>
      )}
    </section>
  );
}

/** Pastille de couleur d'un quadrant (hachurée pour les variantes) ; le nom est toujours écrit à côté. */
function Swatch({ quadrant }: { quadrant: string | null }) {
  const style = quadrantStyle(quadrant);
  return <span className={`swatch${style.hatch ? ' hatch' : ''}`} style={{ ['--swatch' as string]: style.color }} aria-hidden="true" />;
}

/** Vue tableau du cumul : un mois par ligne, régimes, vues par segment, issue du mois et cumul. */
function MonthlyTable({ data, zones, pointer }: { data: Ok; zones: string[]; pointer: Pointer }) {
  const segments = data.segments ?? [];
  return (
    <div className="table-scroll bt-months" tabIndex={0} role="region" aria-label="Back-test month by month">
      <table className="rg-table">
        <thead>
          <tr>
            <th scope="col">Month-end</th>
            {zones.map((z) => <th key={z} scope="col">{zoneCode(z)} regime</th>)}
            {segments.map((s) => <th key={s.segment} scope="col" className="num" title={s.label}>{s.label.replace(/ \(.*\)$/, '')}</th>)}
            <th scope="col" className="num">Month</th>
            <th scope="col" className="num">Cumulative</th>
          </tr>
        </thead>
        <tbody>
          {[...data.points].reverse().map((p) => {
            const i = data.points.indexOf(p);
            return (
              <tr key={p.as_of} className={i === pointer.selected ? 'on' : undefined}>
                <th scope="row"><button type="button" className="link num" onClick={() => pointer.onSelect(i)}>{monthLabel(p.as_of)}</button></th>
                {zones.map((z) => <td key={z}><Swatch quadrant={p.zones[z]?.quadrant ?? null} /> {quadrantLabel(p.zones[z]?.quadrant)}</td>)}
                {segments.map((s) => {
                  const row = p.segments.find((r) => r.segment === s.segment);
                  return <td key={s.segment} className="num" title={row?.pnl_bp !== null && row?.pnl_bp !== undefined ? `captured ${formatBp(row.pnl_bp)}` : undefined}>{row?.score === null || row === undefined ? '·' : signedScore(row.score)}</td>;
                })}
                <td className="num">{formatBp(p.pnl_bp, false)}</td>
                <td className="num">{formatBp(p.cum_pnl_bp, false)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------- Un mois ----------

type MonthPanelProps = {
  point: BacktestPoint;
  zone: ZoneFilter;
  zones: string[];
  segments: SegmentStats[];
  markets: Map<string, Market>;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
  ref: Ref<HTMLElement>;
};

/** Un mois ouvert : quadrants, vue et issue de chaque segment, règles appliquées, puis le régime complet du jour. */
function MonthPanel({ point, zone, zones, segments, markets, onPrev, onNext, onClose, ref }: MonthPanelProps) {
  const month = useBacktestMonth(point.as_of);
  const detail = month.data?.status === 'ok' ? month.data : null;
  const labels = new Map(segments.map((s) => [s.segment, s]));
  const order = segments.map((s) => s.segment);
  const outcomes = (detail?.outcomes ?? []).filter((o) => labels.has(o.segment)).sort((a, b) => order.indexOf(a.segment) - order.indexOf(b.segment));
  return (
    <section className="rg-panel bt-month" aria-labelledby="bt-month" ref={ref}>
      <header className="rg-head">
        <h2 id="bt-month">Month-end <span className="num">{monthLabel(point.as_of)}</span></h2>
        <span className="w-note">views taken on {point.as_of}, measured to the next month-end</span>
        <span className="rg-head-end bt-month-nav">
          <button type="button" className="icon-button" aria-label="Previous month" disabled={!onPrev} onClick={onPrev}><ChevronLeft {...SMALL_ICON} /></button>
          <button type="button" className="icon-button" aria-label="Next month" disabled={!onNext} onClick={onNext}><ChevronRight {...SMALL_ICON} /></button>
          <button type="button" className="button small" onClick={() => askAgent(monthPrompt(point.as_of, zone))}><Sparkles {...SMALL_ICON} aria-hidden="true" /> Ask Claude</button>
          <button type="button" className="icon-button" aria-label="Close the month" onClick={onClose}><X {...SMALL_ICON} /></button>
        </span>
      </header>

      <div className="bt-month-zones">
        {zones.map((z) => {
          const info = point.zones[z];
          return (
            <div key={z} className="bt-month-zone">
              <span className="eyebrow">{zoneTitle(z)}</span>
              <span className="bt-month-quadrant"><Swatch quadrant={info?.quadrant ?? null} /> {quadrantLabel(info?.quadrant)}</span>
            </div>
          );
        })}
        <div className="bt-month-zone">
          <span className="eyebrow">Captured</span>
          <span className="bt-month-quadrant num">{formatBp(point.pnl_bp)}</span>
        </div>
        <div className="bt-month-zone">
          <span className="eyebrow">Rules fired</span>
          <span className="bt-month-quadrant num">{point.rules_fired.length}</span>
        </div>
      </div>

      {month.status === 'error' && !month.data ? (
        <div className="rg-message"><p className="inline-error" role="alert">{month.error}</p><button type="button" className="button" onClick={month.retry}>Retry</button></div>
      ) : !month.data ? (
        <div className="bt-month-loading"><Skeleton lines={5} /></div>
      ) : !detail ? (
        <p className="rg-foot">This month is not in the stored back-test.</p>
      ) : (
        <>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={`Views and outcomes, ${monthLabel(point.as_of)}`}>
            <table className="rg-table bt-outcomes">
              <thead>
                <tr>
                  <th scope="col">Segment</th>
                  <th scope="col" className="num">View</th>
                  <th scope="col" className="num">Level</th>
                  <th scope="col" className="num">Next month-end</th>
                  <th scope="col" className="num">Move</th>
                  <th scope="col" className="num">Captured</th>
                  <th scope="col">Rules applied</th>
                </tr>
              </thead>
              <tbody>
                {outcomes.map((o) => {
                  const unit = markets.get(o.segment)?.unit ?? '%';
                  return (
                    <tr key={o.segment} className={o.score === null ? 'abstain' : ''}>
                      <th scope="row">
                        <span className="bt-seg-name">{labels.get(o.segment)?.label ?? o.segment}</span>
                        <span className="bt-seg-proxy">{o.market}</span>
                      </th>
                      <td className="num strong">{o.score === null ? 'abstains' : signedScore(o.score)}</td>
                      <td className="num">{formatLevel(o.level, unit)}</td>
                      <td className="num">{formatLevel(o.next_level, unit)}</td>
                      <td className="num">{formatBp(o.move_bp)}</td>
                      <td className="num strong">{formatBp(o.pnl_bp)}</td>
                      <td>
                        <span className="seg-rules">
                          {o.applied.length ? o.applied.map((a) => <span key={a.rule} className="rule-chip">{a.rule} <span className="num">{signedScore(a.score)}</span></span>) : <span className="muted">none</span>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <details className="bt-month-full">
            <summary>Full engine output on {point.as_of}: regime, conditions, rules and signals</summary>
            <div className="regime-page">
              <RegimeBody data={detail} asOf={point.as_of} onAsk={(prompt) => askAgent(prompt)} reloading={month.reloading} />
            </div>
          </details>
        </>
      )}
    </section>
  );
}

// ---------- Petits multiples ----------

/** Petit multiple d'un segment : en-tête (proxy, statistiques ou lecture du mois survolé) et graphique à trois pistes. */
function SegmentPanel({ stats, market, points, pointer }: { stats: SegmentStats; market: Market | undefined; points: BacktestPoint[]; pointer: Pointer }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const x = makeX(points.length, width);
  const readoutId = `bt-readout-${stats.segment}`;
  const h = pointer.hover;
  const row = h !== null ? points[h]?.segments.find((s) => s.segment === stats.segment) : undefined;
  const unit = market?.unit ?? '%';
  const gains = stats.direction < 0 ? 'a + view gains when it falls' : 'a + view gains when it rises';
  return (
    <article className="bt-multiple" aria-labelledby={`bt-seg-${stats.segment}`}>
      <header className="bt-multiple-head">
        <h3 id={`bt-seg-${stats.segment}`}><span className="zone-chip">{zoneCode(stats.zone)}</span> {stats.label}</h3>
        <p className="bt-multiple-proxy">{stats.market} · {gains}</p>
        <p className="bt-multiple-readout" id={readoutId} aria-live="off">
          {h !== null && row ? (
            <>
              <strong className="num">{monthLabel(points[h].as_of)}</strong>
              <span>view <span className="num strong">{row.score === null ? 'abstains' : signedScore(row.score)}</span></span>
              <span className="num">{formatLevel(row.level, unit)} → {formatLevel(row.next_level, unit)}</span>
              <span>move <span className="num">{formatBp(row.move_bp)}</span></span>
              <span>captured <span className="num strong">{formatBp(row.pnl_bp)}</span></span>
            </>
          ) : (
            <>
              <span className="num strong">{formatBp(stats.pnl_bp)}</span>
              <span>hit rate <span className="num">{formatRate(stats.hit_rate)}</span></span>
              <span><span className="num">{stats.active_months}</span> active months</span>
              <span>drawdown <span className="num">{formatBp(stats.max_drawdown_bp)}</span></span>
              <span title="Correlation between the view and the next-month move in its favour">corr. <span className="num">{stats.score_move_corr === null ? '—' : Number(stats.score_move_corr).toFixed(2)}</span></span>
            </>
          )}
        </p>
      </header>
      <div ref={ref} className="bt-plot">
        {width > 0 && <SegmentChart x={x} points={points} segment={stats.segment} market={market} pointer={pointer} readoutId={readoutId} />}
      </div>
    </article>
  );
}

// ---------- Régimes et règles ----------

/** Barre divergente horizontale : centre = 0, longueur proportionnelle au plus grand écart du tableau. */
function BpBar({ value, max }: { value: number | null; max: number }) {
  const v = Number(value ?? 0);
  const width = max > 0 ? (Math.min(Math.abs(v), max) / max) * 50 : 0;
  return (
    <span className="dbar bt-bpbar" aria-hidden="true">
      {width > 0 && <i className={v < 0 ? 'neg' : 'pos'} style={{ left: `${v < 0 ? 50 - width : 50}%`, width: `${width}%` }} />}
    </span>
  );
}

/** Ce que les segments d'une zone ont capté pendant chacun de ses quadrants. */
function RegimesPanel({ regimes }: { regimes: RegimeStats[] }) {
  const max = Math.max(0, ...regimes.map((r) => Math.abs(Number(r.pnl_bp))));
  return (
    <section className="rg-panel" aria-labelledby="bt-regimes">
      <header className="rg-head">
        <h2 id="bt-regimes">By regime</h2>
        <span className="w-note">what the zone's segments captured while it was in each quadrant</span>
      </header>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Basis points captured by regime">
        <table className="rg-table">
          <thead>
            <tr>
              <th scope="col">Regime</th>
              <th scope="col" className="num">Months</th>
              <th scope="col" className="num">Hit rate</th>
              <th scope="col" className="bt-bar-col"><span className="visually-hidden">Bar</span></th>
              <th scope="col" className="num">Captured</th>
            </tr>
          </thead>
          <tbody>
            {regimes.map((r) => (
              <tr key={`${r.zone}-${r.quadrant}`}>
                <th scope="row"><span className="zone-chip">{zoneCode(r.zone)}</span> <Swatch quadrant={r.quadrant} /> {quadrantLabel(r.quadrant)}</th>
                <td className="num">{r.months}</td>
                <td className="num">{r.active ? formatRate(r.hits / r.active) : '—'}</td>
                <td className="bt-bar-col"><BpBar value={r.pnl_bp} max={max} /></td>
                <td className="num">{formatBp(r.pnl_bp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type RuleFilter = 'fired' | 'all';

/** Attribution par règle (avant plafonnement), règles déclenchées d'abord. */
function RulesPanel({ rules }: { rules: RuleStats[] }) {
  const [filter, setFilter] = useState<RuleFilter>('fired');
  const fired = rules.filter((r) => r.months_fired > 0 || r.months_applied > 0);
  const shown = filter === 'fired' ? fired : rules;
  const max = Math.max(0, ...shown.map((r) => Math.abs(Number(r.pnl_bp ?? 0))));
  return (
    <section className="rg-panel" aria-labelledby="bt-rules">
      <header className="rg-head">
        <h2 id="bt-rules">By rule</h2>
        <span className="w-note">{fired.length} of {rules.length} fired · attributed before the ±4 cap</span>
        <span className="rg-head-end">
          <Segmented<RuleFilter> label="Rules shown" size="s" value={filter} onChange={setFilter} options={[{ value: 'fired', label: 'Fired' }, { value: 'all', label: 'All' }]} />
        </span>
      </header>
      <div className="table-scroll bt-rules" tabIndex={0} role="region" aria-label="Basis points attributed to each rule">
        <table className="rg-table">
          <thead>
            <tr>
              <th scope="col">Rule</th>
              <th scope="col" className="num" title="Month-ends where the rule's conditions held">Fired</th>
              <th scope="col" className="num" title="Month-ends where the rule moved a scored segment">Applied</th>
              <th scope="col" className="bt-bar-col"><span className="visually-hidden">Bar</span></th>
              <th scope="col" className="num">Attributed</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.rule} className={r.months_fired === 0 ? 'abstain' : ''}>
                <th scope="row">
                  <code>{r.rule}</code>
                  <span className="bt-rule-chain">{r.chain}{r.zones.length ? ` · ${r.zones.map(zoneCode).join(', ')}` : ''}{r.status !== 'active' ? ` · ${r.status}` : ''}</span>
                </th>
                <td className="num">{r.months_fired}</td>
                <td className="num">{r.months_applied}</td>
                <td className="bt-bar-col"><BpBar value={r.pnl_bp} max={max} /></td>
                <td className="num">{formatBp(r.pnl_bp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="rg-foot">A rule's share is its own effect / 4 × the move; the engine caps each segment at ±4, so the shares do not add up to the total.</p>
    </section>
  );
}

// ---------- Méthode ----------

/** Méthode, proxies de marché, limites, avertissements et mise en garde du back-test. */
function MethodPanel({ data }: { data: Ok }) {
  const markets = data.method?.markets ?? [];
  return (
    <>
      <section className="rg-panel bt-method" aria-labelledby="bt-method">
        <header className="rg-head"><h2 id="bt-method">Method</h2><span className="w-note">same numbers as the agent's get_backtest tool</span></header>
        <div className="bt-method-grid">
          <dl className="bt-method-list">
            <div><dt>Decision dates</dt><dd>Every month-end at 23:59:59 UTC, with only the observations known at that time (point-in-time).</dd></div>
            <div><dt>Position</dt><dd>Engine score / 4, from −1 (−4, underweight) to +1 (+4, overweight); 0 or an abstention holds nothing.</dd></div>
            <div><dt>Outcome</dt><dd>Move of the market proxy to the next month-end, in basis points, signed so that a gain for a + view is positive.</dd></div>
            <div><dt>Captured</dt><dd>Position × signed move. No carry, roll-down or transaction costs; no compounding.</dd></div>
            <div><dt>Benchmark</dt><dd>A constant +4 view on the same segments over the same months.</dd></div>
          </dl>
          <div>
            <h3 className="bt-sub">Market proxies</h3>
            <ul className="bt-markets">
              {markets.map((m) => (
                <li key={m.segment}>
                  <span>{data.segments?.find((s) => s.segment === m.segment)?.label ?? m.segment}</span>
                  <span className="muted">{m.label}</span>
                  <code>{m.legs.map(([code, w], i) => `${i ? (w < 0 ? ' − ' : ' + ') : w < 0 ? '−' : ''}${code}`).join('')}</code>
                </li>
              ))}
            </ul>
            <h3 className="bt-sub">Caveats</h3>
            <ul className="bt-caveats">
              <li>The outcome is measured with today's values of the proxies; the views use only what was known on each date.</li>
              <li>Curves are approximated by 10-year yield minus the policy rate (no 2-year yield in the catalogue); the Bund 10-year comes from the Bundesbank curve (substitute).</li>
              <li>Some public inputs (HLW neutral rates, FOMC projections, breakevens) have a history rebuilt after the fact: the months concerned are flagged as reconstructed.</li>
              <li>The rules were written in 2026: this checks their consistency over the past, not out-of-sample performance.</li>
            </ul>
          </div>
        </div>
      </section>
      {data.warnings?.length ? (
        <section className="rg-panel" aria-labelledby="bt-warnings">
          <header className="rg-head"><TriangleAlert {...SMALL_ICON} className="warn-icon" aria-hidden="true" /><h2 id="bt-warnings">Warnings</h2><span className="w-note">{data.warnings.length}</span></header>
          <ul className="rg-warnings">{data.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </section>
      ) : null}
      {data.disclaimer && <p className="rg-disclaimer">{data.disclaimer}</p>}
    </>
  );
}
