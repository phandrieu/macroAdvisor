// Widgets du Desk : cadre commun (barre de titre qui sert de poignée, actions au survol), courbe, chiffre clé,
// flux des dernières publications. L'agent est dans AgentWidget.tsx, le régime macro dans frontend/regime/RegimeCard.tsx.

import { ArrowDownRight, ArrowUpRight, ChartSpline, Compass, Gauge, GripVertical, LineChart as LineIcon, Minus, Pencil, Rss, Sparkles, Table2, TrendingUp, X, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useCatalog, useLive, useSeries, type SeriesInfo } from './api.ts';
import { emptyMessage, formatAge, formatChange, formatDate, formatStamp, formatValue, frequencyName, sinceStart, splitValue, zoneCode } from './format.ts';
import type { ChartWidget, FeedWidget, Range, StatWidget, Widget, WidgetKind } from './layout.ts';
import { LineChart, Sparkline, type ChartSeries } from './LineChart.tsx';
import { SeriesPicker } from './SeriesPicker.tsx';
import { ProxyTag, Segmented, SERIES_COLORS, Skeleton, SMALL_ICON, useNow } from './ui.tsx';

export type WidgetProps<W extends Widget> = { widget: W; onChange: (patch: Partial<W>) => void; onRemove: () => void };

/** Icône de chaque type de widget : barre de titre, menu d'ajout, palette ⌘K. */
export const KIND_ICON: Record<WidgetKind, LucideIcon> = { chart: ChartSpline, stat: Gauge, feed: Rss, agent: Sparkles, regime: Compass };

/**
 * Cadre commun : barre de titre (poignée de déplacement), réglages toujours visibles (`tools`),
 * actions qui apparaissent au survol ou au focus (`actions`), bouton de retrait.
 */
export function Frame({ widget, title, tools, actions, children, onRemove, className }: {
  widget: Pick<Widget, 'id' | 'kind'>;
  title: string;
  tools?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  onRemove: () => void;
  className?: string;
}) {
  const Icon = KIND_ICON[widget.kind];
  return (
    <article id={`w-${widget.id}`} tabIndex={-1} aria-label={title} className={`widget w-${widget.kind} ${className ?? ''}`}>
      <header className="w-head">
        <span className="w-kind" aria-hidden="true">
          <Icon size={13} strokeWidth={1.7} className="w-icon" />
          <GripVertical size={13} strokeWidth={1.7} className="w-grip" />
        </span>
        <h2 className="w-title" title={title}>{title}</h2>
        {tools && <div className="w-tools">{tools}</div>}
        <div className="w-actions">
          {actions}
          <button type="button" className="icon-button" onClick={onRemove} aria-label={`Remove ${title}`} title="Remove">
            <X {...SMALL_ICON} />
          </button>
        </div>
      </header>
      <div className="w-body">{children}</div>
    </article>
  );
}

const isStep = (info?: SeriesInfo) => info?.frequency === 'irreguliere';

/** Tampon de vintage : quand la valeur est devenue connue. S'allume quand une valeur arrive en direct. */
export function Stamp({ at, fresh, prefix = 'Known' }: { at: string | null | undefined; fresh?: boolean; prefix?: string }) {
  return (
    <span className={fresh ? 'stamp fresh' : 'stamp'} title={at ?? ''}>
      <span className="stamp-dot" aria-hidden="true" />
      {prefix} {formatStamp(at)}
    </span>
  );
}

/** Variation en pastille teintée, avec une flèche en plus de la couleur (lisible sans distinguer les couleurs). */
export function DeltaPill({ change, suffix }: { change: { text: string; sign: -1 | 0 | 1 } | null; suffix?: string }) {
  if (!change) return null;
  const Arrow = change.sign > 0 ? ArrowUpRight : change.sign < 0 ? ArrowDownRight : Minus;
  const tone = change.sign > 0 ? 'up' : change.sign < 0 ? 'down' : 'flat';
  return (
    <span className={`delta-pill num ${tone}`}>
      <Arrow size={12} strokeWidth={2} aria-hidden="true" />
      {change.text}
      {suffix && <span className="delta-suffix">{suffix}</span>}
    </span>
  );
}

/** Nombre en grand, unité en petit à côté. */
function Figure({ value, unit, fresh, size = 'big' }: { value: number | null | undefined; unit: string | null; fresh?: boolean; size?: 'big' | 'small' }) {
  const { number, unit: suffix } = splitValue(value, unit);
  return (
    <span className={`${size} num${fresh ? ' flash' : ''}`}>
      {number}
      {suffix && <small>{suffix === '%' ? '%' : ` ${suffix}`}</small>}
    </span>
  );
}

// ---------- Courbe ----------

const CHART_RANGES: Range[] = ['1M', '3M', '6M', '1Y', '5Y', 'MAX'];

