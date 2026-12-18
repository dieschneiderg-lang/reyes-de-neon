/**
 * Cuántos trofeos se ganan o se pierden en cada partida. Funciones puras.
 *
 * Los trofeos NO son un Elo de verdad (no hay servidor ni emparejamiento): son el medidor de
 * progreso del jugador. Por eso el sistema es inflacionario a propósito —se gana más de lo que
 * se pierde— y quien gana más o menos la mitad de sus partidas sigue subiendo.
 */
import type { BotLevel } from '../shared/types';

export type Outcome = 'win' | 'loss' | 'draw';

/** Techo de cordura para cualquier contador de trofeos (propio o del rival). */
export const MAX_TROPHIES = 99_999;

// ── Online ────────────────────────────────────────────────────────────────────

/**
 * Escala logística, como en Elo: 400 trofeos de diferencia ≈ 10 a 1 de favorito.
 * Con ligas de 150–400 trofeos de ancho, jugar contra alguien una liga por encima ya se nota
 * (+36 por ganar en vez de +30) sin que el premio se dispare.
 */
export const ELO_SCALE = 400;

/** La diferencia de trofeos se acota a ±1000: más allá el resultado ya está saturado. */
export const MAX_TROPHY_GAP = 1000;

/**
 * Victoria: +30 contra un igual; hasta +45 contra un rival muy superior y +12 contra uno muy inferior.
 * Derrota:  −20 contra un igual; solo −8 si el rival era muy superior y hasta −32 si era muy inferior.
 * Tablas:   0 contra un igual; hasta ±6 según quién fuera el favorito (suma cero entre los dos).
 *
 * Con +30/−20 a igualdad, quien gana el 55 % sube unas 7,5 por partida (≈ 175 partidas hasta la
 * última liga) y el punto de equilibrio está en el 40 % de victorias: perder mucho sí estanca.
 * El ganador siempre recibe más de lo que pierde el perdedor (entre 4 y 13 de diferencia), y las
 * tablas no crean trofeos: pactarlas una y otra vez no sirve para subir.
 */
const WIN_TYPICAL = 30;
const WIN_UPSET_BONUS = 15; // 30 + 15 = 45 de máximo
const WIN_FAVORITE_CUT = 18; // 30 − 18 = 12 de mínimo
const LOSS_TYPICAL = 20;
const LOSS_SWING = 12; // 20 ± 12 → entre 8 y 32
const DRAW_SWING = 6;

/**
 * Ventaja del rival en [−1, 1]: 0 = igualados, hacia 1 = rival muy superior, hacia −1 = muy inferior.
 * Es 1 − 2·E, con E la puntuación esperada de Elo. Se calcula sobre |diferencia| y se aplica el
 * signo después para que sea exactamente antisimétrica (lo que uno ve como +x el otro lo ve como −x).
 */
function opponentEdge(myTrophies: number, opponentTrophies: number): number {
  const gap = Math.max(-MAX_TROPHY_GAP, Math.min(MAX_TROPHY_GAP, opponentTrophies - myTrophies));
  if (!(gap !== 0)) return 0; // 0 o NaN: sin ventaja para nadie
  const magnitude = 1 - 2 / (1 + 10 ** (Math.abs(gap) / ELO_SCALE));
  return gap > 0 ? magnitude : -magnitude;
}

/**
 * Variación NOMINAL de trofeos en una partida online (sin aplicar aún el suelo de 0).
 * Victoria: +12…+45 · derrota: −32…−8 · tablas: −6…+6.
 */
export function onlineDelta(myTrophies: number, opponentTrophies: number, outcome: Outcome): number {
  const edge = opponentEdge(myTrophies, opponentTrophies);
  if (outcome === 'win') {
    return Math.round(WIN_TYPICAL + edge * (edge >= 0 ? WIN_UPSET_BONUS : WIN_FAVORITE_CUT));
  }
  if (outcome === 'loss') {
    return -Math.round(LOSS_TYPICAL - edge * LOSS_SWING);
  }
  // Redondeo simétrico (Math.round no lo es con negativos) para que las tablas sumen cero exacto.
  const swing = Math.round(Math.abs(edge) * DRAW_SWING);
  if (swing === 0) return 0; // evita el −0
  return edge > 0 ? swing : -swing;
}

