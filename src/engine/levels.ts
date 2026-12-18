/**
 * Los niveles del bot que juega el motor propio (del 1 al 4; el 5 es Stockfish y aquí solo
 * figura como plan B, con la misma configuración que el 4).
 *
 * Niveles 3 («Torre») y 4 («Rey»): el motor de verdad, con más o menos presupuesto.
 *
 * Niveles 1 («Peón») y 2 («Caballo»): un jugador «humano» simulado. No juega al azar: mira
 * pocas jugadas y, sobre todo, NO LO VE TODO. Cada pieza rival tiene cierta probabilidad
 * de pasarle desapercibida en esta jugada (más si es un caballo o una pieza lejana; menos
 * si amenaza justo la casilla a la que mueve o si lo que cuelga es la dama). De ahí salen
 * errores creíbles: dejar una pieza en prise, comerse un peón defendido, no ver una
 * amenaza… en vez de suicidios aleatorios. Encima se añade ruido a la valoración.
 */
import type { BotLevel } from '../shared/types';
import * as BD from './board';
import * as EV from './eval';
import { hash01, type Rng } from './rng';
import { INF, MATE, MATE_BOUND, type Searcher } from './search';

type Board = BD.Board;

export interface HumanParams {
  /** Jugadas que mira: 2 = la suya y la respuesta; 3 = además su siguiente jugada. */
  depth: 2 | 3;
  /** Probabilidad base de no fijarse en una pieza rival. */
  blind: number;
  /** Desviación típica (centipeones) del ruido en la valoración de cada jugada. */
  noiseCp: number;
  /** Probabilidad de ni siquiera considerar una jugada propia. */
  skipOwn: number;
  /** Probabilidad de darse cuenta de que una jugada suya es mate. */
  mateSeen: number;
  /** Probabilidad de darse cuenta de que una jugada suya ahoga al rival. */
  stalemateSeen: number;
}

export interface LevelConfig {
  /** Parámetros del jugador simulado; null = motor completo. */
  human: HumanParams | null;
  /** Tope de nodos por jugada: mantiene la fuerza parecida en móviles lentos y rápidos. */
  maxNodes: number;
  /** Amplitud (cp) del sesgo aleatorio entre jugadas casi iguales, en la apertura… */
  openingBiasCp: number;
  /** …y durante el resto de la partida. */
  baseBiasCp: number;
  /** Hasta qué medio-movimiento puede tirar del libro de aperturas (0 = nunca). */
  bookPlies: number;
  /** Probabilidad de seguir el libro cuando hay jugada. */
  bookChance: number;
}

/** Número de jugadas completas durante las que se aplica el sesgo de apertura. */
export const OPENING_MOVES = 8;

export const LEVELS: Record<BotLevel, LevelConfig> = {
  1: {
    human: { depth: 2, blind: 0.3, noiseCp: 80, skipOwn: 0.12, mateSeen: 0.9, stalemateSeen: 0.5 },
    maxNodes: 20_000,
    openingBiasCp: 0,
    baseBiasCp: 0,
    bookPlies: 2,
    bookChance: 0.7,
  },
  2: {
    human: { depth: 3, blind: 0.07, noiseCp: 28, skipOwn: 0.03, mateSeen: 1, stalemateSeen: 0.9 },
    maxNodes: 60_000,
    openingBiasCp: 0,
    baseBiasCp: 0,
    bookPlies: 6,
    bookChance: 0.85,
  },
  3: { human: null, maxNodes: 250_000, openingBiasCp: 22, baseBiasCp: 6, bookPlies: 8, bookChance: 1 },
  4: { human: null, maxNodes: Infinity, openingBiasCp: 14, baseBiasCp: 0, bookPlies: 10, bookChance: 1 },
  // El nivel 5 lo juega Stockfish (ver stockfish.ts). Si no carga, el motor propio lo sustituye
  // con la configuración del Rey: esta entrada solo existe como plan B.
  5: { human: null, maxNodes: Infinity, openingBiasCp: 14, baseBiasCp: 0, bookPlies: 10, bookChance: 1 },
  // 6–10: Stockfish con Elo limitado. Su plan B no usa estas entradas (juega el nivel 2 o 3 según el
  // Elo, ver `fallbackLevelForElo`); existen solo para que cualquier petición tenga configuración.
  6: { human: null, maxNodes: Infinity, openingBiasCp: 14, baseBiasCp: 0, bookPlies: 10, bookChance: 1 },
  7: { human: null, maxNodes: Infinity, openingBiasCp: 14, baseBiasCp: 0, bookPlies: 10, bookChance: 1 },
  8: { human: null, maxNodes: Infinity, openingBiasCp: 14, baseBiasCp: 0, bookPlies: 10, bookChance: 1 },
  9: { human: null, maxNodes: Infinity, openingBiasCp: 14, baseBiasCp: 0, bookPlies: 10, bookChance: 1 },
  10: { human: null, maxNodes: Infinity, openingBiasCp: 14, baseBiasCp: 0, bookPlies: 10, bookChance: 1 },
};

