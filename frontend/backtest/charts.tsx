// Graphiques SVG de l'onglet Back-test, tous sur le même axe des mois (une fin de mois = un pas) :
// - CumulativeChart : points de base captés, cumulés, tous segments de la région ;
// - RegimeBands : quadrant de chaque zone, mois par mois (épisodes nommés au-dessus de la bande) ;
// - SegmentChart : petits multiples par segment, trois pistes d'un axe chacune (jamais deux échelles) :
//   le marché (niveau du proxy), la vue du moteur (−4…+4), les points de base captés cumulés.
// Le cumul est porté au mois de la décision : la valeur d'un mois inclut la vue prise ce jour-là, réalisée sur le mois
// suivant (même convention que agent.get_backtest, les totaux et les tableaux). Chaque piste a sa ligne de titre au-dessus.
// Survol et flèches ←/→ : réticule partagé par tous les graphiques ; clic ou Entrée : ouvre le mois.

import { scaleLinear } from 'd3-scale';
import { area, curveLinear, line } from 'd3-shape';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { formatBp, quadrantKey, quadrantLabel, QUADRANT_STYLE, type BacktestPoint, type Market, type PointSegment, type Spell } from './model.ts';

const LEFT = 52;
const RIGHT = 14;
const AXIS_H = 18;
const ROW = 16; // ligne de titre d'une piste

export type XScale = { n: number; width: number; step: number; x: (i: number) => number; index: (px: number) => number };

/** Axe des mois : n pas égaux entre la marge gauche (graduations) et la marge droite ; x(i) = centre du pas. */
export function makeX(n: number, width: number): XScale {
  const inner = Math.max(1, width - LEFT - RIGHT);
  const step = inner / Math.max(1, n);
  return {
    n, width, step,
    x: (i) => LEFT + (i + 0.5) * step,
    index: (px) => Math.min(n - 1, Math.max(0, Math.floor((px - LEFT) / step))),
  };
}

/** Largeur d'un conteneur, suivie par ResizeObserver (le volet agent ou la fenêtre peuvent la changer). */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth((w) => (Math.abs(w - entry.contentRect.width) < 1 ? w : Math.floor(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export type Pointer = { hover: number | null; selected: number; onHover: (i: number | null) => void; onSelect: (i: number) => void };

/** Survol, clic et clavier communs : le conteneur est focalisable, ←/→ déplacent le réticule, Entrée ouvre le mois. */
function Interactive({ x, pointer, label, height, children, describedBy }: { x: XScale; pointer: Pointer; label: string; height: number; children: ReactNode; describedBy?: string }) {
  const { hover, selected, onHover, onSelect } = pointer;
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    onHover(px < LEFT - 6 ? null : x.index(px));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = hover ?? (selected >= 0 ? selected : x.n - 1);
    const next = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: x.n - 1, PageUp: current - 12, PageDown: current + 12 }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      onHover(Math.min(x.n - 1, Math.max(0, next)));
    } else if (event.key === 'Enter' && hover !== null) {
      event.preventDefault();
      onSelect(hover);
    }
  };
  return (
    <div className="bt-chart" tabIndex={0} role="group" aria-label={`${label}. Left and right arrows move through the months, Enter opens one.`} aria-describedby={describedBy} onKeyDown={onKeyDown} onBlur={() => onHover(null)}>
      <svg width={x.width} height={height} role="img" aria-label={label} onPointerMove={move} onPointerLeave={() => onHover(null)} onClick={() => hover !== null && onSelect(hover)}>
        {children}
      </svg>
    </div>
  );
}

/** Repères verticaux : mois ouvert (trait plein) et mois survolé (pointillé). */
function Markers({ x, pointer, top, bottom }: { x: XScale; pointer: Pointer; top: number; bottom: number }) {
  return (
    <g className="bt-markers" aria-hidden="true">
      {pointer.selected >= 0 && <line className="bt-selected" x1={x.x(pointer.selected)} x2={x.x(pointer.selected)} y1={top} y2={bottom} />}
      {pointer.hover !== null && <line className="bt-hover" x1={x.x(pointer.hover)} x2={x.x(pointer.hover)} y1={top} y2={bottom} />}
    </g>
  );
}

