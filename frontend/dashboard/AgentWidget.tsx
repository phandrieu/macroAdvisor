// Widget agent : une question à Claude sur la base, réponse rendue en direct par OpenUI (cartes, tableaux, graphiques).
// Même API que l'onglet Assistant (/api/chat, flux AG-UI). Le fil de la conversation reste dans sessionStorage
// (par widget) ; seule la question de départ est gardée dans le layout, donc dans les cookies.
// Un widget créé depuis la palette ⌘K (« Ask the desk ») pose sa question dès qu'il apparaît (store.ts, takeAsk).

import { Renderer } from '@openuidev/react-lang';
import { ThemeProvider } from '@openuidev/react-ui';
import { openuiChatLibrary } from '@openuidev/react-ui/genui-lib';
import '@openuidev/react-ui/components.css';
import { ArrowUp, RotateCcw, Sparkles, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useAuth } from './api.ts';
import { MAX_PROMPT, type AgentWidget } from './layout.ts';
import { deskTheme } from './openuiTheme.ts';
import { HttpError, readSse } from './sse.ts';
import { useDesk } from './store.ts';
import { ICON, SMALL_ICON } from './ui.tsx';
import { Frame, type WidgetProps } from './widgets.tsx';

type Turn = { prompt: string; answer: string; error?: string; tools: string[]; at: string };

const TOOL_LABELS: Record<string, string> = {
  overview: 'database overview',
  search: 'search',
  list_series: 'series list',
  describe_series: 'series sheet',
  get_observations: 'values',
  get_revisions: 'revisions',
  get_surprises: 'surprises',
  get_review_item: 'review item',
  describe_schema: 'schema',
  run_sql: 'SQL query',
};

/** Premières questions proposées dans un widget vide : chacune s'appuie sur des séries de la base. */
const SUGGESTIONS = [
  'Where is the US 10-year versus a month ago?',
  'What is the current macro regime, and why?',
  'BTP–Bund spread over the past month',
];

const storageKey = (id: string) => `madash.agent.${id}`;

function loadThread(id: string): Turn[] {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(storageKey(id)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((t) => t && typeof t.prompt === 'string' && typeof t.answer === 'string') : [];
  } catch {
    return [];
  }
}

function saveThread(id: string, thread: Turn[]) {
  try {
    sessionStorage.setItem(storageKey(id), JSON.stringify(thread.slice(-12)));
  } catch {
    // quota ou stockage refusé : le fil vit seulement en mémoire
  }
}

