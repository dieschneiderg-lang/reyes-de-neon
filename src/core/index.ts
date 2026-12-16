/**
 * API pública de `core`: reglas, reloj y máquina de estados de la partida.
 * Lógica pura (sin DOM), usable en Node. Es el único módulo que usa chess.js para las reglas.
 */
export { Rules } from './rules';
export { Clock } from './clock';
export { Match } from './match';
export type { MatchEvents, MatchOptions, MatchPhase, MatchSnapshot } from './match';
