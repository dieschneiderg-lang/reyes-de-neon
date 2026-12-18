/**
 * Encaje del tablero CLÁSICO (2D plano, visto desde arriba) en su lienzo. Lógica pura, con tests.
 *
 * El tablero es un cuadrado perfecto centrado que ocupa el lado menor del lienzo. Para que las
 * piezas y las líneas salgan nítidas, el lado de cada casilla es un número ENTERO de píxeles de
 * dispositivo y la esquina del tablero cae en un píxel de dispositivo exacto.
 */
import type { Color, Square } from '../../shared/types';
import { screenToSquare, squareToScreen } from '../board/geometry';

export interface ClassicRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export class ClassicGeometry {
  orientation: Color = 'w';
  /** Lienzo en px CSS. */
  width = 0;
  height = 0;
  dpr = 1;
  /** Lado de una casilla en px de dispositivo (entero). */
  sqDev = 0;
  /** Esquina superior izquierda del tablero en px de dispositivo (enteros). */
  xDev = 0;
  yDev = 0;

  layout(w: number, h: number, dpr: number): void {
    this.width = Math.max(0, w);
    this.height = Math.max(0, h);
    this.dpr = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
    const wDev = Math.round(this.width * this.dpr);
    const hDev = Math.round(this.height * this.dpr);
    this.sqDev = Math.max(0, Math.floor(Math.min(wDev, hDev) / 8));
    const size = this.sqDev * 8;
    this.xDev = Math.floor((wDev - size) / 2);
    this.yDev = Math.floor((hDev - size) / 2);
  }

  /** Lado de una casilla en px CSS. */
  get sq(): number {
    return this.sqDev / this.dpr;
  }

  /** Lado del tablero en px CSS. */
  get size(): number {
    return this.sq * 8;
  }

  /** Esquina del tablero en px CSS. */
  get x(): number {
    return this.xDev / this.dpr;
  }

  get y(): number {
    return this.yDev / this.dpr;
  }

  /** Casilla bajo un punto en px CSS (null fuera del tablero). */
  squareAt(px: number, py: number): Square | null {
    if (!(this.sqDev > 0)) return null;
    const dx = px * this.dpr - this.xDev;
    const dy = py * this.dpr - this.yDev;
    const size = this.sqDev * 8;
    if (dx < 0 || dy < 0 || dx >= size || dy >= size) return null;
    return screenToSquare(Math.floor(dx / this.sqDev), Math.floor(dy / this.sqDev), this.orientation);
  }

  /** Rectángulo de una casilla en px de dispositivo (enteros). */
  squareRectDev(sq: Square): ClassicRect {
    const { col, row } = squareToScreen(sq, this.orientation);
    return { x: this.xDev + col * this.sqDev, y: this.yDev + row * this.sqDev, width: this.sqDev, height: this.sqDev };
  }

  /** Rectángulo de una casilla en px CSS relativos al lienzo. */
  squareRect(sq: Square): ClassicRect {
    const r = this.squareRectDev(sq);
    const k = 1 / this.dpr;
    return { x: r.x * k, y: r.y * k, width: r.width * k, height: r.height * k };
  }
}
