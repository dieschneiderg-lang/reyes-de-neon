/**
 * Búsqueda: profundización iterativa con ventanas de aspiración, alfa-beta PVS, tabla de
 * transposición, quiescence, ordenación (jugada de la tabla, capturas por MVV-LVA con SEE,
 * killers, history), poda de jugada nula, reducciones de jugadas tardías (LMR), podas de
 * futilidad, extensión de jaque, repetición / 50 jugadas y distancia al mate.
 * Se puede abortar por tiempo y por nodos.
 */
import * as BD from './board';
import * as EV from './eval';

type Board = BD.Board;

// Copias locales (ver nota de rendimiento en board.ts).
const evaluate = EV.evaluate;
const QUEEN = BD.QUEEN;
const NO_MOVE = BD.NO_MOVE;

export const MATE = 30000;
/** Por encima de esto (en valor absoluto) una puntuación es «mate en N». */
export const MATE_BOUND = MATE - 1000;
export const INF = 32000;
export const MAX_PLY = 96;

const MOVES_PER_PLY = 256;
/** Bits de captura y de coronación de una jugada: si son 0, la jugada es «tranquila». */
const TACTICAL_MASK = 0x3f << 14;

const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

const SCORE_TT = 30_000_000;
const SCORE_GOOD_CAPTURE = 10_000_000;
const SCORE_KILLER_1 = 9_000_000;
const SCORE_KILLER_2 = 8_000_000;
const SCORE_BAD_CAPTURE = -1_000_000;
const SCORE_UNDERPROMO = -5_000_000;
const HISTORY_MAX = 16384;

/** Valor de las piezas para ordenar y podar capturas (índice: tipo). */
const PIECE_VALUE = new Int32Array([0, 100, 320, 330, 500, 950, 20000]);

/** Reducción LMR según profundidad y número de jugada. */
const LMR = new Int8Array(64 * 64);
for (let d = 1; d < 64; d++) {
  for (let n = 1; n < 64; n++) {
    LMR[d * 64 + n] = Math.floor(0.6 + (Math.log(d) * Math.log(n)) / 2.2);
  }
}
/** Nº de jugadas tranquilas a partir del cual se podan las demás a poca profundidad. */
const LMP_NOT_IMPROVING = new Int32Array([0, 4, 7, 12, 19, 28]);
const LMP_IMPROVING = new Int32Array([0, 7, 12, 19, 30, 44]);

export interface SearchLimits {
  /** Profundidad máxima de la profundización iterativa. */
  maxDepth?: number;
  /** Límite de nodos (determinista). */
  maxNodes?: number;
  /** Tiempo a partir del cual la búsqueda se corta en seco. */
  hardMs?: number;
  /** Tiempo a partir del cual no se empieza otra iteración. */
  softMs?: number;
  /** Sesgo (en centipeones) que se suma a la puntuación de cada jugada de la raíz: variedad. */
  rootBias?: (move: number) => number;
  /** Reloj inyectable para tests. */
  now?: () => number;
}

export interface SearchResult {
  move: number;
  /** Centipeones desde el punto de vista de quien mueve (±MATE∓ply si hay mate). */
  score: number;
  depth: number;
  nodes: number;
  ms: number;
}

const defaultNow = (): number => performance.now();

export class Searcher {
  nodes = 0;
  stopped = false;

  private b: Board = new BD.Board(16);
  private rootSp = 0;
  private rootDepth = 1;
  private canStop = false;
  private nodeLimit = Infinity;
  private hardMs = Infinity;
  private startTime = 0;
  private now: () => number = defaultNow;

  private readonly moves = new Int32Array(MAX_PLY * MOVES_PER_PLY);
  private readonly scores = new Int32Array(MAX_PLY * MOVES_PER_PLY);
  private readonly killers = new Int32Array(MAX_PLY * 2);
  private readonly history = new Int32Array(16 * 128);
  private readonly evals = new Int32Array(MAX_PLY + 4);
  /** Nº de piezas que dan jaque en cada ply y casilla de la última (lo calcula el padre). */
  private readonly checkers = new Int32Array(MAX_PLY + 4);
  private readonly checkerSqs = new Int32Array(MAX_PLY + 4);

