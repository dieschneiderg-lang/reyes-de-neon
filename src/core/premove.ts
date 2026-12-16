/**
 * Filtro geométrico de premoves. Archivo interno de `core` (no se reexporta).
 *
 * Un premove se guarda sin saber cómo quedará el tablero, así que no se puede validar del todo.
 * Pero sí se puede descartar lo que NUNCA será legal: una torre en diagonal, un caballo en línea recta…
 * La regla es la forma del movimiento de la pieza sobre un tablero vacío, sin mirar qué hay en medio ni en
 * el destino (eso puede cambiar con la jugada del rival: una pieza propia capturada deja sitio para recapturar).
 *
 * Garantía: toda jugada legal pasa este filtro. Nunca rechaza un premove que pudiera llegar a jugarse.
 */
import type { Piece, Square } from '../shared/types';

export function isPremoveShape(piece: Piece, from: Square, to: Square): boolean {
  const df = to.charCodeAt(0) - from.charCodeAt(0);
  const dr = to.charCodeAt(1) - from.charCodeAt(1);
  const adf = Math.abs(df);
  const adr = Math.abs(dr);
  if (adf === 0 && adr === 0) return false;

  const diagonal = adf === adr;
  const straight = adf === 0 || adr === 0;

  switch (piece.type) {
    case 'n':
      return (adf === 1 && adr === 2) || (adf === 2 && adr === 1);
    case 'b':
      return diagonal;
    case 'r':
      return straight;
    case 'q':
      return diagonal || straight;
    case 'k': {
      if (adf <= 1 && adr <= 1) return true;
      // Enroque: el rey salta dos columnas desde su casilla inicial.
      return adr === 0 && adf === 2 && from === (piece.color === 'w' ? 'e1' : 'e8');
    }
    case 'p': {
      const forward = piece.color === 'w' ? 1 : -1;
      if (dr === forward) return adf <= 1; // avance o captura (también al paso)
      // Paso doble, solo desde la fila de salida.
      return adf === 0 && dr === 2 * forward && from[1] === (piece.color === 'w' ? '2' : '7');
    }
  }
}
