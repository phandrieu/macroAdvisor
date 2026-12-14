// Dashboard : en-tête (état du flux live, ajout de widgets, invitations, compte), grille en glisser-déposer,
// layout sauvegardé dans des cookies de session (layout.ts). Protégé par AuthGate.

import { Activity, BarChart3, Bot, ChevronDown, Gauge, LogOut, Plus, RotateCcw, Rss, UserPlus } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactGridLayout, { useContainerWidth, type Layout } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import { connectLive, useAuth, useCatalog, useLive } from './api.ts';
import { AuthGate } from './Auth.tsx';
import { formatAge } from './format.ts';
import { InviteDialog } from './InviteDialog.tsx';
import {
  applyPositions, cookieLine, COOKIE_PREFIX, decodeLayoutCookies, DEFAULT_LAYOUT, encodeLayoutCookies, GRID_COLS, MAX_WIDGETS, newId, parseCookies,
  placeWidget, SIZES, type Widget, type WidgetKind,
} from './layout.ts';
import { SeriesPicker } from './SeriesPicker.tsx';
import { ICON, Skeleton } from './ui.tsx';
import { ChartCard, FeedCard, Frame, StatCard, useNow } from './widgets.tsx';

// OpenUI pèse lourd : le widget agent n'est chargé que s'il est sur le dashboard.
const AgentCard = lazy(() => import('./AgentWidget.tsx').then((m) => ({ default: m.AgentCard })));

const MOBILE = 760;

function loadLayout(): Widget[] {
  return decodeLayoutCookies(document.cookie) ?? DEFAULT_LAYOUT;
}

function saveLayout(widgets: Widget[]) {
  const previous = Number(parseCookies(document.cookie)[`${COOKIE_PREFIX}.n`]) || 0;
  try {
    const cookies = encodeLayoutCookies(widgets, previous);
    for (const [name, value] of Object.entries(cookies)) document.cookie = cookieLine(name, value, location.protocol === 'https:');
  } catch {
    // layout trop gros pour des cookies : il reste en mémoire jusqu'à la fermeture
  }
}

export function DashboardApp() {
  return (
    <AuthGate>
      <Dashboard />
    </AuthGate>
  );
}

