/**
 * src/training/endgames — finales teóricos: catálogo validado con Stockfish, sesión contra el motor y progreso.
 *
 *   import { ENDGAME_THEMES, endgamesByTheme, EndgameSession, EndgameProgressStore } from '../training/endgames';
 *   const store = new EndgameProgressStore();
 *   const entry = endgamesByTheme('torres')[0];
 *   const s = new EndgameSession(entry, {
 *     opponent: { bestMove: (fen) => stockfish.best(fen) },        // la UI lo conecta a Stockfish a tope
 *     evaluator: { evaluate: (fen) => stockfish.score(fen) },       // opcional: { cp } o { mate } del que mueve
 *     onEnd: (o) => store.record(entry.id, o.success, cameFromReviewQueue),
 *   });
 *   const r = s.play({ from: 'f1', to: 'f4' });                     // jugada del jugador
 *   if (r.kind === 'played' && !r.outcome) await s.reply();         // respuesta del motor
 */
import { ENDGAME_CATALOG } from './catalog';
import type { EndgameEntry, EndgameThemeId } from './types';

export { ENDGAME_CATALOG };
export type { EndgameDifficulty, EndgameEntry, EndgameGoal, EndgameThemeId } from './types';
export {
  DECISIVE_CP,
  DECISIVE_MATERIAL,
  DEFAULT_HOLD_MOVES,
  DEFAULT_WIN_MOVES,
  DRAWISH_CP,
  EndgameSession,
  LOST_CP,
  isDecisiveMaterial,
  keyMoveInput,
} from './session';
export type {
  EndgameEndReason,
  EndgameEvaluator,
  EndgameOpponent,
  EndgameOutcome,
  EndgamePhase,
  EndgamePlayResult,
  EndgameSessionOptions,
  EngineScore,
} from './session';
export {
  ENDGAME_PROGRESS_VERSION,
  ENDGAME_STORAGE_KEY,
  EndgameProgressStore,
  MASTERY_STREAK,
  applyEndgameResult,
  loadEndgameProgress,
  serializeEndgameProgress,
} from './progress';
export type { EndgameItemStats, EndgameProgressState, EndgameRecordResult } from './progress';

export interface EndgameThemeInfo {
  id: EndgameThemeId;
  name: string;
  blurb: string;
}

/** Temas en el orden en que conviene estudiarlos. */
export const ENDGAME_THEMES: readonly EndgameThemeInfo[] = [
  { id: 'mates', name: 'Mates básicos', blurb: 'Dama, torre, dos alfiles y alfil y caballo: sin dudar.' },
  { id: 'peones', name: 'Rey y peón', blurb: 'Oposición, casillas clave, cuadrado y rupturas.' },
  { id: 'torres', name: 'Finales de torres', blurb: 'Lucena, Philidor, Vancura y el lado corto.' },
  { id: 'torre-peon', name: 'Torre contra peón', blurb: 'Quién llega primero: la torre o el peón.' },
  { id: 'dama-peon', name: 'Dama contra peón', blurb: 'Cuándo gana la dama y cuándo salva el ahogado.' },
  { id: 'menores', name: 'Piezas menores', blurb: 'Alfil equivocado, alfiles de distinto color, caballo.' },
  { id: 'fortalezas', name: 'Fortalezas y dama contra torre', blurb: 'Defensas que no se rompen y cómo ganar a la torre.' },
];

export const GOAL_NAMES: Readonly<Record<EndgameEntry['goal'], string>> = { gana: 'Gana', tablas: 'Haz tablas' };

/** Finales de un tema, de más fácil a más difícil (orden estable). */
export function endgamesByTheme(theme: EndgameThemeId): EndgameEntry[] {
  return ENDGAME_CATALOG.map((e, i) => ({ e, i }))
    .filter((x) => x.e.theme === theme)
    .sort((a, b) => a.e.difficulty - b.e.difficulty || a.i - b.i)
    .map((x) => x.e);
}

export function endgameById(id: string): EndgameEntry | undefined {
  return ENDGAME_CATALOG.find((e) => e.id === id);
}
