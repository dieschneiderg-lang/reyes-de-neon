/**
 * Análisis con Stockfish: partida completa (jugada a jugada, con clasificación y precisión) y
 * posición suelta (evaluación continua con 1–3 líneas). Cada `Analyzer` tiene SU worker de Stockfish,
 * así nunca pisa al bot de una partida en curso.
 */
import { opposite, START_FEN, type Color } from '../shared/types';
import { infoScoreCp, positionCommand, type UciInfo } from '../engine/uci';
import {
  centipawnLoss,
  classifyMove,
  gameAccuracy,
  MATE_CP,
  moveAccuracy,
  MOVE_CLASSES,
  winPercentFor,
  type MoveClass,
  type Score,
} from './scoring';
import { EngineError, EngineSession, type EngineSessionOptions, type SearchHandle } from './session';

/**
 * Aplica una jugada UCI a un FEN: devuelve su SAN y el FEN resultante, o null si es ilegal.
 * Lo pone quien usa el análisis (la UI, con `Rules` de core): así este módulo no depende de las reglas.
 */
export type MovePort = (fen: string, uci: string) => { san: string; fen: string } | null;

export interface AnalyzerOptions extends EngineSessionOptions {
  /** Para tener SAN y FEN en los resultados (sin él, `san` = UCI y los FEN son null). */
  rules?: MovePort;
}

export interface GameInput {
  /** Jugadas UCI desde la posición inicial (o desde `startFen`). */
  moves: readonly string[];
  startFen?: string;
}

export interface AnalyzeGameOptions {
  /** Tiempo por posición, en ms (por defecto 300: una partida de 40 jugadas ≈ 25 s). Se ignora con `depth`. */
  movetimeMs?: number;
  /** Profundidad fija por posición (más lento y más estable). */
  depth?: number;
  /** Jugadas de la línea principal que se devuelven (por defecto 6). */
  pvLength?: number;
  /** Progreso 0..1 tras cada posición evaluada. */
  onProgress?: (fraction: number) => void;
  /** Cada jugada en cuanto está analizada (en orden). */
  onPly?: (ply: PlyAnalysis) => void;
  signal?: AbortSignal;
}

export interface Line {
  uci: string[];
  /** SAN de cada jugada (UCI si no hay `rules`). */
  san: string[];
}

export interface PlyAnalysis {
  /** Media jugada, empezando en 1. */
  ply: number;
  color: Color;
  uci: string;
  san: string;
  fenBefore: string | null;
  fenAfter: string | null;
  /** Evaluación antes de jugar (con la mejor jugada), desde blancas. */
  evalBefore: Score;
  /** Evaluación tras la jugada, desde blancas. */
  evalAfter: Score;
  /** Mejor jugada según el motor en la posición previa (null si no la dio). */
  bestMove: string | null;
  bestSan: string | null;
  /** Línea principal del motor desde la posición previa (empieza por `bestMove`). */
  pv: Line;
  /** Centipeones que pierde quien mueve (≥ 0, evaluaciones recortadas a ±10 peones). */
  cpLoss: number;
  /** win% de quien mueve antes y después, y lo que pierde (≥ 0). */
  winBefore: number;
  winAfter: number;
  winLoss: number;
  /** Precisión de la jugada (0–100, fórmula de Lichess). */
  accuracy: number;
  classification: MoveClass;
  /** Profundidad alcanzada en la posición previa. */
  depth: number;
}

export interface GameAnalysis {
  plies: PlyAnalysis[];
  /** Evaluación tras k medias jugadas (evals[0] = posición inicial), desde blancas: para la gráfica. */
  evals: Score[];
  /** Precisión de partida por bando (0–100), fórmula de Lichess; null si ese bando no jugó. */
  accuracy: Record<Color, number | null>;
  /** Pérdida media en centipeones por bando (ACPL); null si ese bando no jugó. */
  acpl: Record<Color, number | null>;
  counts: Record<Color, Record<MoveClass, number>>;
  /** Cómo terminó la posición final según el motor. */
  terminal: Terminal;
  elapsedMs: number;
}

export type Terminal = 'checkmate' | 'stalemate' | null;

