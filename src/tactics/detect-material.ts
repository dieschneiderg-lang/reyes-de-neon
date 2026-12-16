/**
 * Tácticas de material: capturas (pieza colgada, calidad, cambio), eliminación del defensor,
 * sacrificios, desviación, atracción, pieza atrapada y sobrecarga.
 */
import type { TacticEvent } from '../shared/tactics';
import type { Analysis } from './analysis';
import {
  KING,
  KNIGHT,
  QUEEN,
  ROOK,
  VAL,
  attackersOf,
  attacksSquare,
  bestCaptureAnywhere,
  bestCaptureOn,
  boardAfter,
  directlyDefended,
  genLegal,
  inCheck,
  inKingZone,
  mateInOne,
  materialOf,
  NO_CAPTURE,
  relRank,
  seeCapture,
  seeOfMove,
  sideOf,
  sqIndex,
  typeOf,
} from './board';
import type { Board, Mv, Side } from './board';

const CODE: Record<string, number> = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };

// ── Capturas ──────────────────────────────────────────────────────────────────

function hangingIntensity(net: number): number {
  if (net <= 1) return 1;
  if (net <= 2) return 2;
  if (net <= 4) return 3;
  if (net <= 8) return 4;
  return 5;
}

/** Pieza colgada, calidad o cambio: como mucho uno, según cómo quede la cuenta. */
function captureEvent(a: Analysis): TacticEvent | null {
  const { move, to, capSq, opp } = a;
  if (!move.captured || capSq < 0) return null;
  const value = VAL[CODE[move.captured]];
  const mover = VAL[a.movedType];
  const lastMove = a.history[a.history.length - 1];
  // ¿Estoy recapturando en la casilla donde me acaban de capturar algo?
  const recapture =
    lastMove !== undefined &&
    lastMove.color !== move.color &&
    lastMove.captured !== undefined &&
    !move.isEnPassant &&
    sqIndex(lastMove.to) === to;
  const canRecapture = a.oppCapturesOn(to).length > 0;
  const fields = { actor: to, targets: [capSq] };
  const minorTakesRook = (move.piece === 'n' || move.piece === 'b') && move.captured === 'r';

  if (recapture) {
    const lost = VAL[CODE[lastMove.captured as string]];
    const net = value - lost;
    if (net === 0) return a.event('cambio', value >= 9 ? 2 : 1, fields);
    if (net < 0) return null;
    if (!canRecapture) {
      if (move.captured === 'r' && lost === 3) return a.event('ganar-calidad', 3, fields);
      return a.event('pieza-colgada', hangingIntensity(net), fields);
    }
    if (minorTakesRook && lost <= 1) return a.event('ganar-calidad', 3, fields);
    return null;
  }

  if (!canRecapture) {
    let intensity = hangingIntensity(value);
    // Un peón avanzado es más botín que uno cualquiera.
    if (move.captured === 'p' && relRank(capSq, opp) >= 6) intensity = 2;
    return a.event('pieza-colgada', intensity, fields);
  }
  if (minorTakesRook) return a.event('ganar-calidad', 3, fields);
  if (value === mover && a.oppCaptureGain(to) > 0) return a.event('cambio', value >= 9 ? 2 : 1, fields);
  return null;
}

// ── Eliminación del defensor ──────────────────────────────────────────────────

function removeDefenderEvent(a: Analysis): TacticEvent | null {
  const { move, before, after, me, to, capSq } = a;
  if (!move.captured || capSq < 0) return null;
  const defended = directlyDefended(before, capSq);
  if (defended.length === 0) return null;
  const defenderValue = VAL[typeOf(before.sq[capSq])];
  const recaptures = a.oppCapturesOn(to);
  const recaptureGain = Math.max(0, a.oppCaptureGain(to));
  const found: number[] = [];
  let bestGain = 0;
  for (const p of defended) {
    if (after.sq[p] !== before.sq[p]) continue;
    // «Ya atacada» y, aun así, bien defendida antes de la jugada.
    if (attackersOf(before, p, me).length === 0) continue;
    if (bestCaptureOn(before, p, me).gain > 0) continue;
    let gain = bestCaptureOn(after, p, me).gain;
    // La amenaza tiene que sobrevivir a cualquier recaptura (que a veces vuelve a defender).
    for (let i = 0; i < recaptures.length && gain > 0; i++) {
      const r = recaptures[i];
      const nb = boardAfter(after, r);
      const g = bestCaptureOn(nb, r.from === p ? r.to : p, me).gain;
      if (g < gain) gain = g;
    }
    if (gain <= 0) continue;
    if (defenderValue - recaptureGain + gain <= 0) continue;
    found.push(p);
    if (gain > bestGain) bestGain = gain;
  }
  if (found.length === 0) return null;
  const targets = a.byValue(found);
  return a.event('eliminar-defensor', bestGain >= 5 ? 4 : 3, {
    actor: to,
    targets,
    lines: targets.map((t): [number, number] => [capSq, t]),
  });
}

