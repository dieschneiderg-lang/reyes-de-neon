/**
 * El Elo de partidas del jugador: Glicko-2 al estilo Lichess, guardado solo en este teléfono.
 *
 * Convive con los trofeos (que son el medidor de progreso, inflacionario a propósito): el Elo
 * intenta medir el NIVEL, sube y baja de verdad y no tiene topes por bot. No es comparable con el
 * de Lichess, Chess.com o la FIDE: solo se mide contra tus amigos y contra los bots de este juego.
 *
 * Independiente del «Rating de práctica» de los ejercicios (src/practice): no se mezclan.
 */
import type { BotLevel } from '../shared/types';
import {
  GLICKO_DEFAULT,
  GLICKO_MAX_RATING,
  GLICKO_MAX_RD,
  GLICKO_MIN_RATING,
  GLICKO_MIN_RD,
  inflateRd,
  rateGame,
  sanitizeGlicko,
} from './glicko';
import type { Outcome } from './trophies';

export interface EloState {
  /** Rating sin redondear (se enseña redondeado). */
  rating: number;
  rd: number;
  vol: number;
  /** Partidas que han contado para el Elo. */
  games: number;
  /** Máximo alcanzado (redondeado) con el rating ya asentado; 0 = todavía no hay. */
  peak: number;
  /** Momento de la última partida con rating (ms); 0 = nunca. Sirve para el crecimiento del RD. */
  lastAt: number;
}

/** Con el RD por encima de esto el rating es provisional y se enseña con «?» (como Lichess). */
export const PROVISIONAL_RD = 110;
/** Con menos medias jugadas que estas la partida no cuenta para el Elo (Lichess la anularía). */
export const MIN_RATED_PLIES = 2;

/** Lo que se le supone a un rival que no manda su Elo (versión antigua del juego). */
export const UNKNOWN_OPPONENT: Readonly<{ rating: number; rd: number }> = Object.freeze({ rating: 1500, rd: 350 });
/** Límites de lo que se acepta de un rival por la red. */
export const NET_MIN_RD = 30;

/**
 * Elo nominal de cada bot. El bot no cambia: juega siempre con un RD pequeño y fijo.
 *
 * Calibración (scripts/calibrate-bots.mjs, diciembre de 2026, 4 procesos en un PC de escritorio):
 * cada nivel 1–4 contra Stockfish 19 lite con UCI_LimitStrength y UCI_Elo en escalera, 200 ms por
 * jugada para Stockfish y el reloj real del bot (Turbo 2+1), 12 aperturas con los dos colores.
 * Estimación por máxima verosimilitud (logística de Elo, con media tabla virtual de regularización).
 *
 *   Nivel 1  0/16 vs SF 1320 y 0/32 vs nivel 2         → ≈ 750  (muy poco fiable: perdió TODO; solo
 *                                                         sabemos que está unos 600+ por debajo del 2)
 *   Nivel 2  13/16 vs 1320 · 11,5/16 vs 1450 · 3,5/16 vs 1550 (48 partidas) → 1499 ± 52  → 1500
 *   Nivel 3  16/16 vs 1700 · 16/16 vs 2300 · 4/16 vs 2900  (48)            → 2746 ± 83
 *   Nivel 4  14/16 vs 2100 · 12,5/16 vs 2400 · 15/16 vs 2550 (48)          → 2721 ± 74
 *   Duelo directo nivel 3 vs nivel 4: 4,5/24 → el 4 es 241 ± 87 más fuerte. Combinando las tres
 *   medidas por mínimos cuadrados: nivel 3 ≈ 2654 ± 67 → 2650; nivel 4 ≈ 2794 ± 63 → 2800.
 *   Nivel 5 (Stockfish a tope): 3000 fijo por convenio (en realidad es bastante más fuerte).
 *
 * Cuánto fiarse: el 2 es la cifra más sólida (±50). El 3 y el 4 son ±65 y están en la escala de
 * Stockfish (CCRL, motores), que no es la de personas; además el nivel 4 solo tiene tope de tiempo y
 * en un móvil lento será algo más flojo que aquí. El 1 es una estimación gruesa. Da igual para que
 * el sistema funcione: lo importante es que el orden y las distancias sean razonables.
 */
export const BOT_RD = 50;

/**
 * Niveles 6–10 (Stockfish con `UCI_Elo`): su Elo nominal es el que se le pide a Stockfish. Esa escala
 * está anclada a partidas de motores (CCRL 40/4), no a personas; para un jugador de club se parece más
 * a la FIDE que a la de Lichess, pero es orientativa. Mismo RD fijo que el resto.
 */
