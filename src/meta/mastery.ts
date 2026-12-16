/**
 * Maestría del Libro de tácticas: una medalla por táctica según las veces que se ha logrado.
 */

/** 0 = sin lograr · 1 = bronce · 2 = plata · 3 = oro. */
export type Mastery = 0 | 1 | 2 | 3;

/**
 * Veces necesarias para cada medalla (índice = maestría).
 * Bronce a la primera (premia descubrir), plata a las 10 (ya no fue casualidad) y oro a las 50
 * (unas decenas de partidas buscándola a propósito).
 */
export const MASTERY_THRESHOLDS: readonly [0, 1, 10, 50] = Object.freeze([0, 1, 10, 50] as const);

/** Nombre visible de cada medalla (índice = maestría). */
export const MASTERY_NAMES: readonly [string, string, string, string] = Object.freeze([
  'Sin lograr',
  'Bronce',
  'Plata',
  'Oro',
] as const);

export function masteryFor(count: number): Mastery {
  // NaN, negativos y cualquier cosa rara: sin lograr.
  if (!(count >= MASTERY_THRESHOLDS[1])) return 0;
  if (count >= MASTERY_THRESHOLDS[3]) return 3;
  if (count >= MASTERY_THRESHOLDS[2]) return 2;
  return 1;
}
