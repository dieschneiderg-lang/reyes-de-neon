/**
 * Ataques múltiples: tenedor y familia, ataque doble con dos piezas y ataque descubierto.
 */
import type { TacticEvent, TacticId } from '../shared/tactics';
import type { Analysis, Threat } from './analysis';
import {
  KING,
  KING_GAIN,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  VAL,
  firstPiece,
  oppositeDir,
  seeCapture,
  sideOf,
  slidesAlong,
  typeOf,
} from './board';

export interface AttackResult {
  events: TacticEvent[];
  /** Algún evento ya incluye al rey rival entre sus objetivos. */
  kingTargeted: boolean;
  /** Líneas ya celebradas por una descubierta, como `casilla * 8 + dirección`. */
  usedLines: Set<number>;
}

interface Discovery extends Threat {
  dir: number;
}

/**
 * Piezas propias de largo alcance que la jugada destapa: al quedar libre una casilla
 * (la de origen, o la del peón capturado al paso) pasan a atacar una pieza rival.
 * Solo devuelve amenazas reales y de piezas que no se pierden sin más.
 */
function findDiscoveries(a: Analysis): Discovery[] {
  const out: Discovery[] = [];
  const { after, me, opp, to, rookTo } = a;
  const vacated = [a.from];
  if (a.move.isEnPassant && a.capSq >= 0) vacated.push(a.capSq);
  for (const v of vacated) {
    if (after.sq[v] !== 0) continue;
    for (let d = 0; d < 8; d++) {
      const s = firstPiece(after, v, d);
      if (s < 0 || s === to || s === rookTo) continue;
      const p = after.sq[s];
      if (sideOf(p) !== me || !slidesAlong(typeOf(p), d)) continue;
      const dir = oppositeDir(d);
      const t = firstPiece(after, v, dir);
      if (t < 0 || sideOf(after.sq[t]) !== opp) continue;
      if (out.some((x) => x.attacker === s && x.target === t)) continue;
      let gain = KING_GAIN;
      if (typeOf(after.sq[t]) !== KING) {
        gain = seeCapture(after, s, t);
        if (gain <= 0) continue;
      }
      if (a.oppCaptureGain(s) > 0) continue;
      out.push({ attacker: s, target: t, gain, dir });
    }
  }
  return out;
}

/** Intensidad de un ataque a dos bandas según lo que acabará cayendo (la segunda mejor presa). */
function doubleIntensity(gains: number[]): number {
  const sorted = gains.slice().sort((x, y) => y - x);
  const second = sorted[1] ?? 0;
  if (second <= 1) return 2;
  if (second <= 3) return 3;
  return 4;
}

export function detectAttacks(a: Analysis): AttackResult {
  const { after, to } = a;
  const sq = after.sq;
  const events: TacticEvent[] = [];
  const usedLines = new Set<number>();
  let kingTargeted = false;

  const threats = a.realThreatsFrom(after, to);
  const fresh = threats.filter((t) => !a.wasThreatBefore(t.target));
  // La pieza que ataca no puede perderse ni cambiarse sin más: si el rival la captura
  // sin perder material, el ataque múltiple se evapora.
  const moverSafe = threats.length > 0 && a.oppCaptureGain(to) < 0;
  const discoveries = findDiscoveries(a);

  // ── Una sola pieza ataca a dos o más objetivos reales ──
  let forked = false;
  if (threats.length >= 2 && fresh.length > 0 && moverSafe) {
    const sorted = threats.slice().sort((x, y) => VAL[sq[y.target] & 7] - VAL[sq[x.target] & 7] || y.gain - x.gain);
    const types = sorted.map((t) => typeOf(sq[t.target]));
    const hasKing = types.includes(KING);
    const hasQueen = types.includes(QUEEN);
    const hasRook = types.includes(ROOK);
    const trivial = doubleIntensity(sorted.map((t) => t.gain)) <= 2;
    let id: TacticId;
    let intensity: number;
    if (hasKing && hasQueen && hasRook) {
      id = 'tenedor-familiar';
      intensity = 5;
    } else if (hasKing && hasQueen) {
      id = 'tenedor-real';
      intensity = 5;
    } else if (sorted.length >= 4) {
      id = 'ataque-cuadruple';
      intensity = trivial ? 4 : 5;
    } else if (sorted.length === 3) {
      id = 'tridente';
      intensity = trivial ? 3 : 4;
    } else {
      id = a.movedType === KNIGHT || a.movedType === PAWN ? 'tenedor' : 'ataque-doble';
      intensity = doubleIntensity(sorted.map((t) => t.gain));
    }
    events.push(
      a.event(id, intensity, {
        actor: to,
        targets: sorted.map((t) => t.target),
        lines: sorted.map((t): [number, number] => [to, t.target]),
      }),
    );
    forked = true;
    if (hasKing) kingTargeted = true;
  }

  // ── Ataque descubierto (el jaque descubierto se anuncia con los jaques) ──
  for (const d of discoveries) {
    usedLines.add(d.attacker * 8 + d.dir);
    if (d.gain === KING_GAIN) continue;
    const intensity = d.gain >= 5 ? 4 : d.gain <= 1 ? 2 : 3;
    events.push(
      a.event('ataque-descubierto', intensity, {
        actor: d.attacker,
        partner: to,
        targets: [d.target],
        lines: [[d.attacker, d.target]],
      }),
    );
  }

  // ── Dos amenazas reales con piezas distintas ──
  if (!forked) {
    const pool: Threat[] = discoveries.slice();
    if (moverSafe && fresh.length > 0) {
      pool.push(fresh.reduce((x, y) => (y.gain > x.gain ? y : x)));
    }
    pool.sort((x, y) => y.gain - x.gain);
    let pair: [Threat, Threat] | null = null;
    for (let i = 0; i < pool.length && !pair; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        if (pool[i].attacker !== pool[j].attacker && pool[i].target !== pool[j].target) {
          pair = [pool[i], pool[j]];
          break;
        }
      }
    }
    if (pair) {
      const sorted = pair.slice().sort((x, y) => VAL[sq[y.target] & 7] - VAL[sq[x.target] & 7]);
      const mine = pair.find((t) => t.attacker === to) ?? pair[0];
      const partner = pair.find((t) => t !== mine) ?? pair[1];
      events.push(
        a.event('ataque-doble', doubleIntensity(pair.map((t) => t.gain)), {
          actor: mine.attacker,
          partner: partner.attacker,
          targets: sorted.map((t) => t.target),
          lines: sorted.map((t): [number, number] => [t.attacker, t.target]),
        }),
      );
      if (pair.some((t) => t.gain === KING_GAIN)) kingTargeted = true;
      // Lo más específico gana: si las dos amenazas son descubiertas, el ataque doble ya lo
      // cuenta todo y no se repite cada descubierta por separado.
      if (pair.every((t) => t.attacker !== to)) {
        for (let i = events.length - 1; i >= 0; i--) {
          const e = events[i];
          if (e.id === 'ataque-descubierto' && pair.some((t) => a.name(t.attacker) === e.actor && a.name(t.target) === e.targets[0])) {
            events.splice(i, 1);
          }
        }
      }
    }
  }

  return { events, kingTargeted, usedLines };
}
