/**
 * Nivel 5 («Oráculo»): Stockfish 19 (versión «lite», un solo hilo) en un Web Worker.
 *
 * Misma interfaz que `BotEngine` (`think` / `cancel` / `dispose`), así el juego no distingue.
 * El motor (≈28 KB de JS + ≈1,8 MB de WASM) NO va en el bundle: se sirve tal cual desde
 * `public/stockfish/` y solo se descarga cuando se crea este adaptador, es decir, al empezar una
 * partida de nivel 5. Se habla con él por UCI: `uci` → `isready` → `position …` → `go movetime N`
 * → `bestmove`.
 *
 * Plan B: si Stockfish no arranca (sin red, sin WebAssembly, tarda más de `loadTimeoutMs`) o se
 * cuelga en una jugada, juega el motor propio con la configuración del nivel 4 y se avisa por
 * `onStatus` (estado 'fallback') para que la interfaz lo cuente. La partida nunca se queda parada.
 *
 * Stockfish es software libre bajo GPL-3.0 (https://github.com/official-stockfish/Stockfish);
 * la compilación a WASM es de stockfish.js (https://github.com/nmrugg/stockfish.js), paquete npm
 * `stockfish@19.0.2`.
 */
import type { BotLevel } from '../shared/types';
import { BotEngine } from './bot';
import { loadPosition, toMoveInput, type BotThinkRequest, type BotThinkResult } from './think';
import { planTime } from './timeman';
import * as BD from './board';

/** Ruta del motor, relativa a la raíz de la app (`base` de Vite). El .wasm va al lado del .js. */
export const STOCKFISH_SCRIPT = 'stockfish/stockfish-19-lite-single.js';
/** Tiempo máximo para que Stockfish cargue y conteste `readyok`. */
export const STOCKFISH_LOAD_TIMEOUT_MS = 8_000;
/** Margen sobre `movetime` antes de dar a Stockfish por colgado en una jugada. */
export const STOCKFISH_HANG_GRACE_MS = 2_500;
/** Tope de tiempo por jugada (turbo de 1–3 min: con esto le sobra fuerza). */
export const STOCKFISH_MAX_MOVE_MS = 1_200;
const MIN_MOVE_MS = 10;
/** Tabla hash pequeña: pensada para móviles modestos. */
const HASH_MB = 16;
/** Nivel del motor propio que sustituye a Stockfish. */
const FALLBACK_LEVEL: BotLevel = 4;

export type StockfishStatus = 'loading' | 'ready' | 'fallback';

/** Lo mínimo que se usa del motor de plan B (`BotEngine` lo cumple). */
export interface ThinkingEngine {
  think(req: BotThinkRequest): Promise<BotThinkResult>;
  cancel(): void;
  dispose(): void;
}

export interface StockfishEngineOptions {
  /** Fábrica del worker de Stockfish (tests). Si lanza, se pasa directamente al plan B. */
  createWorker?: () => Worker;
  /** Fábrica del motor de plan B (por defecto, `BotEngine`). */
  createFallback?: () => ThinkingEngine;
  loadTimeoutMs?: number;
  hangGraceMs?: number;
  maxMoveMs?: number;
}

type Timer = ReturnType<typeof setTimeout>;

interface Pending {
  req: BotThinkRequest;
  startedAt: number;
  /** Jugadas legales (UCI) de la posición, para validar `bestmove`. */
  legal: Set<string>;
  /** La búsqueda está ahora mismo en Stockfish. */
  searching: boolean;
  /** La está resolviendo el motor de plan B. */
  delegated: boolean;
  watchdog: Timer | null;
  depth: number;
  nodes: number;
  scoreCp: number;
  mateIn: number | null;
  resolve: (result: BotThinkResult) => void;
  reject: (error: Error) => void;
}

function abortError(): Error {
  const error = new Error('Búsqueda cancelada.');
  error.name = 'AbortError';
  return error;
}

/** URL absoluta del motor, respetando la subruta en la que se sirve la app (GitHub Pages, APK…). */
export function stockfishUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  const href = typeof location !== 'undefined' ? location.href : 'http://localhost/';
  return new URL(`${base.endsWith('/') ? base : `${base}/`}${STOCKFISH_SCRIPT}`, href).href;
}