// ── Ofrecimientos: sacrificio, desviación, atracción ──────────────────────────

interface Offer {
  mv: Mv;
  /** Material neto que gana el rival aceptando, descontado lo que la jugada ya capturó. */
  net: number;
}

/** Capturas legales del rival sobre la pieza movida, con su saldo. */
function offersOn(a: Analysis): Offer[] {
  const move = a.move;
  let given = move.captured ? VAL[CODE[move.captured]] : 0;
  // Si la pieza ofrecida acaba de coronar, lo que de verdad se entrega es un peón.
  if (move.promotion) given += VAL[CODE[move.promotion]] - 1;
  const caps = a.oppCapturesOn(a.to);
  const out: Offer[] = [];
  for (let i = 0; i < caps.length; i++) out.push({ mv: caps[i], net: seeOfMove(a.after, caps[i]) - given });
  return out;
}

/** ¿Había ya mate en una amenazado aunque el rival no capture? (Entonces la captura no es la causa.) */
function mateThreatAlready(a: Analysis): boolean {
  if (a.checkers.length > 0) return false;
  const flipped = a.after.clone();
  flipped.turn = a.me;
  flipped.ep = -1;
  return mateInOne(flipped) !== null;
}

function capturerSquares(a: Analysis, offers: Offer[]): number[] {
  const set: number[] = [];
  for (const o of offers) if (!set.includes(o.mv.from)) set.push(o.mv.from);
  return a.byValue(set);
}

/**
 * ¿Mate en dos a base de jaques para el bando al que le toca? (Cada jugada propia es jaque y,
 * responda lo que responda el rival, hay mate en una.) Solo se usa tras aceptar un sacrificio.
 */
function mateInTwoByChecks(b: Board): boolean {
  const side = b.turn;
  const opp: Side = side === 0 ? 1 : 0;
  const moves = genLegal(b);
  for (let i = 0; i < moves.length; i++) {
    const b2 = boardAfter(b, moves[i]);
    if (!inCheck(b2, opp)) continue;
    const replies = genLegal(b2);
    if (replies.length === 0) return true;
    let all = true;
    for (let j = 0; j < replies.length && all; j++) {
      if (mateInOne(boardAfter(b2, replies[j])) === null) all = false;
    }
    if (all) return true;
  }
  return false;
}

/** ¿Le queda a `side` material de ataque: dama y al menos otra pieza que no sea peón? */
function attackForce(b: Board, side: Side): boolean {
  let queen = false;
  let others = 0;
  for (let s = 0; s < 64; s++) {
    const p = b.sq[s];
    if (p === 0 || sideOf(p) !== side) continue;
    const t = typeOf(p);
    if (t === QUEEN) queen = true;
    else if (t >= KNIGHT && t <= ROOK) others++;
  }
  return queen && others >= 2;
}

