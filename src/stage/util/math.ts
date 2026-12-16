/** Utilidades numéricas de la arena. Sin dependencias y sin DOM. */

export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Suavizado exponencial independiente de los fps: acerca `cur` a `target` con la «rapidez» dada (1/s). */
export function approach(cur: number, target: number, speed: number, dtSec: number): number {
  return cur + (target - cur) * (1 - Math.exp(-speed * dtSec));
}

/**
 * Generador pseudoaleatorio determinista (mulberry32). La arena no usa Math.random para nada
 * que afecte a la lógica o a los tests: cada sistema tiene su propia semilla.
 */
export class Rng {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0 || 0x9e3779b9;
  }

  /** Número en [0, 1). */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }

  /** −1 o 1. */
  sign(): number {
    return this.next() < 0.5 ? -1 : 1;
  }
}

/** Ruido suave y barato en [−1, 1] a partir del tiempo (suma de senos inconmensurables). */
export function wobble(t: number, seed: number): number {
  return (
    Math.sin(t * 1.0 + seed * 12.9898) * 0.5 +
    Math.sin(t * 2.37 + seed * 78.233) * 0.3 +
    Math.sin(t * 4.71 + seed * 37.719) * 0.2
  );
}
