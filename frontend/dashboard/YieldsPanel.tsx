// Section « Sovereign yields » du Desk : taux de référence US, DE, FR, ES, IT à 2, 5, 7, 10 et 30 ans.
// Tableau des taux observés avec leur date, et courbes par segments droits. Le taux lu à une autre maturité est une
// interpolation linéaire, marquée « calc. ». C'est une description de la courbe, pas un prix ni un signal.

import { useCallback, useEffect, useState } from 'react';
import { getYields } from './api.ts';
import { formatDate, formatValue } from './format.ts';
import { Skeleton } from './ui.tsx';
import { MATURITIES, YIELD_COUNTRIES, yieldAt, type YieldCurve } from './yields.ts';

const NAMES: Record<string, string> = { US: 'United States', DE: 'Germany', FR: 'France', ES: 'Spain', IT: 'Italy' };
const W = 520;
const H = 190;
const BOX = { left: 38, right: 34, top: 12, bottom: 24 };

export function YieldsPanel() {
  const [curves, setCurves] = useState<YieldCurve[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState('US');
  const [maturity, setMaturity] = useState(8);
  const load = useCallback(() => {
    setFailed(false);
    getYields().then(setCurves, () => setFailed(true));
  }, []);
  useEffect(load, [load]);

  return (
    <section className="yields" aria-label="Sovereign yields">
      <header className="yields-head">
        <h2 className="w-title">Sovereign yields</h2>
        <span className="w-note">% · daily close · Bonds API, rights to be checked</span>
      </header>
      {failed ? (
        <p className="inline-error" role="alert">Yields could not be read. <button type="button" className="link" onClick={load}>Retry</button></p>
      ) : !curves ? <Skeleton lines={4} /> : curves.length === 0 ? (
        <p className="yields-empty">No yields loaded yet. They appear here after the first Bonds API collection.</p>
      ) : (
        <div className="yields-body">
          <div className="yields-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Issuer</th>
                  {MATURITIES.map((m) => <th scope="col" key={m}>{m}Y</th>)}
                  <th scope="col">
                    <label>
                      <input type="number" min={2} max={30} step={1} value={maturity} aria-label="Maturity to read, in years" onChange={(e) => setMaturity(Number(e.target.value))} />Y calc.
                    </label>
                  </th>
                  <th scope="col">Close of</th>
                </tr>
              </thead>
              <tbody>
                {YIELD_COUNTRIES.map((country) => {
                  const curve = curves.find((c) => c.country === country);
                  const read = curve && yieldAt(curve.points, maturity);
                  return (
                    <tr key={country} className={country === selected ? 'on' : undefined}>
                      <th scope="row"><button type="button" aria-pressed={country === selected} onClick={() => setSelected(country)}>{NAMES[country]}</button></th>
                      {MATURITIES.map((m) => <td key={m} className="num">{formatValue(curve?.points.find(([x]) => x === m)?.[1], 'pct', false)}</td>)}
                      <td className="num calc" title={read?.calculated ? 'Straight line between the two nearest maturities' : 'Observed value'}>{formatValue(read?.value, 'pct', false)}</td>
                      <td className="num day" title={curve ? `Received ${curve.received_at}` : undefined}>{formatDate(curve?.day)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="yields-note">Observed closes; a missing value stays blank. Calc. = straight line between the two nearest maturities, not a market price.</p>
          </div>
          <CurveChart curves={curves} selected={selected} onSelect={setSelected} />
        </div>
      )}
    </section>
  );
}

/** Une ligne par pays ; seule la courbe choisie est en couleur, ce qui évite une cinquième couleur de série. */
function CurveChart({ curves, selected, onSelect }: { curves: YieldCurve[]; selected: string; onSelect: (country: string) => void }) {
  const values = curves.flatMap((c) => c.points.map(([, y]) => y));
  const lo = Math.floor(Math.min(...values) * 2) / 2;
  const hi = Math.max(Math.ceil(Math.max(...values) * 2) / 2, lo + 0.5);
  const x = (m: number) => BOX.left + ((m - 2) / 28) * (W - BOX.left - BOX.right);
  const y = (v: number) => H - BOX.bottom - ((v - lo) / (hi - lo)) * (H - BOX.top - BOX.bottom);
  const ticks = [lo, (lo + hi) / 2, hi];

  // Étiquettes au bout des courbes, écartées pour ne pas se chevaucher.
  let previous = -Infinity;
  const labels = curves
    .map((c) => ({ country: c.country, end: c.points.at(-1)! }))
    .sort((a, b) => b.end[1] - a.end[1])
    .map((l) => ({ ...l, ly: (previous = Math.max(y(l.end[1]) + 4, previous + 12)) }));

  const ordered = [...curves].sort((a, b) => Number(a.country === selected) - Number(b.country === selected));
  return (
    <svg className="yields-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Yield curves by maturity, ${NAMES[selected] ?? selected} highlighted`}>
      {ticks.map((t) => (
        <g key={t}><line x1={BOX.left} x2={W - BOX.right} y1={y(t)} y2={y(t)} className="grid" /><text x={BOX.left - 6} y={y(t) + 3} textAnchor="end">{t.toFixed(2)}</text></g>
      ))}
      {MATURITIES.map((m) => <text key={m} x={x(m)} y={H - 7} textAnchor="middle">{m}Y</text>)}
      {ordered.map((c) => (
        <g key={c.country} className={c.country === selected ? 'curve on' : 'curve'} onClick={() => onSelect(c.country)}>
          <polyline points={c.points.map(([m, v]) => `${x(m)},${y(v)}`).join(' ')} />
          {c.points.map(([m, v]) => <circle key={m} cx={x(m)} cy={y(v)} r={3}><title>{`${NAMES[c.country] ?? c.country} ${m}Y: ${v.toFixed(2)}%, ${c.day}`}</title></circle>)}
        </g>
      ))}
      {labels.map((l) => <text key={l.country} x={x(l.end[0]) + 8} y={l.ly} className={l.country === selected ? 'end on' : 'end'}>{l.country}</text>)}
    </svg>
  );
}
