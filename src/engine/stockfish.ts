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
import {
  createStockfishWorker,
  infoScoreCp,
  parseBestmove,
  parseUciInfo,
  parseUciSpinOption,
  positionCommand,
  uciLines,
  type UciSpinOption,
} from './uci';

export { positionCommand, STOCKFISH_SCRIPT, stockfishUrl } from './uci';
/** Tiempo máximo para que Stockfish cargue y conteste `readyok`. */
export const STOCKFISH_LOAD_TIMEOUT_MS = 8_000;
/** Margen sobre `movetime` antes de dar a Stockfish por colgado en una jugada. */
export const STOCKFISH_HANG_GRACE_MS = 2_500;
/**
 * Tope de tiempo por jugada en relámpago (1–3 min). En ritmos largos el tope lo pone `planTime`
 * (hasta `LONG_THINK_CAP_MS[5]`); este valor solo se usa si se pasa como `maxMoveMs`.
 */
export const STOCKFISH_MAX_MOVE_MS = 1_200;
/**
 * Con fuerza limitada (`elo`), Stockfish elige su jugada «débil» a poca profundidad y pensar más no le
 * da fuerza: solo gasta batería. Este tope deja una pausa natural sin hacer esperar.
 */
export const STOCKFISH_ELO_MAX_MOVE_MS = 1_500;
/** Rango de `UCI_Elo` de Stockfish 19 por si el motor no lo anuncia (lo normal es leerlo de `uci`). */
export const STOCKFISH_ELO_RANGE: Readonly<{ min: number; max: number }> = Object.freeze({ min: 1320, max: 3190 });
const MIN_MOVE_MS = 10;
/** Tabla hash pequeña: pensada para móviles modestos. */
const HASH_MB = 16;
/** Nivel del motor propio que sustituye a Stockfish. */
const FALLBACK_LEVEL: BotLevel = 4;

/**
 * Nivel del motor propio que sustituye a un Stockfish con Elo limitado si este no arranca: el más
 * cercano según la calibración (`BOT_ELO` de meta: nivel 2 ≈ 1500, nivel 3 ≈ 2650; el corte va en el
 * punto medio). No se importa de meta para no cruzar módulos.
 */
export function fallbackLevelForElo(elo: number): BotLevel {
  if (!Number.isFinite(elo)) return FALLBACK_LEVEL;
  if (elo < 1125) return 1;
  if (elo < 2075) return 2;
  return 3;
}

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
  /** Tope de tiempo por jugada. Por defecto lo decide `planTime` según el reloj (más en ritmos largos). */
  maxMoveMs?: number;
  /**
   * Fuerza limitada: Elo objetivo (escala de Stockfish, `UCI_LimitStrength` + `UCI_Elo`). Se ajusta al
   * rango que anuncia el motor (1320–3190 en Stockfish 19). Sin `elo`, juega a tope.
   */
  elo?: number;
  /** Nivel del motor propio de plan B. Por defecto: 4 a tope, o `fallbackLevelForElo(elo)`. */
  fallbackLevel?: BotLevel;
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

/**
 * Tiempo de búsqueda para Stockfish según el reloj (misma gestión que el motor propio: 1,2 s de tope en
 * relámpago y hasta 8 s en ritmos largos). `maxMoveMs` lo recorta aún más.
 */
export function stockfishMoveTime(clockMs: number, incMs: number, maxMoveMs = Infinity): number {
  const plan = planTime(5, clockMs, incMs);
  return Math.max(MIN_MOVE_MS, Math.round(Math.min(plan.hardMs, maxMoveMs)));
}

/** Ajusta un Elo pedido al rango del motor (entero). */
export function clampElo(elo: number, range: { min: number; max: number } = STOCKFISH_ELO_RANGE): number {
  if (!Number.isFinite(elo)) return range.max;
  return Math.round(Math.min(range.max, Math.max(range.min, elo)));
}

