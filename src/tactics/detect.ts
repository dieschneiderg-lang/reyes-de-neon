/**
 * Orquesta los detectores y aplica las reglas de convivencia entre tácticas.
 */
import { sortByIntensity } from '../shared/tactics';
import type { TacticEvent } from '../shared/tactics';
import { Analysis } from './analysis';
import type { TacticContext } from './analysis';
import { detectAttacks } from './detect-attacks';
import { classifyMate, detectChecks, detectPerpetual, detectSpecial, stalemateEvent } from './detect-checks';
import { detectLines } from './detect-lines';
import { detectMaterial } from './detect-material';
import { detectPawns, detectStyle } from './detect-style';

/** Detección sin red de seguridad: puede lanzar si los datos de entrada están corruptos. */
export function detectTacticsUnsafe(ctx: TacticContext): TacticEvent[] {
  const a = Analysis.create(ctx);
  if (!a) return [];
  const special = detectSpecial(a);
  const inCheck = a.checkers.length > 0;
  const noReplies = a.legalAfter().length === 0;
  const reason = ctx.result?.reason;

  // ── La partida ha terminado: solo se celebra el final (y la jugada especial, si la hubo) ──
  if (ctx.move.isCheckmate || reason === 'checkmate' || (inCheck && noReplies)) {
    return inCheck ? sortByIntensity([classifyMate(a), ...special]) : special;
  }
  if (reason === 'stalemate' || (!inCheck && noReplies)) {
    return sortByIntensity([stalemateEvent(a), ...special]);
  }
  if (ctx.result) {
    const perpetual = reason === 'threefold' ? detectPerpetual(a) : null;
    return sortByIntensity(perpetual ? [perpetual, ...special] : special);
  }

  // ── La partida sigue ──
  const attacks = detectAttacks(a);
  const lines = detectLines(a, attacks.usedLines);
  const checks = detectChecks(a, attacks.kingTargeted || lines.kingTargeted);
  const material = detectMaterial(a);
  const pawns = detectPawns(a);
  const style = detectStyle(a);

  // A igualdad de intensidad se respeta este orden: jaques, ataques, líneas, material y el resto.
  return sortByIntensity([...checks, ...attacks.events, ...lines.events, ...material, ...special, ...pawns, ...style]);
}