export function AgentCard({ widget, onChange, onRemove }: WidgetProps<AgentWidget>) {
  const [thread, setThread] = useState<Turn[]>(() => loadThread(widget.id));
  const [draft, setDraft] = useState(() => (loadThread(widget.id).length ? '' : widget.prompt));
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Question laissée par la palette ⌘K. Différée d'une tâche : en développement, StrictMode monte deux fois
  // le composant, et la question ne doit partir qu'une fois, après le second montage.
  useEffect(() => {
    const timer = setTimeout(() => {
      const pending = useDesk.getState().takeAsk(widget.id);
      if (pending) void ask(pending);
    }, 0);
    return () => clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!running) saveThread(widget.id, thread);
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [thread, running, widget.id]);

  async function ask(prompt: string) {
    const text = prompt.trim().slice(0, 4_000);
    if (!text || running) return;
    if (thread.length === 0) onChange({ prompt: text.slice(0, MAX_PROMPT) }); // la question de départ suit le layout
    const history = thread.flatMap((t, i) => [
      { id: `u${i}`, role: 'user', content: t.prompt },
      ...(t.answer ? [{ id: `a${i}`, role: 'assistant', content: t.answer }] : []),
    ]);
    const turn: Turn = { prompt: text, answer: '', tools: [], at: new Date().toISOString() };
    setThread((current) => [...current, turn]);
    setDraft('');
    setRunning(true);
    const abort = new AbortController();
    abortRef.current = abort;
    const update = (patch: (t: Turn) => Partial<Turn>) =>
      setThread((current) => current.map((t, i) => (i === current.length - 1 ? { ...t, ...patch(t) } : t)));

    try {
      await readSse(
        'api/chat',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ threadId: `dash-${widget.id}`, runId: crypto.randomUUID(), messages: [...history, { id: `u${thread.length}`, role: 'user', content: text }] }),
          signal: abort.signal,
        },
        (raw) => {
          const event = raw as { type: string; delta?: string; toolCallName?: string; message?: string };
          if (event.type === 'TEXT_MESSAGE_CONTENT' && event.delta) update((t) => ({ answer: t.answer + event.delta }));
          else if (event.type === 'TOOL_CALL_START' && event.toolCallName) update((t) => ({ tools: [...t.tools, event.toolCallName!] }));
          else if (event.type === 'RUN_ERROR') update(() => ({ error: event.message ?? 'The agent stopped with an error.' }));
        },
      );
    } catch (error) {
      if (abort.signal.aborted) update(() => ({ error: 'Stopped.' }));
      else if (error instanceof HttpError && error.status === 401) useAuth.getState().expired();
      else if (error instanceof HttpError && error.status === 429) update(() => ({ error: 'The agent is busy with other questions. Try again in a moment.' }));
      else update(() => ({ error: 'Could not reach the agent. Check that the chat server is running.' }));
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void ask(draft);
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void ask(draft);
    }
  };

  return (
    <Frame
      widget={widget}
      className="agent"
      title={widget.title}
      onRemove={onRemove}
      tools={<span className="w-note">Claude · read-only</span>}
      actions={
        thread.length > 0 && (
          <button type="button" className="icon-button" disabled={running} title="New conversation" aria-label="New conversation" onClick={() => (setThread([]), setDraft(widget.prompt))}>
            <RotateCcw {...SMALL_ICON} />
          </button>
        )
      }
    >
      <div className="agent-thread" ref={scrollRef} aria-live="polite">
        {thread.length === 0 && (
          <div className="agent-empty">
            <p>
              <Sparkles {...ICON} aria-hidden="true" />
              Ask about any series in the database. Answers cite the series, the period, the release date and the unit, and arrive as tables and charts.
            </p>
            <div className="suggestions" role="group" aria-label="Suggested questions">
              {SUGGESTIONS.map((text) => (
                <button key={text} type="button" className="suggestion" onClick={() => void ask(text)}>{text}</button>
              ))}
            </div>
          </div>
        )}
        {thread.map((turn, i) => {
          const last = i === thread.length - 1;
          return (
            <section key={turn.at + i} className="turn">
              <p className="turn-prompt">{turn.prompt}</p>
              {turn.tools.length > 0 && (
                <p className="turn-tools">
                  {[...new Set(turn.tools)].map((tool) => (
                    <span key={tool} className="tool">{TOOL_LABELS[tool] ?? tool}{turn.tools.filter((t) => t === tool).length > 1 ? ` ×${turn.tools.filter((t) => t === tool).length}` : ''}</span>
                  ))}
                  {last && running && !turn.answer && <span className="tool working">reading the database…</span>}
                </p>
              )}
              {last && running && !turn.answer && turn.tools.length === 0 && <p className="turn-tools"><span className="tool working">thinking…</span></p>}
              {turn.answer && (
                <div className="turn-answer">
                  <ThemeProvider mode="dark" darkTheme={deskTheme}>
                    <Renderer
                      response={turn.answer}
                      library={openuiChatLibrary}
                      isStreaming={last && running}
                      onAction={(action) => {
                        const message = (action.params as { message?: unknown })?.message;
                        if (action.type === 'continue_conversation') void ask(typeof message === 'string' ? message : action.humanFriendlyMessage);
                        else if (action.type === 'open_url' && typeof action.params?.url === 'string' && /^https?:\/\//.test(action.params.url)) window.open(action.params.url, '_blank', 'noopener,noreferrer');
                      }}
                    />
                  </ThemeProvider>
                </div>
              )}
              {turn.error && <p className="inline-error" role="alert">{turn.error}</p>}
            </section>
          );
        })}
      </div>
      <form className="composer" onSubmit={submit}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          rows={2}
          maxLength={4_000}
          placeholder={thread.length ? 'Follow up…' : 'Ask about rates, inflation, spreads…'}
          aria-label="Question for the agent"
        />
        <div className="composer-bar">
          <span className="composer-hint">{running ? 'Answering…' : 'Enter to send · Shift+Enter for a new line'}</span>
          {running ? (
            <button type="button" className="send" onClick={() => abortRef.current?.abort()} aria-label="Stop" title="Stop">
              <Square size={11} strokeWidth={2.4} fill="currentColor" />
            </button>
          ) : (
            <button type="submit" className="send" disabled={!draft.trim()} aria-label="Ask" title="Ask (Enter)">
              <ArrowUp size={15} strokeWidth={2.2} />
            </button>
          )}
        </div>
      </form>
    </Frame>
  );
}
