// Panneau « Sovereign yields » : lecture d'une courbe entre ses maturités observées. Module pur, testé par yields.test.ts.

export const YIELD_COUNTRIES = ['US', 'DE', 'FR', 'ES', 'IT'] as const;
export const MATURITIES = [2, 5, 7, 10, 30] as const;

/** Courbe d'un pays : tous ses points portent la même date de clôture. */
export type YieldCurve = { country: string; day: string; received_at: string; points: [maturity: number, yieldPct: number][] };

/**
 * Taux à une maturité donnée : la valeur observée si elle existe, sinon une ligne droite entre les deux
 * maturités observées qui l'encadrent. Jamais de prolongement en dehors : null.
 */
export function yieldAt(points: [number, number][], maturity: number): { value: number; calculated: boolean } | null {
  const sorted = [...points].sort((a, b) => a[0] - b[0]);
  const exact = sorted.find(([m]) => m === maturity);
  if (exact) return { value: exact[1], calculated: false };
  const right = sorted.findIndex(([m]) => m > maturity);
  if (right < 1) return null;
  const [m0, y0] = sorted[right - 1];
  const [m1, y1] = sorted[right];
  return { value: y0 + ((y1 - y0) * (maturity - m0)) / (m1 - m0), calculated: true };
}