  private readonly ttKey: Int32Array;
  private readonly ttMove: Int32Array;
  private readonly ttData: Int32Array;
  private readonly ttMask: number;
  private ttGen = 0;

  private readonly rootMoves = new Int32Array(MOVES_PER_PLY);
  private readonly rootBias = new Int32Array(MOVES_PER_PLY);
  private rootCount = 0;
  private iterBestMove = NO_MOVE;
  private iterBestScore = 0;

  /** `ttBits`: log2 del número de entradas de la tabla de transposición (12 bytes cada una). */
  constructor(ttBits = 19) {
    const size = 1 << ttBits;
    this.ttKey = new Int32Array(size);
    this.ttMove = new Int32Array(size);
    this.ttData = new Int32Array(size);
    this.ttMask = size - 1;
  }

  /** Milisegundos transcurridos desde `prepare`. */
  elapsed(): number {
    return this.now() - this.startTime;
  }

  /**
   * Deja el buscador listo para trabajar sobre `b`: contadores a cero, tabla de transposición
   * lógicamente vacía (cada búsqueda es independiente y reproducible) y límites cargados.
   */
  prepare(b: Board, limits: SearchLimits): void {
    this.b = b;
    b.ensureCapacity(MAX_PLY + 8);
    this.rootSp = b.sp;
    this.rootDepth = 1;
    this.nodes = 0;
    this.stopped = false;
    this.canStop = false;
    this.nodeLimit = limits.maxNodes ?? Infinity;
    this.hardMs = limits.hardMs ?? Infinity;
    this.now = limits.now ?? defaultNow;
    this.startTime = this.now();
    this.killers.fill(0);
    this.history.fill(0);
    this.ttGen = (this.ttGen + 1) & 63;
    if (this.ttGen === 0) {
      // La generación dio la vuelta: se vacía de verdad para no confundir entradas antiguas.
      this.ttKey.fill(0);
      this.ttMove.fill(0);
      this.ttData.fill(0);
      this.ttGen = 1;
    }
  }

  /** A partir de aquí la búsqueda puede abortarse por tiempo o nodos. */
  allowStop(): void {
    this.canStop = true;
  }

  /**
   * Busca la posición actual del tablero (tal cual, sea el ply que sea) y devuelve su valor
   * para el bando que mueve. `depth` 0 = solo quiescence. La usan los niveles «humanos».
   */
  probe(depth: number, alpha: number, beta: number, ply: number): number {
    const b = this.b;
    this.checkers[ply] = b.computeCheckers();
    this.checkerSqs[ply] = b.checkerSq;
    if (this.rootDepth < depth + ply) this.rootDepth = depth + ply;
    if (depth <= 0 && this.checkers[ply] === 0) return this.qsearch(alpha, beta, ply);
    return this.search(depth <= 0 ? 1 : depth, alpha, beta, ply, true);
  }

