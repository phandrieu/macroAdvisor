// Bandeau du haut : état du flux live, heure UTC, puis toutes les séries de la base qui défilent
// (dernière valeur, variation depuis la valeur précédente). Une valeur qui arrive en direct s'allume.
// Le défilement s'arrête au survol, au focus et avec le bouton pause ; il est remplacé par une bande
// immobile qu'on fait défiler à la main si l'utilisateur réduit les animations.

import { Pause, Play } from 'lucide-react';
import { memo, useMemo, useState, type CSSProperties } from 'react';
import { useCatalog, useLive, useSeries, type SeriesInfo } from '../dashboard/api.ts';
import { formatAge, formatChange, lastMove, splitValue, tickerLabel, tickerOrder, zoneCode } from '../dashboard/format.ts';
import { SMALL_ICON, useNow } from '../dashboard/ui.tsx';

const STATUS_LABEL = { live: 'Live', connecting: 'Connecting', retrying: 'Reconnecting', offline: 'Offline' } as const;
/** Secondes de défilement par série : 22 séries font un tour en un peu plus d'une minute. */
const SECONDS_PER_ITEM = 3.5;

export function Ticker() {
  const series = useCatalog((s) => s.series);
  const status = useLive((s) => s.status);
  const [paused, setPaused] = useState(false);
  const ordered = useMemo(() => tickerOrder(series), [series]);

  return (
    <div className={paused ? 'ticker paused' : 'ticker'}>
      <div className={`ticker-live ${status}`}>
        <span className="live-dot" aria-hidden="true" />
        <span role="status">{STATUS_LABEL[status]}</span>
        <Clock />
      </div>
      {ordered.length === 0 ? (
        <div className="ticker-track"><span className="ticker-wait">Loading the series…</span></div>
      ) : (
        <TickerTrack series={ordered} />
      )}
      <button type="button" className="ticker-pause" aria-pressed={paused} aria-label={paused ? 'Resume the ticker' : 'Pause the ticker'} title={paused ? 'Resume' : 'Pause'} onClick={() => setPaused(!paused)}>
        {paused ? <Play {...SMALL_ICON} /> : <Pause {...SMALL_ICON} />}
      </button>
    </div>
  );
}

/** Heure UTC à la seconde, isolée pour que le bandeau ne se redessine pas chaque seconde. */
function Clock() {
  const now = useNow(1_000);
  const lastTick = useLive((s) => s.lastTick);
  const iso = new Date(now).toISOString();
  return (
    <time className="num" dateTime={iso} title={lastTick ? `Database checked ${formatAge(lastTick, now)} ago` : undefined}>
      {iso.slice(11, 19)} UTC
    </time>
  );
}

type Item = { code: string; label: string; name: string; zone: string; value: { number: string; unit: string }; change: ReturnType<typeof formatChange>; flashKey: string };

const TickerTrack = memo(function TickerTrack({ series }: { series: SeriesInfo[] }) {
  const codes = useMemo(() => series.map((s) => s.code), [series]);
  // 1Y : la même plage que les courbes du Desk, donc souvent déjà en cache, et assez longue pour qu'une série
  // trimestrielle ait deux valeurs.
  const results = useSeries(codes, '1Y');
  const lastChange = useLive((s) => s.lastChange);

  const items: Item[] = series.map((s, i) => {
    const data = results[i]?.data;
    const unit = data?.unit_code ?? s.unit_code;
    const { last, previous } = lastMove(data?.points ?? []);
    const changed = lastChange?.codes.includes(s.code);
    return {
      code: s.code,
      label: tickerLabel(s.identifier, s.code),
      name: `${s.name} (${s.code})${s.substitute ? ', substitute data' : ''}`,
      zone: zoneCode(s.geo_zone),
      value: splitValue(last, unit),
      change: formatChange(previous, last, unit),
      // Nouvelle clé = élément recréé = l'animation « flash » rejoue une fois, sans minuterie.
      flashKey: changed ? `${s.code}-${lastChange!.receivedAt}` : s.code,
    };
  });

  return (
    <div className="ticker-track" role="region" aria-label="Latest values of every series" tabIndex={0}>
      <div className="ticker-rail" style={{ '--ticker-duration': `${Math.max(30, items.length * SECONDS_PER_ITEM)}s` } as CSSProperties}>
        <TickerList items={items} />
        <TickerList items={items} copy />
      </div>
    </div>
  );
});

/** Liste affichée deux fois : la copie (masquée aux lecteurs d'écran) permet une boucle sans couture. */
function TickerList({ items, copy }: { items: Item[]; copy?: boolean }) {
  return (
    <ul className="ticker-list" aria-hidden={copy || undefined}>
      {items.map((item) => (
        <li key={item.code} className="ticker-item" title={item.name}>
          <span className="t-zone">{item.zone}</span>
          <span className="t-label">{item.label}</span>
          <span key={item.flashKey} className={item.flashKey === item.code ? 't-value num' : 't-value num flash'}>
            {item.value.number}
            {item.value.unit && <small>{item.value.unit === '%' ? '%' : ` ${item.value.unit}`}</small>}
          </span>
          {item.change && (
            <span className={`t-change num ${item.change.sign > 0 ? 'up' : item.change.sign < 0 ? 'down' : ''}`}>
              <span aria-hidden="true">{item.change.sign > 0 ? '▲' : item.change.sign < 0 ? '▼' : '■'}</span>
              {item.change.text}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