/** Années sous l'axe, en janvier (et au premier mois), espacées d'au moins 40 px. */
function Years({ x, points, y }: { x: XScale; points: { as_of: string }[]; y: number }) {
  const marks = points.map((p, i) => [p, i] as const).filter(([p, i]) => (i === 0 && p.as_of.slice(5, 7) !== '12') || p.as_of.slice(5, 7) === '01');
  const stride = Math.max(1, Math.ceil(40 / (x.step * 12)));
  return (
    <g className="bt-axis" aria-hidden="true">
      {marks.filter((_, k) => k % stride === 0).map(([p, i]) => (
        <text key={p.as_of} x={x.x(i)} y={y} textAnchor={i === 0 ? 'start' : 'middle'}>{p.as_of.slice(0, 4)}</text>
      ))}
    </g>
  );
}

/** Graduations horizontales d'une piste et leur texte, à gauche ; le zéro est plus marqué. */
function Grid({ x, ticks, y, text }: { x: XScale; ticks: number[]; y: (v: number) => number; text: (v: number) => string }) {
  return (
    <g className="bt-grid" aria-hidden="true">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={LEFT} x2={x.width - RIGHT} y1={y(t)} y2={y(t)} className={t === 0 ? 'zero' : undefined} />
          <text x={LEFT - 8} y={y(t)} dy="0.32em" textAnchor="end">{text(t)}</text>
        </g>
      ))}
    </g>
  );
}

/** Ligne de titre d'une piste : nom en capitales, puis l'unité. */
function TrackTitle({ y, name, unit }: { y: number; name: string; unit: string }) {
  return (
    <text x={LEFT} y={y + 10} className="bt-track" aria-hidden="true">
      <tspan className="bt-track-name">{name}</tspan>
      <tspan className="bt-track-unit" dx={8}>{unit}</tspan>
    </text>
  );
}

const bpTick = (v: number) => formatBp(v, false);

/** Domaine d'une piste (avec zéro si demandé), élargi d'une unité quand toutes les valeurs sont égales. */
function domainOf(values: number[], withZero: boolean): [number, number] {
  const lo = Math.min(...(withZero ? [0] : []), ...values);
  const hi = Math.max(...(withZero ? [0] : []), ...values);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  return lo === hi ? [lo - 1, hi + 1] : [lo, hi];
}

// ---------- Cumul total ----------

/** Cumul des points de base captés par toutes les vues de la région, avec le zéro marqué. */
export function CumulativeChart({ x, points, pointer }: { x: XScale; points: BacktestPoint[]; pointer: Pointer }) {
  const top = ROW + 4;
  const plotH = 140;
  const bottom = top + plotH;
  const values = points.map((p) => Number(p.cum_pnl_bp));
  const y = scaleLinear().domain(domainOf(values, true)).nice(4).range([bottom, top]);
  const path = line<number>().x((_, i) => x.x(i)).y((v) => y(v)).curve(curveLinear)(values) ?? '';
  const fill = area<number>().x((_, i) => x.x(i)).y0(y(0)).y1((v) => y(v)).curve(curveLinear)(values) ?? '';
  const h = pointer.hover;
  return (
    <Interactive x={x} pointer={pointer} height={bottom + AXIS_H} label={`Cumulative basis points captured by the engine's views, from 0 to ${formatBp(values.at(-1) ?? 0)}`}>
      <TrackTitle y={0} name="CAPTURED" unit="bp, cumulative" />
      <Grid x={x} ticks={y.ticks(4)} y={y} text={bpTick} />
      <path d={fill} className="bt-area" />
      <path d={path} className="bt-line captured" />
      <Markers x={x} pointer={pointer} top={top} bottom={bottom} />
      {h !== null && <circle className="bt-dot captured" cx={x.x(h)} cy={y(values[h])} r={4} />}
      <Years x={x} points={points} y={bottom + 14} />
    </Interactive>
  );
}

