/**
 * Registro de personajes: qué rig usa cada pieza. Para sustituir un personaje provisional basta
 * con cambiar su archivo (`characters/<pieza>.ts`); este registro no cambia.
 */
import type { PieceType } from '../../shared/types';
import type { RigDef } from '../rig/types';
import { BISHOP_RIG } from './bishop';
import { KING_RIG } from './king';
import { KNIGHT_RIG } from './knight';
import { PAWN_RIG } from './pawn';
import { QUEEN_RIG } from './queen';
import { ROOK_RIG } from './rook';

export const RIGS: Readonly<Record<PieceType, RigDef>> = {
  p: PAWN_RIG,
  n: KNIGHT_RIG,
  b: BISHOP_RIG,
  r: ROOK_RIG,
  q: QUEEN_RIG,
  k: KING_RIG,
};

export function rigFor(piece: PieceType): RigDef {
  return RIGS[piece];
}
