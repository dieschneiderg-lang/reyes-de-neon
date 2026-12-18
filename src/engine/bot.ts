/**
 * Fachada del bot para el hilo principal.
 *
 * Manda la búsqueda a un Web Worker para no congelar la interfaz, añade el «retardo humano»
 * y permite cancelar. Si no se puede crear el Worker (o se cuelga), cae a buscar en el hilo
 * principal con un presupuesto muy corto: el bot siempre contesta.
 */
import type { ThinkMessage, WorkerResponse } from './protocol';
import { hash01, randomSeed } from './rng';
import { type BotThinkRequest, type BotThinkResult, runSearch, type SearchOutcome } from './think';
import { humanDelayMs, planTime, type TimePlan } from './timeman';

export interface BotEngineOptions {
  /** Fábrica del worker (para tests o empaquetados especiales). Si lanza, se usa el plan B. */
  createWorker?: () => Worker;
  /** true = sin retardo humano: responde en cuanto termina de buscar. */
  noDelay?: boolean;
  /** Semilla: con la misma semilla y las mismas peticiones, las mismas jugadas. */
  seed?: number;
}

/** Tope de la búsqueda cuando toca hacerla en el hilo principal. */
const FALLBACK_MAX_MS = 120;
/** Fallos de worker (cuelgues) que se toleran antes de quedarse en el plan B para siempre. */
const MAX_WORKER_STRIKES = 2;
const SALT_DELAY = 0xde1a;

type Timer = ReturnType<typeof setTimeout>;

interface Pending {
  id: number;
  req: BotThinkRequest;
  plan: TimePlan;
  seed: number;
  startedAt: number;
  /** La búsqueda está ahora mismo en el worker (cancelar = terminarlo). */
  inWorker: boolean;
  watchdog: Timer | null;
  timer: Timer | null;
  resolve: (result: BotThinkResult) => void;
  reject: (error: Error) => void;
}

function abortError(): Error {
  const error = new Error('Búsqueda cancelada.');
  error.name = 'AbortError';
  return error;
}

function defaultCreateWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
}

export class BotEngine {
  private readonly createWorker: (() => Worker) | undefined;
  private readonly noDelay: boolean;
  private readonly seed: number | undefined;
  private worker: Worker | null = null;
  private workerUnavailable = false;
  private workerStrikes = 0;
  private pending: Pending | null = null;
  private lastId = 0;
  private disposed = false;

  constructor(opts: BotEngineOptions = {}) {
    this.createWorker = opts.createWorker;
    this.noDelay = opts.noDelay === true;
    this.seed = opts.seed;
    // Se crea ya: así el worker carga y calienta mientras empieza la partida.
    this.ensureWorker();
  }

  /**
   * Pide una jugada. Rechaza con un Error de `name === 'AbortError'` si se cancela, y con un
   * Error normal si la posición no tiene jugadas legales o la petición no es válida.
   * Una petición nueva cancela la que estuviera en curso.
   */
  think(req: BotThinkRequest): Promise<BotThinkResult> {
    if (this.disposed) return Promise.reject(new Error('El motor del bot ya está cerrado.'));
    if (this.pending) this.cancel();

    return new Promise<BotThinkResult>((resolve, reject) => {
      const plan = planTime(req.level, req.clockMs, req.incMs);
      const pending: Pending = {
        id: ++this.lastId,
        req,
        plan,
        // Con semilla fija el resultado depende solo de la posición; sin ella, cada vez cambia.
        seed: this.seed ?? randomSeed(),
        startedAt: performance.now(),
        inWorker: false,
        watchdog: null,
        timer: null,
        resolve,
        reject,
      };
      this.pending = pending;

      const worker = this.ensureWorker();
      if (!worker) {
        this.runOnMainThread(pending);
        return;
      }
      const message: ThinkMessage = {
        type: 'think',
        id: pending.id,
        req,
        limits: { seed: pending.seed, maxMs: plan.hardMs },
        deadline: Date.now() + plan.hardMs,
      };
      try {
        worker.postMessage(message);
      } catch {
        this.dropWorker(true);
        this.runOnMainThread(pending);
        return;
      }
      pending.inWorker = true;
      // Si el worker no contesta a tiempo (colgado, sin cargar…) no se espera eternamente.
      const grace = Math.min(2000, Math.max(250, req.clockMs * 0.1));
      pending.watchdog = setTimeout(() => {
        pending.watchdog = null;
        if (this.pending !== pending) return;
        this.workerStrikes++;
        this.dropWorker(this.workerStrikes >= MAX_WORKER_STRIKES);
        this.runOnMainThread(pending);
      }, plan.hardMs + grace);
    });
  }

