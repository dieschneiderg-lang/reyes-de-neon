/** Deslizamiento de piezas del tablero clásico: lógica pura (con tests). */

/** Duración del deslizamiento de una jugada (ms). Rápido, como en un tablero de torneo online. */
export const SLIDE_MS = 140;

/** Progreso 0–1 (con salida suave) de un deslizamiento que lleva `elapsed` ms de `duration`. */
export function slideProgress(elapsed: number, duration: number): number {
  if (!(duration > 0) || elapsed >= duration) return 1;
  if (elapsed <= 0) return 0;
  const t = elapsed / duration;
  // outCubic
  const u = 1 - t;
  return 1 - u * u * u;
}
