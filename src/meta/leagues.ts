/**
 * Ligas: tramos de trofeos con nombre propio. La liga es una función pura de los trofeos
 * ACTUALES (se sube y se baja); los desbloqueos, en cambio, cuentan el máximo histórico.
 */

export interface League {
  id: string;
  name: string;
  minTrophies: number;
  accent: 'cyan' | 'magenta' | 'violet' | 'lime' | 'gold' | 'red' | 'orange';
}

/**
 * Seis ligas, de menor a mayor. Los tramos se ensanchan (150, 200, 250, 300, 400) para que
 * los primeros ascensos lleguen pronto y los últimos se hagan desear.
 */
export const LEAGUES: readonly League[] = Object.freeze([
  Object.freeze({ id: 'callejon', name: 'Callejón de Peones', minTrophies: 0, accent: 'cyan' } as const),
  Object.freeze({ id: 'patio', name: 'Patio de Caballos', minTrophies: 150, accent: 'lime' } as const),
  Object.freeze({ id: 'galeria', name: 'Galería de Alfiles', minTrophies: 350, accent: 'violet' } as const),
  Object.freeze({ id: 'muralla', name: 'Muralla de Torres', minTrophies: 600, accent: 'orange' } as const),
  Object.freeze({ id: 'corte', name: 'Corte de la Dama', minTrophies: 900, accent: 'magenta' } as const),
  Object.freeze({ id: 'trono', name: 'Trono de Neón', minTrophies: 1300, accent: 'gold' } as const),
]);

/** Posición en LEAGUES de la liga que corresponde a esos trofeos. */
export function leagueIndexFor(trophies: number): number {
  // NaN y negativos caen en la primera liga: las comparaciones con NaN son siempre falsas.
  let index = 0;
  for (let i = 1; i < LEAGUES.length; i++) {
    if (trophies >= LEAGUES[i].minTrophies) index = i;
  }
  return index;
}

/** Liga en la que se está con esos trofeos. */
export function leagueFor(trophies: number): League {
  return LEAGUES[leagueIndexFor(trophies)];
}

/** La liga siguiente, o null si ya se está en la última. */
export function nextLeague(trophies: number): League | null {
  return LEAGUES[leagueIndexFor(trophies) + 1] ?? null;
}
