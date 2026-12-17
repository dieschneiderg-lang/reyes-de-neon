/**
 * Rating de práctica: Elo con K variable (alta al principio, para encontrar tu nivel rápido, como el
 * periodo provisional de Glicko en Lichess; luego se asienta). Solo puntúa el primer intento de cada
 * ejercicio: quien llama decide cuándo (ver PracticeStore.record).
 */

export const START_RATING = 1000;
export const MIN_RATING = 400;
export const MAX_RATING = 3200;

/** Probabilidad esperada de resolver un ejercicio de rating `puzzle` con rating `player`. */
export function expectedScore(player: number, puzzle: number): number {
  return 1 / (1 + 10 ** ((puzzle - player) / 400));
}

/** K según cuántos ejercicios puntuados llevas: 48 al empezar, ~16 a partir de unos cien. */
export function kFactor(games: number): number {
  const g = Math.max(0, games);
  return 16 + 32 * Math.exp(-g / 25);
}

export interface RatingUpdate {
  rating: number;
  delta: number;
}

/** Nuevo rating tras un ejercicio. Ganar siempre suma al menos 1; fallar resta al menos 1. */
export function updateRating(player: number, games: number, puzzle: number, win: boolean): RatingUpdate {
  const raw = kFactor(games) * ((win ? 1 : 0) - expectedScore(player, puzzle));
  let delta = Math.round(raw);
  if (win && delta < 1) delta = 1;
  if (!win && delta > -1) delta = -1;
  const rating = Math.min(MAX_RATING, Math.max(MIN_RATING, Math.round(player) + delta));
  return { rating, delta: rating - Math.round(player) };
}

export type Difficulty = 'easier' | 'normal' | 'harder';

export const DIFFICULTY_OFFSET: Readonly<Record<Difficulty, number>> = { easier: -250, normal: 0, harder: 250 };

export const DIFFICULTY_NAMES: Readonly<Record<Difficulty, string>> = { easier: 'Más fácil', normal: 'Normal', harder: 'Más difícil' };

export function isDifficulty(x: unknown): x is Difficulty {
  return x === 'easier' || x === 'normal' || x === 'harder';
}

/** Rating objetivo de los ejercicios que se ofrecen. */
export function targetRating(player: number, difficulty: Difficulty): number {
  return Math.round(player + DIFFICULTY_OFFSET[difficulty]);
}