export function ChartCard({ widget, onChange, onRemove }: WidgetProps<ChartWidget>) {
  const byCode = useCatalog((s) => s.byCode);
  const results = useSeries(widget.series, widget.range);
  const [picking, setPicking] = useState(false);
  const [table, setTable] = useState(false);

  const series: ChartSeries[] = widget.series.map((code, i) => {
    const info = byCode.get(code);
    const points = results[i]?.data?.points ?? [];
    return { code, label: info?.name ?? code, color: SERIES_COLORS[i], unit: results[i]?.data?.unit_code ?? info?.unit_code ?? null, step: isStep(info), points: widget.delta ? sinceStart(points) : points };
  });
  const loading = results.some((r) => r.loading);
  const firstLoad = results.length > 0 && results.every((r) => !r.data) && loading;
  const failed = results.filter((r) => r.error && !r.data).length;
  const fresh = results.some((r) => r.fresh);
  const newest = results.map((r) => r.data?.last?.available_at).filter(Boolean).sort().at(-1);
  const empty = widget.series.length > 0 && !firstLoad && series.every((s) => s.points.every(([, v]) => v === null));

  const title = widget.title || series.map((s) => s.label).join(' · ') || 'New chart';

  return (
    <Frame
      widget={widget}
      title={title}
      onRemove={onRemove}
      tools={widget.series.length > 0 && <Segmented size="s" label="Range" value={widget.range} options={CHART_RANGES} onChange={(range) => onChange({ range })} />}
      actions={
        <>
          <button type="button" className={widget.delta ? 'icon-button on' : 'icon-button'} aria-pressed={widget.delta} onClick={() => onChange({ delta: !widget.delta })} title="Change since start of range" aria-label="Change since start of range">
            <TrendingUp {...SMALL_ICON} />
          </button>
          <button type="button" className={table ? 'icon-button on' : 'icon-button'} aria-pressed={table} onClick={() => setTable(!table)} title="Table view" aria-label="Table view">
            {table ? <LineIcon {...SMALL_ICON} /> : <Table2 {...SMALL_ICON} />}
          </button>
          <button type="button" className="icon-button" onClick={() => setPicking(true)} title="Choose series" aria-label="Choose series">
            <Pencil {...SMALL_ICON} />
          </button>
        </>
      }
    >
      {widget.series.length === 0 ? (
        <div className="empty center">
          <p>Plot one to four series from the database. Same units share an axis; different units stack.</p>
          <button type="button" className="button primary" onClick={() => setPicking(true)}>Choose series</button>
        </div>
      ) : (
        <>
          <div className="chart-top">
            <ul className="legend">
              {series.map((s, i) => {
                const data = results[i]?.data;
                const raw = data?.points ?? [];
                const firstValue = raw.find(([, v]) => v !== null)?.[1];
                const change = formatChange(firstValue, data?.last?.value, s.unit);
                const info = byCode.get(s.code);
                return (
                  <li key={s.code}>
                    <span className="key" style={{ background: s.color }} />
                    <span className="legend-name" title={`${s.code} · ${info?.unit_label ?? ''}`}>{s.label}</span>
                    {info?.substitute && <ProxyTag warnings={info.warnings} />}
                    <Figure value={data?.last?.value} unit={s.unit} fresh={results[i]?.fresh} size="small" />
                    {change && <span className={`num delta ${change.sign > 0 ? 'up' : change.sign < 0 ? 'down' : ''}`}>{change.text}</span>}
                  </li>
                );
              })}
            </ul>
            <Stamp at={newest} fresh={fresh} prefix="Latest" />
          </div>
          {failed > 0 && <p className="inline-error" role="alert">{failed === widget.series.length ? 'Could not load these series.' : `${failed} series could not be loaded.`} The rest is shown.</p>}
          {firstLoad ? (
            <Skeleton lines={4} />
          ) : empty ? (
            <div className="empty center"><p>{emptyMessage(results.map((r) => r?.data?.status))}</p><button type="button" className="link" onClick={() => onChange({ range: 'MAX' })}>Show everything</button></div>
          ) : table ? (
            <SeriesTable series={series} />
          ) : (
            <div className={loading ? 'chart-wrap dim' : 'chart-wrap'}>
              <LineChart series={series} fresh={fresh} delta={widget.delta} ariaLabel={`${title}, ${widget.range}`} />
            </div>
          )}
        </>
      )}
      <SeriesPicker open={picking} onClose={() => setPicking(false)} initial={widget.series} multiple title="Series on this chart" onApply={(codes) => onChange({ series: codes })} />
    </Frame>
  );
}