// ---------- Bandes de régime ----------

const BAND = 16;
const LABEL_ROW = 15;
const ZONE_ROW = LABEL_ROW + BAND + 8;

/** Quadrant de chaque zone mois par mois : une bande par zone, un rectangle par épisode, nommé s'il y a la place. */
export function RegimeBands({ x, points, spells, zones, pointer, zoneName }: {
  x: XScale; points: BacktestPoint[]; spells: Spell[]; zones: string[]; pointer: Pointer; zoneName: (zone: string) => string;
}) {
  const id = useId().replace(/[^A-Za-z0-9_-]/g, '');
  const top = ROW + 2;
  const height = top + zones.length * ZONE_ROW;
  const indexOf = new Map(points.map((p, i) => [p.as_of, i]));
  const hatched = [...new Set(Object.values(QUADRANT_STYLE).filter((s) => s.hatch).map((s) => s.color))];
  return (
    <Interactive x={x} pointer={pointer} height={height} label={`Engine regime by zone, month by month: ${zones.map(zoneName).join(' and ')}`}>
      <defs>
        {hatched.map((color) => (
          <pattern key={color} id={`${id}-h${color.slice(1)}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="5" height="5" fill={color} />
            <line x1="2.5" y1="0" x2="2.5" y2="5" stroke="var(--panel)" strokeWidth="2" />
          </pattern>
        ))}
      </defs>
      <TrackTitle y={0} name="REGIME" unit="engine quadrant at each month-end" />
      {zones.map((zone, row) => {
        const rowTop = top + row * ZONE_ROW;
        return (
          <g key={zone}>
            <text x={LEFT - 8} y={rowTop + LABEL_ROW + BAND / 2} dy="0.32em" textAnchor="end" className="bt-zone">{zoneName(zone)}</text>
            {spells.filter((s) => s.zone === zone).map((s) => {
              const from = indexOf.get(s.from);
              const to = indexOf.get(s.to);
              if (from === undefined || to === undefined) return null;
              const style = QUADRANT_STYLE[quadrantKey(s.quadrant)];
              const left = x.x(from) - x.step / 2;
              const width = Math.max(1, (to - from + 1) * x.step - 2); // 2 px de surface entre deux épisodes
              const label = quadrantLabel(s.quadrant);
              const room = width >= label.length * 5.8 + 4;
              return (
                <g key={`${s.from}-${s.quadrant}`}>
                  <rect x={left} y={rowTop + LABEL_ROW} width={width} height={BAND} rx={2} fill={style.hatch ? `url(#${id}-h${style.color.slice(1)})` : style.color}>
                    <title>{`${zoneName(zone)}: ${label}, ${s.from.slice(0, 7)} to ${s.to.slice(0, 7)} (${s.months} month${s.months > 1 ? 's' : ''})`}</title>
                  </rect>
                  {room && <text x={left + 1} y={rowTop + LABEL_ROW - 4} className="bt-spell">{label}</text>}
                </g>
              );
            })}
          </g>
        );
      })}
      <Markers x={x} pointer={pointer} top={top} bottom={height} />
    </Interactive>
  );
}

/** Légende des quadrants présents : pastille (hachurée pour les variantes désinflationnistes) et nom. */
export function QuadrantLegend({ quadrants }: { quadrants: string[] }) {
  return (
    <ul className="bt-legend" aria-label="Quadrants">
      {quadrants.map((q) => {
        const style = QUADRANT_STYLE[quadrantKey(q)];
        return (
          <li key={q}>
            <span className={`swatch${style.hatch ? ' hatch' : ''}`} style={{ ['--swatch' as string]: style.color }} aria-hidden="true" />
            {quadrantLabel(q)}
          </li>
        );
      })}
    </ul>
  );
}

// ---------- Petits multiples par segment ----------

const MARKET_H = 76;
const VIEW_H = 44;
const CAPTURED_H = 60;
const GAP = 10;