function defaultCreateWorker(): Worker {
  if (typeof Worker === 'undefined') throw new Error('Sin Web Workers.');
  if (typeof WebAssembly !== 'object') throw new Error('Sin WebAssembly.');
  return new Worker(stockfishUrl());
}

/** Comando UCI `position` para la petición. */
export function positionCommand(req: Pick<BotThinkRequest, 'moves' | 'startFen'>): string {
  const head = req.startFen !== undefined ? `position fen ${req.startFen.trim()}` : 'position startpos';
  return req.moves.length > 0 ? `${head} moves ${req.moves.join(' ')}` : head;
}

/** Tiempo de búsqueda para Stockfish según el reloj (misma gestión que el motor propio, con tope propio). */
export function stockfishMoveTime(clockMs: number, incMs: number, maxMoveMs = STOCKFISH_MAX_MOVE_MS): number {
  const plan = planTime(5, clockMs, incMs);
  return Math.max(MIN_MOVE_MS, Math.round(Math.min(plan.hardMs, maxMoveMs)));
}

export class StockfishEngine {
  private readonly createWorker: () => Worker;
  private readonly createFallback: () => ThinkingEngine;
  private readonly loadTimeoutMs: number;
  private readonly hangGraceMs: number;
  private readonly maxMoveMs: number;
  private worker: Worker | null = null;
  private fallback: ThinkingEngine | null = null;
  private loadTimer: Timer | null = null;
  private statusValue: StockfishStatus = 'loading';
  private readonly listeners = new Set<(status: StockfishStatus) => void>();
  private pending: Pending | null = null;
  /** `bestmove` que llegarán de búsquedas canceladas con `stop` y que hay que ignorar. */
  private staleBestmoves = 0;
  /** Última posición enviada (para mandar `ucinewgame` cuando empieza otra partida). */
  private lastFen: string | undefined;
  private lastMoves: string[] | null = null;
  private disposed = false;

  constructor(opts: StockfishEngineOptions = {}) {
    this.createWorker = opts.createWorker ?? defaultCreateWorker;
    this.createFallback = opts.createFallback ?? (() => new BotEngine());
    this.loadTimeoutMs = opts.loadTimeoutMs ?? STOCKFISH_LOAD_TIMEOUT_MS;
    this.hangGraceMs = opts.hangGraceMs ?? STOCKFISH_HANG_GRACE_MS;
    this.maxMoveMs = opts.maxMoveMs ?? STOCKFISH_MAX_MOVE_MS;
    // Empieza a cargar ya: la descarga corre durante la intro de la partida.
    this.boot();
  }

  get status(): StockfishStatus {
    return this.statusValue;
  }

  /** true si Stockfish no está disponible y juega el motor propio (nivel 4) en su lugar. */
  get usingFallback(): boolean {
    return this.statusValue === 'fallback';
  }

  /** Avisa de cada cambio de estado; llama enseguida con el estado actual. Devuelve la baja. */
  onStatus(listener: (status: StockfishStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.statusValue);
    return () => this.listeners.delete(listener);
  }

  think(req: BotThinkRequest): Promise<BotThinkResult> {
    if (this.disposed) return Promise.reject(new Error('El motor del bot ya está cerrado.'));
    if (this.pending) this.cancel();

    let legal: Set<string>;
    try {
      const { board } = loadPosition(req.startFen, req.moves);
      legal = new Set(board.legalMoves().map(BD.moveToUci));
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error(String(err)));
    }
    if (legal.size === 0) return Promise.reject(new Error('No hay jugadas legales: la partida ya ha terminado.'));