export interface PositionInput {
  startFen?: string;
  moves?: readonly string[];
}

export interface WatchOptions {
  /** Líneas a la vez: 1–3 (por defecto 1). */
  multiPv?: number;
  /** Profundidad máxima (por defecto, hasta que se pare). */
  maxDepth?: number;
  /** Tiempo máximo (por defecto, hasta que se pare). */
  movetimeMs?: number;
  /** Jugadas de cada línea que se devuelven (por defecto 8). */
  pvLength?: number;
  onUpdate: (update: PositionUpdate) => void;
}

export interface PositionLine {
  /** 1 = la mejor. */
  rank: number;
  depth: number;
  score: Score;
  pv: Line;
}

export interface PositionUpdate {
  /** Profundidad de la mejor línea. */
  depth: number;
  /** Ordenadas de mejor a peor. Vacío en una posición terminal. */
  lines: PositionLine[];
  terminal: Terminal;
  /** true en la última actualización (búsqueda terminada o parada). */
  final: boolean;
}

export interface PositionWatch {
  /** Para la búsqueda; resuelve con la última actualización (o null si no llegó ninguna). */
  stop(): Promise<PositionUpdate | null>;
  /** Resuelve al terminar (por profundidad, tiempo o `stop`). Rechaza si el motor falla. */
  done: Promise<PositionUpdate | null>;
}

export const DEFAULT_MOVETIME_MS = 300;
export const DEFAULT_PV_LENGTH = 6;
/** Margen sobre el tiempo de búsqueda antes de dar al motor por colgado. */
export const SEARCH_GRACE_MS = 5_000;
/** Tope de espera para una búsqueda por profundidad fija. */
export const DEPTH_SEARCH_TIMEOUT_MS = 60_000;

function abortError(): Error {
  const error = new Error('Análisis cancelado.');
  error.name = 'AbortError';
  return error;
}

function sideToMove(fen: string | undefined): Color {
  return fen?.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
}

/** Puntuación de una línea `info` (relativa al que mueve) pasada a blancas. */
export function infoToScore(info: Pick<UciInfo, 'cp' | 'mate'>, stm: Color): Score | null {
  const stmCp = infoScoreCp(info);
  if (stmCp === null) return null;
  const sign = stm === 'w' ? 1 : -1;
  const cp = stmCp * sign;
  const mate = info.mate === null ? null : info.mate * sign || 0;
  return { cp: mate !== null ? Math.sign(cp) * Math.min(Math.abs(cp), MATE_CP) : cp, mate };
}

interface PositionEval {
  score: Score;
  bestmove: string | null;
  pv: string[];
  depth: number;
  terminal: Terminal;
}

/** Recoge las `info` de una búsqueda de una sola línea y se queda con la última fiable. */
class InfoCollector {
  private exact: UciInfo | null = null;
  private any: UciInfo | null = null;
  private pvInfo: UciInfo | null = null;
  private zero: UciInfo | null = null;

  push(info: UciInfo): void {
    if (info.multipv !== 1) return;
    if (info.depth === 0) this.zero = info;
    if (info.cp === null && info.mate === null) return;
    this.any = info;
    if (info.bound === null) this.exact = info;
    if (info.pv.length > 0 && info.bound === null) this.pvInfo = info;
  }

  result(stm: Color, bestmove: string | null): PositionEval {
    if (bestmove === null) {
      // Sin jugadas: mate (score mate 0) o ahogado (score cp 0).
      const z = this.zero ?? this.exact ?? this.any;
      const mated = z?.mate === 0;
      return {
        score: mated ? { cp: stm === 'w' ? -MATE_CP : MATE_CP, mate: 0 } : { cp: 0, mate: null },
        bestmove: null,
        pv: [],
        depth: 0,
        terminal: mated ? 'checkmate' : 'stalemate',
      };
    }
    const best = this.exact ?? this.any;
    const score = (best && infoToScore(best, stm)) ?? { cp: 0, mate: null };
    let pv = this.pvInfo?.pv ?? [];
    if (pv[0] !== bestmove) pv = [bestmove];
    return { score, bestmove, pv, depth: best?.depth ?? 0, terminal: null };
  }
}