/** Vue tableau des 30 dernières dates : les valeurs restent lisibles sans survol. */
function SeriesTable({ series }: { series: ChartSeries[] }) {
  const dates = [...new Set(series.flatMap((s) => s.points.map(([d]) => d)))].sort().reverse().slice(0, 30);
  const lookup = series.map((s) => new Map(s.points));
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Values">
      <table>
        <thead>
          <tr>
            <th scope="col">Period</th>
            {series.map((s) => <th scope="col" key={s.code} className="num">{s.code}</th>)}
          </tr>
        </thead>
        <tbody>
          {dates.map((d) => (
            <tr key={d}>
              <th scope="row">{formatDate(d)}</th>
              {series.map((s, i) => <td key={s.code} className="num">{formatValue(lookup[i].get(d) ?? null, s.unit, false)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- Chiffre clé ----------

export function StatCard({ widget, onChange, onRemove }: WidgetProps<StatWidget>) {
  const info = useCatalog((s) => s.byCode.get(widget.series));
  const [result] = useSeries([widget.series], widget.range);
  const [picking, setPicking] = useState(false);
  const data = result?.data;
  const unit = data?.unit_code ?? info?.unit_code ?? null;
  const first = data?.points.find(([, v]) => v !== null)?.[1];
  const change = formatChange(first, data?.last?.value, unit);

  return (
    <Frame
      widget={widget}
      className="stat"
      title={info?.name ?? widget.series}
      onRemove={onRemove}
      actions={
        <>
          <Segmented size="s" label="Change over" value={widget.range} options={['1M', '3M', '1Y'] as Range[]} onChange={(range) => onChange({ range })} />
          <button type="button" className="icon-button" onClick={() => setPicking(true)} title="Change series" aria-label="Change series">
            <Pencil {...SMALL_ICON} />
          </button>
        </>
      }
    >
      {!data && result?.loading ? (
        <Skeleton lines={2} />
      ) : !data ? (
        <p className="inline-error" role="alert">Could not load {widget.series}.</p>
      ) : (
        <div className="stat-body">
          <p className="stat-id">
            <span className="zone-chip">{zoneCode(info?.geo_zone)}</span>
            <code>{widget.series}</code>
            <span>{frequencyName(info?.frequency)}</span>
            {info?.substitute && <ProxyTag warnings={info.warnings} />}
          </p>
          <div className="stat-figure">
            <Figure value={data.last?.value} unit={unit} fresh={result.fresh} />
            <DeltaPill change={change} suffix={widget.range} />
          </div>
          <Sparkline points={data.points} color={SERIES_COLORS[0]} step={isStep(info)} />
          <div className="stat-foot">
            <Stamp at={data.last?.available_at} fresh={result.fresh} />
            <span>period {formatDate(data.last?.period, false)}</span>
          </div>
        </div>
      )}
      <SeriesPicker open={picking} onClose={() => setPicking(false)} initial={[widget.series]} multiple={false} title="Series for this figure" onApply={([series]) => series && onChange({ series })} />
    </Frame>
  );
}

// ---------- Dernières publications ----------

export function FeedCard({ widget, onRemove }: WidgetProps<FeedWidget>) {
  const { series, status, load } = useCatalog();
  const lastChange = useLive((s) => s.lastChange);
  const now = useNow();

  // Une nouvelle valeur arrive : on relit le catalogue pour mettre à jour dates et compteurs.
  useEffect(() => {
    if (lastChange) void load();
  }, [lastChange?.receivedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = [...series].filter((s) => s.last_available_at).sort((a, b) => (b.last_available_at ?? '').localeCompare(a.last_available_at ?? ''));
  const recent = (code: string) => lastChange && lastChange.codes.includes(code) && now - lastChange.receivedAt < 6_000;

  return (
    <Frame widget={widget} title="Latest releases" onRemove={onRemove} tools={<span className="w-note">newest first · live</span>}>
      {status !== 'ready' && series.length === 0 ? (
        status === 'error' ? <p className="inline-error" role="alert">Could not load the catalogue. <button type="button" className="link" onClick={() => void load()}>Retry</button></p> : <Skeleton lines={6} />
      ) : (
        <ol className="feed">
          {rows.map((s) => (
            <li key={s.code} className={recent(s.code) ? 'fresh' : ''}>
              <span className="zone-chip">{zoneCode(s.geo_zone)}</span>
              <span className="feed-main">
                <span className="feed-name">
                  {s.name}
                  {s.substitute && <ProxyTag warnings={s.warnings} />}
                </span>
                <span className="feed-meta"><code>{s.code}</code> · {frequencyName(s.frequency)} · {formatStamp(s.last_available_at)}</span>
              </span>
              <span className="feed-age num" title={s.last_available_at ?? ''}>{formatAge(s.last_available_at, now)}</span>
            </li>
          ))}
        </ol>
      )}
    </Frame>
  );
}
