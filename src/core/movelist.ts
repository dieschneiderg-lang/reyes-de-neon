/**
 * Frontera con chess.js: listado de jugadas legales. Archivo interno de `core` (no se reexporta).
 *
 * La API pública `moves({ verbose: true })` construye un objeto `Move` por jugada, y cada uno recalcula
 * todas las jugadas legales (para la SAN) y dos FEN: del orden de 1 ms por posición en un portátil y
 * varias veces más en un móvil. El generador interno `_moves()` devuelve lo mismo unas 25 veces más rápido.
 *
 * `_moves()` es privado, así que no nos fiamos a ciegas: la primera vez se compara su resultado con el de
 * la API pública en varias posiciones de sondeo (con enroques, coronaciones y captura al paso). Si no
 * coincide —por ejemplo, tras actualizar chess.js—, se usa la API pública y todo sigue funcionando, solo más lento.
 */
import { Chess } from 'chess.js';
import { FILES, RANKS, START_FEN, moveToUci } from '../shared/types';
import type { MoveInput, PromotionPiece, Square } from '../shared/types';

/** Forma de una jugada interna de chess.js: casillas en coordenadas 0x88 (fila 0 = la octava). */
interface RawMove {
  from: number;
  to: number;
  promotion?: PromotionPiece;
}

/** La parte privada de chess.js que usamos. Se accede con un cast: en sus tipos `_moves` no tiene firma. */
interface ChessInternals {
  _moves(opts?: { square?: Square }): RawMove[];
}

function squareOf(index: number): Square {
  return (FILES[index & 0xf] + RANKS[7 - (index >> 4)]) as Square;
}

function listInternal(chess: Chess, square?: Square): MoveInput[] {
  const raw = (chess as unknown as ChessInternals)._moves(square ? { square } : undefined);
  const out: MoveInput[] = [];
  for (const m of raw) {
    const move: MoveInput = { from: squareOf(m.from), to: squareOf(m.to) };
    if (m.promotion) move.promotion = m.promotion;
    out.push(move);
  }
  return out;
}

function listPublic(chess: Chess, square?: Square): MoveInput[] {
  const moves = square ? chess.moves({ verbose: true, square }) : chess.moves({ verbose: true });
  return moves.map((m) => {
    const move: MoveInput = { from: m.from, to: m.to };
    if (m.promotion) move.promotion = m.promotion as PromotionPiece;
    return move;
  });
}

/** Posiciones de sondeo: entre todas ejercitan cada tipo de jugada, con los dos bandos. */
const PROBE_FENS: readonly string[] = [
  START_FEN,
  // Blancas: enroques a ambos lados, coronaciones con y sin captura, captura al paso.
  'r3k2r/1P4P1/8/3pP3/8/8/8/R3K2R w KQkq d6 0 1',
  // Negras: lo mismo, en espejo.
  'r3k2r/8/8/8/3Pp3/8/1p4p1/R3K2R b KQkq d3 0 1',
  // Rey en jaque: solo valen las jugadas que lo resuelven.
  '4k3/8/8/8/7b/8/3P4/4K3 w - - 0 1',
];

function signature(moves: MoveInput[]): string {
  return moves.map(moveToUci).sort().join(' ');
}

function probe(): boolean {
  try {
    for (const fen of PROBE_FENS) {
      const chess = new Chess(fen);
      const expected = listPublic(chess);
      if (expected.length === 0) return false;
      if (signature(listInternal(chess)) !== signature(expected)) return false;
      for (const from of new Set(expected.map((m) => m.from))) {
        if (signature(listInternal(chess, from)) !== signature(listPublic(chess, from))) return false;
      }
      // El sondeo no debe dejar rastro en la posición.
      if (chess.fen() !== new Chess(fen).fen()) return false;
    }
    return true;
  } catch {
    return false;
  }
}

let internalOk: boolean | null = null;

/** true si se está usando el generador interno (rápido) de chess.js; false si se cayó a la API pública. */
export function usesInternalGenerator(): boolean {
  if (internalOk === null) internalOk = probe();
  return internalOk;
}

/** Jugadas legales del bando que mueve (de toda la posición o de una casilla), una entrada por pieza de coronación. */
export function listLegalMoves(chess: Chess, square?: Square): MoveInput[] {
  return usesInternalGenerator() ? listInternal(chess, square) : listPublic(chess, square);
}

/** Solo para tests: la lista calculada con la API pública, sea cual sea el camino activo. */
export function listLegalMovesPublic(chess: Chess, square?: Square): MoveInput[] {
  return listPublic(chess, square);
}
