/**
 * Jugadas especiales, jaques, mates y finales en tablas.
 */
import type { TacticEvent } from '../shared/tactics';
import type { MoveRecord } from '../shared/types';
import type { Analysis } from './analysis';
import {
  BISHOP,
  KING_STEPS,
  KNIGHT,
  QUEEN,
  ROOK,
  areAdjacent,
  attackersOf,
  attacksSquare,
  fileOf,
  genLegal,
  isAttacked,
  lineDir,
  parseFen,
  rankOf,
  seeOfMove,
  sideOf,
  sqIndex,
  typeOf,
} from './board';

// ── Jugadas especiales ────────────────────────────────────────────────────────

export function detectSpecial(a: Analysis): TacticEvent[] {
  const out: TacticEvent[] = [];
  const move = a.move;
  if (move.castle) {
    out.push(a.event(move.castle === 'k' ? 'enroque-corto' : 'enroque-largo', 2, { actor: a.to, partner: a.rookTo }));
  }
  if (move.isEnPassant && a.capSq >= 0) {
    out.push(a.event('al-paso', 3, { actor: a.to, targets: [a.capSq] }));
  }
  if (move.promotion) {
    out.push(a.event(move.promotion === 'q' ? 'coronacion' : 'subpromocion', 4, { actor: a.to }));
  }
  return out;
}

// ── Mates ─────────────────────────────────────────────────────────────────────

/** Clasifica el mate que acaba de darse: devuelve SIEMPRE un único evento, el más específico. */
export function classifyMate(a: Analysis): TacticEvent {
  const { after, me, opp, oppKing: k, checkers, to, move } = a;
  const sq = after.sq;
  const single = checkers.length === 1;
  const c = checkers.includes(to) ? to : (checkers[0] ?? to);
  const ct = typeOf(sq[c]);
  const kf = fileOf(k);
  const kr = rankOf(k);
  const homeRank = opp === 0 ? 0 : 7;
  const kingHome = k === (opp === 0 ? 4 : 60);
  const own = (s: number): boolean => sq[s] !== 0 && sideOf(sq[s]) === opp;
  const line: Array<[number, number]> = [[c, k]];

  // Mate del loco: en las cinco primeras medias jugadas, por la diagonal e1–h4 / e8–h5.
  if (single && move.ply <= 5 && kingHome && (ct === QUEEN || ct === BISHOP)) {
    if (lineDir(k, c) === (opp === 0 ? 1 : 3)) {
      return a.event('mate-loco', 5, { actor: c, targets: [k], lines: line });
    }
  }

  // Mate del pastor: la dama remata en f7/f2 apoyada por un alfil, rey en casa, de salida.
  if (single && c === to && ct === QUEEN && move.piece === 'q' && kingHome && move.ply <= 16) {
    if (to === (opp === 1 ? 53 : 13)) {
      const bishop = attackersOf(after, to, me).find((s) => typeOf(sq[s]) === BISHOP);
      if (bishop !== undefined) {
        return a.event('mate-pastor', 5, { actor: c, partner: bishop, targets: [k], lines: [[c, k], [bishop, c]] });
      }
    }
  }

  // Mate de la coz: caballo, y el rey sin una sola casilla vecina libre de piezas propias.
  if (single && ct === KNIGHT && KING_STEPS[k].every(own)) {
    return a.event('mate-coz', 5, { actor: c, targets: [k], lines: line });
  }

  // Mate del pasillo: torre o dama por la primera fila, y delante solo piezas propias.
  if (single && (ct === ROOK || ct === QUEEN) && kr === homeRank && rankOf(c) === homeRank) {
    const frontRank = homeRank === 0 ? 1 : 6;
    let blocked = true;
    for (let f = kf - 1; f <= kf + 1; f++) {
      if (f < 0 || f > 7) continue;
      if (!own(frontRank * 8 + f)) blocked = false;
    }
    if (blocked) return a.event('mate-pasillo', 5, { actor: c, targets: [k], lines: line });
  }

  // Mate de las charreteras: piezas propias a ambos lados y el mate llega de frente.
  if (single && (ct === ROOK || ct === QUEEN)) {
    const d = lineDir(c, k);
    const vertical = d === 0 || d === 4;
    const horizontal = d === 2 || d === 6;
    if (
      (vertical && kf > 0 && kf < 7 && own(k - 1) && own(k + 1)) ||
      (horizontal && kr > 0 && kr < 7 && own(k - 8) && own(k + 8))
    ) {
      return a.event('mate-charreteras', 5, { actor: c, targets: [k], lines: line });
    }
  }

  // Beso de la muerte: la dama pegada al rey y protegida.
  if (single && ct === QUEEN && areAdjacent(c, k)) {
    const guards = attackersOf(after, c, me);
    if (guards.length > 0) {
      return a.event('mate-beso', 5, { actor: c, partner: guards[0], targets: [k], lines: [[c, k], [guards[0], c]] });
    }
  }

  // Mate de la escalera: rey en el borde, una pesada da el mate por el borde y otra
  // controla la fila o columna contigua (que no está tapada por piezas del propio rey).
  if (single && (ct === ROOK || ct === QUEEN)) {
    for (const alongRank of [true, false]) {
      const partner = ladderPartner(a, c, alongRank);
      if (partner < 0) continue;
      const escapes = ladderEscapes(a, c, alongRank);
      const far = escapes.reduce((x, y) => (dist(partner, y) > dist(partner, x) ? y : x), partner);
      return a.event('mate-escalera', 5, { actor: c, partner, targets: [k], lines: [[c, k], [partner, far]] });
    }
  }

  // Mate de peón: el propio peón movido da el jaque.
  if (move.piece === 'p' && !move.promotion && checkers.includes(to)) {
    return a.event('mate-peon', 5, { actor: to, targets: [k], lines: [[to, k]] });
  }

  return a.event('mate', 5, { actor: c, targets: [k], lines: checkers.length > 0 ? checkers.map((s): [number, number] => [s, k]) : line });
}

