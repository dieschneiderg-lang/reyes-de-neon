/**
 * Utilidades de guardado comunes a los entrenadores (finales y aperturas): acceso seguro a localStorage y un
 * almacén JSON versionado que relee antes de cada cambio (por si otra pestaña escribió) y nunca lanza.
 */
import type { StorageLike } from '../practice/progress';

export type { StorageLike };

export function detectLocalStorage(): StorageLike | null {
  try {
    const c = (globalThis as { localStorage?: Partial<StorageLike> | null }).localStorage;
    if (c && typeof c.getItem === 'function' && typeof c.setItem === 'function' && typeof c.removeItem === 'function') return c as StorageLike;
  } catch {
    // Sin acceso: en memoria.
  }
  return null;
}

export interface VersionedStoreOptions {
  /** Sin indicar: localStorage si existe. null: solo memoria. */
  storage?: StorageLike | null;
  key?: string;
  now?: () => number;
}

/** Almacén genérico: `load` convierte texto (o null) en estado válido; `save` lo serializa. */
export class VersionedStore<S> {
  protected state: S;
  protected readonly now: () => number;
  private readonly storage: StorageLike | null;
  private readonly key: string;
  private saved: string | null;
  private readonly listeners = new Set<(s: S) => void>();

  constructor(
    defaultKey: string,
    private readonly load: (raw: string | null, now: number) => S,
    private readonly save: (s: S) => string,
    opts: VersionedStoreOptions = {},
  ) {
    this.storage = opts.storage === undefined ? detectLocalStorage() : opts.storage;
    this.key = opts.key ?? defaultKey;
    this.now = opts.now ?? Date.now;
    this.saved = this.read();
    this.state = this.load(this.saved, this.now());
  }

  get(): S {
    return this.state;
  }

  subscribe(fn: (s: S) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  protected update(fn: (s: S) => S): void {
    const raw = this.read();
    if (raw !== this.saved) {
      this.saved = raw;
      this.state = this.load(raw, this.now());
    }
    const next = fn(this.state);
    if (next === this.state) return;
    this.state = next;
    this.persist();
    for (const l of this.listeners) {
      try {
        l(next);
      } catch (err) {
        console.error('[training] error en un suscriptor', err);
      }
    }
  }

  private read(): string | null {
    try {
      return this.storage?.getItem(this.key) ?? null;
    } catch {
      return this.saved ?? null;
    }
  }

  private persist(): void {
    if (!this.storage) return;
    const text = this.save(this.state);
    if (text === this.saved) return;
    try {
      this.storage.setItem(this.key, text);
      this.saved = text;
    } catch {
      // Lleno o bloqueado: seguimos en memoria.
    }
  }
}

export function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

export function int(x: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : fallback;
}
