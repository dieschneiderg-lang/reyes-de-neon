/**
 * Sesión UCI propia del análisis: un worker de Stockfish SOLO para analizar (nunca el del bot de la
 * partida en curso). Arranca bajo demanda, hace una búsqueda cada vez (las demás esperan en cola),
 * vigila que el motor conteste y, si se cuelga o muere, lo tira y arranca otro en la siguiente búsqueda.
 */
import { createStockfishWorker, parseBestmove, parseUciInfo, uciLines, type UciInfo } from '../engine/uci';

type Timer = ReturnType<typeof setTimeout>;

export interface EngineSessionOptions {
  createWorker?: () => Worker;
  /** Tiempo máximo para que el motor cargue y conteste `readyok`. */
  loadTimeoutMs?: number;
  /** Tabla hash en MB (pequeña: móviles). */
  hashMb?: number;
}

export interface SearchSpec {
  /** Comando `position …` completo. */
  position: string;
  /** Comando `go …` completo. */
  go: string;
  /** Opciones a fijar antes de la búsqueda (`setoption name K value V`). Solo se mandan si cambian. */
  options?: Record<string, string | number | boolean>;
  /** Cada línea `info` de búsqueda (con o sin pv). */
  onInfo?: (info: UciInfo) => void;
  /** Sin `bestmove` pasado este tiempo desde el `go`, el motor se da por colgado (null = sin límite). */
  timeoutMs: number | null;
}

export interface SearchDone {
  /** null si no hay jugadas (mate o ahogado). */
  bestmove: string | null;
  /** true si la búsqueda acabó por `stop`. */
  stopped: boolean;
}

export interface SearchHandle {
  done: Promise<SearchDone>;
  /** Pide al motor que acabe ya (contesta con su mejor jugada hasta el momento). */
  stop(): void;
}

