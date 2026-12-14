// Vues de l'application et lecture de l'adresse (#dashboard, #regime, #backtest, #portfolio, #assistant). Module pur : testé par route.test.ts.

export type Route = 'desk' | 'assistant' | 'regime' | 'backtest' | 'portfolio';

/** Vue demandée par l'adresse. #regime accepte une date (#regime?as_of=AAAA-MM-JJ), #backtest une fenêtre, une région
 *  et un mois (#backtest?from=…&to=…&zone=US&month=…), #portfolio un portefeuille enregistré (#portfolio?id=…). Toute autre adresse (ancien onglet, lien d'invitation consommé)
 *  mène au Desk. */
export const routeOf = (hash: string): Route => {
  if (hash === '#assistant') return 'assistant';
  if (hash === '#regime' || hash.startsWith('#regime?')) return 'regime';
  if (hash === '#backtest' || hash.startsWith('#backtest?')) return 'backtest';
  if (hash === '#portfolio' || hash.startsWith('#portfolio?')) return 'portfolio';
  return 'desk';
};

/** Adresse d'une vue : le Desk garde #dashboard, l'adresse des liens déjà partagés. */
export const hashOf = (route: Route) => (route === 'desk' ? 'dashboard' : route);