function Dashboard() {
  const [widgets, setWidgets] = useState<Widget[]>(loadLayout);
  const [adding, setAdding] = useState<null | 'chart' | 'stat'>(null);
  const [inviting, setInviting] = useState(false);
  const loadCatalog = useCatalog((s) => s.load);
  const { width, containerRef, mounted } = useContainerWidth();

  useEffect(() => {
    void loadCatalog();
    return connectLive();
  }, [loadCatalog]);

  // Sauvegarde différée : un glisser-déposer produit des dizaines de positions intermédiaires.
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveLayout(widgets), 300);
    return () => clearTimeout(saveTimer.current);
  }, [widgets]);

  const update = useCallback((id: string, patch: Partial<Widget>) => setWidgets((ws) => ws.map((w) => (w.id === id ? ({ ...w, ...patch } as Widget) : w))), []);
  const remove = useCallback((id: string) => setWidgets((ws) => ws.filter((w) => w.id !== id)), []);

  const add = (kind: WidgetKind, series: string[] = []) => {
    setWidgets((ws) => {
      if (ws.length >= MAX_WIDGETS) return ws;
      const id = newId(ws.map((w) => w.id));
      const { w, h } = SIZES[kind];
      const base = { id, w, h };
      switch (kind) {
        case 'chart': return placeWidget(ws, { ...base, kind, title: '', series, range: '1Y', delta: false });
        case 'stat': return placeWidget(ws, { ...base, kind, series: series[0], range: '1M' });
        case 'agent': return placeWidget(ws, { ...base, kind, title: 'Agent', prompt: '' });
        case 'feed': return placeWidget(ws, { ...base, kind });
      }
    });
    requestAnimationFrame(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  };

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
      case 'agent':
        return (
          <Suspense fallback={<Frame title={w.title} onRemove={props.onRemove}><Skeleton lines={3} /></Frame>}>
            <AgentCard widget={w} onChange={(p) => update(w.id, p)} {...props} />
          </Suspense>
        );
    }
  };

  const mobile = mounted && width < MOBILE;
  const ordered = mobile ? [...widgets].sort((a, b) => a.y - b.y || a.x - b.x) : widgets;

  return (
    <div className="dash">
      <header className="dash-head">
        <div className="dash-title">
          <h1>Rates desk</h1>
          <LiveStatus />
        </div>
        <div className="dash-actions">
          <AddMenu disabled={widgets.length >= MAX_WIDGETS} onPick={(kind) => (kind === 'chart' || kind === 'stat' ? setAdding(kind) : add(kind))} />
          <button type="button" className="button" onClick={() => setInviting(true)}>
            <UserPlus {...ICON} /> Invite
          </button>
          <AccountMenu onReset={() => setWidgets(DEFAULT_LAYOUT)} />
        </div>
      </header>

      <div ref={containerRef} className="grid-host">
        {widgets.length === 0 && (
          <div className="empty board-empty">
            <h2>An empty desk</h2>
            <p>Add a chart of any series in the database, a key figure, the live release feed or an agent you can question.</p>
            <div className="row">
              <button type="button" className="button primary" onClick={() => setAdding('chart')}><BarChart3 {...ICON} /> Add a chart</button>
              <button type="button" className="button" onClick={() => setWidgets(DEFAULT_LAYOUT)}><RotateCcw {...ICON} /> Restore the default desk</button>
            </div>
          </div>
        )}
        {mounted && !mobile && widgets.length > 0 && (
          <ReactGridLayout
            width={width}
            layout={layout}
            gridConfig={{ cols: GRID_COLS, rowHeight: 30, margin: [14, 14], containerPadding: [0, 0] }}
            dragConfig={{ handle: '.w-head', cancel: 'button, input, textarea, select, a, [role="radiogroup"]' }}
            resizeConfig={{ handles: ['se'] }}
            onLayoutChange={(next) => setWidgets((ws) => applyPositions(ws, next))}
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

      <SeriesPicker
        open={adding !== null}
        onClose={() => setAdding(null)}
        initial={[]}
        multiple={adding === 'chart'}
        title={adding === 'stat' ? 'New key figure' : 'New chart'}
        onApply={(codes) => adding && codes.length && add(adding, codes)}
      />
      <InviteDialog open={inviting} onClose={() => setInviting(false)} />
    </div>
  );
}

/** Pastille de l'état du flux : vert quand les relevés arrivent, ambre pendant une reconnexion. */
function LiveStatus() {
  const { status, lastTick, lastChange, message } = useLive();
  const now = useNow(1_000);
  const label =
    status === 'live' ? `Live · checked ${formatAge(lastTick, now)} ago`
    : status === 'connecting' ? 'Connecting…'
    : status === 'offline' ? 'Offline'
    : message || 'Reconnecting…';
  return (
    <p className={`live ${status}`} role="status" aria-live="polite">
      <span className="live-dot" aria-hidden="true" />
      <span>{label}</span>
      {lastChange && <span className="muted"> · last release {formatAge(new Date(lastChange.receivedAt).toISOString(), now)} ago</span>}
    </p>
  );
}

const KINDS: { kind: WidgetKind; icon: typeof Activity; title: string; text: string }[] = [
  { kind: 'chart', icon: BarChart3, title: 'Chart', text: 'One to four series over a range' },
  { kind: 'stat', icon: Gauge, title: 'Key figure', text: 'Latest value, change and trend' },
  { kind: 'feed', icon: Rss, title: 'Release feed', text: 'Newest vintages as they land' },
  { kind: 'agent', icon: Bot, title: 'Agent', text: 'Ask Claude, get tables and charts' },
];

function AddMenu({ onPick, disabled }: { onPick: (kind: WidgetKind) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener('mousedown', close);
    addEventListener('keydown', close);
    return () => {
      removeEventListener('mousedown', close);
      removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="button primary" aria-expanded={open} aria-haspopup="menu" disabled={disabled} title={disabled ? 'The desk is full (24 widgets)' : undefined} onClick={() => setOpen(!open)}>
        <Plus {...ICON} /> Add widget
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          {KINDS.map(({ kind, icon: Icon, title, text }) => (
            <button key={kind} type="button" role="menuitem" className="menu-item" onClick={() => (setOpen(false), onPick(kind))}>
              <Icon {...ICON} aria-hidden="true" />
              <span><strong>{title}</strong><span>{text}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AccountMenu({ onReset }: { onReset: () => void }) {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    addEventListener('mousedown', close);
    return () => removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="button quiet" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}>
        <span className="avatar" aria-hidden="true">{user?.username.slice(0, 1).toUpperCase()}</span>
        {user?.username}
        <ChevronDown size={14} strokeWidth={1.6} />
      </button>
      {open && (
        <div className="menu-pop right" role="menu">
          <p className="menu-note">Layout saved in this browser session only.</p>
          <button type="button" role="menuitem" className="menu-item compact" onClick={() => (setOpen(false), onReset())}>
            <RotateCcw {...ICON} /> <span><strong>Reset layout</strong></span>
          </button>
          <button type="button" role="menuitem" className="menu-item compact" onClick={() => void signOut()}>
            <LogOut {...ICON} /> <span><strong>Sign out</strong></span>
          </button>
        </div>
      )}
    </div>
  );
}
