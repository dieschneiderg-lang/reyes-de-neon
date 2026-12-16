/**
 * Utilidades SOLO para tests: construyen MoveRecord y contextos a partir de FEN y jugadas
 * usando chess.js como árbitro. El detector en sí no depende de este archivo.
 */
import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import type { TacticEvent, TacticId } from '../shared/tactics';
import type { Color, GameResult, MoveRecord, PromotionPiece, Square } from '../shared/types';
import { START_FEN } from '../shared/types';
import { genLegal, parseFen, seeOfMove, SQUARE_NAMES, PAWN } from './board';
import type { Mv } from './board';
import { detectTactics } from './index';
import type { TacticContext } from './index';

/** Convierte la jugada de chess.js (ya hecha sobre `chess`) en el MoveRecord del proyecto. */
export function toRecord(chess: Chess, mv: Move, ply: number): MoveRecord {
  const record: MoveRecord = {
    from: mv.from as Square,
    to: mv.to as Square,
    color: mv.color as Color,
    piece: mv.piece,
    san: mv.san,
    uci: mv.from + mv.to + (mv.promotion ?? ''),
    isEnPassant: mv.isEnPassant(),
    castle: mv.isKingsideCastle() ? 'k' : mv.isQueensideCastle() ? 'q' : null,
    isCheck: chess.isCheck(),
    isCheckmate: chess.isCheckmate(),
    fenAfter: mv.after,
    ply,
  };
  if (mv.promotion) record.promotion = mv.promotion as PromotionPiece;
  if (mv.captured) {
    record.captured = mv.captured;
    record.capturedSquare = (mv.isEnPassant() ? mv.to[0] + mv.from[1] : mv.to) as Square;
  }
  if (record.castle) {
    const rank = mv.color === 'w' ? '1' : '8';
    record.rookMove =
      record.castle === 'k'
        ? { from: `h${rank}` as Square, to: `f${rank}` as Square }
        : { from: `a${rank}` as Square, to: `d${rank}` as Square };
  }
  return record;
}

/** Resultado de la partida tras la última jugada hecha en `chess` (null si sigue). */
export function resultOf(chess: Chess): GameResult | null {
  if (chess.isCheckmate()) return { winner: chess.turn() === 'w' ? 'b' : 'w', reason: 'checkmate' };
  if (chess.isStalemate()) return { winner: null, reason: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { winner: null, reason: 'insufficient' };
  if (chess.isThreefoldRepetition()) return { winner: null, reason: 'threefold' };
  if (chess.isDrawByFiftyMoves()) return { winner: null, reason: 'fifty-move' };
  return null;
}

export interface Step {
  ctx: TacticContext;
  move: MoveRecord;
  events: TacticEvent[];
  ids: TacticId[];
  /** Milisegundos que tardó detectTactics en esta jugada. */
  ms: number;
}

function plyOfFen(fen: string): number {
  const parts = fen.split(/\s+/);
  const full = Number.parseInt(parts[5] ?? '1', 10) || 1;
  return (full - 1) * 2 + (parts[1] === 'b' ? 1 : 0);
}

/**
 * Juega una secuencia (SAN o UCI) desde `fen` y devuelve, por cada jugada, su contexto
 * y lo que detecta el módulo. El historial se va acumulando como en una partida real.
 */
export function play(fen: string, moves: readonly string[]): Step[] {
  const chess = new Chess(fen);
  const history: MoveRecord[] = [];
  const steps: Step[] = [];
  let ply = plyOfFen(fen);
  for (const text of moves) {
    const fenBefore = chess.fen();
    let mv: Move;
    try {
      mv = chess.move(text);
    } catch {
      const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(text);
      if (!m) throw new Error(`Jugada ilegal «${text}» en ${fenBefore}`);
      mv = chess.move({ from: m[1], to: m[2], promotion: m[3] });
    }
    ply++;
    const move = toRecord(chess, mv, ply);
    const ctx: TacticContext = { fenBefore, move, history: history.slice(), result: resultOf(chess) };
    const t0 = performance.now();
    const events = detectTactics(ctx);
    const ms = performance.now() - t0;
    steps.push({ ctx, move, events, ids: events.map((e) => e.id), ms });
    history.push(move);
  }
  return steps;
}

/** Juega la secuencia y devuelve solo lo detectado en la última jugada. */
export function last(fen: string, ...moves: string[]): Step {
  const steps = play(fen, moves);
  return steps[steps.length - 1];
}

/** Separa un texto de partida («1.e4 e5 2.Nf3…») en jugadas SAN. */
export function seq(text: string): string[] {
  return text
    .replace(/\{[^}]*\}/g, ' ')
    .split(/\s+/)
    .map((tok) => tok.replace(/^\d+\.(\.\.)?/, ''))
    .filter((tok) => tok.length > 0 && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok));
}