export class EngineError extends Error {
  constructor(
    message: string,
    readonly kind: 'load' | 'timeout' | 'crash' | 'disposed',
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

interface Active {
  spec: SearchSpec;
  stopped: boolean;
  watchdog: Timer | null;
  resolve: (done: SearchDone) => void;
  reject: (err: Error) => void;
}

export class EngineSession {
  private readonly createWorker: () => Worker;
  private readonly loadTimeoutMs: number;
  private readonly hashMb: number;
  private worker: Worker | null = null;
  private booting: Promise<void> | null = null;
  private bootDone: (() => void) | null = null;
  private bootFail: ((err: Error) => void) | null = null;
  private loadTimer: Timer | null = null;
  private options = new Map<string, string>();
  private active: Active | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private disposed = false;

  constructor(opts: EngineSessionOptions = {}) {
    this.createWorker = opts.createWorker ?? createStockfishWorker;
    this.loadTimeoutMs = opts.loadTimeoutMs ?? 10_000;
    this.hashMb = opts.hashMb ?? 16;
  }

  /** Arranca el motor si hace falta. Rechaza con EngineError('load') si no carga. */
  ready(): Promise<void> {
    if (this.disposed) return Promise.reject(new EngineError('El análisis ya está cerrado.', 'disposed'));
    if (this.worker && !this.booting) return Promise.resolve();
    if (this.booting) return this.booting;
    const booting = new Promise<void>((resolve, reject) => {
      this.bootDone = resolve;
      this.bootFail = reject;
    });
    this.booting = booting;
    // Que un fallo de arranque sin nadie esperando no salga como «unhandled rejection».
    booting.catch(() => undefined);
    let worker: Worker;
    try {
      worker = this.createWorker();
    } catch (err) {
      this.failBoot(new EngineError(`No se puede crear el motor: ${err instanceof Error ? err.message : String(err)}`, 'load'));
      return booting;
    }
    this.worker = worker;
    this.options.clear();
    worker.onmessage = (event: MessageEvent<unknown>) => {
      for (const line of uciLines(event.data)) {
        if (this.worker !== worker) return;
        this.onLine(line);
      }
    };
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault?.();
      if (this.worker === worker) this.crash(new EngineError(`El motor ha fallado: ${event.message ?? ''}`.trim(), 'crash'));
    };
    worker.onmessageerror = () => {
      if (this.worker === worker) this.crash(new EngineError('Mensaje ilegible del motor.', 'crash'));
    };
    this.loadTimer = setTimeout(() => {
      this.loadTimer = null;
      if (this.booting) this.crash(new EngineError('El motor no arrancó a tiempo.', 'load'));
    }, this.loadTimeoutMs);
    this.send('uci');
    return booting;
  }

  /**
   * Lanza una búsqueda. Si hay otra en curso, espera a que acabe (llama a su `stop` si quieres que sea ya).
   * `done` rechaza con EngineError si el motor no carga, se cuelga o muere (el siguiente `search` arranca otro).
   */
  search(spec: SearchSpec): SearchHandle {
    let handle: Active | null = null;
    let stopEarly = false;
    const run = async (): Promise<SearchDone> => {
      await this.ready();
      if (this.disposed) throw new EngineError('El análisis ya está cerrado.', 'disposed');
      return new Promise<SearchDone>((resolve, reject) => {
        const active: Active = { spec, stopped: stopEarly, watchdog: null, resolve, reject };
        handle = active;
        this.active = active;
        if (spec.options) {
          for (const [name, raw] of Object.entries(spec.options)) {
            const value = String(raw);
            if (this.options.get(name) === value) continue;
            this.options.set(name, value);
            this.send(`setoption name ${name} value ${value}`);
          }
        }
        this.send(spec.position);
        this.send(spec.go);
        if (active.stopped) this.send('stop');
        if (spec.timeoutMs !== null) {
          active.watchdog = setTimeout(() => {
            active.watchdog = null;
            if (this.active === active) this.crash(new EngineError('El motor no contesta.', 'timeout'));
          }, spec.timeoutMs);
        }
      });
    };
    const done = this.queue.then(run, run);
    this.queue = done.catch(() => undefined);
    return {
      done,
      stop: () => {
        const active = handle;
        if (!active) {
          stopEarly = true;
          return;
        }
        if (active.stopped || this.active !== active) return;
        active.stopped = true;
        this.send('stop');
      },
    };
  }

  /** Para la búsqueda en curso (si la hay). */
  stopCurrent(): void {
    const active = this.active;
    if (!active || active.stopped) return;
    active.stopped = true;
    this.send('stop');
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.crash(new EngineError('El análisis ya está cerrado.', 'disposed'));
  }

  // ── Interno ───────────────────────────────────────────────────────────

  private onLine(line: string): void {
    if (line === 'uciok') {
      this.send(`setoption name Hash value ${this.hashMb}`);
      this.send('isready');
      return;
    }
    if (line === 'readyok') {
      if (!this.booting) return;
      if (this.loadTimer) clearTimeout(this.loadTimer);
      this.loadTimer = null;
      const done = this.bootDone;
      this.booting = null;
      this.bootDone = null;
      this.bootFail = null;
      done?.();
      return;
    }
    const active = this.active;
    if (!active) return;
    if (line.startsWith('info ')) {
      const info = parseUciInfo(line);
      if (info) active.spec.onInfo?.(info);
      return;
    }
    if (line.startsWith('bestmove')) {
      const best = parseBestmove(line);
      if (active.watchdog) clearTimeout(active.watchdog);
      this.active = null;
      active.resolve({ bestmove: best && best !== '(none)' ? best : null, stopped: active.stopped });
    }
  }

  private failBoot(err: Error): void {
    const fail = this.bootFail;
    this.bootDone = null;
    this.bootFail = null;
    this.booting = null;
    fail?.(err);
  }

  /** Tira el worker y falla lo pendiente. La próxima búsqueda arranca otro. */
  private crash(err: EngineError): void {
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
    const worker = this.worker;
    this.worker = null;
    if (worker) {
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
    this.options.clear();
    if (this.booting) this.failBoot(err);
    const active = this.active;
    this.active = null;
    if (active) {
      if (active.watchdog) clearTimeout(active.watchdog);
      active.reject(err);
    }
  }

  private send(command: string): void {
    const worker = this.worker;
    if (!worker) return;
    try {
      worker.postMessage(command);
    } catch {
      // Se difiere: `send` puede llamarse desde mitad de otra operación.
      setTimeout(() => {
        if (this.worker === worker) this.crash(new EngineError('No se puede hablar con el motor.', 'crash'));
      }, 0);
    }
  }
}
