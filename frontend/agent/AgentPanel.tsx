// Volet agent, à droite de toutes les vues (sauf l'Assistant, qui est déjà l'agent en pleine page).
// ⌘J (Ctrl+J) l'ouvre ou le ferme ; le bord gauche se tire pour l'élargir (ou flèches gauche/droite au clavier).
// Deux panneaux : la conversation courante, et l'historique des fils du compte (recherche, renommer, supprimer).
// La vue ouverte déclare ce qu'elle montre (useScreenContext) : la pastille « On screen » le rappelle et, si elle est
// active, la ligne part avec la question (champ AG-UI `context`), pour que « ici » ou « cette période » soient compris.
// Sous 1180 px de large, le volet passe par-dessus la vue ; sur mobile, il prend tout l'écran.

import { Check, MessagesSquare, MonitorDot, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ICON, Kbd, MOD_KEY, SMALL_ICON, Skeleton } from '../dashboard/ui.tsx';
import { Composer, TurnList, useConversation, type ComposerHandle } from './Conversation.tsx';
import { filterThreads, groupThreads, ORIGIN_LABELS, PANEL_DEFAULT, relativeTime, type ThreadSummary } from './model.ts';
import { useAgent, type Screen } from './store.ts';
import './agent.css';

const SUGGESTIONS: Record<string, string[]> = {
  backtest: [
    'Assess the engine’s strategy over this window',
    'Which rules added or lost the most basis points?',
    'In which regimes did the views work best?',
  ],
  regime: [
    'Why this regime, and what would change it?',
    'Which signals are closest to flipping a state?',
    'What are the arguments against the current views?',
  ],
  portfolio: [
    'Which of my positions go against the engine’s views?',
    'How exposed am I to the euro-area regime?',
    'What would change the advice for this portfolio?',
  ],
  default: [
    'What is the current macro regime, and why?',
    'Where is the US 10-year versus a month ago?',
    'BTP–Bund spread over the past month',
  ],
};

const screenText = (screen: Screen) => `${screen.label} — ${screen.detail}`;