function sacrificeEvent(a: Analysis, offers: Offer[]): TacticEvent | null {
  const { move, me, opp } = a;
  if (move.promotion || move.piece === 'p' || move.piece === 'k') return null;
  const good = offers.filter((o) => o.net >= 2);
  if (good.length === 0) return null;

  // Indicios de que va en serio, mirando por delante tras cada forma de aceptar:
  // mate en una, recuperar más de lo entregado o, si la jugada da jaque, mate en dos a jaques.
  const givesCheck = a.checkers.length > 0;
  const took = move.captured ? VAL[CODE[move.captured]] : 0;
  let mateFollows = true;
  let regains = true;
  let checkingMate = givesCheck;
  let beforeBest = -1;
  for (const o of good) {
    const nb = boardAfter(a.after, o.mv);
    if (mateInOne(nb) !== null) continue;
    mateFollows = false;
    if (regains) {
      if (beforeBest < 0) beforeBest = bestCaptureAnywhere(a.before, me);
      // Cuenta completa: lo que capturó la jugada + lo que gano ahora − lo que se llevó el rival.
      const g = bestCaptureAnywhere(nb, me);
      if (!(g > beforeBest && took + g - materialOf(o.mv) > 0)) regains = false;
    }
    if (checkingMate && !mateInTwoByChecks(nb)) checkingMate = false;
    if (!regains && !checkingMate) break;
  }
  // Capturar algo pegado al rey (el clásico alfil a h7): pinta de ataque, salvo que sea la dama
  // la que se entrega sin nada más (eso suele ser un despiste).
  // Y solo con fuerzas de ataque de verdad: la dama propia en juego y algo más (en un final no hay «ataque al rey»).
  const nearKing =
    Boolean(move.captured) && move.piece !== 'q' && inKingZone(a.to, a.oppKing, opp) && attackForce(a.after, me);
  if (!(mateFollows || regains || checkingMate || nearKing)) return null;

  const fields = { actor: a.to, targets: capturerSquares(a, good) };
  if (move.piece === 'q') return a.event('sacrificio-dama', 5, fields);
  return a.event('sacrificio', mateFollows || checkingMate ? 5 : 4, fields);
}

function deflectionEvent(a: Analysis, offers: Offer[]): TacticEvent | null {
  const { after, me, to } = a;
  if (offers.length === 0) return null;
  const d = offers[0].mv.from;
  if (offers.some((o) => o.mv.from !== d)) return null;
  if (typeOf(after.sq[d]) === KING) return null;
  const best = offers.reduce((x, y) => (y.net > x.net ? y : x));
  if (best.net < 1) return null;
  const nb = boardAfter(after, best.mv);

  // Si D captura, cae algo que D defendía y eso vale más que lo entregado.
  let fallen = -1;
  let fallenGain = 0;
  for (const x of directlyDefended(after, d)) {
    if (bestCaptureOn(after, x, me).gain > 0) continue;
    const g = bestCaptureOn(nb, x, me).gain;
    if (g > best.net && g > fallenGain) {
      fallen = x;
      fallenGain = g;
    }
  }
  if (fallen >= 0) {
    return a.event('desviacion', 4, { actor: to, targets: [d], lines: [[d, fallen]] });
  }
  // …o hay mate en una que sin esa captura no existía.
  if (mateInOne(nb) !== null && !mateThreatAlready(a)) {
    return a.event('desviacion', 5, { actor: to, targets: [d] });
  }
  return null;
}

const PUNISH_NONE = 0;
const PUNISH_MATERIAL = 1;
const PUNISH_MATE = 2;

/**
 * Tras aceptar el ofrecimiento (posición `nb`, mueve quien ofreció): ¿hay mate en una, o un
 * jaque o tenedor que, responda el rival lo que responda, gana más de lo entregado?
 */
function punishment(a: Analysis, nb: Board, given: number, beforeBest: number): number {
  const { me, opp, to } = a;
  if (mateInOne(nb) !== null) return PUNISH_MATE;
  const lured = nb.sq[to];
  const luredKing = typeOf(lured) === KING;
  // El castigo tiene que venir del jaque o del tenedor: si ya había algo así de jugoso para
  // capturar sin más (antes de la jugada, o nada más aceptar), no es mérito del señuelo.
  const loose = Math.max(beforeBest, bestCaptureAnywhere(nb, me));
  const floor = Math.max(given, loose === 0 ? 0 : loose + 1);
  const moves = genLegal(nb);
  for (let i = 0; i < moves.length; i++) {
    const m2 = moves[i];
    const b2 = boardAfter(nb, m2);
    // Y tiene que aprovechar dónde ha quedado la pieza atraída: jaque a ese rey, o un
    // ataque doble que incluye a esa dama.
    const checks = inCheck(b2, opp);
    if (luredKing) {
      if (!checks) continue;
    } else {
      const threats = a.realThreatsFrom(b2, m2.to);
      if (!threats.some((t) => t.target === to)) continue;
      if (!checks && threats.length < 2) continue;
    }
    const replies = genLegal(b2);
    if (replies.length === 0) continue;
    const base = materialOf(m2);
    let worst = Infinity;
    for (let j = 0; j < replies.length; j++) {
      const b3 = boardAfter(b2, replies[j]);
      const g = base - materialOf(replies[j]) + bestCaptureAnywhere(b3, me);
      if (g < worst) {
        worst = g;
        if (worst <= floor) break;
      }
    }
    if (worst > floor) return PUNISH_MATERIAL;
  }
  return PUNISH_NONE;
}