  /** Búsqueda completa con profundización iterativa. Lanza un Error si no hay jugadas legales. */
  think(b: Board, limits: SearchLimits): SearchResult {
    this.prepare(b, limits);
    const maxDepth = Math.max(1, Math.min(limits.maxDepth ?? MAX_PLY - 2, MAX_PLY - 2));
    const softMs = limits.softMs ?? Infinity;

    const legal = b.legalMoves();
    const n = legal.length;
    if (n === 0) throw new Error('No hay jugadas legales en esta posición.');
    this.rootCount = n;

    // Orden inicial: quiescence de cada jugada (más el sesgo de variedad, si lo hay).
    const firstScores: number[] = [];
    const firstBias: number[] = [];
    for (let i = 0; i < n; i++) {
      const m = legal[i];
      b.make(m);
      let s = -this.probe(0, -INF, INF, 1);
      b.unmake();
      const bias = limits.rootBias ? limits.rootBias(m) | 0 : 0;
      if (s > -MATE_BOUND && s < MATE_BOUND) s += bias;
      firstScores.push(s);
      firstBias.push(bias);
    }
    const order = legal.map((_, i) => i).sort((a, c) => firstScores[c] - firstScores[a] || a - c);
    for (let i = 0; i < n; i++) {
      this.rootMoves[i] = legal[order[i]];
      this.rootBias[i] = firstBias[order[i]];
    }

    let bestMove = this.rootMoves[0];
    let bestScore = firstScores[order[0]];
    let depthDone = 0;
    let stableIterations = 0;

    for (let depth = 1; depth <= maxDepth; depth++) {
      this.rootDepth = depth;
      this.canStop = depth > 1;
      let alpha = -INF;
      let beta = INF;
      let delta = 22;
      if (depth >= 4) {
        alpha = Math.max(-INF, bestScore - delta);
        beta = Math.min(INF, bestScore + delta);
      }
      let score = bestScore;
      for (;;) {
        score = this.searchRoot(depth, alpha, beta);
        if (this.stopped) break;
        if (score <= alpha) {
          beta = (alpha + beta) >> 1;
          alpha = Math.max(-INF, score - delta);
        } else if (score >= beta) {
          beta = Math.min(INF, score + delta);
        } else {
          break;
        }
        delta += delta;
        if (delta > 600) {
          alpha = -INF;
          beta = INF;
        }
      }
      if (this.stopped) {
        // Iteración a medias: solo vale si alguna jugada llegó a superar a las demás.
        if (this.iterBestMove !== NO_MOVE) {
          bestMove = this.iterBestMove;
          bestScore = this.iterBestScore;
        }
        break;
      }
      stableIterations = this.rootMoves[0] === bestMove ? stableIterations + 1 : 0;
      bestMove = this.rootMoves[0];
      bestScore = score;
      depthDone = depth;

      // Jugada única: no hay nada que decidir, pero se mira un poco para que la puntuación informada sea fiable.
      if (n === 1 && depth >= 6) break;
      const absScore = bestScore < 0 ? -bestScore : bestScore;
      if (absScore > MATE_BOUND && depth >= MATE - absScore + 2) break; // mate ya confirmado
      const elapsed = this.elapsed();
      // Si la mejor jugada lleva varias iteraciones sin cambiar se puede cortar antes.
      const soft = stableIterations >= 4 ? softMs * 0.7 : softMs;
      if (elapsed >= soft) break;
    }

    return { move: bestMove, score: bestScore, depth: depthDone, nodes: this.nodes, ms: this.elapsed() };
  }

  private timeUp(): boolean {
    return this.now() - this.startTime >= this.hardMs;
  }