function dist(x: number, y: number): number {
  return Math.max(Math.abs(fileOf(x) - fileOf(y)), Math.abs(rankOf(x) - rankOf(y)));
}

/** Casillas de huida del rey en la fila (o columna) contigua al borde. Vacío si no aplica. */
function ladderEscapes(a: Analysis, checker: number, alongRank: boolean): number[] {
  const k = a.oppKing;
  const kf = fileOf(k);
  const kr = rankOf(k);
  const out: number[] = [];
  if (alongRank) {
    if ((kr !== 0 && kr !== 7) || rankOf(checker) !== kr) return out;
    const adj = kr === 0 ? 1 : 6;
    for (let f = kf - 1; f <= kf + 1; f++) if (f >= 0 && f <= 7) out.push(adj * 8 + f);
  } else {
    if ((kf !== 0 && kf !== 7) || fileOf(checker) !== kf) return out;
    const adj = kf === 0 ? 1 : 6;
    for (let r = kr - 1; r <= kr + 1; r++) if (r >= 0 && r <= 7) out.push(r * 8 + adj);
  }
  return out;
}

/** La otra pieza pesada que sujeta la línea contigua en un mate de la escalera; -1 si no lo es. */
function ladderPartner(a: Analysis, checker: number, alongRank: boolean): number {
  const { after, me, opp } = a;
  const sq = after.sq;
  const escapes = ladderEscapes(a, checker, alongRank);
  if (escapes.length === 0) return -1;
  for (const e of escapes) if (sq[e] !== 0 && sideOf(sq[e]) === opp) return -1;
  for (let s = 0; s < 64; s++) {
    const p = sq[s];
    if (p === 0 || sideOf(p) !== me || s === checker) continue;
    const t = typeOf(p);
    if (t !== ROOK && t !== QUEEN) continue;
    const onLine = alongRank ? rankOf(s) === rankOf(escapes[0]) : fileOf(s) === fileOf(escapes[0]);
    if (!onLine) continue;
    if (escapes.every((e) => e === s || attacksSquare(after, s, e))) return s;
  }
  return -1;
}

// ── Jaques ────────────────────────────────────────────────────────────────────

/**
 * Jaques de la jugada (que no es mate). `kingTargeted` indica que otro evento ya incluye
 * al rey entre sus objetivos (un tenedor con jaque, un pincho…): entonces sobra el «jaque» a secas.
 */
