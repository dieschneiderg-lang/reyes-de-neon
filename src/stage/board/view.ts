/**
 * Encaje del ESCENARIO dentro del lienzo y conversión TABLERO ↔ px CSS. Lógica pura (con tests).
 *
 * La cuadrícula de 8 × 8 losas ocupa casi todo el ancho (solo quedan los muros laterales finos,
 * SIDE_SQ casillas por lado). En vertical se reservan como mínimo TOP_MARGIN_SQ casillas arriba
 * (cabezas de la última fila + muro del fondo) y BOTTOM_MIN_SQ abajo (canto de la plataforma).
 * Si el contenedor es más alto, el alto sobrante se reparte en dos bandas de decorado (la base
 * del rival al fondo y la propia delante) hasta un tope; lo que aún sobre queda como vacío
 * repartido arriba y abajo. Las casillas son siempre cuadradas e iguales: nada se deforma.
 * Ver `geometry.ts` para los sistemas de coordenadas.
 *
 * Coordenadas de EFECTO (FxPoint): (bx, by) del tablero + `h`, altura sobre el CENTRO de la
 * casilla medida en casillas hacia ARRIBA de la pantalla. Los pies de un personaje están en h = FEET_H.
 */
import type { Color, Square } from '../../shared/types';
import { boardToScreenX, boardToScreenY, screenToBoardX, screenToBoardY, squareCenter, squareToScreen } from './geometry';

/** Margen superior mínimo (cabezas de la última fila y muro del fondo), en casillas. */
export const TOP_MARGIN_SQ = 0.42;
/** Margen inferior mínimo (canto frontal de la plataforma), en casillas. */
export const BOTTOM_MIN_SQ = 0.2;
/** Grosor de cada muro lateral, en casillas. */
export const SIDE_SQ = 0.14;
/** Tope de cada banda de decorado (incluido su mínimo), en casillas: más allá, vacío. */
export const TOP_BAND_MAX_SQ = 2.1;
export const BOTTOM_BAND_MAX_SQ = 1.7;
/** Parte del alto sobrante que se lleva la banda del fondo (la de delante, el resto). */
const TOP_SHARE = 0.55;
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
  /** Grosor de cada muro lateral en px CSS (antes, del marco; se mantiene el nombre). */
  frame = 0;
  /** Alto de la banda de decorado sobre el tablero (muro del fondo + base rival), px CSS. */
  bandTop = 0;
  /** Alto de la banda bajo el tablero (canto + base propia), px CSS. */
  bandBottom = 0;

  /** Recalcula el encaje para un lienzo de w × h px CSS. */
  layout(w: number, h: number): void {
    this.width = Math.max(0, w);
    this.height = Math.max(0, h);
    const sq = Math.max(0, Math.min(this.width / (8 + 2 * SIDE_SQ), this.height / (8 + TOP_MARGIN_SQ + BOTTOM_MIN_SQ)));
    const size = sq * 8;
    this.sq = sq;
    this.size = size;
    this.frame = sq * SIDE_SQ;
    this.x = (this.width - size) / 2;
    // Alto sobrante → bandas de decorado (con tope) → vacío centrado.
    const extra = Math.max(0, this.height - sq * (8 + TOP_MARGIN_SQ + BOTTOM_MIN_SQ));
    const top = Math.min(TOP_MARGIN_SQ * sq + extra * TOP_SHARE, TOP_BAND_MAX_SQ * sq);
    const bottom = Math.min(BOTTOM_MIN_SQ * sq + extra * (1 - TOP_SHARE), BOTTOM_BAND_MAX_SQ * sq);
    this.bandTop = top;
    this.bandBottom = bottom;
    const rest = Math.max(0, this.height - (top + size + bottom));
    this.y = rest / 2 + top;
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
    // Límites en px (no en casillas): así el borde derecho/inferior es exacto pese al redondeo.
    const dx = x - this.x;
    const dy = y - this.y;
    if (dx < 0 || dy < 0 || x >= this.x + this.size || y >= this.y + this.size) return null;
    const col = Math.min(7, Math.floor(dx / this.sq));
    const row = Math.min(7, Math.floor(dy / this.sq));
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
