// Choix des séries d'un widget : recherche plein texte, filtres par zone et par thème, fraîcheur et unité
// visibles sur chaque ligne, substituts signalés. Sélection multiple (courbe) ou simple (chiffre clé).

import { Check, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useCatalog, type SeriesInfo } from './api.ts';
import { formatAge, frequencyName, regimeName, zoneName } from './format.ts';
import { MAX_SERIES_PER_CHART } from './layout.ts';
import { Dialog, ICON, ProxyTag, SERIES_COLORS, Skeleton } from './ui.tsx';

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const ZONE_ORDER = ['US', 'EZ', 'DE', 'IT', 'GLOBAL'];

export function SeriesPicker({ open, onClose, initial, multiple, onApply, title }: {
  open: boolean;
  onClose: () => void;
  initial: string[];
  multiple: boolean;
  onApply: (codes: string[]) => void;
  title: string;
}) {
  const { series, status, load } = useCatalog();
  const [query, setQuery] = useState('');
  const [zone, setZone] = useState('');
  const [regime, setRegime] = useState('');
  const [selected, setSelected] = useState<string[]>(initial);
  const max = multiple ? MAX_SERIES_PER_CHART : 1;

  useEffect(() => {
    if (open) {
      setSelected(initial);
      setQuery('');
      if (status === 'idle' || status === 'error') void load();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const regimes = useMemo(() => [...new Set(series.flatMap((s) => s.regimes))].sort(), [series]);
  const zones = useMemo(() => ZONE_ORDER.filter((z) => series.some((s) => s.geo_zone === z)), [series]);

  const filtered = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return series.filter((s) => {
      if (zone && s.geo_zone !== zone) return false;
      if (regime && !s.regimes.includes(regime)) return false;
      const haystack = fold(`${s.code} ${s.identifier} ${s.name} ${s.unit_label ?? ''} ${zoneName(s.geo_zone)}`);
      return words.every((w) => haystack.includes(w));
    });
  }, [series, query, zone, regime]);

  const groups = useMemo(() => {
    const byZone = new Map<string, SeriesInfo[]>();
    for (const s of filtered) byZone.set(s.geo_zone ?? '', [...(byZone.get(s.geo_zone ?? '') ?? []), s]);
    return [...byZone.entries()].sort((a, b) => ZONE_ORDER.indexOf(a[0]) - ZONE_ORDER.indexOf(b[0]));
  }, [filtered]);

  const toggle = (code: string) => {
    if (!multiple) {
      onApply([code]);
      onClose();
      return;
    }
    setSelected((current) => (current.includes(code) ? current.filter((c) => c !== code) : current.length < max ? [...current, code] : current));
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={title}
      subtitle={multiple ? `Pick up to ${max} series. Series with different units get their own panel.` : 'Pick the series to track.'}
      footer={
        multiple && (
          <>
            <div className="picked">
              {selected.length === 0 && <span className="muted">Nothing selected yet</span>}
              {selected.map((code, i) => (
                <button key={code} type="button" className="chip" onClick={() => toggle(code)} title="Remove">
                  <span className="key" style={{ background: SERIES_COLORS[i] }} />
                  {code}
                </button>
              ))}
            </div>
            <button type="button" className="button primary" disabled={selected.length === 0} onClick={() => (onApply(selected), onClose())}>
              Show {selected.length || ''} {selected.length === 1 ? 'series' : 'series'}
            </button>
          </>
        )
      }
    >
      <div className="picker-filters">
        <label className="search">
          <Search {...ICON} aria-hidden="true" />
          <input data-autofocus type="search" placeholder="Search by name, code or unit — “10y”, “CPI”, “spread”" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search series" />
        </label>
        <div className="filter-row" role="group" aria-label="Zone">
          {['', ...zones].map((z) => (
            <button key={z || 'all'} type="button" className={zone === z ? 'pill on' : 'pill'} aria-pressed={zone === z} onClick={() => setZone(z)}>
              {z ? zoneName(z) : 'All zones'}
            </button>
          ))}
        </div>
        <div className="filter-row" role="group" aria-label="Theme">
          {['', ...regimes].map((r) => (
            <button key={r || 'all'} type="button" className={regime === r ? 'pill on' : 'pill'} aria-pressed={regime === r} onClick={() => setRegime(r)}>
              {r ? regimeName(r) : 'All themes'}
            </button>
          ))}
        </div>
      </div>

      <div className="picker-list" role="listbox" aria-multiselectable={multiple} aria-label="Series">
        {status === 'loading' && series.length === 0 && <Skeleton lines={6} />}
        {status === 'error' && (
          <p className="inline-error" role="alert">
            Could not load the catalogue. <button type="button" className="link" onClick={() => void load()}>Retry</button>
          </p>
        )}
        {status === 'ready' && filtered.length === 0 && (
          <div className="empty">
            <p>No series match “{query}”{zone ? ` in ${zoneName(zone)}` : ''}.</p>
            <button type="button" className="link" onClick={() => (setQuery(''), setZone(''), setRegime(''))}>Clear filters</button>
          </div>
        )}
        {groups.map(([z, items]) => (
          <section key={z} className="picker-group">
            <h3>{zoneName(z)}</h3>
            {items.map((s) => {
              const index = selected.indexOf(s.code);
              const on = index >= 0;
              const full = !on && multiple && selected.length >= max;
              return (
                <button key={s.code} type="button" role="option" aria-selected={on} disabled={full} className={on ? 'series-row on' : 'series-row'} onClick={() => toggle(s.code)}>
                  <span className="check" style={on ? { background: SERIES_COLORS[index], borderColor: SERIES_COLORS[index] } : undefined}>
                    {on && <Check size={12} strokeWidth={2.4} />}
                  </span>
                  <span className="series-main">
                    <span className="series-name">
                      {s.name}
                      {s.substitute && <ProxyTag warnings={s.warnings} />}
                    </span>
                    <span className="series-meta">
                      <code>{s.code}</code> · {frequencyName(s.frequency)} · {s.unit_label ?? s.unit_code ?? 'unit unknown'}
                    </span>
                  </span>
                  <span className="series-age" title={s.last_available_at ?? ''}>
                    {s.last_available_at ? `${formatAge(s.last_available_at)} ago` : 'no data'}
                  </span>
                </button>
              );
            })}
          </section>
        ))}
      </div>
    </Dialog>
  );
}