export function detectChecks(a: Analysis, kingTargeted: boolean): TacticEvent[] {
  const { checkers, oppKing: k, to, before, me, opp } = a;
  const out: TacticEvent[] = [];
  if (checkers.length === 0) return out;
  const movedChecks = checkers.includes(to);
  const main = movedChecks ? to : checkers[0];
  let specific = false;

  if (checkers.length >= 2) {
    const partner = checkers.find((s) => s !== main);
    out.push(
      a.event('jaque-doble', 4, {
        actor: main,
        partner,
        targets: [k],
        lines: checkers.map((s): [number, number] => [s, k]),
      }),
    );
    specific = true;
  } else if (!movedChecks) {
    const mill = isWindmill(a, main);
    out.push(
      a.event(mill ? 'molino' : 'jaque-descubierto', mill ? 5 : a.move.captured ? 4 : 3, {
        actor: main,
        partner: to,
        targets: [k],
        lines: [[main, k]],
      }),
    );
    specific = true;
  }

  const wasInCheck = isAttacked(before, before.king[me], opp);
  if (wasInCheck) {
    out.push(a.event('jaque-cruzado', 4, { actor: main, targets: [k], lines: [[main, k]] }));
    specific = true;
  } else if (isIntermediateCheck(a)) {
    out.push(a.event('jaque-intermedio', 3, { actor: main, targets: [k], lines: [[main, k]] }));
    specific = true;
  }

  if (!specific && !kingTargeted) {
    out.push(a.event('jaque', 2, { actor: main, targets: [k], lines: [[main, k]] }));
  }
  return out;
}

/** El rival acaba de capturar en X, se podía recapturar allí y, en vez de eso, se da jaque. */
function isIntermediateCheck(a: Analysis): boolean {
  const lastMove = a.history[a.history.length - 1];
  if (!lastMove || !lastMove.captured || lastMove.color === a.move.color) return false;
  const x = sqIndex(lastMove.to);
  if (x < 0 || x === a.to) return false;
  // La recaptura tenía que ser lo natural: posible y sin perder material (si recapturar
  // costaba caro, el jaque no es «intermedio», es otra cosa).
  const legal = genLegal(a.before);
  for (let i = 0; i < legal.length; i++) {
    if (legal[i].to === x && legal[i].captured !== 0 && seeOfMove(a.before, legal[i]) >= 0) return true;
  }
  return false;
}

/** ¿En `prev` el rey quedó en jaque de la pieza de `back` sin que fuera ella la que movió? */
function wasDiscoveredCheckBy(prev: MoveRecord, back: number, a: Analysis): boolean {
  if (!prev.isCheck || prev.color !== a.move.color) return false;
  if (sqIndex(prev.to) === back) return false;
  const b = parseFen(prev.fenAfter);
  if (b.sq[back] !== a.after.sq[back]) return false;
  const k = b.king[a.opp];
  return k >= 0 && attackersOf(b, k, a.me).includes(back);
}

/**
 * Molino: este jaque descubierto repite el de hace dos jugadas propias (misma pieza de atrás,
 * misma pieza de delante que va y vuelve) y por el camino ha caído al menos una pieza.
 */
function isWindmill(a: Analysis, back: number): boolean {
  const h = a.history;
  const n = h.length;
  if (n < 4) return false;
  const returned = h[n - 2];
  const first = h[n - 4];
  if (returned.color !== a.move.color || first.color !== a.move.color) return false;
  if (returned.to !== a.move.from || first.to !== returned.from) return false;
  if (!wasDiscoveredCheckBy(first, back, a)) return false;
  return Boolean(a.move.captured || returned.captured || first.captured);
}

// ── Tablas ────────────────────────────────────────────────────────────────────

/** Jaque perpetuo: la partida acaba por triple repetición y un bando lleva tres jaques seguidos. */
export function detectPerpetual(a: Analysis): TacticEvent | null {
  const h = a.history;
  const n = h.length;
  const mine = a.move.color;
  if (a.checkers.length > 0) {
    if (n >= 4 && h[n - 2].color === mine && h[n - 2].isCheck && h[n - 4].color === mine && h[n - 4].isCheck) {
      const c = a.checkers.includes(a.to) ? a.to : a.checkers[0];
      return a.event('jaque-perpetuo', 3, { actor: c, targets: [a.oppKing], lines: [[c, a.oppKing]] });
    }
    return null;
  }
  // La repetición la completa el bando que huye: los jaques son del rival.
  if (n >= 5) {
    for (const i of [n - 1, n - 3, n - 5]) if (h[i].color === mine || !h[i].isCheck) return null;
    const hunters = attackersOf(a.before, a.before.king[a.me], a.opp).filter(
      (s) => a.after.sq[s] === a.before.sq[s],
    );
    return a.event('jaque-perpetuo', 3, {
      by: mine === 'w' ? 'b' : 'w',
      actor: hunters[0],
      targets: [a.myKing],
    });
  }
  return null;
}

export function stalemateEvent(a: Analysis): TacticEvent {
  return a.event('ahogado', 4, { actor: a.to, targets: [a.oppKing] });
}