  private searchRoot(depth: number, alphaIn: number, beta: number): number {
    const b = this.b;
    const moves = this.rootMoves;
    const biases = this.rootBias;
    const n = this.rootCount;
    let alpha = alphaIn;
    let best = -INF;
    let bestIndex = 0;
    this.iterBestMove = NO_MOVE;
    this.checkers[0] = b.computeCheckers();
    this.checkerSqs[0] = b.checkerSq;
    const inCheck = this.checkers[0] > 0;

    for (let i = 0; i < n; i++) {
      const m = moves[i];
      const bias = biases[i];
      b.make(m);
      const childCheckers = b.computeCheckers();
      this.checkers[1] = childCheckers;
      this.checkerSqs[1] = b.checkerSq;
      const nd = depth - 1 + (childCheckers ? 1 : 0);
      // El sesgo desplaza la ventana: score = -hijo + bias.
      // Las puntuaciones de mate no llevan sesgo: su ventana tampoco se desplaza (si se desplazara,
      // la poda por distancia al mate devolvería un «mate» falso en una ventana fuera de rango).
      const a = alpha > MATE_BOUND || alpha < -MATE_BOUND ? alpha : alpha - bias;
      const bt = beta > MATE_BOUND || beta < -MATE_BOUND ? beta : beta - bias;
      let s: number;
      if (i === 0) {
        s = -this.search(nd, -bt, -a, 1, true);
      } else {
        let r = 0;
        if (depth >= 4 && i >= 4 && (m & TACTICAL_MASK) === 0 && !inCheck && childCheckers === 0) {
          r = LMR[(depth > 63 ? 63 : depth) * 64 + (i > 63 ? 63 : i)] - 1;
          if (r < 0) r = 0;
          if (r > nd - 1) r = nd - 1;
        }
        s = -this.search(nd - r, -a - 1, -a, 1, true);
        if (s > a && r > 0 && !this.stopped) s = -this.search(nd, -a - 1, -a, 1, true);
        if (s > a && s < bt && !this.stopped) s = -this.search(nd, -bt, -a, 1, true);
      }
      b.unmake();
      if (this.stopped) break;
      if (s > -MATE_BOUND && s < MATE_BOUND) s += bias;
      if (s > best) {
        best = s;
        bestIndex = i;
        if (s > alpha) {
          alpha = s;
          this.iterBestMove = m;
          this.iterBestScore = s;
          if (s >= beta) break;
        }
      }
    }

    // La mejor pasa al frente; las demás conservan su orden relativo.
    if (bestIndex > 0 && best > alphaIn && !this.stopped) {
      const m = moves[bestIndex];
      const bias = biases[bestIndex];
      for (let j = bestIndex; j > 0; j--) {
        moves[j] = moves[j - 1];
        biases[j] = biases[j - 1];
      }
      moves[0] = m;
      biases[0] = bias;
    }
    return best;
  }