export const BOT_ELO: Readonly<Record<BotLevel, number>> = Object.freeze({
  1: 750,
  2: 1500,
  3: 2650,
  4: 2800,
  5: 3000,
  6: 1400,
  7: 1600,
  8: 1800,
  9: 2000,
  10: 2200,
});

const MAX_COUNT = 1_000_000;
const MAX_TIMESTAMP = 8_640_000_000_000_000;

export function createElo(): EloState {
  return { rating: GLICKO_DEFAULT.rating, rd: GLICKO_DEFAULT.rd, vol: GLICKO_DEFAULT.vol, games: 0, peak: 0, lastAt: 0 };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/** Reconstruye el Elo guardado; lo que falte o no valga, a los valores iniciales. */
export function normalizeElo(value: unknown): EloState {
  if (!isRecord(value)) return createElo();
  const g = sanitizeGlicko({
    rating: value.rating as number,
    rd: value.rd as number,
    vol: value.vol as number,
  });
  return {
    rating: g.rating,
    rd: g.rd,
    vol: g.vol,
    games: intIn(value.games, 0, MAX_COUNT, 0),
    peak: intIn(value.peak, 0, GLICKO_MAX_RATING, 0),
    lastAt: intIn(value.lastAt, 0, MAX_TIMESTAMP, 0),
  };
}

/** RD a día de hoy (crece con la inactividad). */
export function currentRd(state: EloState, now: number): number {
  return state.lastAt > 0 ? Math.max(GLICKO_MIN_RD, inflateRd(state.rd, state.vol, now - state.lastAt)) : state.rd;
}

export interface EloView {
  /** Redondeado, para enseñar. */
  rating: number;
  /** RD a día de hoy, redondeado. */
  rd: number;
  provisional: boolean;
  games: number;
  peak: number;
}

export function eloView(state: EloState, now: number): EloView {
  const rd = currentRd(state, now);
  return { rating: Math.round(state.rating), rd: Math.round(rd), provisional: rd > PROVISIONAL_RD, games: state.games, peak: state.peak };
}

/** «1500?» si es provisional, «1500» si no. */
export function formatElo(rating: number, provisional: boolean): string {
  return `${Math.round(rating)}${provisional ? '?' : ''}`;
}

/** Elo de un rival que llega por la red: número finito y acotado; si no viene, el de un desconocido. */
export function sanitizeOpponentElo(rating: unknown, rd: unknown): { rating: number; rd: number } {
  const okRating = typeof rating === 'number' && Number.isFinite(rating);
  if (!okRating) return { ...UNKNOWN_OPPONENT };
  const okRd = typeof rd === 'number' && Number.isFinite(rd);
  return {
    rating: Math.max(GLICKO_MIN_RATING, Math.min(GLICKO_MAX_RATING, rating)),
    rd: okRd ? Math.max(NET_MIN_RD, Math.min(GLICKO_MAX_RD, rd)) : GLICKO_MAX_RD,
  };
}

export function botElo(level: BotLevel): { rating: number; rd: number } {
  return { rating: BOT_ELO[level], rd: BOT_RD };
}

export interface EloChange {
  /** Redondeados, como se enseñan. */
  before: number;
  after: number;
  /** after − before (de los redondeados: lo que se ve cuadra). */
  delta: number;
  provisional: boolean;
}

/**
 * Aplica una partida con rating al Elo (quien llama decide si cuenta: ver MIN_RATED_PLIES).
 * Antes de calcular, el RD crece por el tiempo que llevas sin jugar.
 */
export function applyEloGame(
  state: EloState,
  opponent: { rating: number; rd: number },
  outcome: Outcome,
  at: number,
): { state: EloState; change: EloChange } {
  const rd = currentRd(state, at);
  const score = outcome === 'win' ? 1 : outcome === 'loss' ? 0 : 0.5;
  const next = rateGame({ rating: state.rating, rd, vol: state.vol }, opponent, score);
  const before = Math.round(state.rating);
  const after = Math.round(next.rating);
  const provisional = next.rd > PROVISIONAL_RD;
  return {
    state: {
      rating: next.rating,
      rd: next.rd,
      vol: next.vol,
      games: Math.min(MAX_COUNT, state.games + 1),
      peak: provisional ? state.peak : Math.max(state.peak, after),
      lastAt: at > 0 ? at : state.lastAt,
    },
    change: { before, after, delta: after - before, provisional },
  };
}
