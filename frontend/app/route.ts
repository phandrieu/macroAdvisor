// Vues de l'application et lecture de l'adresse (#dashboard, #assistant). Module pur : testé par route.test.ts.

export type Route = 'desk' | 'assistant';

/** Vue demandée par l'adresse. Toute autre adresse (ancien onglet, lien d'invitation consommé) mène au Desk. */
export const routeOf = (hash: string): Route => (hash === '#assistant' ? 'assistant' : 'desk');

/** Adresse d'une vue : le Desk garde #dashboard, l'adresse des liens déjà partagés. */
export const hashOf = (route: Route) => (route === 'assistant' ? 'assistant' : 'dashboard');
