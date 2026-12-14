// Avis de l'agent sur un portefeuille, généré à la demande (bouton « Generate advice ») : une question préparée
// (advicePrompt) posée dans un fil du compte d'origine « portfolio », réponse OpenUI rendue en direct, questions de suivi.
// Le fil est enregistré par le serveur comme tout fil de l'agent ; le portefeuille garde son identifiant et la signature
// des lignes analysées, pour signaler un avis devenu ancien. Chargé à la demande (OpenUI pèse lourd), comme le volet agent.

import { RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Composer, TurnList, useConversation } from '../agent/Conversation.tsx';
import { newThreadId } from '../agent/model.ts';
import { ICON, Skeleton, SMALL_ICON } from '../dashboard/ui.tsx';
import { advicePrompt, signature, type Position } from './model.ts';

export function PortfolioAdvice({ threadId, name, positions, adviceSignature, screen, onThread }: {
  threadId: string;
  name: string;
  positions: Position[];
  adviceSignature: string | null;
  /** Contexte d'écran envoyé avec les questions de suivi. */
  screen: string;
  /** Nouveau fil d'avis (ou même fil, nouvelle signature) : le portefeuille l'enregistre. */
  onThread: (threadId: string, signature: string) => void;
}) {
  const [pending, setPending] = useState<{ threadId: string; prompt: string } | null>(null);
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const conversation = useConversation(threadId, { origin: 'portfolio', screen: () => screenRef.current });
  const { turns, loading, loadError, running, ask, stop } = conversation;
  const current = signature(positions);
  const stale = turns.length > 0 && adviceSignature !== null && adviceSignature !== current;

  // Question laissée par generate pour ce fil : posée une fois, quand le fil (neuf) est chargé.
  useEffect(() => {
    if (loading || !pending || pending.threadId !== threadId) return;
    setPending(null);
    void ask(pending.prompt);
  }, [loading, pending, threadId, ask]);

  const generate = () => {
    if (positions.length === 0 || running) return;
    // Un fil qui a déjà un avis n'est pas mélangé avec le nouveau : nouvel avis, nouveau fil.
    const target = turns.length > 0 ? newThreadId('portfolio') : threadId;
    onThread(target, current);
    setPending({ threadId: target, prompt: advicePrompt(name, positions) });
  };

  return (
    <section className="rg-panel pf-advice" aria-labelledby="pf-advice-title">
      <header className="rg-head">
        <h2 id="pf-advice-title">Agent advice</h2>
        {stale && <span className="pf-stale">Positions changed since this advice</span>}
        <span className="rg-head-end">
          <button type="button" className={turns.length ? 'button small' : 'button small primary'} disabled={positions.length === 0 || running || loading} onClick={generate}>
            {turns.length ? <RotateCcw {...SMALL_ICON} aria-hidden="true" /> : <Sparkles {...SMALL_ICON} aria-hidden="true" />}
            {turns.length ? 'Regenerate' : 'Generate advice'}
          </button>
        </span>
      </header>
      <div className="pf-advice-body" aria-live="polite" aria-busy={running}>
        {loading ? (
          <Skeleton lines={3} />
        ) : loadError ? (
          <p className="inline-error" role="alert">The previous advice could not be loaded.</p>
        ) : turns.length === 0 ? (
          <div className="pf-empty">
            <Sparkles {...ICON} aria-hidden="true" />
            <p>
              {positions.length === 0
                ? 'Add ISINs above, then ask the agent for advice.'
                : 'The agent reads the current macro regime and the engine’s views by segment, then reviews these positions against them. It knows nothing about the securities beyond their ISIN prefix and your labels.'}
            </p>
          </div>
        ) : (
          <TurnList turns={turns.map((t, i) => (i === 0 ? { ...t, prompt: `Advice on “${name.trim() || 'Untitled'}”` } : t))} running={running} onAsk={(prompt) => void ask(prompt)} />
        )}
      </div>
      {turns.length > 0 && (
        <Composer running={running} onAsk={(prompt) => void ask(prompt)} onStop={stop} placeholder="Ask a follow-up about this portfolio…" />
      )}
      <p className="pf-note">A reading of the macro engine, not personalised investment advice. Saved with your conversations.</p>
    </section>
  );
}
