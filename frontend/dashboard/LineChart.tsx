// Courbes en SVG : un panneau par unité (jamais deux échelles sur un même axe), axe des dates partagé,
// réticule qui se cale sur la date la plus proche, info-bulle avec toutes les séries, navigation au clavier.
// Une série seule dans son panneau reçoit une aire en dégradé ; à plusieurs, les lignes restent nues pour rester lisibles.

import { scaleLinear, scaleUtc } from 'd3-scale';
import { area, curveLinear, curveStepAfter, line } from 'd3-shape';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatDate, formatValue, unitSuffix } from './format.ts';

export type ChartSeries = {
  code: string;
  label: string;
  color: string;
  unit: string | null;
  /** Série à paliers (taux directeurs) : tracée en marches, pas en diagonale. */
  step: boolean;
  points: [string, number | null][];
};

type Props = { series: ChartSeries[]; fresh?: boolean; delta?: boolean; ariaLabel: string };

const AXIS_H = 22;
const RIGHT = 54;
const TOP = 8;
const GAP = 14;

const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((s) => (Math.abs(s.width - width) < 1 && Math.abs(s.height - height) < 1 ? s : { width, height }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Dernier point connu à la date `t` ou avant : pas d'interpolation, pas de valeur inventée. */
function valueAt(points: { t: number; v: number | null }[], t: number): { t: number; v: number | null } | null {
  let lo = 0;
  let hi = points.length - 1;
  if (hi < 0 || points[0].t > t) return null;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (points[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return points[lo];
}

function tickFormat(span: number) {
  const day = 86_400_000;
  if (span > 3 * 365 * day) return (d: Date) => String(d.getUTCFullYear());
  if (span > 120 * day) return (d: Date) => d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  return (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Identifiant utilisable dans url(#…) : celui de React contient des caractères refusés par certains navigateurs. */
const useSvgId = () => `g${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

export function LineChart({ series, fresh, delta, ariaLabel }: Props) {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const gradient = useSvgId();

  const prepared = useMemo(
    () => series.map((s) => ({ ...s, pts: s.points.map(([d, v]) => ({ t: toTime(d), v })).filter((p) => Number.isFinite(p.t)) })),
    [series],
  );

  // Panneaux : les séries d'une même unité partagent un axe ; deux unités = deux panneaux empilés.
  const panels = useMemo(() => {
    const groups = new Map<string, typeof prepared>();
    for (const s of prepared) {
      const key = s.unit ?? '';
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    return [...groups.entries()].map(([unit, members]) => ({ unit, members }));
  }, [prepared]);

  const times = prepared.flatMap((s) => s.pts.map((p) => p.t));
  const allDates = useMemo(() => [...new Set(times)].sort((a, b) => a - b), [times.length, prepared]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasData = allDates.length > 0;

  const plotW = Math.max(0, width - RIGHT);
  const panelH = panels.length ? Math.max(30, (height - AXIS_H - TOP - GAP * (panels.length - 1)) / panels.length) : 0;
  const x = scaleUtc().domain(hasData ? [new Date(allDates[0]), new Date(allDates.at(-1)!)] : [new Date(0), new Date(1)]).range([0, plotW]);

  const layout = panels.map((panel, index) => {
    const values = panel.members.flatMap((s) => s.pts.flatMap((p) => (p.v === null ? [] : [p.v])));
    let [lo, hi] = values.length ? [Math.min(...values), Math.max(...values)] : [0, 1];
    if (lo === hi) [lo, hi] = [lo - Math.abs(lo || 1) * 0.05, hi + Math.abs(hi || 1) * 0.05];
    const pad = (hi - lo) * 0.08;
    const top = TOP + index * (panelH + GAP);
    const y = scaleLinear().domain([lo - pad, hi + pad]).nice(4).range([top + panelH, top]);
    return { ...panel, y, top };
  });

  const span = hasData ? allDates.at(-1)! - allDates[0] : 0;
  const fmt = tickFormat(span);
  const xTicks = hasData ? x.ticks(Math.max(2, Math.floor(plotW / 96))) : [];
  const hoverT = hover === null ? null : allDates[hover];

  const pick = (clientX: number, target: Element) => {
    if (!hasData) return;
    const rect = target.getBoundingClientRect();
    const t = x.invert(Math.min(plotW, Math.max(0, clientX - rect.left))).getTime();
    let best = 0;
    let lo = 0;
    let hi = allDates.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (allDates[mid] < t) lo = mid + 1;
      else hi = mid - 1;
    }
    best = lo >= allDates.length ? allDates.length - 1 : lo > 0 && t - allDates[lo - 1] < allDates[lo] - t ? lo - 1 : lo;
    setHover(best);
  };

  const onKey = (event: KeyboardEvent) => {
    if (!hasData) return;
    const step = event.shiftKey ? 10 : 1;
    if (event.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? allDates.length) - step));
    else if (event.key === 'ArrowRight') setHover((h) => Math.min(allDates.length - 1, (h ?? allDates.length - 2) + step));
    else if (event.key === 'Home') setHover(0);
    else if (event.key === 'End') setHover(allDates.length - 1);
    else if (event.key === 'Escape') setHover(null);
    else return;
    event.preventDefault();
  };

  const tooltipLeft = hoverT === null ? 0 : x(new Date(hoverT));
  const flip = tooltipLeft > plotW * 0.6;

  return (
    <div className="chart" ref={ref}>
      {width > 0 && height > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          tabIndex={hasData ? 0 : -1}
          onKeyDown={onKey}
          onBlur={() => setHover(null)}
          onPointerMove={(e: PointerEvent<SVGSVGElement>) => pick(e.clientX, e.currentTarget)}
          onPointerLeave={() => setHover(null)}
        >
          {layout.map((panel) => (
            <g key={panel.unit}>
              {panel.y.ticks(4).map((tick) => (
                <g key={tick} className={tick === 0 && delta ? 'grid zero' : 'grid'}>
                  <line x1={0} x2={plotW} y1={panel.y(tick)} y2={panel.y(tick)} />
                  <text x={plotW + 8} y={panel.y(tick)} dy="0.32em">{formatValue(tick, panel.unit, false)}</text>
                </g>
              ))}
              {layout.length > 1 && <text className="panel-unit" x={plotW + 8} y={panel.top - 1}>{unitSuffix(panel.unit) || 'level'}</text>}
              {panel.members.map((s, index) => {
                const curve = s.step ? curveStepAfter : curveLinear;
                const path = line<{ t: number; v: number | null }>()
                  .defined((p) => p.v !== null)
                  .x((p) => x(new Date(p.t)))
                  .y((p) => panel.y(p.v ?? 0))
                  .curve(curve)(s.pts);
                const fill = panel.members.length === 1 && !delta
                  ? area<{ t: number; v: number | null }>()
                    .defined((p) => p.v !== null)
                    .x((p) => x(new Date(p.t)))
                    .y0(panel.top + panelH)
                    .y1((p) => panel.y(p.v ?? 0))
                    .curve(curve)(s.pts)
                  : null;
                const id = `${gradient}-${panel.unit.replace(/[^a-zA-Z0-9_-]/g, '')}-${index}`;
                const last = [...s.pts].reverse().find((p) => p.v !== null);
                return (
                  <g key={s.code}>
                    {fill && (
                      <>
                        <defs>
                          <linearGradient id={id} x1="0" x2="0" y1={panel.top} y2={panel.top + panelH} gradientUnits="userSpaceOnUse">
                            <stop offset="0" stopColor={s.color} stopOpacity={0.2} />
                            <stop offset="1" stopColor={s.color} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <path d={fill} fill={`url(#${id})`} />
                      </>
                    )}
                    <path d={path ?? ''} fill="none" stroke={s.color} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
                    {last && (
                      <g className={fresh ? 'end fresh' : 'end'} transform={`translate(${x(new Date(last.t))},${panel.y(last.v!)})`}>
                        <circle r={fresh ? 9 : 0} className="pulse" stroke={s.color} />
                        <circle r={3.5} fill={s.color} className="end-dot" />
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          ))}

          <g className="axis" transform={`translate(0,${height - AXIS_H + 6})`}>
            {xTicks.map((tick) => (
              <text key={tick.getTime()} x={x(tick)} y={8} textAnchor="middle">{fmt(tick)}</text>
            ))}
          </g>

          {hoverT !== null && (
            <g className="crosshair">
              <line x1={tooltipLeft} x2={tooltipLeft} y1={TOP} y2={height - AXIS_H} />
              {layout.flatMap((panel) =>
                panel.members.map((s) => {
                  const p = valueAt(s.pts, hoverT);
                  return p && p.v !== null ? <circle key={s.code} cx={x(new Date(p.t))} cy={panel.y(p.v)} r={4} fill={s.color} /> : null;
                }),
              )}
            </g>
          )}
        </svg>
      )}

      {hoverT !== null && (
        <div className="tooltip" style={{ left: tooltipLeft, transform: flip ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }} role="status">
          <div className="tooltip-date">{formatDate(new Date(hoverT).toISOString().slice(0, 10))}</div>
          {prepared.map((s) => {
            const p = valueAt(s.pts, hoverT);
            return (
              <div className="tooltip-row" key={s.code}>
                <span className="key" style={{ background: s.color }} />
                <strong>{delta && p?.v != null ? `${p.v >= 0 ? '+' : ''}${formatValue(p.v, s.unit)}` : formatValue(p?.v ?? null, s.unit)}</strong>
                <span>{s.label}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Petite courbe sans axes pour les tuiles de chiffre clé : aire en dégradé et point sur la dernière valeur. */
export function Sparkline({ points, color, step }: { points: [string, number | null][]; color: string; step?: boolean }) {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const gradient = useSvgId();
  const pts = points.filter(([, v]) => v !== null).map(([d, v]) => ({ t: toTime(d), v: v as number }));
  let path = '';
  let fill = '';
  let end: { x: number; y: number } | null = null;
  if (pts.length > 1 && width > 0) {
    const x = scaleUtc().domain([new Date(pts[0].t), new Date(pts.at(-1)!.t)]).range([1, width - 5]);
    const values = pts.map((p) => p.v);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const y = scaleLinear().domain(lo === hi ? [lo - 1, hi + 1] : [lo, hi]).range([height - 2, 5]);
    const curve = step ? curveStepAfter : curveLinear;
    path = line<{ t: number; v: number }>().x((p) => x(new Date(p.t))).y((p) => y(p.v)).curve(curve)(pts) ?? '';
    fill = area<{ t: number; v: number }>().x((p) => x(new Date(p.t))).y0(height).y1((p) => y(p.v)).curve(curve)(pts) ?? '';
    end = { x: x(new Date(pts.at(-1)!.t)), y: y(pts.at(-1)!.v) };
  }
  return (
    <div className="spark" ref={ref} aria-hidden="true">
      {width > 0 && (
        <svg width={width} height={height}>
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity={0.24} />
              <stop offset="1" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={fill} fill={`url(#${gradient})`} />
          <path d={path} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
          {end && <circle cx={end.x} cy={end.y} r={2.75} fill={color} className="spark-end" />}
        </svg>
      )}
    </div>
  );
}