/** Trois pistes d'un segment : niveau du proxy, vue −4…+4 (barres, trait gris pour une abstention), cumul capté. */
export function SegmentChart({ x, points, segment, market, pointer, readoutId }: {
  x: XScale; points: BacktestPoint[]; segment: string; market: Market | undefined; pointer: Pointer; readoutId?: string;
}) {
  const unit = market?.unit ?? '%';
  const rows: (PointSegment | undefined)[] = points.map((p) => p.segments.find((s) => s.segment === segment));
  const levels = rows.map((r) => (r?.level === null || r?.level === undefined ? null : Number(r.level)));
  const cums = rows.map((r) => Number(r?.cum_pnl_bp ?? 0));

  const l1 = 0;
  const t1 = l1 + ROW + 2;
  const b1 = t1 + MARKET_H;
  const l2 = b1 + GAP;
  const t2 = l2 + ROW + 2;
  const b2 = t2 + VIEW_H;
  const l3 = b2 + GAP;
  const t3 = l3 + ROW + 2;
  const b3 = t3 + CAPTURED_H;

  const known = levels.filter((v): v is number => v !== null);
  const yMarket = scaleLinear().domain(domainOf(known, false)).nice(3).range([b1, t1]);
  const yView = scaleLinear().domain([-4, 4]).range([b2, t2]);
  const yCum = scaleLinear().domain(domainOf(cums, true)).nice(3).range([b3, t3]);

  const marketPath = line<number | null>().defined((v) => v !== null).x((_, i) => x.x(i)).y((v) => yMarket(v as number)).curve(curveLinear)(levels) ?? '';
  const cumPath = line<number>().x((_, i) => x.x(i)).y((v) => yCum(v)).curve(curveLinear)(cums) ?? '';
  const barW = Math.max(1, Math.min(8, x.step - 2)); // 2 px de surface entre deux barres
  const h = pointer.hover;
  const levelTick = (v: number) => (unit === 'bp' ? `${Math.round(v)}` : v.toFixed(Math.abs(v) < 10 ? 1 : 0)).replace('-', '−');

  return (
    <Interactive x={x} pointer={pointer} height={b3 + AXIS_H} describedBy={readoutId} label={`${market?.label ?? segment}: market proxy, engine view and basis points captured, month by month`}>
      <TrackTitle y={l1} name="MARKET" unit={unit === 'bp' ? 'bp' : '%'} />
      <Grid x={x} ticks={yMarket.ticks(3)} y={yMarket} text={levelTick} />
      <path d={marketPath} className="bt-line market" />

      <TrackTitle y={l2} name="VIEW" unit="−4 underweight · +4 overweight" />
      <Grid x={x} ticks={[-4, 0, 4]} y={yView} text={(t) => (t > 0 ? `+${t}` : t < 0 ? `−${-t}` : '0')} />
      <g aria-hidden="true">
        {rows.map((r, i) => {
          if (!r) return null;
          if (r.score === null) return <rect key={i} x={x.x(i) - barW / 2} y={yView(0) - 1} width={barW} height={2} className="bt-abstain" />;
          if (r.score === 0) return null;
          const yTop = Math.min(yView(r.score), yView(0));
          return <rect key={i} x={x.x(i) - barW / 2} y={yTop} width={barW} height={Math.abs(yView(r.score) - yView(0))} rx={Math.min(2, barW / 3)} className={r.score > 0 ? 'bt-bar pos' : 'bt-bar neg'} />;
        })}
      </g>

      <TrackTitle y={l3} name="CAPTURED" unit="bp, cumulative" />
      <Grid x={x} ticks={yCum.ticks(3)} y={yCum} text={bpTick} />
      <path d={cumPath} className="bt-line captured" />

      <Markers x={x} pointer={pointer} top={t1} bottom={b3} />
      {h !== null && levels[h] !== null && <circle className="bt-dot market" cx={x.x(h)} cy={yMarket(levels[h] as number)} r={4} />}
      {h !== null && <circle className="bt-dot captured" cx={x.x(h)} cy={yCum(cums[h])} r={4} />}
      <Years x={x} points={points} y={b3 + 14} />
    </Interactive>
  );
}
