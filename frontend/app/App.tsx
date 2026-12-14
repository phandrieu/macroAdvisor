// Application : connexion (AuthGate), puis la coque commune aux vues : rail à gauche, bandeau live en haut,
// Desk, régime macro, back-test, portefeuille ou Assistant selon l'adresse (#dashboard, #regime, #backtest, #portfolio, #assistant), volet agent
// à droite (⌘J, sauf sur l'Assistant), palette ⌘K, choix des séries et invitations. Le catalogue et le flux live sont
// ouverts ici, une fois, pour toutes les vues.

import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { useAgent } from '../agent/store.ts';
import { BacktestView } from '../backtest/BacktestView.tsx';
import { connectLive, useCatalog } from '../dashboard/api.ts';
import { Desk } from '../dashboard/Desk.tsx';
import { PortfolioView } from '../portfolio/PortfolioView.tsx';
import { RegimeView } from '../regime/RegimeView.tsx';
import { SeriesPicker } from '../dashboard/SeriesPicker.tsx';
import { showNewWidget, useUi } from '../dashboard/store.ts';
import { Skeleton } from '../dashboard/ui.tsx';
import { AuthGate } from './Auth.tsx';
import { CommandPalette } from './CommandPalette.tsx';
import { InviteDialog } from './InviteDialog.tsx';
import { Rail } from './Rail.tsx';
import { routeOf, type Route } from './route.ts';
import { Ticker } from './Ticker.tsx';
import './app.css';

const TITLES: Record<Route, string> = { desk: 'Rates desk', regime: 'Macro regime', backtest: 'Back-test', portfolio: 'Portfolio', assistant: 'Assistant' };

// OpenUI pèse lourd : l'Assistant n'est chargé qu'à sa première ouverture.
const Assistant = lazy(() => import('../assistant/Assistant.tsx').then((m) => ({ default: m.Assistant })));
// Le volet agent rend les réponses avec OpenUI : chargé à sa première ouverture, comme l'Assistant.
const AgentPanel = lazy(() => import('../agent/AgentPanel.tsx').then((m) => ({ default: m.AgentPanel })));

function useRoute(): Route {
  const [route, setRoute] = useState(() => routeOf(location.hash));
  useEffect(() => {
    const onHash = () => setRoute(routeOf(location.hash));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  return route;
}

export function App() {
  return (
    <AuthGate>
      <Shell />
    </AuthGate>
  );
}

function Shell() {
  const route = useRoute();
  const { picker, invite, open } = useUi();
  const agentOpen = useAgent((s) => s.open);
  const agentWidth = useAgent((s) => s.width);
  const withAgent = agentOpen && route !== 'assistant';

  useEffect(() => {
    void useCatalog.getState().load();
    return connectLive();
  }, []);

  useEffect(() => {
    document.title = `${TITLES[route]} · macroAdvisor`;
  }, [route]);

  // ⌘K / Ctrl+K ouvre ou ferme la palette depuis n'importe où, même dans un champ ; ⌘J / Ctrl+J le volet agent.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === 'k') {
        event.preventDefault();
        useUi.getState().open({ palette: !useUi.getState().palette });
      } else if (key === 'j' && routeOf(location.hash) !== 'assistant') {
        event.preventDefault();
        useAgent.getState().toggle();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={`shell route-${route}${withAgent ? ' with-agent' : ''}`} style={withAgent ? ({ '--agent-w': `${agentWidth}px` } as CSSProperties) : undefined}>
      <a
        className="skip"
        href="#main"
        onClick={(event) => {
          event.preventDefault(); // l'ancre changerait la route : on donne le focus à la main
          document.getElementById('main')?.focus();
        }}
      >
        Skip to content
      </a>
      <Rail route={route} />
      <div className="shell-main">
        <Ticker />
        <main id="main" tabIndex={-1} className={`view view-${route}`}>
          {route === 'assistant' ? (
            <Suspense fallback={<div className="view-loading"><Skeleton lines={4} /></div>}>
              <Assistant />
            </Suspense>
          ) : route === 'regime' ? (
            <RegimeView />
          ) : route === 'backtest' ? (
            <BacktestView />
          ) : route === 'portfolio' ? (
            <PortfolioView />
          ) : (
            <Desk />
          )}
        </main>
      </div>
      {withAgent && (
        <Suspense fallback={<div className="agent-placeholder" aria-label="Loading the agent"><Skeleton lines={3} /></div>}>
          <AgentPanel />
        </Suspense>
      )}

      <CommandPalette route={route} />
      <SeriesPicker
        open={picker !== null}
        onClose={() => open({ picker: null })}
        initial={[]}
        multiple={picker === 'chart'}
        title={picker === 'stat' ? 'New key figure' : 'New chart'}
        onApply={(codes) => picker && codes.length > 0 && showNewWidget(picker, { series: codes })}
      />
      <InviteDialog open={invite} onClose={() => open({ invite: false })} />
    </div>
  );
}
