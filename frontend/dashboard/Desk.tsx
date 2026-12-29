// Desk : en-tête (recherche ⌘K, ajout de widgets), grille en glisser-déposer où les panneaux se touchent,
// séparés par un filet d'un pixel ; pile d'une colonne sur mobile. L'état et sa sauvegarde dans les cookies
// de session sont dans store.ts ; le rail, le bandeau et la palette dans frontend/app/. Le Desk déclare ses widgets
// au volet agent (contexte d'écran, frontend/agent/store.ts).

import { ChevronDown, Plus, RotateCcw, Search } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import ReactGridLayout, { useContainerWidth, type Layout } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import { useCatalog, useLive } from './api.ts';
import { deskSummary, GRID_COLS, MAX_WIDGETS, SIZES, type Widget, type WidgetKind } from './layout.ts';
import { useScreenContext } from '../agent/store.ts';
import { showNewWidget, useDesk, useUi } from './store.ts';
import { ICON, Kbd, MOD_KEY, Skeleton, useDismiss } from './ui.tsx';
import { ChartCard, FeedCard, Frame, KIND_ICON, StatCard, Stamp } from './widgets.tsx';
import { RegimeCard } from '../regime/RegimeCard.tsx';
import { YieldsPanel } from './YieldsPanel.tsx';
import './dashboard.css';

// OpenUI pèse lourd : le widget agent n'est chargé que s'il est sur le Desk.
const AgentCard = lazy(() => import('./AgentWidget.tsx').then((m) => ({ default: m.AgentCard })));

const MOBILE = 760;
const ROW_HEIGHT = 36;

/** Types de widgets proposés à l'ajout (menu du Desk et palette ⌘K). */
export const KINDS: { kind: WidgetKind; title: string; text: string }[] = [
  { kind: 'chart', title: 'Chart', text: 'One to four series over a range' },
  { kind: 'stat', title: 'Key figure', text: 'Latest value, change and trend' },
  { kind: 'feed', title: 'Release feed', text: 'Newest vintages as they land' },
  { kind: 'regime', title: 'Macro regime', text: 'Engine regime and fixed income views' },
  { kind: 'agent', title: 'Agent', text: 'Ask Claude, get tables and charts' },
];

/** Ajout depuis le Desk : courbe et chiffre clé passent par le choix des séries, le reste arrive directement. */
export function startAdding(kind: WidgetKind) {
  if (kind === 'chart' || kind === 'stat') useUi.getState().open({ picker: kind });
  else showNewWidget(kind);
}

export function Desk() {
  const widgets = useDesk((s) => s.widgets);
  const { update, remove, move, reset } = useDesk.getState();
  const { width, containerRef, mounted } = useContainerWidth();
  useScreenContext({ origin: 'desk', label: 'Rates desk', detail: deskSummary(widgets) });

  const layout: Layout = useMemo(
    () => widgets.map((w) => ({ i: w.id, x: w.x, y: w.y, w: w.w, h: w.h, minW: SIZES[w.kind].minW, minH: SIZES[w.kind].minH })),
    [widgets],
  );

  const render = (w: Widget) => {
    const props = { onRemove: () => remove(w.id) };
    switch (w.kind) {
      case 'chart': return <ChartCard widget={w} onChange={(p) => update(w.id, p)} {...props} />;
      case 'stat': return <StatCard widget={w} onChange={(p) => update(w.id, p)} {...props} />;
      case 'feed': return <FeedCard widget={w} onChange={(p) => update(w.id, p)} {...props} />;
      case 'regime': return <RegimeCard widget={w} {...props} />;
      case 'agent':
        return (
          <Suspense fallback={<Frame widget={{ id: `${w.id}-loading`, kind: 'agent' }} title={w.title} onRemove={props.onRemove}><Skeleton lines={3} /></Frame>}>
            <AgentCard widget={w} onChange={(p) => update(w.id, p)} {...props} />
          </Suspense>
        );
    }
  };

  const mobile = mounted && width < MOBILE;
  const ordered = mobile ? [...widgets].sort((a, b) => a.y - b.y || a.x - b.x) : widgets;

  return (
    <div className="desk">
      <DeskHead count={widgets.length} />
      <YieldsPanel />

      <div ref={containerRef} className="grid-host">
        {widgets.length === 0 && <EmptyDesk onReset={reset} />}
        {mounted && !mobile && widgets.length > 0 && (
          <ReactGridLayout
            width={width}
            layout={layout}
            gridConfig={{ cols: GRID_COLS, rowHeight: ROW_HEIGHT, margin: [1, 1], containerPadding: [1, 1] }}
            dragConfig={{ handle: '.w-head', cancel: 'button, input, textarea, select, a, [role="radiogroup"]' }}
            resizeConfig={{ handles: ['se'] }}
            onLayoutChange={(next) => move(next)}
          >
            {widgets.map((w) => <div key={w.id} className="cell">{render(w)}</div>)}
          </ReactGridLayout>
        )}
        {mobile && (
          <div className="stack">
            {ordered.map((w) => <div key={w.id} className={`cell stack-${w.kind}`}>{render(w)}</div>)}
          </div>
        )}
      </div>
    </div>
  );
}

