/**
 * Encaje del tablero dentro del lienzo y conversión TABLERO ↔ px CSS. Lógica pura (con tests).
 *
 * El tablero ocupa el ancho disponible y deja arriba un margen (TOP_MARGIN_SQ casillas) para
 * que las cabezas de la última fila no se corten. Ver `geometry.ts` para los sistemas de coordenadas.
 *
 * Coordenadas de EFECTO (FxPoint): (bx, by) del tablero + `h`, altura sobre el CENTRO de la
 * casilla medida en casillas hacia ARRIBA de la pantalla. Los pies de un personaje están en h = FEET_H.
 */
import type { Color, Square } from '../../shared/types';
import { boardToScreenX, boardToScreenY, screenToBoardX, screenToBoardY, squareCenter, squareToScreen } from './geometry';

/** Margen superior reservado para las cabezas, en casillas. */
export const TOP_MARGIN_SQ = 0.42;
/** Altura (h) de los pies respecto al centro de la casilla: un poco por debajo del centro. */
export const FEET_H = -0.36;
/** Casillas por unidad de rig (100 unidades ≈ 1,05 casillas: sobresalen un 25–35 % por arriba). */
export const RIG_TO_SQ = 1.05 / 100;

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export class BoardView {
  orientation: Color = 'w';
  /** Tamaño del lienzo en px CSS. */
  width = 0;
  height = 0;
  /** Esquina superior izquierda del tablero y su lado, en px CSS. */
  x = 0;
  y = 0;
  size = 0;
  /** Lado de una casilla en px CSS. */
  sq = 0;
  /** Grosor del marco en px CSS. */
  frame = 0;

  /** Recalcula el encaje para un lienzo de w × h px CSS. */
  layout(w: number, h: number): void {
    this.width = Math.max(0, w);
    this.height = Math.max(0, h);
    const frame = Math.max(3, Math.min(w, h) * 0.012);
    const top = TOP_MARGIN_SQ / 8;
    const size = Math.max(0, Math.min(w - 2 * frame, (h - 2 * frame) / (1 + top)));
    this.size = size;
    this.sq = size / 8;
    this.frame = frame;
    this.x = (w - size) / 2;
    // El bloque «margen + tablero» se centra en vertical.
    const block = size * (1 + top);
    this.y = (h - block) / 2 + size * top;
  }

  /** Punto de efecto → px CSS. */
  toCss(bx: number, by: number, h: number, out: Point): Point {
    out.x = this.x + boardToScreenX(bx, this.orientation) * this.sq;
    out.y = this.y + (boardToScreenY(by, this.orientation) - h) * this.sq;
    return out;
  }

  /** px CSS → punto del tablero (sin altura). */
  cssToBoard(x: number, y: number, out: { bx: number; by: number }): { bx: number; by: number } {
    const s = this.sq || 1;
    out.bx = screenToBoardX((x - this.x) / s, this.orientation);
    out.by = screenToBoardY((y - this.y) / s, this.orientation);
    return out;
  }

  /** Casilla bajo un punto en px CSS, o null. */
  squareAt(x: number, y: number): Square | null {
    if (!(this.sq > 0)) return null;
    const u = (x - this.x) / this.sq;
    const v = (y - this.y) / this.sq;
    if (u < 0 || v < 0 || u >= 8 || v >= 8) return null;
    const col = Math.floor(u);
    const row = Math.floor(v);
    const file = this.orientation === 'w' ? col : 7 - col;
    const rank = this.orientation === 'w' ? 7 - row : row;
    return (String.fromCharCode(97 + file) + String(rank + 1)) as Square;
  }

  /** Rectángulo de una casilla en px CSS relativos al lienzo. */
  squareRect(sq: Square): Rect {
    const { col, row } = squareToScreen(sq, this.orientation);
    return { x: this.x + col * this.sq, y: this.y + row * this.sq, width: this.sq, height: this.sq };
  }

  /** Centro de una casilla en px CSS. */
  squareCenterCss(sq: Square, out: Point): Point {
    const c = squareCenter(sq);
    return this.toCss(c.bx, c.by, 0, out);
  }

  /** +1 si avanzar en X del tablero va hacia la derecha de la pantalla; −1 si no. */
  get screenSignX(): number {
    return this.orientation === 'w' ? 1 : -1;
  }
}