  /** Cancela la búsqueda en curso (su promesa se rechaza con AbortError). */
  cancel(): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    this.clearTimers(pending);
    if (pending.inWorker) {
      // Lo único fiable para parar una búsqueda síncrona: terminar el worker y crear otro.
      this.dropWorker(false);
      if (!this.disposed) this.ensureWorker();
    }
    pending.reject(abortError());
  }

  /** Cancela lo pendiente y libera el worker. El objeto ya no se puede usar. */
  dispose(): void {
    this.disposed = true;
    this.cancel();
    this.dropWorker(true);
  }

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (this.workerUnavailable || this.disposed) return null;
    let worker: Worker | null = null;
    try {
      worker = this.createWorker ? this.createWorker() : defaultCreateWorker();
    } catch {
      worker = null;
    }
    if (!worker) {
      this.workerUnavailable = true;
      return null;
    }
    const created = worker;
    created.onmessage = (event: MessageEvent<WorkerResponse>) => this.onWorkerMessage(created, event.data);
    created.onerror = (event: ErrorEvent) => {
      // Fallo de carga o error no capturado: este entorno no nos deja usar el worker.
      event.preventDefault?.();
      this.onWorkerFailure(created);
    };
    created.onmessageerror = () => this.onWorkerFailure(created);
    this.worker = created;
    return created;
  }

  private dropWorker(forGood: boolean): void {
    if (forGood) this.workerUnavailable = true;
    const worker = this.worker;
    if (!worker) return;
    this.worker = null;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    try {
      worker.terminate();
    } catch {
      // Da igual: ya no lo usamos.
    }
  }

  private onWorkerFailure(worker: Worker): void {
    if (worker !== this.worker) return;
    this.dropWorker(true);
    const pending = this.pending;
    if (pending && pending.inWorker) {
      if (pending.watchdog) clearTimeout(pending.watchdog);
      pending.watchdog = null;
      this.runOnMainThread(pending);
    }
  }

  private onWorkerMessage(worker: Worker, message: WorkerResponse): void {
    if (worker !== this.worker || message.type === 'ready') return;
    const pending = this.pending;
    if (!pending || message.id !== pending.id || !pending.inWorker) return;
    pending.inWorker = false;
    this.workerStrikes = 0;
    if (message.type === 'result') this.finish(pending, message.outcome);
    else this.fail(pending, new Error(message.message));
  }

  /** Plan B: buscar aquí mismo, poco rato y tras ceder el hilo para que la interfaz pinte. */
  private runOnMainThread(pending: Pending): void {
    pending.inWorker = false;
    pending.timer = setTimeout(() => {
      pending.timer = null;
      if (this.pending !== pending) return;
      try {
        const outcome = runSearch(pending.req, {
          maxMs: Math.min(FALLBACK_MAX_MS, pending.plan.hardMs),
          seed: pending.seed,
        });
        this.finish(pending, outcome);
      } catch (err) {
        this.fail(pending, err instanceof Error ? err : new Error(String(err)));
      }
    }, 0);
  }

  private finish(pending: Pending, outcome: SearchOutcome): void {
    if (this.pending !== pending) return;
    this.clearTimers(pending);
    const { hints, ...result } = outcome;
    const deliver = (): void => {
      pending.timer = null;
      if (this.pending !== pending) return;
      this.pending = null;
      pending.resolve({ ...result, elapsedMs: performance.now() - pending.startedAt });
    };
    let wait = 0;
    if (!this.noDelay) {
      const target = humanDelayMs(
        pending.plan,
        pending.req.clockMs,
        pending.req.oppClockMs,
        hints,
        hash01(pending.seed, SALT_DELAY, pending.req.moves.length),
        pending.req.pace === 'long' ? 'long' : 'flash',
      );
      wait = target - (performance.now() - pending.startedAt);
    }
    if (wait >= 1) pending.timer = setTimeout(deliver, wait);
    else deliver();
  }

  private fail(pending: Pending, error: Error): void {
    if (this.pending !== pending) return;
    this.pending = null;
    this.clearTimers(pending);
    pending.reject(error);
  }

  private clearTimers(pending: Pending): void {
    if (pending.watchdog) clearTimeout(pending.watchdog);
    if (pending.timer) clearTimeout(pending.timer);
    pending.watchdog = null;
    pending.timer = null;
  }
}