  private search(depthIn: number, alphaIn: number, betaIn: number, ply: number, canNull: boolean): number {
    if (depthIn <= 0) return this.qsearch(alphaIn, betaIn, ply);

    if (++this.nodes >= this.nodeLimit || ((this.nodes & 127) === 0 && this.timeUp())) {
      if (this.canStop) {
        this.stopped = true;
        return 0;
      }
    }

    const b = this.b;
    let depth = depthIn;
    let alpha = alphaIn;
    let beta = betaIn;
    const isPV = beta - alpha > 1;
    const nCheckers = this.checkers[ply];
    const checkerSq = this.checkerSqs[ply];
    const inCheck = nCheckers > 0;

    // Tablas: repetición, material insuficiente y regla de las 50 jugadas.
    if (b.isRepetition(this.rootSp) || b.isInsufficientMaterial()) return 0;
    if (b.halfmove >= 100 && !inCheck) return 0;

    // Poda por distancia al mate: no hace falta buscar un mate más lento que uno ya encontrado.
    if (alpha < -MATE + ply) alpha = -MATE + ply;
    if (beta > MATE - ply - 1) beta = MATE - ply - 1;
    if (alpha >= beta) return alpha;

    if (ply >= MAX_PLY - 2) return inCheck ? 0 : evaluate(b);

    // Tabla de transposición.
    const key = b.hashHi;
    const slot = b.hashLo & this.ttMask;
    let ttMove = NO_MOVE;
    if (this.ttKey[slot] === key) {
      const data = this.ttData[slot];
      if (((data >> 2) & 63) === this.ttGen) {
        ttMove = this.ttMove[slot];
        if (!isPV && ((data >> 8) & 255) >= depth) {
          let s = data >> 16;
          if (s > MATE_BOUND) s -= ply;
          else if (s < -MATE_BOUND) s += ply;
          const flag = data & 3;
          if (flag === TT_EXACT) return s;
          if (flag === TT_LOWER && s >= beta) return s;
          if (flag === TT_UPPER && s <= alpha) return s;
        }
      }
    }

    let staticEval = -INF;
    let improving = false;
    if (!inCheck) {
      staticEval = evaluate(b);
      improving = ply < 2 || staticEval > this.evals[ply - 2];
    }
    this.evals[ply] = staticEval;

    if (!isPV && !inCheck && beta > -MATE_BOUND && beta < MATE_BOUND) {
      // Futilidad inversa: vamos tan sobrados que ni la peor racha razonable baja de beta.
      if (depth <= 7 && staticEval - (improving ? 55 : 80) * depth >= beta) return staticEval;

      // Jugada nula: si aun pasando el turno seguimos por encima de beta, se poda.
      if (canNull && depth >= 3 && staticEval >= beta && b.hasNonPawnMaterial(b.side)) {
        let extra = ((staticEval - beta) / 200) | 0;
        if (extra > 2) extra = 2;
        const r = 3 + (depth >> 2) + extra;
        b.makeNull();
        this.checkers[ply + 1] = 0;
        const s = -this.search(depth - 1 - r, -beta, -beta + 1, ply + 1, false);
        b.unmakeNull();
        if (this.stopped) return 0;
        if (s >= beta) return s >= MATE_BOUND ? beta : s;
      }

      // Razoring: muy por debajo de alfa a poca profundidad, basta con la quiescence.
      if (depth <= 2 && staticEval + 200 * depth + 100 < alpha) {
        const q = this.qsearch(alpha, beta, ply);
        if (q < alpha || this.stopped) return q;
      }
    }

    // Sin jugada de la tabla el orden será peor: se busca un poco menos hondo.
    if (depth >= 4 && ttMove === NO_MOVE) depth--;

    const moves = this.moves;
    const scores = this.scores;
    const base = ply << 8;
    const n = b.genMoves(moves, base);
    this.scoreMoves(base, n, ttMove, ply);

    const alpha0 = alpha;
    let best = -INF;
    let bestMove = NO_MOVE;
    let legal = 0;
    let quiets = 0;
    const k1 = this.killers[ply * 2];
    const k2 = this.killers[ply * 2 + 1];
    const canExtend = ply < this.rootDepth * 2;
    // Con una ventana de mate no se poda ni se reduce: hay que encontrar el mate MÁS CORTO.
    const mateWindow = alpha > MATE_BOUND || beta < -MATE_BOUND;
    const lmpLimit = depth <= 5 ? (improving ? LMP_IMPROVING[depth] : LMP_NOT_IMPROVING[depth]) : 1 << 30;

    for (let i = 0; i < n; i++) {
      // Selección: la mejor de las que quedan pasa a la posición i.
      let bi = i;
      let bs = scores[base + i];
      for (let j = i + 1; j < n; j++) {
        if (scores[base + j] > bs) {
          bs = scores[base + j];
          bi = j;
        }
      }
      const m = moves[base + bi];
      if (bi !== i) {
        moves[base + bi] = moves[base + i];
        scores[base + bi] = scores[base + i];
        moves[base + i] = m;
        scores[base + i] = bs;
      }

      if (!b.isLegal(m, nCheckers, checkerSq)) continue;
      legal++;
      const isQuiet = (m & TACTICAL_MASK) === 0;

      // Podas a poca profundidad (nunca la primera jugada ni si nos están dando mate).
      if (!isPV && !inCheck && legal > 1 && best > -MATE_BOUND && !mateWindow) {
        if (isQuiet) {
          if (quiets >= lmpLimit) continue;
          if (depth <= 6 && staticEval + 90 + 85 * depth <= alpha) continue;
        } else if (depth <= 3 && bs >= SCORE_BAD_CAPTURE && bs < SCORE_BAD_CAPTURE + 100_000) {
          continue; // captura que pierde material según SEE
        }
      }
      if (isQuiet) quiets++;

      const movedPiece = b.sq[m & 127];
      b.make(m);
      const childCheckers = b.computeCheckers();
      this.checkers[ply + 1] = childCheckers;
      this.checkerSqs[ply + 1] = b.checkerSq;
      const nd = depth - 1 + (childCheckers !== 0 && canExtend ? 1 : 0);

      let s: number;
      if (legal === 1) {
        s = -this.search(nd, -beta, -alpha, ply + 1, true);
      } else {
        let r = 0;
        if (!mateWindow && depth >= 3 && legal > (isPV ? 3 : 1) && isQuiet && !inCheck && childCheckers === 0) {
          r = LMR[(depth > 63 ? 63 : depth) * 64 + (legal > 63 ? 63 : legal)];
          if (isPV) r--;
          if (m === k1 || m === k2) r--;
          if (!improving) r++;
          r -= (this.history[(movedPiece << 7) | ((m >> 7) & 127)] / 6000) | 0;
          if (r < 0) r = 0;
          if (r > nd - 1) r = nd - 1;
        }
        s = -this.search(nd - r, -alpha - 1, -alpha, ply + 1, true);
        if (s > alpha && r > 0) s = -this.search(nd, -alpha - 1, -alpha, ply + 1, true);
        if (s > alpha && s < beta) s = -this.search(nd, -beta, -alpha, ply + 1, true);
      }
      b.unmake();
      if (this.stopped) return 0;

      if (s > best) {
        best = s;
        bestMove = m;
        if (s > alpha) {
          alpha = s;
          if (s >= beta) {
            if (isQuiet) this.rewardQuiet(m, movedPiece, base, i, depth, ply);
            break;
          }
        }
      }
    }

    if (legal === 0) return inCheck ? -MATE + ply : 0;

    // Guardar en la tabla.
    {
      const old = this.ttData[slot];
      const sameGen = ((old >> 2) & 63) === this.ttGen;
      if (!sameGen || this.ttKey[slot] === key || ((old >> 8) & 255) <= depth + 3) {
        let s = best;
        if (s > MATE_BOUND) s += ply;
        else if (s < -MATE_BOUND) s -= ply;
        const flag = best >= beta ? TT_LOWER : best > alpha0 ? TT_EXACT : TT_UPPER;
        const storeMove = flag === TT_UPPER ? ttMove : bestMove;
        this.ttKey[slot] = key;
        this.ttMove[slot] = storeMove;
        this.ttData[slot] = (s << 16) | ((depth > 255 ? 255 : depth) << 8) | (this.ttGen << 2) | flag;
      }
    }
    return best;
  }

