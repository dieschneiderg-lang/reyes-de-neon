/**
 * Peones (pasado, séptima) y detalles de estilo (fianchetto, columna abierta, torre en séptima).
 */
import type { TacticEvent } from '../shared/tactics';
import type { Analysis } from './analysis';
import { KING, PAWN, fileOf, makePiece, rankOf, relRank, sideOf, typeOf } from './board';
import type { Board, Side } from './board';

/** ¿El peón de `s` no tiene peones rivales por delante ni en su columna ni en las vecinas? */
export function isPassedPawn(b: Board, s: number, side: Side): boolean {
  const enemyPawn = makePiece(PAWN, side === 0 ? 1 : 0);
  const f = fileOf(s);
  const step = side === 0 ? 1 : -1;
  for (let r = rankOf(s) + step; r >= 0 && r <= 7; r += step) {
    for (let ff = f - 1; ff <= f + 1; ff++) {
      if (ff < 0 || ff > 7) continue;
      if (b.sq[r * 8 + ff] === enemyPawn) return false;
    }
  }
  return true;
}

function isOpenFile(b: Board, file: number): boolean {
  for (let r = 0; r < 8; r++) if (typeOf(b.sq[r * 8 + file]) === PAWN) return false;
  return true;
}

export function detectPawns(a: Analysis): TacticEvent[] {
  const out: TacticEvent[] = [];
  const { move, after, before, me, to, from } = a;
  const movedPawn = move.piece === 'p' && !move.promotion;

  if (movedPawn && relRank(to, me) === 7 && a.oppCaptureGain(to) <= 0) {
    out.push(a.event('peon-septima', 3, { actor: to }));
  }

  // Candidatos a peón pasado: el que se ha movido y, si cayó un peón rival, los vecinos de su columna.
  const candidates: number[] = [];
  if (movedPawn) candidates.push(to);
  if (move.captured === 'p' && a.capSq >= 0) {
    const myPawn = makePiece(PAWN, me);
    const cf = fileOf(a.capSq);
    for (let s = 0; s < 64; s++) {
      if (after.sq[s] !== myPawn || s === to) continue;
      if (Math.abs(fileOf(s) - cf) <= 1) candidates.push(s);
    }
  }
  let best = -1;
  for (const s of candidates) {
    if (!isPassedPawn(after, s, me)) continue;
    if (isPassedPawn(before, s === to ? from : s, me)) continue;
    if (a.oppCaptureGain(s) > 0) continue;
    if (best < 0 || relRank(s, me) > relRank(best, me)) best = s;
  }
  if (best >= 0) {
    out.push(a.event('peon-pasado', relRank(best, me) >= 6 ? 3 : 2, { actor: best }));
  }
  return out;
}

export function detectStyle(a: Analysis): TacticEvent[] {
  const out: TacticEvent[] = [];
  const { move, after, before, me, opp, to, from } = a;
  const sq = after.sq;

  // Fianchetto: alfil a g2/b2 (g7/b7) con su peón de caballo un paso por delante, de salida.
  if (move.piece === 'b' && move.ply <= 24 && relRank(to, me) === 2 && (fileOf(to) === 1 || fileOf(to) === 6)) {
    const pawnSq = to + (me === 0 ? 8 : -8);
    if (sq[pawnSq] === makePiece(PAWN, me)) {
      out.push(a.event('fianchetto', 1, { actor: to, partner: pawnSq }));
    }
  }

  // Torre que llega (por su pie o enrocando) a una columna sin peones.
  const rook = move.piece === 'r' ? to : a.rookTo;
  const rookOrigin = move.piece === 'r' ? from : a.rookFrom;
  if (rook >= 0 && rookOrigin >= 0 && fileOf(rook) !== fileOf(rookOrigin)) {
    if (isOpenFile(after, fileOf(rook)) && !isOpenFile(before, fileOf(rookOrigin)) && a.oppCaptureGain(rook) <= 0) {
      const f = fileOf(rook);
      out.push(
        a.event('columna-abierta', 1, {
          actor: rook,
          lines: [[me === 0 ? f : 56 + f, me === 0 ? 56 + f : f]],
        }),
      );
    }
  }

  // Torre en séptima: hay peones rivales que barrer o el rey está encerrado en la octava.
  if (move.piece === 'r' && relRank(to, me) === 7 && relRank(from, me) !== 7 && a.oppCaptureGain(to) <= 0) {
    const targets: number[] = [];
    const rank = rankOf(to);
    for (let f = 0; f < 8; f++) {
      const p = sq[rank * 8 + f];
      if (p !== 0 && sideOf(p) === opp && typeOf(p) === PAWN) targets.push(rank * 8 + f);
    }
    const kingOnEighth = relRank(a.oppKing, me) === 8;
    if (targets.length > 0 || kingOnEighth) {
      if (kingOnEighth && typeOf(sq[a.oppKing]) === KING) targets.unshift(a.oppKing);
      out.push(a.event('torre-septima', 2, { actor: to, targets }));
    }
  }
  return out;
}