/** En-tête compact : titre, vintage le plus récent de la base, recherche ⌘K et ajout. */
function DeskHead({ count }: { count: number }) {
  const series = useCatalog((s) => s.series);
  const lastChange = useLive((s) => s.lastChange);
  const openUi = useUi((s) => s.open);
  const newest = useMemo(() => series.map((s) => s.last_available_at).filter(Boolean).sort().at(-1), [series]);
  return (
    <header className="desk-head">
      <div className="desk-title">
        <p className="eyebrow">Desk</p>
        <h1>Rates desk</h1>
        <p className="desk-meta">
          <span className="num">{count}/{MAX_WIDGETS}</span> widgets
          <span aria-hidden="true">·</span>
          <span className="num">{series.length || '—'}</span> series
          {newest && (
            <>
              <span aria-hidden="true">·</span>
              <Stamp key={lastChange?.receivedAt} at={newest} prefix="Newest vintage" />
            </>
          )}
        </p>
      </div>
      <div className="desk-actions">
        <button type="button" className="search-trigger" onClick={() => openUi({ palette: true })} aria-keyshortcuts="Meta+K Control+K">
          <Search {...ICON} aria-hidden="true" />
          <span>Search series or ask the desk…</span>
          <Kbd>{MOD_KEY}K</Kbd>
        </button>
        <AddMenu disabled={count >= MAX_WIDGETS} />
      </div>
    </header>
  );
}

function AddMenu({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss<HTMLDivElement>(open, () => setOpen(false));
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="button primary" aria-expanded={open} aria-haspopup="menu" disabled={disabled} title={disabled ? `The desk is full (${MAX_WIDGETS} widgets)` : undefined} onClick={() => setOpen(!open)}>
        <Plus {...ICON} /> Add <ChevronDown size={14} strokeWidth={1.8} />
      </button>
      {open && (
        <div className="menu-pop right" role="menu">
          {KINDS.map(({ kind, title, text }) => {
            const Icon = KIND_ICON[kind];
            return (
              <button key={kind} type="button" role="menuitem" className="menu-item" onClick={() => (setOpen(false), startAdding(kind))}>
                <span className="menu-icon"><Icon {...ICON} aria-hidden="true" /></span>
                <span><strong>{title}</strong><span>{text}</span></span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Desk vide : ce qu'on peut y mettre, et comment revenir à la disposition de départ. */
function EmptyDesk({ onReset }: { onReset: () => void }) {
  return (
    <div className="empty desk-empty">
      <h2>An empty desk</h2>
      <p>Add a chart of any series in the database, a key figure, the live release feed or an agent you can question. Or press <Kbd>{MOD_KEY}K</Kbd> and type a series or a question.</p>
      <div className="row">
        <button type="button" className="button primary" onClick={() => startAdding('chart')}><Plus {...ICON} /> Add a chart</button>
        <button type="button" className="button" onClick={onReset}><RotateCcw {...ICON} /> Restore the default desk</button>
      </div>
    </div>
  );
}