/** Amplitud del sesgo de variedad para un nivel en la jugada `fullmove` de la partida. */
export function rootBiasAmplitude(config: LevelConfig, fullmove: number): number {
  if (fullmove > OPENING_MOVES) return config.baseBiasCp;
  const t = (fullmove - 1) / OPENING_MOVES;
  return config.baseBiasCp + (config.openingBiasCp - config.baseBiasCp) * (1 - t);
}

export interface HumanLimits {
  hardMs: number;
  softMs: number;
  maxNodes: number;
  /** Tope a `HumanParams.depth` (p. ej. cuando casi no queda reloj). */
  maxDepth: number;
  now?: () => number;
}

export interface HumanPick {
  move: number;
  /** Valoración que el bot «cree» que tiene la jugada (sin el ruido), en centipeones. */
  score: number;
  depth: number;
}

const TERMINAL_NONE = 0;
const TERMINAL_MATE = 1;
const TERMINAL_STALEMATE = 2;

/** Sal para que cada uso del hash sea independiente de los demás. */
const SALT_OWN = 0x51a7;
const SALT_MATE = 0x77e1;
const SALT_STALEMATE = 0x5a1e;
const SALT_PIECE = 0xb11d;

/** Probabilidad de no ver la respuesta `reply` del rival tras mover a `botTo`. */
function blindChance(b: Board, base: number, reply: number, botTo: number): number {
  const from = BD.moveFrom(reply);
  const to = BD.moveTo(reply);
  const type = b.sq[from] & 7;
  const captured = BD.moveCaptured(reply);
  let p = base;
  if (captured) {
    if (to === botTo) p *= 0.55; // captura la pieza que acabo de mover: ahí sí estaba mirando
    if (captured === BD.QUEEN) p *= 0.5; // con la dama se tiene más cuidado
    else if (captured === BD.PAWN) p *= 1.25;
  }
  if (type === BD.PAWN || type === BD.KING) {
    p *= 0.6; // lo que está cerca y es simple se ve mejor
  } else if (type === BD.KNIGHT) {
    p *= 1.3; // los saltos de caballo se escapan
  } else {
    const distance = Math.max(Math.abs((to & 7) - (from & 7)), Math.abs((to >> 4) - (from >> 4)));
    if (distance >= 3) p *= 1.35; // piezas de largo alcance que vienen de lejos
  }
  return Math.min(p, 0.9);
}

/** Capturas primero (la pieza más valiosa antes): así el peor caso aparece pronto y se poda. */
function orderReplies(replies: number[]): number[] {
  return replies
    .map((m, i) => ({ m, i, key: BD.moveCaptured(m) * 8 + (BD.movePromotion(m) ? 4 : 0) }))
    .sort((a, c) => c.key - a.key || a.i - c.i)
    .map((x) => x.m);
}

/**
 * Elige jugada como lo haría una persona del nivel dado. Devuelve siempre una jugada legal
 * (lanza un Error si no hay ninguna).
 */