  /** Premia la jugada tranquila que cortó (killers + history) y castiga las que se probaron antes. */
  private rewardQuiet(m: number, movedPiece: number, base: number, index: number, depth: number, ply: number): void {
    const k = ply * 2;
    if (this.killers[k] !== m) {
      this.killers[k + 1] = this.killers[k];
      this.killers[k] = m;
    }
    const history = this.history;
    const bonus = Math.min(depth * depth * 6 + 20, 1800);
    const hi = (movedPiece << 7) | ((m >> 7) & 127);
    history[hi] += bonus - ((history[hi] * bonus) / HISTORY_MAX) | 0;
    const moves = this.moves;
    const sq = this.b.sq;
    for (let j = 0; j < index; j++) {
      const other = moves[base + j];
      if ((other & TACTICAL_MASK) !== 0) continue;
      const oi = (sq[other & 127] << 7) | ((other >> 7) & 127);
      history[oi] -= bonus + ((history[oi] * bonus) / HISTORY_MAX) | 0;
    }
  }

  private scoreMoves(base: number, n: number, ttMove: number, ply: number): void {
    const b = this.b;
    const sq = b.sq;
    const moves = this.moves;
    const scores = this.scores;
    const history = this.history;
    const k1 = this.killers[ply * 2];
    const k2 = this.killers[ply * 2 + 1];
    for (let i = base; i < base + n; i++) {
      const m = moves[i];
      let s: number;
      if (m === ttMove) {
        s = SCORE_TT;
      } else if ((m & TACTICAL_MASK) !== 0) {
        const cap = (m >> 14) & 7;
        const promo = (m >> 17) & 7;
        const attacker = sq[m & 127] & 7;
        if (promo !== 0 && promo !== QUEEN) {
          s = SCORE_UNDERPROMO + promo;
        } else {
          const v = PIECE_VALUE[cap] * 16 - attacker + (promo !== 0 ? 9000 : 0);
          if (promo === 0 && PIECE_VALUE[attacker] > PIECE_VALUE[cap] && b.see(m) < 0) s = SCORE_BAD_CAPTURE + v;
          else s = SCORE_GOOD_CAPTURE + v;
        }
      } else if (m === k1) {
        s = SCORE_KILLER_1;
      } else if (m === k2) {
        s = SCORE_KILLER_2;
      } else {
        s = history[(sq[m & 127] << 7) | ((m >> 7) & 127)];
      }
      scores[i] = s;
    }
  }