export class StockfishEngine {
  private readonly createWorker: () => Worker;
  private readonly createFallback: () => ThinkingEngine;
  private readonly loadTimeoutMs: number;
  private readonly hangGraceMs: number;
  private readonly maxMoveMs: number;
  private readonly targetElo: number | null;
  private readonly fallbackLevel: BotLevel;
  /** Opción `UCI_Elo` tal y como la anuncia el motor (null hasta `uciok`, o si no la tiene). */
  private eloOption: UciSpinOption | null = null;
  private appliedElo: number | null = null;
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
    this.createWorker = opts.createWorker ?? createStockfishWorker;
    this.createFallback = opts.createFallback ?? (() => new BotEngine());
    this.loadTimeoutMs = opts.loadTimeoutMs ?? STOCKFISH_LOAD_TIMEOUT_MS;
    this.hangGraceMs = opts.hangGraceMs ?? STOCKFISH_HANG_GRACE_MS;
    this.targetElo = opts.elo !== undefined && Number.isFinite(opts.elo) ? opts.elo : null;
    this.maxMoveMs = opts.maxMoveMs ?? (this.targetElo !== null ? STOCKFISH_ELO_MAX_MOVE_MS : Infinity);
    this.fallbackLevel = opts.fallbackLevel ?? (this.targetElo !== null ? fallbackLevelForElo(this.targetElo) : FALLBACK_LEVEL);
    // Empieza a cargar ya: la descarga corre durante la intro de la partida.
    this.boot();
  }

  get status(): StockfishStatus {
    return this.statusValue;
  }

  /** true si Stockfish no está disponible y juega el motor propio en su lugar. */
  get usingFallback(): boolean {
    return this.statusValue === 'fallback';
  }

  /** Elo pedido (null = a tope). */
  get requestedElo(): number | null {
    return this.targetElo;
  }

  /**
   * Elo con el que juega de verdad Stockfish (ajustado al rango del motor), o null si juega a tope o
   * aún no ha arrancado. Con el plan B activo no significa nada: mira `usingFallback`.
   */
  get elo(): number | null {
    return this.appliedElo;
  }

  /** Nivel del motor propio que juega si Stockfish falla. */
  get fallbackBotLevel(): BotLevel {
    return this.fallbackLevel;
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
      for (const line of uciLines(event.data)) {
        if (this.worker !== worker) return;
        this.onLine(line);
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
    if (line.startsWith('option ')) {
      const option = parseUciSpinOption(line);
      if (option?.name === 'UCI_Elo') this.eloOption = option;
      return;
    }
    if (line === 'uciok') {
      if (this.statusValue !== 'loading') return;
      this.send(`setoption name Hash value ${HASH_MB}`);
      if (this.targetElo !== null) {
        if (!this.eloOption) {
          // Sin `UCI_Elo` jugaría a tope: mejor el motor propio a un nivel parecido.
          console.warn('[stockfish] el motor no admite UCI_Elo; juega el motor propio');
          this.switchToFallback();
          return;
        }
        const elo = clampElo(this.targetElo, this.eloOption);
        this.send('setoption name UCI_LimitStrength value true');
        this.send(`setoption name UCI_Elo value ${elo}`);
        this.appliedElo = elo;
      }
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
    const info = parseUciInfo(line);
    if (!info || info.multipv !== 1) return;
    if (info.depth) pending.depth = info.depth;
    if (info.nodes) pending.nodes = info.nodes;
    const score = infoScoreCp(info);
    if (score !== null) {
      pending.scoreCp = score;
      pending.mateIn = info.mate;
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
    const uci = parseBestmove(line) ?? '';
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
    const req: BotThinkRequest = { ...pending.req, level: this.fallbackLevel, clockMs: Math.max(0, pending.req.clockMs - waited) };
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
    this.appliedElo = null;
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

/**
 * Bot de Stockfish con fuerza limitada por Elo (o a tope sin `elo`). Misma interfaz que `BotEngine`;
 * el `level` de las peticiones solo se usa para la gestión de tiempo. Si Stockfish no arranca, juega
 * el motor propio al nivel `fallbackLevelForElo(elo)` y avisa por `onStatus('fallback')`.
 *
 *   const bot = createStockfishBot({ elo: 1800 });
 *   const { move } = await bot.think({ moves, level: 5, clockMs, incMs });
 */
export function createStockfishBot(opts: StockfishEngineOptions = {}): StockfishEngine {
  return new StockfishEngine(opts);
}

/**
 * Elo de Stockfish (escala `UCI_Elo`) de los bots intermedios 6–10. Son el Elo nominal del bot (meta
 * los usa tal cual en `BOT_ELO`). No se importa de meta para no cruzar módulos.
 */
export const STOCKFISH_LEVEL_ELO: Readonly<Partial<Record<BotLevel, number>>> = Object.freeze({
  6: 1400,
  7: 1600,
  8: 1800,
  9: 2000,
  10: 2200,
});

/** ¿Este nivel lo juega Stockfish (a tope o limitado)? Sirve para avisar de la descarga. */
export function isStockfishLevel(level: BotLevel): boolean {
  return level === 5 || STOCKFISH_LEVEL_ELO[level] !== undefined;
}

/**
 * Motor del bot para un nivel: Stockfish a tope en el 5, Stockfish con Elo limitado en el 6–10 (plan B:
 * el motor propio al nivel más parecido) y el motor propio en el 1–4.
 */
export function createBotEngine(level: BotLevel): BotEngine | StockfishEngine {
  if (level === 5) return new StockfishEngine();
  const elo = STOCKFISH_LEVEL_ELO[level];
  if (elo !== undefined) return createStockfishBot({ elo });
  return new BotEngine();
}
