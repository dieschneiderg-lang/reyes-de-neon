/**
 * Gestión de tiempo del bot y «retardo humano».
 *
 * Regla de oro: el bot NUNCA pierde por tiempo por pensar. La respuesta completa (búsqueda
 * + retardo) jamás supera `clockMs / 30 + 0,6 · incMs`, y con el reloj bajo juega al toque:
 *   - menos de 1,5 s  → instantáneo (solo lo imprescindible para no regalar piezas);
 *   - menos de 5 s    → por debajo de 80 ms, sin retardo;
 *   - en adelante     → min(tope del nivel, clockMs / 70 + 0,5 · incMs), lo que en bala es
 *                       mucho menos que en blitz.
 *
 * Ritmos largos (10+0, 15+10, 30+0, 60+30): con mucho reloj, el tope de los niveles fuertes (4 y
 * Stockfish) sube poco a poco de 1,2 s hasta `LONG_THINK_CAP_MS` (6 s el motor propio, 8 s Stockfish)
 * entre 4 y 12 minutos de reloj. Los niveles 1–3 no cambian: su fuerza está calibrada (Elo) con su tope
 * de tiempo y nodos, y pensar más los haría más fuertes de lo que dice su ficha.
 */
import type { BotLevel, TimeControlPace } from '../shared/types';

/** Tope de tiempo de búsqueda de cada nivel, en ms. */
export const THINK_CAP_MS: Record<BotLevel, number> = {
  1: 120,
  2: 250,
  3: 400,
  4: 1200,
  5: 1200,
  // 6–10: Stockfish con Elo limitado (mismo reparto que el 5; su `movetime` lo recorta además
  // STOCKFISH_ELO_MAX_MOVE_MS). Si Stockfish no carga juega el motor propio con SU nivel de plan B.
  6: 1200,
  7: 1200,
  8: 1200,
  9: 1200,
  10: 1200,
};
/** Tope de búsqueda de cada nivel cuando sobra reloj (ritmos largos). */
export const LONG_THINK_CAP_MS: Record<BotLevel, number> = {
  1: 120,
  2: 250,
  3: 400,
  4: 6000,
  5: 8000,
  6: 8000,
  7: 8000,
  8: 8000,
  9: 8000,
  10: 8000,
};
/** Con este reloj (o menos) rige `THINK_CAP_MS`; relámpago queda exactamente igual que antes. */
export const LONG_CLOCK_FROM_MS = 4 * 60_000;
/** Con este reloj (o más) rige `LONG_THINK_CAP_MS`. Entre medias se interpola. */
export const LONG_CLOCK_FULL_MS = 12 * 60_000;

/** Tope de búsqueda del nivel para el reloj que le queda. */
export function thinkCapMs(level: BotLevel, clockMs: number): number {
  const base = THINK_CAP_MS[level];
  const long = LONG_THINK_CAP_MS[level];
  const t = (sanitize(clockMs) - LONG_CLOCK_FROM_MS) / (LONG_CLOCK_FULL_MS - LONG_CLOCK_FROM_MS);
  if (!(t > 0) || long <= base) return base;
  return base + Math.min(1, t) * (long - base);
}

/** Por debajo de este reloj el bot responde al instante. */
export const INSTANT_CLOCK_MS = 1500;
/** Por debajo de este reloj el bot juega con prisa (< 80 ms) y sin retardo humano. */
export const RUSH_CLOCK_MS = 5000;

const INSTANT_SEARCH_MS = 6;
const RUSH_SEARCH_MIN_MS = 20;
const RUSH_SEARCH_MAX_MS = 50;

export type TimeMode = 'instant' | 'rush' | 'normal';

export interface TimePlan {
  mode: TimeMode;
  /** La búsqueda se corta en seco al llegar aquí. */
  hardMs: number;
  /** Pasado este tiempo no se empieza otra iteración. */
  softMs: number;
  /** Tope de la respuesta completa (búsqueda + retardo humano). */
  totalMs: number;
}

