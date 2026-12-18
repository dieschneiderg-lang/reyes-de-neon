/**
 * De una petición del juego a una jugada: reconstruye la posición, reparte el tiempo,
 * consulta el libro y lanza la búsqueda que corresponde al nivel. Todo es síncrono y sin
 * Worker: lo usan el worker, el plan B en el hilo principal y los tests en Node.
 */
import { type BotLevel, type MoveInput, type TimeControlPace, type PromotionPiece, type Square, START_FEN } from '../shared/types';
import { bookMoves, pickBookMove } from './book';
import * as BD from './board';
import { LEVELS, pickHumanMove, rootBiasAmplitude } from './levels';
import { createRng, hash01, mixSeed, randomSeed } from './rng';
import { mateIn, Searcher } from './search';
import { type DelayHints, planTime } from './timeman';

export interface BotThinkRequest {
  /** Jugadas UCI desde la posición inicial (o desde `startFen`). */
  moves: string[];
  startFen?: string;
  level: BotLevel;
  /** Reloj restante del bot, en ms. */
  clockMs: number;
  incMs: number;
  oppClockMs?: number;
  /** Familia del ritmo de la partida: en 'long' el retardo humano es mayor (ver `humanDelayMs`). */
  pace?: TimeControlPace;
}

export interface BotThinkResult {
  move: MoveInput;
  uci: string;
  /** Centipeones desde el punto de vista del bot (±30000∓N si hay mate a la vista). */
  scoreCp: number;
  /** +N: el bot da mate en N jugadas; −N: lo recibe. */
  mateIn: number | null;
  depth: number;
  nodes: number;
  /** Tiempo real de búsqueda, en ms. */
  searchMs: number;
  /** Tiempo total, incluido el retardo humano. */
  elapsedMs: number;
}

export interface SearchPositionLimits {
  /** Tope de tiempo de búsqueda (además del que marca el reloj de la petición). */
  maxMs?: number;
  maxDepth?: number;
  /**
   * Tope de nodos. Si se da `maxNodes` o `maxDepth` sin `maxMs`, el reloj NO interviene y el
   * resultado es determinista para una misma semilla.
   */
  maxNodes?: number;
  /** Semilla del azar (ruido, despistes, variedad). Sin semilla, cada llamada es distinta. */
  seed?: number;
  /** false = no usar el libro de aperturas. */
  useBook?: boolean;
  /** Reloj inyectable (ms) para tests. */
  now?: () => number;
}

/** Resultado de la búsqueda más las pistas que necesita el «retardo humano». */
export interface SearchOutcome extends Omit<BotThinkResult, 'elapsedMs'> {
  hints: DelayHints;
}

const PROMOTION_CHARS: readonly (PromotionPiece | undefined)[] = [undefined, undefined, 'n', 'b', 'r', 'q'];

let sharedSearcher: Searcher | null = null;
function getSearcher(): Searcher {
  sharedSearcher ??= new Searcher();
  return sharedSearcher;
}

export function toMoveInput(m: number): MoveInput {
  const move: MoveInput = {
    from: BD.squareName(BD.moveFrom(m)) as Square,
    to: BD.squareName(BD.moveTo(m)) as Square,
  };
  const promotion = PROMOTION_CHARS[BD.movePromotion(m)];
  if (promotion) move.promotion = promotion;
  return move;
}

interface LoadedPosition {
  board: BD.Board;
  /** Casilla donde capturó la última jugada de la lista, o -1. */
  lastCaptureSq: number;
}

/** Reconstruye la posición de la petición. Lanza un Error si el FEN o alguna jugada no valen. */
export function loadPosition(startFen: string | undefined, moves: readonly string[]): LoadedPosition {
  const board = new BD.Board(moves.length + 128);
  if (startFen !== undefined) board.setFen(startFen);
  let lastCaptureSq = -1;
  for (let i = 0; i < moves.length; i++) {
    const m = board.findUci(moves[i]);
    if (m === BD.NO_MOVE) {
      throw new Error(`Jugada ilegal en la posición ${i + 1} de la lista: "${moves[i]}"`);
    }
    lastCaptureSq = BD.moveCaptured(m) ? BD.moveTo(m) : -1;
    board.make(m);
  }
  return { board, lastCaptureSq };
}

function isStandardStart(startFen: string | undefined): boolean {
  return startFen === undefined || startFen.trim() === START_FEN;
}

function computeHints(board: BD.Board, legal: readonly number[], move: number, lastCaptureSq: number): DelayHints {
  let captures = 0;
  for (const m of legal) if (BD.moveCaptured(m)) captures++;
  const complexity =
    Math.min(1, Math.max(0, (legal.length - 20) / 25)) * 0.5 + Math.min(0.3, captures * 0.1) + (board.inCheck() ? 0.2 : 0);
  return {
    legalCount: legal.length,
    isRecapture: lastCaptureSq >= 0 && BD.moveCaptured(move) !== 0 && BD.moveTo(move) === lastCaptureSq,
    complexity: Math.min(1, complexity),
  };
}

