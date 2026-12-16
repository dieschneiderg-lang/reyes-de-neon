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

/** Juega una partida desde la posición inicial; acepta texto con números de jugada. */
export function playGame(text: string): Step[] {
  const moves = text
    .replace(/\{[^}]*\}/g, ' ')
    .split(/\s+/)
    .map((tok) => tok.replace(/^\d+\.(\.\.)?/, ''))
    .filter((tok) => tok.length > 0 && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok));
  return play(START_FEN, moves);
}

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
