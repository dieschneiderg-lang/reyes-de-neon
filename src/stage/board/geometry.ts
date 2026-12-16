/**
 * Geometría del tablero: conversión casilla ↔ pantalla. Lógica pura (sin DOM), con tests.
 *
 * Tres sistemas de coordenadas:
 *  1. TABLERO  (bx, by): independiente de la orientación. bx = columnas (a = 0 … h = 7), by = filas
 *     (fila 1 = 0 … fila 8 = 7). El CENTRO de una casilla es (columna + 0.5, fila + 0.5).
 *     Las entidades guardan su posición así: girar el tablero no las descoloca.
 *  2. PANTALLA en casillas (u, v): origen en la esquina superior izquierda del tablero, u hacia la
 *     derecha y v hacia abajo, 1 unidad = 1 casilla. Depende de la orientación.
 *  3. PÍXELES CSS relativos al contenedor: (u, v) × tamaño de casilla.
 */
import { FILES, RANKS, type Color, type Square } from '../../shared/types';

/** Columna de la casilla: a = 0 … h = 7. */
export function fileOf(sq: Square): number {
  return sq.charCodeAt(0) - 97;
}

/** Fila de la casilla: '1' = 0 … '8' = 7. */
export function rankOf(sq: Square): number {
  return sq.charCodeAt(1) - 49;
}

export function squareAt(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7 || !Number.isInteger(file) || !Number.isInteger(rank)) return null;
  return (FILES[file] + RANKS[rank]) as Square;
}

/** Tablero → pantalla (en casillas). */
export function boardToScreenX(bx: number, orientation: Color): number {
  return orientation === 'w' ? bx : 8 - bx;
}

export function boardToScreenY(by: number, orientation: Color): number {
  return orientation === 'w' ? 8 - by : by;
}

/** Pantalla (en casillas) → tablero. La transformación es su propia inversa. */
export function screenToBoardX(u: number, orientation: Color): number {
  return orientation === 'w' ? u : 8 - u;
}

export function screenToBoardY(v: number, orientation: Color): number {
  return orientation === 'w' ? 8 - v : v;
}

/** Columna y fila EN PANTALLA (0 = izquierda / arriba) de una casilla. */
export function squareToScreen(sq: Square, orientation: Color): { col: number; row: number } {
  const f = fileOf(sq);
  const r = rankOf(sq);
  return orientation === 'w' ? { col: f, row: 7 - r } : { col: 7 - f, row: r };
}

export function screenToSquare(col: number, row: number, orientation: Color): Square | null {
  return orientation === 'w' ? squareAt(col, 7 - row) : squareAt(7 - col, row);
}

/** Rectángulo de una casilla en px CSS relativos a la esquina superior izquierda del tablero. */
export function squareRectPx(
  sq: Square,
  orientation: Color,
  boardSize: number,
): { x: number; y: number; width: number; height: number } {
  const { col, row } = squareToScreen(sq, orientation);
  const s = boardSize / 8;
  return { x: col * s, y: row * s, width: s, height: s };
}

/** Casilla bajo un punto (px CSS relativos al tablero), o null si cae fuera. */
export function pointToSquare(x: number, y: number, orientation: Color, boardSize: number): Square | null {
  if (!(boardSize > 0) || x < 0 || y < 0 || x >= boardSize || y >= boardSize) return null;
  const s = boardSize / 8;
  return screenToSquare(Math.floor(x / s), Math.floor(y / s), orientation);
}

/** Centro de una casilla en coordenadas de TABLERO. */
export function squareCenter(sq: Square): { bx: number; by: number } {
  return { bx: fileOf(sq) + 0.5, by: rankOf(sq) + 0.5 };
}

/** Casilla cuyo interior contiene el punto de tablero (bx, by), o null. */
export function boardPointToSquare(bx: number, by: number): Square | null {
  return squareAt(Math.floor(bx), Math.floor(by));
}

/** Distancia entre dos casillas, en casillas (euclídea). */
export function squareDistance(a: Square, b: Square): number {
  return Math.hypot(fileOf(a) - fileOf(b), rankOf(a) - rankOf(b));
}