function attractionEvent(a: Analysis, offers: Offer[]): TacticEvent | null {
  const { after, to } = a;
  if (offers.length === 0) return null;
  for (const o of offers) {
    const t = typeOf(after.sq[o.mv.from]);
    if (t !== KING && t !== QUEEN) return null;
  }
  const good = offers.filter((o) => o.net >= 1);
  if (good.length === 0) return null;
  let allMate = true;
  const beforeBest = bestCaptureAnywhere(a.before, a.me);
  for (const o of good) {
    const result = punishment(a, boardAfter(after, o.mv), o.net, beforeBest);
    if (result === PUNISH_NONE) return null;
    if (result !== PUNISH_MATE) allMate = false;
  }
  if (allMate && mateThreatAlready(a)) return null;
  return a.event('atraccion', allMate ? 5 : 4, { actor: to, targets: capturerSquares(a, good) });
}

// ── Pieza atrapada ────────────────────────────────────────────────────────────

/**
 * ¿La pieza de `t` está perdida? Se puede capturar con ganancia, todas sus jugadas la dejan
 * donde también cae (contando lo que capture por el camino) y ninguna otra respuesta la salva.
 * `b` debe tener el turno del dueño de la pieza.
 */
function isLost(b: Board, t: number, attacker: Side, replies: Mv[]): boolean {
  if (bestCaptureOn(b, t, attacker).gain <= 0) return false;
  if (replies.length === 0) return false;
  for (let i = 0; i < replies.length; i++) {
    const r = replies[i];
    const nb = boardAfter(b, r);
    const lost =
      r.from === t ? bestCaptureOn(nb, r.to, attacker).gain - materialOf(r) : bestCaptureOn(nb, t, attacker).gain;
    if (lost <= 0) return false;
  }
  return true;
}

function trappedEvent(a: Analysis): TacticEvent | null {
  // Con el rival en jaque no se sabe qué es «estar atrapada»: mejor callar.
  if (a.checkers.length > 0) return null;
  const { after, before, me, opp, to } = a;
  let best = -1;
  let bestFrom = -1;
  for (let s = 0; s < 64; s++) {
    const p = after.sq[s];
    if (p === 0 || sideOf(p) !== opp) continue;
    const t = typeOf(p);
    if (t < KNIGHT || t > QUEEN) continue;
    const cap = bestCaptureOn(after, s, me);
    if (cap.gain <= 0) continue;
    if (!isLost(after, s, me, a.legalAfter())) continue;
    // ¿Nueva? Si antes de la jugada ya estaba igual de perdida, no se vuelve a anunciar.
    if (before.sq[s] === p) {
      const flipped = before.clone();
      flipped.turn = opp;
      flipped.ep = -1;
      if (isLost(flipped, s, me, genLegal(flipped))) continue;
    }
    if (best < 0 || VAL[t] > VAL[typeOf(after.sq[best])]) {
      best = s;
      bestFrom = cap.from;
    }
  }
  if (best < 0) return null;
  const t = typeOf(after.sq[best]);
  const actor = attacksSquare(after, to, best) ? to : bestFrom;
  return a.event('pieza-atrapada', t === QUEEN ? 5 : t === ROOK ? 4 : 3, {
    actor,
    targets: [best],
    lines: [[actor, best]],
  });
}

// ── Sobrecarga ────────────────────────────────────────────────────────────────