export class Analyzer {
  private readonly session: EngineSession;
  private readonly rules: MovePort | undefined;
  /** Trabajo en curso (partida o posición): uno a la vez. */
  private job: { cancel: () => void } | null = null;
  private disposed = false;

  constructor(opts: AnalyzerOptions = {}) {
    this.session = new EngineSession(opts);
    this.rules = opts.rules;
  }

  /** Carga el motor por adelantado (opcional: si no, se carga con el primer análisis). */
  preload(): Promise<void> {
    return this.session.ready();
  }

  /** Cancela lo que esté en curso (la promesa del análisis rechaza con AbortError; un `watch` termina). */
  cancel(): void {
    const job = this.job;
    this.job = null;
    job?.cancel();
  }

  dispose(): void {
    if (this.disposed) return;
    this.cancel();
    this.disposed = true;
    this.session.dispose();
  }

  /**
   * Analiza una partida entera. Rechaza con AbortError si se cancela (por `signal`, `cancel()` o al
   * empezar otro análisis), con EngineError si el motor no carga o falla dos veces en la misma posición,
   * y con Error si una jugada es ilegal (solo se detecta con `rules`).
   */
  async analyzeGame(input: GameInput, opts: AnalyzeGameOptions = {}): Promise<GameAnalysis> {
    if (this.disposed) throw new EngineError('El análisis ya está cerrado.', 'disposed');
    this.cancel();
    const t0 = performance.now();
    const moves = [...input.moves];
    const startFen = input.startFen?.trim();
    const first = sideToMove(startFen);
    const pvLength = Math.max(1, Math.floor(opts.pvLength ?? DEFAULT_PV_LENGTH));
    const sans = this.replay(startFen ?? START_FEN, moves);

    let cancelled = false;
    let current: SearchHandle | null = null;
    let rejectCancel: (err: Error) => void = () => undefined;
    const cancelled$ = new Promise<never>((_, reject) => {
      rejectCancel = reject;
    });
    cancelled$.catch(() => undefined);
    const job = {
      cancel: () => {
        if (cancelled) return;
        cancelled = true;
        current?.stop();
        rejectCancel(abortError());
      },
    };
    this.job = job;
    const onAbort = (): void => {
      if (this.job === job) this.job = null;
      job.cancel();
    };
    if (opts.signal?.aborted) onAbort();
    opts.signal?.addEventListener('abort', onAbort);

    const go =
      opts.depth !== undefined
        ? `go depth ${Math.max(1, Math.floor(opts.depth))}`
        : `go movetime ${Math.max(20, Math.round(opts.movetimeMs ?? DEFAULT_MOVETIME_MS))}`;
    const timeoutMs = opts.depth !== undefined ? DEPTH_SEARCH_TIMEOUT_MS : Math.round(opts.movetimeMs ?? DEFAULT_MOVETIME_MS) + SEARCH_GRACE_MS;

    const evalOne = async (k: number): Promise<PositionEval> => {
      const stm = k % 2 === 0 ? first : opposite(first);
      for (let attempt = 0; ; attempt++) {
        const collector = new InfoCollector();
        current = this.session.search({
          position: positionCommand({ moves: moves.slice(0, k), startFen }),
          go,
          options: { MultiPV: 1 },
          onInfo: (info) => collector.push(info),
          timeoutMs,
        });
        try {
          const done = await Promise.race([current.done, cancelled$]);
          return collector.result(stm, done.bestmove);
        } catch (err) {
          if (cancelled) throw abortError();
          // Un cuelgue o una caída: se reintenta una vez con un motor nuevo.
          if (err instanceof EngineError && (err.kind === 'timeout' || err.kind === 'crash') && attempt === 0) continue;
          throw err;
        }
      }
    };

    try {
      const evals: PositionEval[] = [];
      const plies: PlyAnalysis[] = [];
      const total = moves.length + 1;
      for (let k = 0; k <= moves.length; k++) {
        if (cancelled) throw abortError();
        evals.push(await evalOne(k));
        opts.onProgress?.((k + 1) / total);
        if (k > 0) {
          const ply = this.buildPly(k - 1, moves, sans, evals[k - 1], evals[k], first, pvLength, startFen ?? START_FEN);
          plies.push(ply);
          opts.onPly?.(ply);
        }
      }
      return this.summarize(plies, evals, first, performance.now() - t0);
    } finally {
      opts.signal?.removeEventListener('abort', onAbort);
      if (this.job === job) this.job = null;
    }
  }

