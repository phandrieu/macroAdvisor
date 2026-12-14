// Widget agent : une question à Claude sur la base, réponse rendue en direct par OpenUI (cartes, tableaux, graphiques).
// Même conversation que le volet agent (frontend/agent/Conversation.tsx) : le fil est enregistré sur le compte
// (server/threads.ts), sous l'identifiant du widget (agentThread), et se retrouve dans l'historique du volet.
// Le layout (cookies) garde la question de départ et l'identifiant du fil ; « New conversation » en ouvre un neuf.

import { RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { newThreadId } from '../agent/model.ts';
import { Composer, TurnList, useConversation } from '../agent/Conversation.tsx';
import { useAgent } from '../agent/store.ts';
import { agentThread, MAX_PROMPT, type AgentWidget } from './layout.ts';
import { ICON, Skeleton, SMALL_ICON } from './ui.tsx';
import { Frame, type WidgetProps } from './widgets.tsx';

/** Premières questions proposées dans un widget vide : chacune s'appuie sur des séries de la base. */
const SUGGESTIONS = [
  'Where is the US 10-year versus a month ago?',
  'What is the current macro regime, and why?',
  'BTP–Bund spread over the past month',
];

/** Widget agent : conversation du fil du widget, questions de départ, saisie ; « New conversation » ouvre un fil neuf. */
export function AgentCard({ widget, onChange, onRemove }: WidgetProps<AgentWidget>) {
  const threadId = agentThread(widget);
  const conversation = useConversation(threadId, {
    origin: 'desk',
    onSaved: () => {
      if (useAgent.getState().threads.length) void useAgent.getState().refresh(); // historique du volet à jour
    },
  });
  const { turns, loading, loadError, running } = conversation;
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [turns]);

  const ask = (prompt: string) => {
    if (turns.length === 0) onChange({ prompt: prompt.trim().slice(0, MAX_PROMPT) }); // la question de départ suit le layout
    void conversation.ask(prompt);
  };

  return (
    <Frame
      widget={widget}
      className="agent"
      title={widget.title}
      onRemove={onRemove}
      tools={<span className="w-note">Claude · read-only · saved</span>}
      actions={
        turns.length > 0 && (
          <button type="button" className="icon-button" disabled={running} title="New conversation" aria-label="New conversation" onClick={() => onChange({ thread: newThreadId('desk') })}>
            <RotateCcw {...SMALL_ICON} />
          </button>
        )
      }
    >
      <div className="agent-thread" ref={scrollRef} aria-live="polite" aria-busy={loading}>
        {loading ? (
          <Skeleton lines={3} />
        ) : turns.length === 0 ? (
          <div className="agent-empty">
            <p>
              <Sparkles {...ICON} aria-hidden="true" />
              Ask about any series in the database. Answers cite the series, the period, the release date and the unit, and arrive as tables and charts.
            </p>
            {loadError && <p className="inline-error" role="alert">The saved conversation could not be loaded.</p>}
            <div className="suggestions" role="group" aria-label="Suggested questions">
              {SUGGESTIONS.map((text) => (
                <button key={text} type="button" className="suggestion" onClick={() => ask(text)}>{text}</button>
              ))}
            </div>
          </div>
        ) : (
          <TurnList turns={turns} running={running} onAsk={ask} />
        )}
      </div>
      <Composer
        key={`${threadId}|${loading}`}
        running={running}
        onAsk={ask}
        onStop={conversation.stop}
        initial={!loading && turns.length ? '' : widget.prompt}
        placeholder={turns.length ? 'Follow up…' : 'Ask about rates, inflation, spreads…'}
      />
    </Frame>
  );
}