export function pickHumanMove(
  searcher: Searcher,
  b: Board,
  params: HumanParams,
  seed: number,
  rng: Rng,
  limits: HumanLimits,
): HumanPick {
  searcher.prepare(b, { hardMs: limits.hardMs, maxNodes: limits.maxNodes, now: limits.now });
  const legal = b.legalMoves();
  if (legal.length === 0) throw new Error('No hay jugadas legales en esta posición.');

  // Jugadas que «se le ocurren». Si se le escapan todas, las mira todas.
  let candidates = legal.filter((m) => hash01(seed, SALT_OWN, m) >= params.skipOwn);
  if (candidates.length === 0) candidates = legal;
  const n = candidates.length;

  // ── Fase 1: su jugada + capturas (no abortable: siempre hay resultado) ──
  let scores: number[] = new Array<number>(n).fill(0);
  const terminal: number[] = new Array<number>(n).fill(TERMINAL_NONE);
  for (let i = 0; i < n; i++) {
    const m = candidates[i];
    b.make(m);
    const quiet = -EV.evaluate(b);
    let score = -searcher.probe(0, -INF, INF, 1);
    if (b.legalMoves().length === 0) {
      if (b.inCheck()) {
        terminal[i] = TERMINAL_MATE;
        score = hash01(seed, SALT_MATE, m) < params.mateSeen ? MATE - 1 : quiet;
      } else {
        terminal[i] = TERMINAL_STALEMATE;
        score = hash01(seed, SALT_STALEMATE, m) < params.stalemateSeen ? 0 : quiet;
      }
    }
    b.unmake();
    scores[i] = score;
  }
  let depthDone = 1;

  // ── Fases 2 y 3: la respuesta del rival (la que ve) y, en el nivel 2, su propia réplica ──
  const maxDepth = Math.min(params.depth, limits.maxDepth);
  const margin = 4 * params.noiseCp + 60;
  searcher.allowStop();
  for (let depth = 2; depth <= maxDepth && n > 1; depth++) {
    if (searcher.elapsed() >= limits.softMs) break;
    const next = scores.slice();
    const order = scores.map((_, i) => i).sort((a, c) => scores[c] - scores[a] || a - c);
    let bestSoFar = -INF;
    let aborted = false;

    for (const i of order) {
      if (terminal[i] !== TERMINAL_NONE) {
        if (next[i] > bestSoFar) bestSoFar = next[i];
        continue;
      }
      const m = candidates[i];
      const botTo = BD.moveTo(m);
      // Por debajo de este valor la jugada ya está descartada: no hace falta afinar más.
      const cutoff = bestSoFar - margin;
      b.make(m);
      const replies = orderReplies(b.legalMoves());
      let worst = INF;
      let sawAny = false;
      for (const reply of replies) {
        const chance = blindChance(b, params.blind, reply, botTo);
        if (hash01(seed, SALT_PIECE, BD.moveFrom(reply)) < chance) continue;
        sawAny = true;
        b.make(reply);
        const value = searcher.probe(depth - 2, cutoff > -INF ? cutoff - 1 : -INF, worst, 2);
        b.unmake();
        if (searcher.stopped) break;
        if (value < worst) worst = value;
        if (worst <= cutoff) break;
      }
      b.unmake();
      if (searcher.stopped) {
        aborted = true;
        break;
      }
      if (sawAny) next[i] = worst;
      if (next[i] > bestSoFar) bestSoFar = next[i];
    }

    if (aborted) break; // se queda con la fase anterior, que sí está completa
    scores = next;
    depthDone = depth;
  }

  // ── Elección: la que mejor le parece, con su dosis de ruido ──
  let bestIndex = 0;
  let bestNoisy = -Infinity;
  for (let i = 0; i < n; i++) {
    const s = scores[i];
    const noisy = s > -MATE_BOUND && s < MATE_BOUND ? s + rng.gauss() * params.noiseCp : s;
    if (noisy > bestNoisy) {
      bestNoisy = noisy;
      bestIndex = i;
    }
  }
  return { move: candidates[bestIndex], score: scores[bestIndex], depth: depthDone };
}