  /**
   * Evaluación continua de una posición con 1–3 líneas. Llama a `onUpdate` cada vez que el motor
   * mejora una línea; la última llamada lleva `final: true`. Cancela cualquier otro análisis en curso.
   */
  watchPosition(input: PositionInput, opts: WatchOptions): PositionWatch {
    if (this.disposed) {
      const done = Promise.reject(new EngineError('El análisis ya está cerrado.', 'disposed'));
      done.catch(() => undefined);
      return { stop: () => Promise.resolve(null), done };
    }
    this.cancel();
    const moves = [...(input.moves ?? [])];
    const startFen = input.startFen?.trim();
    const multiPv = Math.max(1, Math.min(3, Math.floor(opts.multiPv ?? 1)));
    const pvLength = Math.max(1, Math.floor(opts.pvLength ?? 8));
    const first = sideToMove(startFen);
    const stm = moves.length % 2 === 0 ? first : opposite(first);
    let fen: string | null = null;
    if (this.rules) {
      const steps = this.replay(startFen ?? START_FEN, moves);
      fen = steps.length > 0 ? steps[steps.length - 1].fen : (startFen ?? START_FEN);
    }

    const lines = new Map<number, PositionLine>();
    let last: PositionUpdate | null = null;
    let finished = false;
    let zeroInfo: UciInfo | null = null;
    const emit = (update: PositionUpdate): void => {
      if (finished) return;
      last = update;
      try {
        opts.onUpdate(update);
      } catch (err) {
        console.error('[analysis] error en onUpdate', err);
      }
    };
    const snapshot = (final: boolean, terminal: Terminal): PositionUpdate => {
      const sorted = [...lines.values()].sort((a, b) => a.rank - b.rank);
      return { depth: sorted[0]?.depth ?? 0, lines: sorted, terminal, final };
    };

    const go =
      opts.maxDepth !== undefined
        ? `go depth ${Math.max(1, Math.floor(opts.maxDepth))}`
        : opts.movetimeMs !== undefined
          ? `go movetime ${Math.max(20, Math.round(opts.movetimeMs))}`
          : 'go infinite';
    const timeoutMs = opts.movetimeMs !== undefined && opts.maxDepth === undefined ? Math.round(opts.movetimeMs) + SEARCH_GRACE_MS : null;

    const handle = this.session.search({
      position: positionCommand({ moves, startFen }),
      go,
      options: { MultiPV: multiPv },
      timeoutMs,
      onInfo: (info) => {
        if (finished) return;
        if (info.depth === 0 && info.pv.length === 0) {
          zeroInfo = info;
          // Posición terminal: se avisa ya y se para (con `go infinite` el motor esperaría al `stop`).
          emit({ depth: 0, lines: [], terminal: info.mate === 0 ? 'checkmate' : 'stalemate', final: false });
          handle.stop();
          return;
        }
        if (info.pv.length === 0 || info.bound !== null || info.multipv > multiPv) return;
        const score = infoToScore(info, stm);
        if (!score) return;
        const uci = info.pv.slice(0, pvLength);
        lines.set(info.multipv, { rank: info.multipv, depth: info.depth ?? 0, score, pv: { uci, san: this.sanLine(fen, uci) } });
        emit(snapshot(false, null));
      },
    });

    const done = handle.done.then(
      (result) => {
        let terminal: Terminal = null;
        if (result.bestmove === null) {
          const z = zeroInfo as UciInfo | null;
          terminal = z?.mate === 0 ? 'checkmate' : 'stalemate';
          lines.clear();
        }
        const final = snapshot(true, terminal);
        emit(final);
        finished = true;
        if (this.job === job) this.job = null;
        return final;
      },
      (err: unknown) => {
        finished = true;
        if (this.job === job) this.job = null;
        throw err;
      },
    );
    done.catch(() => undefined);
    const job = { cancel: () => handle.stop() };
    this.job = job;
    return {
      done,
      stop: () => {
        handle.stop();
        return done.catch(() => last);
      },
    };
  }

