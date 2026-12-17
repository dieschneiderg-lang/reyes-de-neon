/**
 * Banco de ejercicios: carga perezosa de los trozos y selección adaptativa (como Lichess).
 *
 *  - Solo se descargan los trozos que cubren la ventana de rating que hace falta; la ventana se
 *    ensancha si no aparece nada (temas raros), hasta cargar todos si hace falta.
 *  - Nunca se repite un ejercicio ya jugado mientras queden otros sin jugar (del tema, si hay tema).
 */
import { parseChunk, parseIndex, type Puzzle, type PuzzleIndex, type PuzzleLoader } from './data';
import type { PuzzleThemeId } from './themes';

/** Ventanas de rating (± alrededor del objetivo) que se prueban en orden. */
export const PICK_WINDOWS: readonly number[] = [100, 200, 400, 800, 1600];

export interface PickOptions {
  /** Rating objetivo (el del jugador más la dificultad). */
  target: number;
  /** null = al azar (cualquier tema). */
  theme: PuzzleThemeId | null;
  /** ¿Ya jugado (resuelto o fallado)? */
  isPlayed: (gi: number) => boolean;
  /** Ejercicios que no se deben ofrecer ahora (el actual, los recientes). */
  exclude?: ReadonlySet<number>;
  random?: () => number;
}

export interface PickResult {
  puzzle: Puzzle;
  /** true si ya no quedaban ejercicios sin jugar (del tema) y se repite uno. */
  repeat: boolean;
}

/** Elige al azar entre los candidatos de `pool` dentro de ±window. Puro: lo usan el banco y los tests. */
export function pickInWindow(pool: readonly Puzzle[], opts: PickOptions, window: number, allowPlayed = false): Puzzle | null {
  const rnd = opts.random ?? Math.random;
  const lo = opts.target - window;
  const hi = opts.target + window;
  const cands: Puzzle[] = [];
  for (const p of pool) {
    if (p.rating < lo || p.rating > hi) continue;
    if (opts.theme && !p.themes.includes(opts.theme)) continue;
    if (opts.exclude?.has(p.gi)) continue;
    if (!allowPlayed && opts.isPlayed(p.gi)) continue;
    cands.push(p);
  }
  if (cands.length === 0) return null;
  return cands[Math.min(cands.length - 1, Math.floor(rnd() * cands.length))];
}

export class PuzzleBank {
  private indexPromise: Promise<PuzzleIndex> | null = null;
  private readonly chunks = new Map<number, Promise<Puzzle[]>>();
  private readonly ready = new Map<number, Puzzle[]>();

  constructor(private readonly loader: PuzzleLoader) {}

  /** El índice (se descarga una vez). */
  index(): Promise<PuzzleIndex> {
    if (!this.indexPromise) {
      this.indexPromise = this.loader('index.json').then(parseIndex);
      // Si falla (sin red y sin caché), se reintenta en la siguiente llamada.
      this.indexPromise.catch(() => {
        this.indexPromise = null;
      });
    }
    return this.indexPromise;
  }

  /** Cuántos trozos hay ya en memoria (para pruebas y diagnóstico). */
  get loadedChunks(): number {
    return this.ready.size;
  }

  private async loadChunk(i: number): Promise<Puzzle[]> {
    let p = this.chunks.get(i);
    if (!p) {
      const idx = await this.index();
      const info = idx.chunks[i];
      if (!info) return [];
      p = this.loader(info.file).then((raw) => {
        const list = parseChunk(raw, info.start);
        this.ready.set(i, list);
        return list;
      });
      p.catch(() => this.chunks.delete(i));
      this.chunks.set(i, p);
    }
    return p;
  }

  /** Carga los trozos cuyo rango toca [lo, hi]. */
  async ensureRange(lo: number, hi: number): Promise<void> {
    const idx = await this.index();
    const wanted: number[] = [];
    idx.chunks.forEach((c, i) => {
      if (c.maxRating >= lo && c.minRating <= hi) wanted.push(i);
    });
    // Si el rango cae fuera de todo (rating extremo), el trozo más cercano.
    if (wanted.length === 0 && idx.chunks.length > 0) {
      wanted.push(hi < idx.chunks[0].minRating ? 0 : idx.chunks.length - 1);
    }
    await Promise.all(wanted.map((i) => this.loadChunk(i)));
  }

  async ensureAll(): Promise<void> {
    const idx = await this.index();
    await Promise.all(idx.chunks.map((_, i) => this.loadChunk(i)));
  }

  /** Precarga en segundo plano los trozos alrededor de un rating (el suyo y los vecinos). */
  prefetch(target: number): void {
    void this.ensureRange(target - 200, target + 200).catch(() => undefined);
  }

  private pool(): Puzzle[] {
    const out: Puzzle[] = [];
    for (const list of this.ready.values()) for (const p of list) out.push(p);
    return out;
  }

  /** Busca un ejercicio por índice global (cargando su trozo). */
  async byGlobalIndex(gi: number): Promise<Puzzle | null> {
    const idx = await this.index();
    const ci = idx.chunks.findIndex((c) => gi >= c.start && gi < c.start + c.count);
    if (ci < 0) return null;
    const list = await this.loadChunk(ci);
    return list.find((p) => p.gi === gi) ?? null;
  }

  /** Elige el siguiente ejercicio. null solo si no hay ninguno del tema pedido. */
  async pick(opts: PickOptions): Promise<PickResult | null> {
    for (const w of PICK_WINDOWS) {
      await this.ensureRange(opts.target - w, opts.target + w);
      const p = pickInWindow(this.pool(), opts, w);
      if (p) return { puzzle: p, repeat: false };
    }
    await this.ensureAll();
    const pool = this.pool();
    const any = pickInWindow(pool, opts, Number.POSITIVE_INFINITY);
    if (any) return { puzzle: any, repeat: false };
    // Todo jugado: se repite (lo más cerca posible del objetivo).
    for (const w of [...PICK_WINDOWS, Number.POSITIVE_INFINITY]) {
      const p = pickInWindow(pool, opts, w, true);
      if (p) return { puzzle: p, repeat: true };
    }
    // Ni repitiendo (p. ej. el único del tema es el excluido): sin exclusiones.
    const last = pickInWindow(pool, { ...opts, exclude: undefined }, Number.POSITIVE_INFINITY, true);
    return last ? { puzzle: last, repeat: true } : null;
  }
}