// ── Contra el bot ─────────────────────────────────────────────────────────────

/** Premio por ganar a cada nivel: crece más que linealmente porque cada nivel cuesta bastante más. */
/*
 * Los niveles 6–10 (Stockfish de 1400 a 2200) caen entre el Caballo (1500) y la Torre (2650): sus premios,
 * castigos y topes salen de interpolar entre los niveles 2 y 3 según su Elo (el 6, algo por debajo del 2).
 */
export const BOT_WIN: Readonly<Record<BotLevel, number>> = Object.freeze({ 1: 6, 2: 10, 3: 16, 4: 24, 5: 40, 6: 9, 7: 11, 8: 12, 9: 13, 10: 14 });
/** Castigo por perder: siempre menos de la mitad del premio, para que practicar contra el bot no asuste. */
export const BOT_LOSS: Readonly<Record<BotLevel, number>> = Object.freeze({ 1: 3, 2: 5, 3: 8, 4: 10, 5: 12, 6: 5, 7: 5, 8: 6, 9: 6, 10: 7 });
/** Tablas: nada contra el nivel 1 (hacerle tablas no tiene mérito) y un premio pequeño contra los demás. */
export const BOT_DRAW: Readonly<Record<BotLevel, number>> = Object.freeze({ 1: 0, 2: 1, 3: 2, 4: 4, 5: 12, 6: 1, 7: 1, 8: 1, 9: 1, 10: 2 });

/**
 * Antiabuso: cada nivel deja de dar trofeos al llegar a un tope, para que no se pueda subir
 * machacando al bot fácil. El nivel 1 te saca de la primera liga (150), el 2 de la segunda (350),
 * el 3 te mete en «Muralla de Torres» con algo de colchón (650) y el 4 no tiene tope: es el camino
 * hasta arriba para quien juega sin conexión. El 5 (Stockfish) tampoco: arrancarle unas tablas ya es
 * una hazaña y se premia como tal.
 * Por encima del tope ganar o hacer tablas da 0; perder sigue restando.
 */
export const BOT_TROPHY_CAPS: Readonly<Record<BotLevel, number>> = Object.freeze({
  1: 150,
  2: 350,
  3: 650,
  4: Number.POSITIVE_INFINITY,
  5: Number.POSITIVE_INFINITY,
  6: 325,
  7: 375,
  8: 425,
  9: 475,
  10: 525,
});

/**
 * Variación de trofeos en una partida contra el bot, con el tope antiabuso ya aplicado
 * (la ganancia nunca te lleva más allá del tope del nivel). Falta solo el suelo de 0.
 */
export function botDelta(trophies: number, level: BotLevel, outcome: Outcome): number {
  if (outcome === 'loss') return -BOT_LOSS[level];
  const base = outcome === 'win' ? BOT_WIN[level] : BOT_DRAW[level];
  const room = BOT_TROPHY_CAPS[level] - trophies;
  return Math.max(0, Math.min(base, room));
}

// ── Común ─────────────────────────────────────────────────────────────────────

/** Trofeos válidos: entero entre 0 y MAX_TROPHIES. Lo que no sea un número finito → `fallback`. */
export function sanitizeTrophies(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(MAX_TROPHIES, Math.round(value)));
}

export interface TrophyContext {
  mode: 'online' | 'bot';
  /** Solo cuenta en modo 'bot'. */
  botLevel: BotLevel;
  /** Solo cuenta en modo 'online'. Debe venir ya saneado. */
  opponentTrophies: number;
}

/**
 * Variación REAL de trofeos: la nominal recortada para no bajar de 0 ni pasar de MAX_TROPHIES.
 * Es exactamente lo que se suma al perfil (y lo que enseña la vista previa).
 */
export function trophyDelta(trophies: number, ctx: TrophyContext, outcome: Outcome): number {
  const nominal =
    ctx.mode === 'online' ? onlineDelta(trophies, ctx.opponentTrophies, outcome) : botDelta(trophies, ctx.botLevel, outcome);
  const after = Math.max(0, Math.min(MAX_TROPHIES, trophies + nominal));
  const delta = after - trophies;
  return delta === 0 ? 0 : delta; // nunca −0
}
