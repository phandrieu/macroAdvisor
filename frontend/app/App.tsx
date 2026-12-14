// Application : connexion (AuthGate), puis la coque commune aux trois vues : rail à gauche, bandeau live en haut,
// Desk, régime macro ou Assistant selon l'adresse (#dashboard, #regime, #assistant), palette ⌘K, choix des séries
// et invitations. Le catalogue et le flux live sont ouverts ici, une fois, pour toutes les vues.

import { lazy, Suspense, useEffect, useState } from 'react';
import { connectLive, useCatalog } from '../dashboard/api.ts';
import { Desk } from '../dashboard/Desk.tsx';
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

// OpenUI pèse lourd : l'Assistant n'est chargé qu'à sa première ouverture.
const TITLES: Record<Route, string> = { desk: 'Rates desk', regime: 'Macro regime', assistant: 'Assistant' };

const Assistant = lazy(() => import('../assistant/Assistant.tsx').then((m) => ({ default: m.Assistant })));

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

  useEffect(() => {
    void useCatalog.getState().load();
    return connectLive();
  }, []);

  useEffect(() => {
    document.title = `${TITLES[route]} · macroAdvisor`;
  }, [route]);

  // ⌘K / Ctrl+K ouvre ou ferme la palette depuis n'importe où, même dans un champ.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        useUi.getState().open({ palette: !useUi.getState().palette });
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={`shell route-${route}`}>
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
          ) : (
            <Desk />
          )}
        </main>
      </div>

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