  private qsearch(alphaIn: number, beta: number, ply: number): number {
    if (++this.nodes >= this.nodeLimit || ((this.nodes & 127) === 0 && this.timeUp())) {
      if (this.canStop) {
        this.stopped = true;
        return 0;
      }
    }

    const b = this.b;
    const nCheckers = this.checkers[ply];
    const checkerSq = this.checkerSqs[ply];
    if (ply >= MAX_PLY - 2) return nCheckers ? 0 : evaluate(b);

    const moves = this.moves;
    const scores = this.scores;
    const sq = b.sq;
    const base = ply << 8;
    let alpha = alphaIn;
    let best: number;
    let stand = -INF;
    let n: number;

    if (nCheckers) {
      // En jaque no hay «quedarse quieto»: se miran todas las evasiones.
      best = -MATE + ply;
      n = b.genMoves(moves, base);
    } else {
      stand = evaluate(b);
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      best = stand;
      n = b.genCaptures(moves, base);
    }

    for (let i = base; i < base + n; i++) {
      const m = moves[i];
      const cap = (m >> 14) & 7;
      scores[i] = (m & TACTICAL_MASK) !== 0 ? PIECE_VALUE[cap] * 16 - (sq[m & 127] & 7) + ((m >> 17) & 7 ? 9000 : 0) + 100000 : 0;
    }

    for (let i = 0; i < n; i++) {
      let bi = i;
      let bs = scores[base + i];
      for (let j = i + 1; j < n; j++) {
        if (scores[base + j] > bs) {
          bs = scores[base + j];
          bi = j;
        }
      }
      const m = moves[base + bi];
      if (bi !== i) {
        moves[base + bi] = moves[base + i];
        scores[base + bi] = scores[base + i];
        moves[base + i] = m;
        scores[base + i] = bs;
      }

      if (nCheckers === 0) {
        const cap = (m >> 14) & 7;
        const promo = (m >> 17) & 7;
        // Poda delta: ni ganando esta pieza se llega a alfa.
        if (stand + PIECE_VALUE[cap] + (promo ? 850 : 0) + 180 <= alpha) continue;
        // Capturas que pierden material: fuera.
        if (promo === 0 && PIECE_VALUE[sq[m & 127] & 7] > PIECE_VALUE[cap] && b.see(m) < 0) continue;
      }
      if (!b.isLegal(m, nCheckers, checkerSq)) continue;

      b.make(m);
      this.checkers[ply + 1] = b.computeCheckers();
      this.checkerSqs[ply + 1] = b.checkerSq;
      const s = -this.qsearch(-beta, -alpha, ply + 1);
      b.unmake();
      if (this.stopped) return 0;

      if (s > best) {
        best = s;
        if (s > alpha) {
          alpha = s;
          if (s >= beta) break;
        }
      }
    }
    return best;
  }
}

/** Convierte una puntuación interna en «mate en N» (jugadas completas), o null si no es mate. */
export function mateIn(score: number): number | null {
  if (score > MATE_BOUND) return (MATE - score + 1) >> 1;
  if (score < -MATE_BOUND) return -((MATE + score + 1) >> 1);
  return null;
}

// Se exporta para quien necesite el valor de las piezas con la misma escala que la búsqueda.
export const PIECE_VALUE_CP: readonly number[] = [0, 100, 320, 330, 500, 950, 0];
