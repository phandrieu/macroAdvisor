// Vues de l'application et lecture de l'adresse (#dashboard, #assistant, #regime). Module pur : testé par route.test.ts.

export type Route = 'desk' | 'assistant' | 'regime';

/** Vue demandée par l'adresse. #regime accepte une date (#regime?as_of=AAAA-MM-JJ). Toute autre adresse
 *  (ancien onglet, lien d'invitation consommé) mène au Desk. */
export const routeOf = (hash: string): Route => {
  if (hash === '#assistant') return 'assistant';
  if (hash === '#regime' || hash.startsWith('#regime?')) return 'regime';
  return 'desk';
};

/** Adresse d'une vue : le Desk garde #dashboard, l'adresse des liens déjà partagés. */
export const hashOf = (route: Route) => (route === 'desk' ? 'dashboard' : route);