/**
 * Piensa una jugada para la petición dada. Función pura salvo por el reloj: con `seed` y
 * límites por nodos o profundidad devuelve siempre lo mismo.
 * Lanza un Error si no hay jugadas legales o si la petición no es válida.
 */
export function runSearch(req: BotThinkRequest, limits: SearchPositionLimits = {}): SearchOutcome {
  const now = limits.now ?? (() => performance.now());
  const t0 = now();

  const config = LEVELS[req.level];
  if (!config) throw new Error(`Nivel de bot no válido: ${String(req.level)}`);
  if (!Array.isArray(req.moves)) throw new Error('La petición no trae la lista de jugadas.');

  const { board, lastCaptureSq } = loadPosition(req.startFen, req.moves);
  const legal = board.legalMoves();
  if (legal.length === 0) throw new Error('No hay jugadas legales: la partida ya ha terminado.');

  const baseSeed = limits.seed ?? randomSeed();
  const seed = mixSeed(baseSeed, req.moves.length, board.hashLo, board.hashHi);
  const rng = createRng(seed);

  const finish = (move: number, score: number, depth: number, nodes: number): SearchOutcome => ({
    move: toMoveInput(move),
    uci: BD.moveToUci(move),
    scoreCp: score,
    mateIn: mateIn(score),
    depth,
    nodes,
    searchMs: now() - t0,
    hints: computeHints(board, legal, move, lastCaptureSq),
  });

  // ── Libro de aperturas ──
  if (limits.useBook !== false && isStandardStart(req.startFen) && req.moves.length < config.bookPlies) {
    const candidates = bookMoves(req.moves);
    if (candidates.length > 0 && rng.next() < config.bookChance) {
      const uci = pickBookMove(candidates, rng.next());
      const move = uci ? board.findUci(uci) : BD.NO_MOVE;
      if (move !== BD.NO_MOVE) return finish(move, 0, 0, 0);
    }
  }

  // ── Presupuesto ──
  // Sin `maxMs`, pero con tope de nodos o de profundidad, el reloj no interviene (determinismo).
  const timed = limits.maxMs !== undefined || (limits.maxNodes === undefined && limits.maxDepth === undefined);
  const plan = planTime(req.level, req.clockMs, req.incMs);
  let hardMs = Infinity;
  let softMs = Infinity;
  if (timed) {
    hardMs = Math.min(plan.hardMs, limits.maxMs ?? Infinity);
    softMs = Math.min(plan.softMs, hardMs * 0.5);
    // Lo ya gastado en reconstruir la posición también cuenta.
    const spent = now() - t0;
    hardMs = Math.max(1, hardMs - spent);
    softMs = Math.max(0.5, softMs - spent);
  }
  const maxNodes = Math.min(config.maxNodes, limits.maxNodes ?? Infinity);
  const searcher = getSearcher();

  // ── Niveles «humanos» ──
  if (config.human) {
    // Con el reloj en las últimas mira menos: lo primero es no caerse por tiempo.
    const rushDepth = plan.mode === 'instant' ? 1 : plan.mode === 'rush' ? 2 : 3;
    const pick = pickHumanMove(searcher, board, config.human, seed, rng, {
      hardMs,
      softMs,
      maxNodes,
      maxDepth: Math.min(limits.maxDepth ?? 3, timed ? rushDepth : 3),
      now: limits.now,
    });
    return finish(pick.move, pick.score, pick.depth, searcher.nodes);
  }

  // ── Motor completo ──
  const amplitude = rootBiasAmplitude(config, board.fullmove);
  const result = searcher.think(board, {
    hardMs,
    softMs,
    maxNodes,
    maxDepth: limits.maxDepth,
    now: limits.now,
    rootBias: amplitude > 0 ? (m) => Math.round((hash01(seed, m) * 2 - 1) * amplitude) : undefined,
  });
  return finish(result.move, result.score, result.depth, result.nodes);
}

/** API pública: como `runSearch`, pero sin las pistas internas. */
export function searchPosition(
  req: BotThinkRequest,
  limits?: { maxMs?: number; maxDepth?: number; maxNodes?: number; seed?: number; useBook?: boolean; now?: () => number },
): Omit<BotThinkResult, 'elapsedMs'> {
  const { hints: _hints, ...result } = runSearch(req, limits);
  return result;
}

/** Número de hojas del árbol de jugadas legales a la profundidad dada (para validar el generador). */
export function perft(fen: string, depth: number): number {
  const board = new BD.Board(Math.max(16, depth + 8));
  board.setFen(fen);
  return board.perft(Math.max(0, Math.floor(depth)));
}

/** Jugadas legales de una posición, en notación UCI. */
export function legalMovesUci(fen: string): string[] {
  const board = new BD.Board(16);
  board.setFen(fen);
  return board.legalMoves().map(BD.moveToUci);
}
