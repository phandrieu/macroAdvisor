// ISIN (ISO 6166) : forme, clé de contrôle et zone du pays d'enregistrement. Module pur, partagé par le front
// (frontend/portfolio/) et le serveur (server/portfolios.ts, qui refuse un ISIN invalide). Testé par model.test.ts.
//
// Un ISIN fait 12 caractères : 2 lettres de pays (ou XS, EU… pour les émissions internationales), 9 caractères
// alphanumériques, 1 chiffre de contrôle (Luhn sur les chiffres obtenus en remplaçant chaque lettre par 10..35).
// Le pays est celui où le titre est enregistré : ce n'est pas forcément son exposition économique.

export const ISIN_SHAPE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

/** Majuscules, sans espaces ni tirets : « fr 0000-131104 » → « FR0000131104 ». */
export const normalizeIsin = (text: string) => text.toUpperCase().replace(/[\s-]/g, '');

/** Chiffre de contrôle attendu pour les 11 premiers caractères (déjà normalisés). */
export function isinCheckDigit(body: string): number {
  const digits = [...body].map((c) => (c >= 'A' ? String(c.charCodeAt(0) - 55) : c)).join('');
  let sum = 0;
  // Luhn : en partant de la droite, un chiffre sur deux est doublé, à commencer par le dernier.
  for (let i = digits.length - 1, double = true; i >= 0; i--, double = !double) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

/** Vrai si le texte normalisé est un ISIN bien formé dont la clé de contrôle est juste. */
export function isValidIsin(text: string): boolean {
  const isin = normalizeIsin(text);
  return ISIN_SHAPE.test(isin) && isinCheckDigit(isin.slice(0, 11)) === Number(isin[11]);
}

/** Pays de la zone euro (20 membres en 2026). */
export const EURO_AREA = ['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK'];

/** Zones du moteur de régime (US, EZ), émissions internationales (XS, EU), ou autre pays. */
export type IsinZone = 'US' | 'EZ' | 'INTL' | 'OTHER';

/** Zone d'un ISIN d'après son préfixe : US, zone euro, international (XS : euro-obligations, EU : Union européenne), autre. */
export function isinZone(isin: string): IsinZone {
  const prefix = normalizeIsin(isin).slice(0, 2);
  if (prefix === 'US') return 'US';
  if (EURO_AREA.includes(prefix)) return 'EZ';
  if (prefix === 'XS' || prefix === 'EU') return 'INTL';
  return 'OTHER';
}

/** Pays où les fonds (OPCVM, ETF) sont le plus souvent domiciliés : le préfixe dit peu de chose de l'exposition. */
export const FUND_DOMICILES = ['IE', 'LU'];