    return new Promise<BotThinkResult>((resolve, reject) => {
      const pending: Pending = {
        req,
        startedAt: performance.now(),
        legal,
        searching: false,
        delegated: false,
        watchdog: null,
        depth: 0,
        nodes: 0,
        scoreCp: 0,
        mateIn: null,
        resolve,
        reject,
      };
      this.pending = pending;
      if (this.statusValue === 'ready') this.startSearch(pending);
      else if (this.statusValue === 'fallback') this.runFallback(pending);
      // 'loading': espera; al llegar `readyok` (o el plan B) se lanza.
    });
  }

  /** Cancela la búsqueda en curso (su promesa se rechaza con AbortError). */
  cancel(): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    if (pending.watchdog) clearTimeout(pending.watchdog);
    pending.watchdog = null;
    if (pending.searching && this.worker) {
      // Stockfish contestará con un `bestmove` que ya no nos interesa.
      this.staleBestmoves++;
      this.send('stop');
    }
    if (pending.delegated) this.fallback?.cancel();
    pending.reject(abortError());
  }

  dispose(): void {
    if (this.disposed) return;
    this.cancel();
    this.disposed = true;
    this.dropWorker();
    this.fallback?.dispose();
    this.fallback = null;
    this.listeners.clear();
  }

  // ── Arranque ────────────────────────────────────────────────────────────

  private boot(): void {
    let worker: Worker;
    try {
      worker = this.createWorker();
    } catch (err) {
      console.warn('[stockfish] no se puede crear el worker; juega el motor propio', err);
      this.switchToFallback();
      return;
    }
    this.worker = worker;
    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (this.worker !== worker) return;
      const data = event.data;
      if (typeof data !== 'string') return;
      for (const line of data.split('\n')) {
        const trimmed = line.trim();
        if (trimmed !== '') this.onLine(trimmed);
      }
    };
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault?.();
      if (this.worker !== worker) return;
      console.warn('[stockfish] error en el worker; juega el motor propio', event.message);
      this.switchToFallback();
    };
    worker.onmessageerror = () => {
      if (this.worker === worker) this.switchToFallback();
    };
    this.loadTimer = setTimeout(() => {
      this.loadTimer = null;
      if (this.statusValue !== 'loading') return;
      console.warn('[stockfish] no arrancó a tiempo; juega el motor propio');
      this.switchToFallback();
    }, this.loadTimeoutMs);
    this.send('uci');
  }

  private onLine(line: string): void {
    if (line === 'uciok') {
      this.send(`setoption name Hash value ${HASH_MB}`);
      this.send('isready');
      return;
    }
    if (line === 'readyok') {
      if (this.statusValue !== 'loading') return;
      if (this.loadTimer) clearTimeout(this.loadTimer);
      this.loadTimer = null;
      this.setStatus('ready');
      const pending = this.pending;
      if (pending && !pending.searching && !pending.delegated) this.startSearch(pending);
      return;
    }
    if (line.startsWith('info ')) {
      this.onInfo(line);
      return;
    }
    if (line.startsWith('bestmove')) this.onBestmove(line);
  }

  // ── Búsqueda ────────────────────────────────────────────────────────────

  private startSearch(pending: Pending): void {
    // El reloj del bot corre mientras se esperaba a que Stockfish cargara.
    const waited = performance.now() - pending.startedAt;
    const clock = Math.max(0, pending.req.clockMs - waited);
    const movetime = stockfishMoveTime(clock, pending.req.incMs, this.maxMoveMs);
    const fen = pending.req.startFen?.trim();
    if (!this.continuesLastGame(fen, pending.req.moves)) this.send('ucinewgame');
    this.lastFen = fen;
    this.lastMoves = [...pending.req.moves];
    this.send(positionCommand(pending.req));
    this.send(`go movetime ${movetime}`);
    pending.searching = true;
    pending.watchdog = setTimeout(() => {
      pending.watchdog = null;
      if (this.pending !== pending || !pending.searching) return;
      console.warn('[stockfish] no contesta; juega el motor propio');
      pending.searching = false;
      this.switchToFallback();
    }, movetime + this.hangGraceMs);
  }

  private continuesLastGame(fen: string | undefined, moves: readonly string[]): boolean {
    const last = this.lastMoves;
    if (!last || fen !== this.lastFen || moves.length < last.length) return false;
    for (let i = 0; i < last.length; i++) if (last[i] !== moves[i]) return false;
    return true;
  }

  private onInfo(line: string): void {
    const pending = this.pending;
    if (!pending || !pending.searching || this.staleBestmoves > 0) return;
    const t = line.split(/\s+/);
    for (let i = 1; i < t.length - 1; i++) {
      const key = t[i];
      if (key === 'depth') pending.depth = Number(t[i + 1]) || pending.depth;
      else if (key === 'nodes') pending.nodes = Number(t[i + 1]) || pending.nodes;
      else if (key === 'score') {
        const kind = t[i + 1];
        const value = Number(t[i + 2]);
        if (!Number.isFinite(value)) continue;
        if (kind === 'cp') {
          pending.scoreCp = value;
          pending.mateIn = null;
        } else if (kind === 'mate') {
          pending.mateIn = value;
          pending.scoreCp = value > 0 ? 30_000 - value : -30_000 - value;
        }
      } else if (key === 'pv') break;
    }
  }

  private onBestmove(line: string): void {
    if (this.staleBestmoves > 0) {
      this.staleBestmoves--;
      return;
    }
    const pending = this.pending;
    if (!pending || !pending.searching) return;
    pending.searching = false;
    if (pending.watchdog) clearTimeout(pending.watchdog);
    pending.watchdog = null;
    const uci = line.split(/\s+/)[1] ?? '';
    if (!pending.legal.has(uci)) {
      // Respuesta rara (o «(none)»): esta jugada la resuelve el plan B, sin abandonar Stockfish.
      console.warn(`[stockfish] bestmove inesperado "${uci}"; esta jugada la hace el motor propio`);
      this.runFallback(pending);
      return;
    }
    const { board } = loadPosition(pending.req.startFen, pending.req.moves);
    const move = toMoveInput(board.findUci(uci));
    const elapsed = performance.now() - pending.startedAt;
    this.pending = null;
    pending.resolve({
      move,
      uci,
      scoreCp: pending.scoreCp,
      mateIn: pending.mateIn,
      depth: pending.depth,
      nodes: pending.nodes,
      searchMs: elapsed,
      elapsedMs: elapsed,
    });
  }

  // ── Plan B ──────────────────────────────────────────────────────────────

  private switchToFallback(): void {
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
    this.dropWorker();
    if (this.disposed) return;
    const pending = this.pending;
    if (this.statusValue !== 'fallback') this.setStatus('fallback');
    if (pending && !pending.delegated && this.pending === pending) {
      if (pending.watchdog) clearTimeout(pending.watchdog);
      pending.watchdog = null;
      pending.searching = false;
      this.runFallback(pending);
    }
  }

  private runFallback(pending: Pending): void {
    let engine: ThinkingEngine;
    try {
      engine = this.fallback ??= this.createFallback();
    } catch (err) {
      this.pending = null;
      pending.reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    pending.delegated = true;
    const waited = performance.now() - pending.startedAt;
    const req: BotThinkRequest = { ...pending.req, level: FALLBACK_LEVEL, clockMs: Math.max(0, pending.req.clockMs - waited) };
    engine.think(req).then(
      (result) => {
        if (this.pending !== pending) return;
        this.pending = null;
        pending.resolve({ ...result, elapsedMs: performance.now() - pending.startedAt });
      },
      (err: unknown) => {
        if (this.pending !== pending) return;
        this.pending = null;
        pending.reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  }

  // ── Utilidades ──────────────────────────────────────────────────────────

  private setStatus(status: StockfishStatus): void {
    this.statusValue = status;
    for (const listener of [...this.listeners]) {
      try {
        listener(status);
      } catch (err) {
        console.error('[stockfish] error en un oyente de estado', err);
      }
    }
  }

  private send(command: string): void {
    const worker = this.worker;
    if (!worker) return;
    try {
      worker.postMessage(command);
    } catch (err) {
      console.warn('[stockfish] no se pudo hablar con el worker', err);
      // Se difiere: `send` puede llamarse desde mitad de otra operación.
      setTimeout(() => {
        if (this.worker === worker) this.switchToFallback();
      }, 0);
    }
  }

  private dropWorker(): void {
    const worker = this.worker;
    if (!worker) return;
    this.worker = null;
    this.staleBestmoves = 0;
    this.lastMoves = null;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    try {
      worker.postMessage('quit');
    } catch {
      // Da igual: se termina igualmente.
    }
    try {
      worker.terminate();
    } catch {
      // Ya no lo usamos.
    }
  }
}

/** Motor del bot para un nivel: Stockfish en el 5, el motor propio en los demás. */
export function createBotEngine(level: BotLevel): BotEngine | StockfishEngine {
  return level === 5 ? new StockfishEngine() : new BotEngine();
}