/** Juega una partida desde la posición inicial; acepta texto con números de jugada. */
export function playGame(text: string): Step[] {
  return play(START_FEN, seq(text));
}

/** Partidas famosas usadas como regresión. */
export const GAMES = {
  /** Morphy – duque de Brunswick e Isouard, París 1858. */
  opera:
    '1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8#',
  /** El mate de Legal (trampa clásica, siglo XVIII). */
  legal: '1.e4 e5 2.Nf3 d6 3.Bc4 Bg4 4.Nc3 g6 5.Nxe5 Bxd1 6.Bxf7+ Ke7 7.Nd5#',
  pastor: '1.e4 e5 2.Bc4 Nc6 3.Qh5 Nf6 4.Qxf7#',
  loco: '1.f3 e5 2.g4 Qh4#',
  /** Torre – Lasker, Moscú 1925: el molino. */
  torreLasker:
    '1.d4 Nf6 2.Nf3 e6 3.Bg5 c5 4.e3 cxd4 5.exd4 Be7 6.Nbd2 d6 7.c3 Nbd7 8.Bd3 b6 9.Nc4 Bb7 10.Qe2 Qc7 11.O-O O-O 12.Rfe1 Rfe8 13.Rad1 Nf8 14.Bc1 Nd5 15.Ng5 b5 16.Na3 b4 17.cxb4 Nxb4 18.Qh5 Bxg5 19.Bxg5 Nxd3 20.Rxd3 Qa5 21.b4 Qf5 22.Rg3 h6 23.Nc4 Qd5 24.Ne3 Qb5 25.Bf6 Qxh5 26.Rxg7+ Kh8 27.Rxf7+ Kg8 28.Rg7+ Kh8 29.Rxb7+ Kg8 30.Rg7+ Kh8 31.Rg5+ Kh7 32.Rxh5 Kg6 33.Rh3 Kxf6 34.Rxh6+ Kg5 35.Rh3 Reb8 36.Rg3+ Kf6 37.Rf3+ Kg6 38.a3 a5 39.bxa5 Rxa5 40.Nc4 Rd5 41.Rf4 Nd7 42.Rxe6+ Kg5 43.g3 1-0',
  /** Miniatura con al paso, subpromoción y enroque largo. */
  especiales: '1.e4 d5 2.e5 f5 3.exf6 Nc6 4.fxg7 Bd7 5.gxh8=N e6 6.d4 Qe7 7.Nf3 O-O-O',
} as const;

/** Paso de una partida por número de jugada y bando: at(steps, 16, 'w'). */
export function at(steps: readonly Step[], moveNumber: number, color: Color): Step {
  const index = (moveNumber - 1) * 2 + (color === 'w' ? 0 : 1);
  const step = steps[index];
  if (!step) throw new Error(`La partida no llega a la jugada ${moveNumber}${color}`);
  return step;
}

/** Primer evento con ese id en un paso (lanza si no está, para que el test falle con contexto). */
export function eventOf(step: Step, id: TacticId): TacticEvent {
  const event = step.events.find((e) => e.id === id);
  if (!event) throw new Error(`No se detectó «${id}» en ${step.move.san}; hubo: [${step.ids.join(', ')}]`);
  return event;
}

// ── Partidas sintéticas para pruebas de propiedad y auditoría ────────────────

/** Generador pseudoaleatorio con semilla (mulberry32): partidas reproducibles. */
export function rng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const PROMO_CHAR = ['', '', 'n', 'b', 'r', 'q'];

function mvToUci(mv: Mv): string {
  return SQUARE_NAMES[mv.from] + SQUARE_NAMES[mv.to] + PROMO_CHAR[mv.promo];
}

/**
 * Elige jugada. 'random': al azar puro. 'greedy': jugadas «razonables» (no regala material
 * según SEE, captura lo que gana, a veces da jaque), con ruido para que haya variedad y errores.
 */
function pickMove(fen: string, mode: 'random' | 'greedy', rand: () => number): string {
  const b = parseFen(fen);
  const moves = genLegal(b);
  if (mode === 'random' || rand() < 0.12) {
    const mv = moves[Math.floor(rand() * moves.length)];
    return mvToUci(mv);
  }
  let best = moves[0];
  let bestScore = -Infinity;
  for (const mv of moves) {
    let score = seeOfMove(b, mv) * 10 + rand() * 6;
    if (mv.piece === PAWN) score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = mv;
    }
  }
  return mvToUci(best);
}

/** Juega una partida entera (hasta el final o `maxPlies`) y devuelve lo detectado en cada jugada. */
export function syntheticGame(seed: number, mode: 'random' | 'greedy', maxPlies = 300): Step[] {
  const rand = rng(seed);
  const chess = new Chess();
  const moves: string[] = [];
  while (!chess.isGameOver() && moves.length < maxPlies) {
    const uci = pickMove(chess.fen(), mode, rand);
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    moves.push(uci);
  }
  return play(START_FEN, moves);
}
