/**
 * Azar sembrable del motor. Todo lo «aleatorio» del bot (ruido de evaluación, despistes,
 * variedad de aperturas, retardo humano) sale de aquí para que los tests sean deterministas.
 */

/** Mezcla de 32 bits (finalizador de MurmurHash3). Devuelve un entero sin signo. */
export function mix32(x: number): number {
  let h = x | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Combina varios enteros en una sola semilla de 32 bits. */
export function mixSeed(...parts: number[]): number {
  let h = 0x9e3779b9;
  for (const p of parts) h = mix32(h ^ mix32((p | 0) + 0x7f4a7c15));
  return h >>> 0;
}

/** Hash de una cadena (FNV-1a) para derivar semillas de listas de jugadas. */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Número en [0, 1) determinado solo por los enteros que recibe (sin estado). */
export function hash01(...parts: number[]): number {
  return mixSeed(...parts) / 4294967296;
}

/** Semilla impredecible para cuando nadie fija una. */
export function randomSeed(): number {
  return (Math.random() * 4294967296) >>> 0;
}

export interface Rng {
  /** Uniforme en [0, 1). */
  next(): number;
  /** Entero uniforme en [0, n). */
  int(n: number): number;
  /** Normal estándar (media 0, desviación 1). */
  gauss(): number;
}

/** Generador mulberry32: pequeño, rápido y suficiente para decisiones de juego. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n: number) => Math.floor(next() * n),
    gauss: () => {
      // Box–Muller; se evita log(0).
      const u = Math.max(next(), 1e-12);
      const v = next();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
  };
}