function sanitize(ms: number): number {
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function planTime(level: BotLevel, clockMs: number, incMs: number): TimePlan {
  const clock = sanitize(clockMs);
  const inc = sanitize(incMs);
  if (clock < INSTANT_CLOCK_MS) {
    return { mode: 'instant', hardMs: INSTANT_SEARCH_MS, softMs: INSTANT_SEARCH_MS / 2, totalMs: INSTANT_SEARCH_MS };
  }
  if (clock < RUSH_CLOCK_MS) {
    const t = (clock - INSTANT_CLOCK_MS) / (RUSH_CLOCK_MS - INSTANT_CLOCK_MS);
    const hardMs = Math.min(thinkCapMs(level, clock), RUSH_SEARCH_MIN_MS + t * (RUSH_SEARCH_MAX_MS - RUSH_SEARCH_MIN_MS));
    return { mode: 'rush', hardMs, softMs: hardMs / 2, totalMs: hardMs };
  }
  const totalMs = clock / 30 + 0.6 * inc;
  const hardMs = Math.min(thinkCapMs(level, clock), clock / 70 + 0.5 * inc, totalMs);
  return { mode: 'normal', hardMs, softMs: hardMs * 0.5, totalMs };
}

/** Lo que la búsqueda cuenta de la posición para decidir cuánto «se lo piensa» el bot. */
export interface DelayHints {
  /** Número de jugadas legales (1 = jugada única). */
  legalCount: number;
  /** El bot recaptura en la casilla donde el rival acaba de capturar. */
  isRecapture: boolean;
  /** 0 = posición sencilla … 1 = lío táctico. */
  complexity: number;
}

const DELAY_MIN_MS = 350;
const DELAY_MAX_MS = 900;
/**
 * Ritmos largos: un rival de club no contesta en medio segundo cuando le sobran 30 minutos. Los niveles
 * flojos (que buscan muy poco) parecerían robots; con esto «se lo piensan» de 1 a 4 s según la posición.
 * No les da fuerza: la búsqueda ya terminó, solo se espera.
 */
const LONG_DELAY_MIN_MS = 1000;
const LONG_DELAY_MAX_MS = 4000;
/** Con este reloj (o más) el retardo se aplica entero; por debajo se va encogiendo hasta 0. */
const FULL_DELAY_CLOCK_MS = 30_000;
/** Reloj del rival por debajo del cual el bot aprieta el ritmo. */
const OPPONENT_TROUBLE_MS = 10_000;

/**
 * Tiempo mínimo que debe tardar la respuesta completa para parecer humana (0 = sin espera).
 * `random01` es un número en [0, 1). Nunca devuelve más que el tope de `plan.totalMs`.
 * `pace` 'long' (ritmos largos): espera más (1–4 s antes de los ajustes por posición y reloj).
 */
export function humanDelayMs(
  plan: TimePlan,
  clockMs: number,
  oppClockMs: number | undefined,
  hints: DelayHints,
  random01: number,
  pace: TimeControlPace = 'flash',
): number {
  if (plan.mode !== 'normal') return 0;
  const [min, max] = pace === 'long' ? [LONG_DELAY_MIN_MS, LONG_DELAY_MAX_MS] : [DELAY_MIN_MS, DELAY_MAX_MS];
  let delay = min + random01 * (max - min);
  if (hints.legalCount <= 1) delay *= 0.45;
  else if (hints.isRecapture) delay *= 0.6;
  else delay *= 0.85 + 0.45 * Math.min(1, Math.max(0, hints.complexity));

  const clock = sanitize(clockMs);
  const scale = Math.min(1, Math.max(0, (clock - RUSH_CLOCK_MS) / (FULL_DELAY_CLOCK_MS - RUSH_CLOCK_MS)));
  delay *= scale;
  if (oppClockMs !== undefined && oppClockMs < OPPONENT_TROUBLE_MS && clock > oppClockMs) delay *= 0.6;

  // Margen para que ni el temporizador ni el paso de mensajes nos saquen del presupuesto.
  return Math.max(0, Math.min(delay, plan.totalMs * 0.9));
}
