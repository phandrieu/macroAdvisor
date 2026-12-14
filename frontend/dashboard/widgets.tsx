// Widgets du dashboard : cadre commun (poignée de déplacement, titre, actions), courbe, chiffre clé,
// flux des dernières publications. L'agent est dans AgentWidget.tsx.

import { ArrowDownRight, ArrowUpRight, GripVertical, LineChart as LineIcon, Minus, Pencil, Table2, Trash2, TrendingUp } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useCatalog, useLive, useSeries, type SeriesInfo } from './api.ts';
import { formatAge, formatChange, formatDate, formatStamp, formatValue, frequencyName, sinceStart, zoneName } from './format.ts';
import type { ChartWidget, FeedWidget, Range, StatWidget, Widget } from './layout.ts';
import { LineChart, Sparkline, type ChartSeries } from './LineChart.tsx';
import { SeriesPicker } from './SeriesPicker.tsx';
import { ICON, ProxyTag, Segmented, SERIES_COLORS, Skeleton } from './ui.tsx';

export type WidgetProps<W extends Widget> = { widget: W; onChange: (patch: Partial<W>) => void; onRemove: () => void };

/** Horloge partagée pour les anciennetés (« 12 s ago ») : un seul intervalle par composant monté. */
export function useNow(every = 1_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

export function Frame({ title, subtitle, actions, children, onRemove, className }: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  onRemove: () => void;
  className?: string;
}) {
  return (
    <article className={`widget ${className ?? ''}`}>
      <header className="w-head">
        <span className="grip" aria-hidden="true" title="Drag to move">
          <GripVertical size={14} strokeWidth={1.6} />
        </span>
        <div className="w-title">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="w-actions">
          {actions}
          <button type="button" className="icon-button quiet" onClick={onRemove} aria-label="Remove widget" title="Remove">
            <Trash2 {...ICON} />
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
      title={title}
      subtitle={widget.series.length ? <Stamp at={newest} fresh={fresh} prefix="Latest known" /> : 'No series yet'}
      onRemove={onRemove}
      actions={
        <>
          <Segmented size="s" label="Range" value={widget.range} options={CHART_RANGES} onChange={(range) => onChange({ range })} />
          <button type="button" className={widget.delta ? 'icon-button on' : 'icon-button'} aria-pressed={widget.delta} onClick={() => onChange({ delta: !widget.delta })} title="Change since start of range">
            <TrendingUp {...ICON} />
          </button>
          <button type="button" className={table ? 'icon-button on' : 'icon-button'} aria-pressed={table} onClick={() => setTable(!table)} title="Table view">
            {table ? <LineIcon {...ICON} /> : <Table2 {...ICON} />}
          </button>
          <button type="button" className="icon-button" onClick={() => setPicking(true)} title="Choose series" aria-label="Choose series">
            <Pencil {...ICON} />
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
                  <strong className={results[i]?.fresh ? 'num flash' : 'num'}>{formatValue(data?.last?.value, s.unit)}</strong>
                  {change && <span className={`num delta ${change.sign > 0 ? 'up' : change.sign < 0 ? 'down' : ''}`}>{change.text}</span>}
                </li>
              );
            })}
          </ul>
          {failed > 0 && <p className="inline-error" role="alert">{failed === widget.series.length ? 'Could not load these series.' : `${failed} series could not be loaded.`} The rest is shown.</p>}
          {firstLoad ? (
            <Skeleton lines={4} />
          ) : empty ? (
            <div className="empty center"><p>No values stored for this range. Try a longer one.</p><button type="button" className="link" onClick={() => onChange({ range: 'MAX' })}>Show everything</button></div>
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
  const Arrow = !change ? Minus : change.sign > 0 ? ArrowUpRight : change.sign < 0 ? ArrowDownRight : Minus;

  return (
    <Frame
      className="stat"
      title={info?.name ?? widget.series}
      subtitle={<>{widget.series} · {zoneName(info?.geo_zone)}{info?.substitute && <> · <ProxyTag warnings={info.warnings} /></>}</>}
      onRemove={onRemove}
      actions={
        <>
          <Segmented size="s" label="Change over" value={widget.range} options={['1M', '3M', '1Y'] as Range[]} onChange={(range) => onChange({ range })} />
          <button type="button" className="icon-button" onClick={() => setPicking(true)} title="Change series" aria-label="Change series">
            <Pencil {...ICON} />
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
          <div className="stat-figure">
            <span className={result.fresh ? 'big num flash' : 'big num'}>{formatValue(data.last?.value, unit)}</span>
            {change && (
              <span className={`num delta ${change.sign > 0 ? 'up' : change.sign < 0 ? 'down' : ''}`}>
                <Arrow size={14} strokeWidth={1.8} aria-hidden="true" />
                {change.text} <span className="muted">· {widget.range}</span>
              </span>
            )}
          </div>
          <Sparkline points={data.points} color={SERIES_COLORS[0]} step={isStep(info)} />
          <div className="stat-foot">
            <Stamp at={data.last?.available_at} fresh={result.fresh} />
            <span className="muted">period {formatDate(data.last?.period, false)}</span>
          </div>
        </div>
      )}
      <SeriesPicker open={picking} onClose={() => setPicking(false)} initial={[widget.series]} multiple={false} title="Series for this figure" onApply={([series]) => series && onChange({ series })} />
    </Frame>
  );
}

// ---------- Dernières publications ----------

export function FeedCard({ onRemove }: WidgetProps<FeedWidget>) {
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
    <Frame title="Latest releases" subtitle="Newest vintage first, updates live" onRemove={onRemove}>
      {status !== 'ready' && series.length === 0 ? (
        status === 'error' ? <p className="inline-error" role="alert">Could not load the catalogue. <button type="button" className="link" onClick={() => void load()}>Retry</button></p> : <Skeleton lines={6} />
      ) : (
        <ol className="feed">
          {rows.map((s) => (
            <li key={s.code} className={recent(s.code) ? 'fresh' : ''}>
              <span className="feed-age num">{formatAge(s.last_available_at, now)}</span>
              <span className="feed-main">
                <span className="feed-name">{s.name}</span>
                <span className="feed-meta"><code>{s.code}</code> · {frequencyName(s.frequency)} · {formatStamp(s.last_available_at)}</span>
              </span>
              {s.substitute && <ProxyTag warnings={s.warnings} />}
            </li>
          ))}
        </ol>
      )}
    </Frame>
  );
}