export function AgentPanel() {
  const { pane, width, threadId, threads, newThread, toggle, showHistory } = useAgent();
  const asideRef = useRef<HTMLElement>(null);
  const current = threads.find((t) => t.id === threadId);

  useEffect(() => {
    void useAgent.getState().refresh();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // En surimpression (écran étroit), Échap ferme le volet ; en colonne, il reste ouvert.
    if (event.key === 'Escape' && matchMedia('(max-width: 1180px)').matches) {
      event.preventDefault();
      toggle(false);
    }
  };

  return (
    <>
      <button type="button" className="agent-scrim" aria-label="Close the agent panel" tabIndex={-1} onClick={() => toggle(false)} />
      <aside className="agent-panel" ref={asideRef} aria-label="Agent" onKeyDown={onKeyDown}>
        <ResizeHandle width={width} />
        <header className="agent-head">
          <div className="agent-title">
            <Sparkles {...ICON} aria-hidden="true" />
            <div>
              <strong title={pane === 'history' ? undefined : current?.title}>{pane === 'history' ? 'Conversations' : current?.title ?? 'New conversation'}</strong>
              <span>Claude · read-only · saved to your account</span>
            </div>
          </div>
          <div className="agent-actions">
            <button type="button" className={`icon-button${pane === 'history' ? ' on' : ''}`} aria-pressed={pane === 'history'} title="Conversation history" aria-label="Conversation history" onClick={() => showHistory(pane !== 'history')}>
              <MessagesSquare {...SMALL_ICON} />
            </button>
            <button type="button" className="icon-button" title="New conversation" aria-label="New conversation" onClick={newThread}>
              <Plus {...SMALL_ICON} />
            </button>
            <button type="button" className="icon-button" title={`Close (${MOD_KEY}J)`} aria-label="Close the agent panel" onClick={() => toggle(false)}>
              <X {...SMALL_ICON} />
            </button>
          </div>
        </header>
        {pane === 'history' ? <History /> : <Chat key={threadId} threadId={threadId} />}
      </aside>
    </>
  );
}

function Chat({ threadId }: { threadId: string }) {
  const screen = useAgent((s) => s.screen);
  const share = useAgent((s) => s.shareScreen);
  const setShare = useAgent((s) => s.setShareScreen);
  const focusTick = useAgent((s) => s.focusTick);
  const composerRef = useRef<ComposerHandle>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { turns, loading, loadError, running, ask, stop } = useConversation(threadId, {
    origin: () => useAgent.getState().screen?.origin ?? 'panel',
    screen: () => {
      const { screen: s, shareScreen } = useAgent.getState();
      return s && shareScreen ? screenText(s) : null;
    },
    onSaved: () => void useAgent.getState().refresh(),
  });

  // Question laissée par askAgent pour ce fil : envoyée une fois, dès que le fil est prêt.
  useEffect(() => {
    if (loading) return;
    const prompt = useAgent.getState().takePending(threadId);
    if (prompt) void ask(prompt);
  }, [loading, threadId, ask]);

  useEffect(() => {
    composerRef.current?.focus();
  }, [focusTick]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [turns]);

  const suggestions = SUGGESTIONS[screen?.origin ?? ''] ?? SUGGESTIONS.default;
  return (
    <>
      {screen && (
        <div className="agent-screen">
          <button
            type="button"
            className={`screen-chip${share ? ' on' : ''}`}
            aria-pressed={share}
            title={share ? 'The agent sees what this view shows. Click to stop sharing it.' : 'Click to let the agent see what this view shows.'}
            onClick={() => setShare(!share)}
          >
            <MonitorDot size={13} strokeWidth={1.8} aria-hidden="true" />
            <span className="screen-chip-label">{share ? 'On screen' : 'Not shared'}</span>
            <span className="screen-chip-detail">{screen.label} · {screen.detail}</span>
          </button>
        </div>
      )}
      <div className="agent-thread" ref={scrollRef} aria-live="polite" aria-busy={running}>
        {loading && <Skeleton lines={3} />}
        {!loading && loadError && <p className="inline-error" role="alert">This conversation could not be loaded. Start a new one, or try again later.</p>}
        {!loading && !loadError && turns.length === 0 && (
          <div className="agent-empty">
            <p>
              <Sparkles {...ICON} aria-hidden="true" />
              Ask about the regime, the back-test or any series. Answers cite the series, the period, the release date and the unit. Conversations are saved to your account.
            </p>
            <div className="suggestions" role="group" aria-label="Suggested questions">
              {suggestions.map((text) => (
                <button key={text} type="button" className="suggestion" onClick={() => void ask(text)}>{text}</button>
              ))}
            </div>
          </div>
        )}
        <TurnList turns={turns} running={running} onAsk={(text) => void ask(text)} />
      </div>
      <Composer
        ref={composerRef}
        running={running}
        onAsk={(text) => void ask(text)}
        onStop={stop}
        placeholder={turns.length ? 'Follow up…' : 'Ask the agent…'}
        hint={<>Enter to send · <Kbd>{MOD_KEY}J</Kbd> to hide</>}
      />
    </>
  );
}

function History() {
  const { threads, listStatus, threadId, openThread, refresh } = useAgent();
  const [query, setQuery] = useState('');
  const groups = useMemo(() => groupThreads(filterThreads(threads, query)), [threads, query]);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => searchRef.current?.focus(), []);

  return (
    <div className="agent-history">
      <div className="history-search">
        <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search conversations" aria-label="Search conversations" />
      </div>
      <div className="history-list">
        {listStatus === 'loading' && <Skeleton lines={5} />}
        {listStatus === 'error' && (
          <div className="history-empty">
            <p className="inline-error" role="alert">Conversations could not be loaded.</p>
            <button type="button" className="button" onClick={() => void refresh()}>Retry</button>
          </div>
        )}
        {listStatus === 'ready' && threads.length === 0 && (
          <div className="history-empty">
            <p>No conversations yet.</p>
            <p>Questions asked here, on the Desk or in the Assistant are saved to your account and show up in this list, on any device you sign in from.</p>
          </div>
        )}
        {listStatus === 'ready' && threads.length > 0 && groups.length === 0 && <p className="history-empty">No conversation matches “{query}”.</p>}
        {groups.map((group) => (
          <section key={group.label} className="history-group" aria-label={group.label}>
            <h3>{group.label}</h3>
            <ul>
              {group.threads.map((thread) => (
                <HistoryItem key={thread.id} thread={thread} current={thread.id === threadId} onOpen={() => openThread(thread.id)} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {threads.length > 0 && <p className="history-foot">{threads.length} conversation{threads.length > 1 ? 's' : ''} saved to your account</p>}
    </div>
  );
}

function HistoryItem({ thread, current, onOpen }: { thread: ThreadSummary; current: boolean; onOpen: () => void }) {
  const { rename, remove } = useAgent();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(thread.title);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!confirm) return;
    const timer = setTimeout(() => setConfirm(false), 3_000);
    return () => clearTimeout(timer);
  }, [confirm]);

  const save = async () => {
    const next = title.trim();
    setEditing(false);
    if (next && next !== thread.title) {
      setBusy(true);
      await rename(thread.id, next).catch(() => setTitle(thread.title));
      setBusy(false);
    } else setTitle(thread.title);
  };

  return (
    <li className={`history-item${current ? ' current' : ''}`}>
      {editing ? (
        <form className="history-rename" onSubmit={(e) => (e.preventDefault(), void save())}>
          <input
            autoFocus
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => void save()}
            onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setTitle(thread.title), setEditing(false))}
            aria-label="Conversation title"
          />
          <button type="submit" className="icon-button" aria-label="Save the title"><Check {...SMALL_ICON} /></button>
        </form>
      ) : (
        <button type="button" className="history-open" aria-current={current ? 'true' : undefined} onClick={onOpen} disabled={busy}>
          <span className="history-title">{thread.title}</span>
          <span className="history-meta">
            <span className={`origin origin-${thread.origin}`}>{ORIGIN_LABELS[thread.origin] ?? thread.origin}</span>
            <span>{thread.turns} question{thread.turns === 1 ? '' : 's'}</span>
            <time dateTime={thread.updatedAt}>{relativeTime(thread.updatedAt)}</time>
          </span>
        </button>
      )}
      {!editing && (
        <span className="history-tools">
          <button type="button" className="icon-button" title="Rename" aria-label={`Rename “${thread.title}”`} onClick={() => setEditing(true)}>
            <Pencil {...SMALL_ICON} />
          </button>
          <button
            type="button"
            className={`icon-button${confirm ? ' danger' : ''}`}
            title={confirm ? 'Click again to delete' : 'Delete'}
            aria-label={confirm ? `Confirm: delete “${thread.title}”` : `Delete “${thread.title}”`}
            onClick={() => (confirm ? void remove(thread.id).catch(() => setConfirm(false)) : setConfirm(true))}
          >
            <Trash2 {...SMALL_ICON} />
            {confirm && <span className="confirm-label">Delete</span>}
          </button>
        </span>
      )}
    </li>
  );
}

/** Bord gauche du volet : se tire à la souris, ou flèches gauche/droite au clavier ; double-clic : largeur par défaut. */
function ResizeHandle({ width }: { width: number }) {
  const setWidth = useAgent((s) => s.setWidth);
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    document.body.classList.add('resizing-agent');
    const move = (e: PointerEvent) => setWidth(innerWidth - e.clientX);
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      document.body.classList.remove('resizing-agent');
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = event.key === 'ArrowLeft' ? 24 : event.key === 'ArrowRight' ? -24 : 0;
    if (!delta) return;
    event.preventDefault();
    setWidth(width + delta);
  };
  return (
    <div
      className="agent-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the agent panel"
      aria-valuenow={width}
      aria-valuemin={340}
      aria-valuemax={720}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => setWidth(PANEL_DEFAULT)}
    />
  );
}
