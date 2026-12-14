// Widget « Macro regime » du Desk : quadrant de chaque zone (croissance et inflation, avec leur momentum) et vues
// par segment obligataire, sur l'échelle −4…+4. Se met à jour quand le moteur stocke un nouveau calcul (flux live).
// Le détail (pourquoi, règles, signaux) est dans la vue Regime ; « Ask Claude » crée un widget agent qui lit get_regime.

import { Maximize2, RotateCcw, Sparkles } from 'lucide-react';
import { zoneCode } from '../dashboard/format.ts';
import type { RegimeWidget } from '../dashboard/layout.ts';
import { showNewWidget } from '../dashboard/store.ts';
import { Skeleton, SMALL_ICON } from '../dashboard/ui.tsx';
import { Frame, Stamp } from '../dashboard/widgets.tsx';
import { useRegime } from './api.ts';
import { deskSummary, explainPrompt, quadrantName, regimeHash, signedScore, stateName, zonesInOrder, zoneTitle } from './model.ts';
import { ScoreBar, Trend } from './parts.tsx';
import './regime.css';

export function RegimeCard({ widget, onRemove }: { widget: RegimeWidget; onRemove: () => void }) {
  const regime = useRegime(null);
  const data = regime.data;
  const ok = data?.status === 'ok';
  const { scored, blank } = deskSummary(data?.segments);

  return (
    <Frame
      widget={widget}
      title="Macro regime"
      onRemove={onRemove}
      tools={<span className="w-note">engine{ok ? ` · v${data.rules_version}` : ''}</span>}
      actions={
        <>
          <button type="button" className="icon-button" disabled={!ok} title="Ask Claude to explain the regime" aria-label="Ask Claude to explain the regime"
            onClick={() => showNewWidget('agent', { title: 'Regime brief', prompt: explainPrompt(), ask: true })}>
            <Sparkles {...SMALL_ICON} />
          </button>
          <a className="icon-button" href={`#${regimeHash(null)}`} title="Open the regime view" aria-label="Open the regime view">
            <Maximize2 {...SMALL_ICON} />
          </a>
        </>
      }
    >
      {!data ? (
        regime.status === 'error' ? (
          <p className="inline-error" role="alert">{regime.error} <button type="button" className="link" onClick={regime.retry}><RotateCcw size={11} aria-hidden="true" /> Retry</button></p>
        ) : <Skeleton lines={6} />
      ) : !ok ? (
        <div className="empty center">
          <p>No regime computed yet. The engine stores one run every 6 hours.</p>
        </div>
      ) : (
        <div className="rc">
          <ul className="rc-zones">
            {zonesInOrder(data.zones).map(([zone, z]) => (
              <li key={zone}>
                <span className="zone-chip" title={zoneTitle(zone)}>{zoneCode(zone)}</span>
                <span className="rc-quadrant">{quadrantName(z.quadrant)}</span>
                <span className="rc-axes">
                  <span>G {z.dimensions.croissance?.state ? stateName(z.dimensions.croissance.state).toLowerCase() : '—'} <Trend trend={z.dimensions.croissance?.trend} /></span>
                  <span>I {z.dimensions.inflation?.state ? stateName(z.dimensions.inflation.state).toLowerCase() : '—'} <Trend trend={z.dimensions.inflation?.trend} /></span>
                </span>
              </li>
            ))}
          </ul>
          <ul className="rc-segs" aria-label="Fixed income views, −4 to +4">
            {scored.map((s) => (
              <li key={s.segment} title={s.applied.map((a) => `${a.rule} ${signedScore(a.score)}`).join(' · ') || 'No rule fired'}>
                <span className="rc-label">{s.label}</span>
                <ScoreBar score={s.score} />
                <span className={`num rc-score${s.score === null ? ' muted' : ''}`}>{signedScore(s.score)}</span>
              </li>
            ))}
          </ul>
          <p className="rc-foot">
            <Stamp key={regime.changedAt ?? 0} at={data.computed_at} fresh={regime.changedAt !== null} prefix="Computed" />
            {blank > 0 && <span>{blank} segments need data</span>}
            <a href={`#${regimeHash(null)}`}>Why →</a>
          </p>
        </div>
      )}
    </Frame>
  );
}
