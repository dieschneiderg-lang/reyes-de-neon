// Lógica pura del perfil (sin DOM): textos de historial, tiempos relativos y camino de trofeos.
import { LEAGUES, UNLOCKS, type UnlockRule } from '../../../meta';
import type { BoardThemeId } from '../../../shared/themes';
import type { EndReason } from '../../../shared/types';

export type Outcome = 'win' | 'loss' | 'draw';

export const OUTCOME_LABELS: Record<Outcome, string> = { win: 'Victoria', loss: 'Derrota', draw: 'Tablas' };

/** Motivo del final, corto, visto desde el jugador local. */
export function shortReason(reason: EndReason, outcome: Outcome): string {
  const win = outcome === 'win';
  switch (reason) {
    case 'checkmate':
      return win ? 'Jaque mate' : 'Te dieron mate';
    case 'timeout':
      return win ? 'Rival sin tiempo' : 'Sin tiempo';
    case 'timeout-insufficient':
      return 'Tiempo y sin material';
    case 'resign':
      return win ? 'El rival se rindió' : 'Te rendiste';
    case 'abandon':
      return win ? 'El rival se fue' : 'Abandonaste';
    case 'stalemate':
      return 'Rey ahogado';
    case 'insufficient':
      return 'Sin material';
    case 'threefold':
      return 'Triple repetición';
    case 'fifty-move':
      return 'Regla de las 50';
    case 'agreement':
      return 'Pacto de tablas';
  }
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** «hace 5 min», «ayer»… `now` se inyecta para poder probarlo. */
export function timeAgo(at: number, now: number): string {
  const diff = now - at;
  if (!(diff >= MIN)) return 'ahora mismo';
  if (diff < HOUR) return `hace ${Math.floor(diff / MIN)} min`;
  if (diff < DAY) return `hace ${Math.floor(diff / HOUR)} h`;
  const days = Math.floor(diff / DAY);
  if (days === 1) return 'ayer';
  if (days < 30) return `hace ${days} días`;
  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? 'hace 1 mes' : `hace ${months} meses`;
  return 'hace más de un año';
}

/** Porcentaje de victorias redondeado, o null si aún no hay partidas. */
export function winRate(wins: number, games: number): number | null {
  return games > 0 ? Math.round((wins / games) * 100) : null;
}

/** Trofeos que exige un tema (0 si es de los iniciales). */
export function themeRequirement(id: BoardThemeId): number {
  const rule = UNLOCKS.find((r) => r.item.kind === 'theme' && r.item.id === id);
  return rule ? rule.minTrophies : 0;
}

/** Premios que caen dentro del tramo de una liga (de `LEAGUES[index].minTrophies` a la siguiente, sin incluirla). */
export function unlocksInLeague(index: number): UnlockRule[] {
  const league = LEAGUES[index];
  if (!league) return [];
  const upper = LEAGUES[index + 1]?.minTrophies ?? Infinity;
  return UNLOCKS.filter((r) => r.minTrophies >= league.minTrophies && r.minTrophies < upper);
}

/** Avance (0–1) dentro de la liga que ocupan esos trofeos; 1 si es la última. */
export function leagueProgress(trophies: number, index: number): number {
  const league = LEAGUES[index];
  const next = LEAGUES[index + 1];
  if (!league || !next) return 1;
  const span = next.minTrophies - league.minTrophies;
  return Math.max(0, Math.min(1, (trophies - league.minTrophies) / span));
}
