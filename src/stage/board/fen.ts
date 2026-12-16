/**
 * Lectura mínima de FEN: a la arena solo le interesa DÓNDE está cada pieza (el primer campo).
 * No valida reglas: eso es cosa de `core`.
 */
import { FILES, RANKS, type Color, type PieceType, type Position, type Square } from '../../shared/types';

const PIECE_CHARS = 'pnbrqk';

/** Convierte el campo de piezas de un FEN en un mapa casilla → pieza. Ignora lo que no entienda. */
export function parseFenPlacement(fen: string): Position {
  const position: Position = {};
  const placement = fen.trim().split(/\s+/)[0] ?? '';
  const rows = placement.split('/');
  for (let r = 0; r < rows.length && r < 8; r++) {
    const rank = RANKS[7 - r];
    let file = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') {
        file += ch.charCodeAt(0) - 48;
        continue;
      }
      const lower = ch.toLowerCase();
      if (PIECE_CHARS.includes(lower) && file < 8) {
        const color: Color = ch === lower ? 'b' : 'w';
        position[(FILES[file] + rank) as Square] = { color, type: lower as PieceType };
      }
      file++;
    }
  }
  return position;
}

/** Campo de piezas de un FEN a partir de un mapa casilla → pieza (para depurar y comparar). */
export function toFenPlacement(position: Position): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '';
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const piece = position[(FILES[f] + RANKS[r]) as Square];
      if (!piece) {
        empty++;
        continue;
      }
      if (empty) {
        row += empty;
        empty = 0;
      }
      row += piece.color === 'w' ? piece.type.toUpperCase() : piece.type;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join('/');
}