function soleDefender(b: Board, s: number, owner: Side): number {
  const defs = attackersOf(b, s, owner);
  return defs.length === 1 ? defs[0] : -1;
}

function overloadEvent(a: Analysis): TacticEvent | null {
  const { after, before, me, opp, to } = a;
  const sq = after.sq;
  // Por cada defensor rival: las piezas atacadas que solo él sostiene (y que hoy aguantan).
  const groups = new Map<number, number[]>();
  for (let s = 0; s < 64; s++) {
    const p = sq[s];
    if (p === 0 || sideOf(p) !== opp || typeOf(p) === KING) continue;
    const d = soleDefender(after, s, opp);
    if (d < 0) continue;
    if (attackersOf(after, s, me).length === 0) continue;
    if (bestCaptureOn(after, s, me).gain > 0) continue;
    const list = groups.get(d);
    if (list) list.push(s);
    else groups.set(d, [s]);
  }
  let best: { d: number; first: number; second: number; from: number; total: number } | null = null;
  for (const [d, list] of groups) {
    if (list.length < 2) continue;
    for (const first of list) {
      for (const second of list) {
        if (first === second) continue;
        // ¿Ya estaba así antes de la jugada?
        if (
          before.sq[d] === sq[d] &&
          before.sq[first] === sq[first] &&
          before.sq[second] === sq[second] &&
          soleDefender(before, first, opp) === d &&
          soleDefender(before, second, opp) === d &&
          attackersOf(before, first, me).length > 0 &&
          attackersOf(before, second, me).length > 0
        ) {
          continue;
        }
        // Prueba: capturo la primera, el defensor recaptura… ¿y la segunda cae?
        const cap = bestCaptureOn(after, first, me);
        if (cap.from < 0 || cap.gain === NO_CAPTURE) continue;
        const nb = after.clone();
        const capturer = nb.sq[cap.from];
        nb.sq[first] = capturer;
        nb.sq[cap.from] = 0;
        if (typeOf(capturer) === KING) nb.king[me] = first;
        if (seeCapture(nb, d, first) === NO_CAPTURE) continue;
        const defender = nb.sq[d];
        nb.sq[first] = defender;
        nb.sq[d] = 0;
        if (typeOf(defender) === KING) nb.king[opp] = first;
        const g = bestCaptureOn(nb, second, me).gain;
        const total = VAL[typeOf(sq[first])] - VAL[typeOf(capturer)] + g;
        if (g <= 0 || total <= 0) continue;
        if (!best || total > best.total) best = { d, first, second, from: cap.from, total };
      }
    }
  }
  if (!best) return null;
  const actor = attacksSquare(after, to, best.first) || attacksSquare(after, to, best.second) ? to : best.from;
  return a.event('sobrecarga', best.total >= 5 ? 4 : 3, {
    actor,
    targets: a.byValue([best.first, best.second]),
    lines: [
      [best.d, best.first],
      [best.d, best.second],
    ],
  });
}

// ── Todo junto ────────────────────────────────────────────────────────────────

export function detectMaterial(a: Analysis): TacticEvent[] {
  const out: TacticEvent[] = [];
  const offers = offersOn(a);

  const sacrifice = sacrificeEvent(a, offers);
  const deflection = deflectionEvent(a, offers);
  const attraction = deflection ? null : attractionEvent(a, offers);
  const removal = removeDefenderEvent(a);
  let capture = captureEvent(a);

  // Lo más específico gana: una desviación o atracción ya explica el sacrificio corriente
  // (el de dama se celebra siempre), y un cambio que elimina al defensor es eso, no un cambio.
  if (sacrifice && capture && capture.id !== 'pieza-colgada') capture = null;
  if (removal && capture && capture.id === 'cambio') capture = null;

  if (sacrifice && (sacrifice.id === 'sacrificio-dama' || (!deflection && !attraction))) out.push(sacrifice);
  if (deflection) out.push(deflection);
  if (attraction) out.push(attraction);
  if (removal) out.push(removal);
  const trapped = trappedEvent(a);
  if (trapped) out.push(trapped);
  const overload = overloadEvent(a);
  if (overload) out.push(overload);
  if (capture) out.push(capture);
  return out;
}

