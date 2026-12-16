/**
 * Mensajes entre el hilo principal (bot.ts) y el Web Worker (worker.ts), y la función que
 * los atiende. Está separada del worker para poder probarla en Node sin un Worker real.
 */
import { type BotThinkRequest, runSearch, type SearchOutcome, type SearchPositionLimits } from './think';

export interface ThinkMessage {
  type: 'think';
  id: number;
  req: BotThinkRequest;
  /** Solo datos clonables: semilla y topes. */
  limits: Pick<SearchPositionLimits, 'maxMs' | 'maxDepth' | 'maxNodes' | 'seed' | 'useBook'>;
  /**
   * Instante (Date.now()) en el que la búsqueda debe haber terminado. Descuenta lo que el
   * mensaje haya tardado en llegar o lo que el worker tardase en arrancar.
   */
  deadline?: number;
}

export type WorkerRequest = ThinkMessage;

export interface ReadyMessage {
  type: 'ready';
}
export interface ResultMessage {
  type: 'result';
  id: number;
  outcome: SearchOutcome;
}
export interface ErrorMessage {
  type: 'error';
  id: number;
  message: string;
}

export type WorkerResponse = ReadyMessage | ResultMessage | ErrorMessage;

/** Tiempo mínimo de búsqueda aunque el plazo ya esté encima (siempre hay que devolver jugada). */
const MIN_SEARCH_MS = 2;

export function handleRequest(message: WorkerRequest): WorkerResponse {
  try {
    const limits: SearchPositionLimits = { ...message.limits };
    if (message.deadline !== undefined) {
      const remaining = Math.max(MIN_SEARCH_MS, message.deadline - Date.now());
      limits.maxMs = Math.min(limits.maxMs ?? Infinity, remaining);
    }
    return { type: 'result', id: message.id, outcome: runSearch(message.req, limits) };
  } catch (err) {
    return { type: 'error', id: message.id, message: err instanceof Error ? err.message : String(err) };
  }
}

/** Calienta el compilador JIT con un par de búsquedas cortas para que la primera jugada no sea lenta. */
export function warmUp(): void {
  try {
    const base = { moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'], clockMs: 60_000, incMs: 0 };
    runSearch({ ...base, level: 4 }, { maxNodes: 6000, seed: 1, useBook: false });
    runSearch({ ...base, level: 2 }, { maxNodes: 3000, seed: 1, useBook: false });
  } catch {
    // Calentar es opcional: si falla, la primera búsqueda real dirá por qué.
  }
}
