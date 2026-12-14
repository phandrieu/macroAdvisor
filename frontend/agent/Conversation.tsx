// Conversation avec l'agent, partagée par le volet de droite (AgentPanel) et le widget agent du Desk.
// useConversation charge le fil du compte (api/chat/threads/<id>), pose les questions en flux (api/chat) et suit la
// réponse ; le serveur enregistre le tour à la fin. TurnList affiche les tours (réponse OpenUI rendue en direct),
// Composer la zone de saisie.

import { Renderer } from '@openuidev/react-lang';
import { ThemeProvider } from '@openuidev/react-ui';
import { openuiChatLibrary } from '@openuidev/react-ui/genui-lib';
import '@openuidev/react-ui/components.css';
import { ArrowUp, Square } from 'lucide-react';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useAuth } from '../dashboard/api.ts';
import { deskTheme } from '../dashboard/openuiTheme.ts';
import { HttpError } from '../dashboard/sse.ts';
import { getThread, streamAnswer } from './api.ts';
import { toolSummary, type Origin, type Turn } from './model.ts';

export const MAX_QUESTION = 4_000;

type Options = {
  origin: Origin | (() => Origin);
  /** Contexte d'écran à joindre à la question (ou null), lu au moment de l'envoi. */
  screen?: () => string | null;
  /** Appelé quand une réponse se termine (le serveur a enregistré le tour). */
  onSaved?: () => void;
};

export type Conversation = {
  turns: Turn[];
  loading: boolean;
  loadError: boolean;
  running: boolean;
  ask: (prompt: string) => Promise<void>;
  stop: () => void;
};

export function useConversation(threadId: string, options: Options): Conversation {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [running, setRunning] = useState(false);
  // Réponse en cours : seule la réponse courante met l'écran à jour (un changement de fil l'abandonne).
  const runRef = useRef<AbortController | null>(null);
  const turnsRef = useRef<Turn[]>([]);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  turnsRef.current = turns;

  // Changer de fil arrête la réponse en cours et relit le fil enregistré (un fil neuf n'existe pas encore : 404 → vide).
  useEffect(() => {
    runRef.current?.abort();
    runRef.current = null;
    setRunning(false);
    let live = true;
    setTurns([]);
    setLoading(true);
    setLoadError(false);
    getThread(threadId)
      .then((thread) => live && setTurns((current) => (current.length ? current : thread?.turns ?? [])))
      .catch(() => live && setLoadError(true))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [threadId]);

  useEffect(() => () => runRef.current?.abort(), []);

  const ask = useCallback(async (prompt: string) => {
    const text = prompt.trim().slice(0, MAX_QUESTION);
    if (!text || runRef.current) return;
    const previous = turnsRef.current;
    const turn: Turn = { prompt: text, answer: '', tools: [], error: null, at: new Date().toISOString() };
    setTurns([...previous, turn]);
    setRunning(true);
    const abort = new AbortController();
    runRef.current = abort;
    const mine = () => runRef.current === abort;
    const update = (patch: (t: Turn) => Partial<Turn>) => {
      if (mine()) setTurns((current) => current.map((t, i) => (i === current.length - 1 ? { ...t, ...patch(t) } : t)));
    };
    const { origin, screen, onSaved } = optionsRef.current;
    try {
      await streamAnswer(
        { threadId, origin: typeof origin === 'function' ? origin() : origin, turns: previous, prompt: text, screen: screen?.() ?? null, signal: abort.signal },
        (event) => {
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
      if (mine()) {
        runRef.current = null;
        setRunning(false);
      }
      onSaved?.();
    }
  }, [threadId]);

  const stop = useCallback(() => runRef.current?.abort(), []);
  return { turns, loading, loadError, running, ask, stop };
}

/** Tours d'un fil : question, outils appelés, réponse OpenUI (rendue en direct pendant le flux), erreur. */
export function TurnList({ turns, running, onAsk }: { turns: Turn[]; running: boolean; onAsk: (prompt: string) => void }) {
  return (
    <>
      {turns.map((turn, i) => {
        const last = i === turns.length - 1;
        const tools = toolSummary(turn.tools);
        return (
          <section key={turn.at + i} className="turn">
            <p className="turn-prompt">{turn.prompt}</p>
            {tools.length > 0 && (
              <p className="turn-tools">
                {tools.map((t) => <span key={t.label} className="tool">{t.label}{t.count > 1 ? ` ×${t.count}` : ''}</span>)}
                {last && running && !turn.answer && <span className="tool working">reading the database…</span>}
              </p>
            )}
            {last && running && !turn.answer && tools.length === 0 && <p className="turn-tools"><span className="tool working">thinking…</span></p>}
            {turn.answer && (
              <div className="turn-answer">
                <ThemeProvider mode="dark" darkTheme={deskTheme}>
                  <Renderer
                    response={turn.answer}
                    library={openuiChatLibrary}
                    isStreaming={last && running}
                    onAction={(action) => {
                      const message = (action.params as { message?: unknown })?.message;
                      if (action.type === 'continue_conversation') onAsk(typeof message === 'string' ? message : action.humanFriendlyMessage);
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
    </>
  );
}

export type ComposerHandle = { focus: () => void; setDraft: (text: string) => void };

/** Zone de saisie : Entrée envoie, Maj+Entrée va à la ligne ; pendant une réponse, le bouton l'arrête. */
export const Composer = forwardRef<ComposerHandle, {
  running: boolean;
  onAsk: (prompt: string) => void;
  onStop: () => void;
  placeholder: string;
  initial?: string;
  hint?: ReactNode;
}>(function Composer({ running, onAsk, onStop, placeholder, initial = '', hint }, ref) {
  const [draft, setDraft] = useState(initial);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus(), setDraft }), []);

  const send = () => {
    if (!draft.trim() || running) return;
    onAsk(draft);
    setDraft('');
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    send();
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };

  return (
    <form className="composer" onSubmit={submit}>
      <textarea
        ref={inputRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        rows={2}
        maxLength={MAX_QUESTION}
        placeholder={placeholder}
        aria-label="Question for the agent"
      />
      <div className="composer-bar">
        <span className="composer-hint">{running ? 'Answering…' : hint ?? 'Enter to send · Shift+Enter for a new line'}</span>
        {running ? (
          <button type="button" className="send" onClick={onStop} aria-label="Stop" title="Stop">
            <Square size={11} strokeWidth={2.4} fill="currentColor" />
          </button>
        ) : (
          <button type="submit" className="send" disabled={!draft.trim()} aria-label="Ask" title="Ask (Enter)">
            <ArrowUp size={15} strokeWidth={2.2} />
          </button>
        )}
      </div>
    </form>
  );
});