  // ── Interno ───────────────────────────────────────────────────────────

  /** SAN y FEN de cada jugada de la partida (con `rules`); lanza si alguna es ilegal. */
  private replay(startFen: string, moves: readonly string[]): { san: string; fen: string }[] {
    const rules = this.rules;
    if (!rules) return [];
    const out: { san: string; fen: string }[] = [];
    let fen = startFen;
    for (let i = 0; i < moves.length; i++) {
      const step = rules(fen, moves[i]);
      if (!step) throw new Error(`Jugada ilegal en la posición ${i + 1} de la lista: "${moves[i]}"`);
      out.push(step);
      fen = step.fen;
    }
    return out;
  }

  /** SAN de una línea desde `fen` (se corta en la primera jugada que no entienda). */
  private sanLine(fen: string | null, uci: readonly string[]): string[] {
    const rules = this.rules;
    if (!rules || fen === null) return [...uci];
    const out: string[] = [];
    let cur = fen;
    for (const m of uci) {
      const step = rules(cur, m);
      if (!step) break;
      out.push(step.san);
      cur = step.fen;
    }
    // Si la línea no cuadra con las reglas, se rellena con UCI para no perder jugadas.
    return out.length === uci.length ? out : [...out, ...uci.slice(out.length)];
  }

  private buildPly(
    i: number,
    moves: readonly string[],
    steps: readonly { san: string; fen: string }[],
    before: PositionEval,
    after: PositionEval,
    first: Color,
    pvLength: number,
    initialFen: string,
  ): PlyAnalysis {
    const color: Color = i % 2 === 0 ? first : opposite(first);
    const uci = moves[i];
    const fenBefore = this.rules ? (i === 0 ? initialFen : steps[i - 1].fen) : null;
    const playedIsBest = before.bestmove !== null && before.bestmove === uci;
    const winBefore = winPercentFor(before.score, color);
    const winAfter = winPercentFor(after.score, color);
    const winLoss = playedIsBest ? 0 : Math.max(0, winBefore - winAfter);
    const pvUci = before.pv.slice(0, pvLength);
    const pvSan = this.sanLine(fenBefore, pvUci);
    return {
      ply: i + 1,
      color,
      uci,
      san: steps[i]?.san ?? uci,
      fenBefore,
      fenAfter: steps[i]?.fen ?? null,
      evalBefore: before.score,
      evalAfter: after.score,
      bestMove: before.bestmove,
      bestSan: before.bestmove ? (pvSan[0] ?? before.bestmove) : null,
      pv: { uci: pvUci, san: pvSan },
      cpLoss: playedIsBest ? 0 : centipawnLoss(before.score, after.score, color),
      winBefore,
      winAfter,
      winLoss,
      accuracy: playedIsBest ? 100 : moveAccuracy(winBefore, winAfter),
      classification: classifyMove(winLoss, playedIsBest),
      depth: before.depth,
    };
  }

  private summarize(plies: PlyAnalysis[], evals: PositionEval[], first: Color, elapsedMs: number): GameAnalysis {
    const emptyCounts = (): Record<MoveClass, number> =>
      Object.fromEntries(MOVE_CLASSES.map((c) => [c, 0])) as Record<MoveClass, number>;
    const counts: Record<Color, Record<MoveClass, number>> = { w: emptyCounts(), b: emptyCounts() };
    const loss: Record<Color, number[]> = { w: [], b: [] };
    for (const p of plies) {
      counts[p.color][p.classification]++;
      loss[p.color].push(p.cpLoss);
    }
    const mean = (xs: number[]): number | null => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    const scores = evals.map((e) => e.score);
    return {
      plies,
      evals: scores,
      accuracy: gameAccuracy(scores, first),
      acpl: { w: mean(loss.w), b: mean(loss.b) },
      counts,
      terminal: evals[evals.length - 1]?.terminal ?? null,
      elapsedMs,
    };
  }
}
