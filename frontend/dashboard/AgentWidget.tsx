// Widget agent : une question à Claude sur la base, réponse rendue en direct par OpenUI (cartes, tableaux, graphiques).
// Même API que l'onglet Assistant (/api/chat, flux AG-UI). Le fil de la conversation reste dans sessionStorage
// (par widget) ; seule la question de départ est gardée dans le layout, donc dans les cookies.

import { Renderer } from '@openuidev/react-lang';
import { createTheme, ThemeProvider } from '@openuidev/react-ui';
import { openuiChatLibrary } from '@openuidev/react-ui/genui-lib';
import '@openuidev/react-ui/components.css';
import { CornerDownLeft, RotateCcw, Sparkles, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useAuth } from './api.ts';
import { MAX_PROMPT, type AgentWidget } from './layout.ts';
import { HttpError, readSse } from './sse.ts';
import { ICON } from './ui.tsx';
import { Frame, type WidgetProps } from './widgets.tsx';

type Turn = { prompt: string; answer: string; error?: string; tools: string[]; at: string };

/** Thème OpenUI aligné sur le dashboard (mêmes surfaces, même accent, mêmes polices). */
const darkTheme = createTheme({
  background: 'transparent',
  foreground: '#e8ecec',
  sunkLight: '#121618',
  sunk: '#101315',
  elevated: '#1a1f22',
  elevatedLight: '#161a1d',
  borderDefault: '#262d31',
  textNeutralPrimary: '#e8ecec',
  textNeutralSecondary: '#97a3a7',
  textNeutralTertiary: '#6b777c',
  textBrand: '#86c9cc',
  textAccentPrimary: '#86c9cc',
  interactiveAccentDefault: '#86c9cc',
  interactiveAccentHover: '#9ad4d6',
  fontBody: '"Geist Variable", system-ui, sans-serif',
  fontHeading: '"Geist Variable", system-ui, sans-serif',
  fontLabel: '"Geist Variable", system-ui, sans-serif',
  fontNumbers: '"Geist Mono Variable", ui-monospace, monospace',
  fontCode: '"Geist Mono Variable", ui-monospace, monospace',
});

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
      className="agent"
      title={widget.title}
      subtitle="Claude on the database · read-only"
      onRemove={onRemove}
      actions={
        thread.length > 0 && (
          <button type="button" className="icon-button" disabled={running} title="New conversation" aria-label="New conversation" onClick={() => (setThread([]), setDraft(widget.prompt))}>
            <RotateCcw {...ICON} />
          </button>
        )
      }
    >
      <div className="agent-thread" ref={scrollRef} aria-live="polite">
        {thread.length === 0 && (
          <div className="agent-empty">
            <Sparkles {...ICON} aria-hidden="true" />
            <p>Ask about any series in the database. Answers cite the series, the period, the release date and the unit, and arrive as tables and charts.</p>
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
                  <ThemeProvider mode="dark" darkTheme={darkTheme}>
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
      <form className="agent-input" onSubmit={submit}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          rows={2}
          maxLength={4_000}
          placeholder={thread.length ? 'Follow up…' : 'Ask about rates, inflation, spreads…'}
          aria-label="Question for the agent"
        />
        {running ? (
          <button type="button" className="icon-button solid" onClick={() => abortRef.current?.abort()} aria-label="Stop" title="Stop">
            <Square size={14} strokeWidth={2} />
          </button>
        ) : (
          <button type="submit" className="icon-button solid" disabled={!draft.trim()} aria-label="Ask" title="Ask (Enter)">
            <CornerDownLeft {...ICON} />
          </button>
        )}
      </form>
    </Frame>
  );
}
