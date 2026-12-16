/**
 * Tácticas de línea: clavadas, pincho, rayos X, batería e interferencia.
 *
 * Todo parte de un mismo barrido: para cada pieza de largo alcance de quien mueve y cada
 * dirección en la que se desliza, cuáles son la primera y la segunda pieza de su rayo.
 */
import type { TacticEvent } from '../shared/tactics';
import type { Analysis } from './analysis';
import {
  BISHOP,
  KING,
  PAWN,
  QUEEN,
  RAYS,
  ROOK,
  VAL,
  applyMove,
  attacksSquare,
  bestCaptureOn,
  countBetween,
  firstPiece,
  inKingZone,
  isSlider,
  lineDir,
  oppositeDir,
  relRank,
  seeCapture,
  sideOf,
  slidesAlong,
  typeOf,
} from './board';
import type { Board, Side } from './board';

interface LineHit {
  /** Pieza de largo alcance. */
  s: number;
  dir: number;
  /** Primera pieza del rayo. */
  p1: number;
  /** Segunda pieza del rayo, o -1. */
  p2: number;
}

function scanLines(b: Board, side: Side): LineHit[] {
  const out: LineHit[] = [];
  const sq = b.sq;
  for (let s = 0; s < 64; s++) {
    const p = sq[s];
    if (p === 0 || sideOf(p) !== side) continue;
    const type = typeOf(p);
    if (!isSlider(type)) continue;
    for (let d = 0; d < 8; d++) {
      if (!slidesAlong(type, d)) continue;
      const ray = RAYS[s][d];
      let p1 = -1;
      let p2 = -1;
      for (let i = 0; i < ray.length; i++) {
        if (sq[ray[i]] === 0) continue;
        if (p1 < 0) p1 = ray[i];
        else {
          p2 = ray[i];
          break;
        }
      }
      if (p1 >= 0) out.push({ s, dir: d, p1, p2 });
    }
  }
  return out;
}

/** ¿Existía ya antes de la jugada la misma alineación S → p1 → p2, con las mismas piezas? */
function sameLineBefore(a: Analysis, hit: LineHit): boolean {
  const { before, after } = a;
  const sPrev = a.prevSquare(hit.s);
  if (sPrev < 0 || before.sq[sPrev] !== after.sq[hit.s]) return false;
  if (before.sq[hit.p1] !== after.sq[hit.p1] || before.sq[hit.p2] !== after.sq[hit.p2]) return false;
  const d = lineDir(sPrev, hit.p1);
  if (d < 0 || !slidesAlong(typeOf(before.sq[sPrev]), d)) return false;
  return firstPiece(before, sPrev, d) === hit.p1 && firstPiece(before, hit.p1, d) === hit.p2;
}

/** La pieza de delante no puede quitarse de encima a S capturándola sin perder material. */
function frontCannotTake(a: Analysis, front: number, s: number): boolean {
  const { after } = a;
  if (!attacksSquare(after, front, s)) return true;
  return seeCapture(after, front, s) < 0;
}

/** Ganancia de S capturando la pieza de detrás si la de delante desapareciera de la línea. */
function gainBehind(b: Board, s: number, front: number, behind: number): number {
  const saved = b.sq[front];
  b.sq[front] = 0;
  const g = seeCapture(b, s, behind);
  b.sq[front] = saved;
  return g;
}

/**
 * Pincho con el rey delante: responda el rival lo que responda al jaque (apartar el rey o
 * tapar), S tiene que seguir en pie y ganar material: la pieza de detrás o la que se interpone.
 */
function kingSkewerGain(a: Analysis, s: number, behind: number): number {
  let worst = Infinity;
  const moves = a.legalAfter();
  for (let i = 0; i < moves.length; i++) {
    const mv = moves[i];
    const nb = a.after.clone();
    applyMove(nb, mv);
    if (nb.sq[s] !== a.after.sq[s]) return 0;
    const prey = mv.piece === KING ? behind : mv.to;
    const g = attacksSquare(nb, s, prey) ? seeCapture(nb, s, prey) : 0;
    if (g < worst) worst = g;
    if (worst <= 0) return 0;
  }
  return moves.length > 0 ? worst : 0;
}

function skewerIntensity(gain: number): number {
  if (gain <= 1) return 2;
  if (gain <= 3) return 3;
  if (gain <= 5) return 4;
  return 5;
}

export function detectLines(a: Analysis, usedLines: Set<number>): { events: TacticEvent[]; kingTargeted: boolean } {
  const { after, me, opp, to } = a;
  const sq = after.sq;
  const events: TacticEvent[] = [];
  let kingTargeted = false;
  const hits = scanLines(after, me);
  const safe = (s: number): boolean => a.oppCaptureGain(s) <= 0;

  // ── Clavadas y pinchos: S → pieza rival → pieza rival ──
  for (const hit of hits) {
    const { s, dir, p1, p2 } = hit;
    if (p2 < 0 || sideOf(sq[p1]) !== opp || sideOf(sq[p2]) !== opp) continue;
    const front = typeOf(sq[p1]);
    const back = typeOf(sq[p2]);
    const isAbsolutePin = front !== KING && back === KING;
    // Pincho: lo de detrás tiene que ser una pieza (un peón detrás no merece la fiesta).
    const isSkewer = (front === KING || VAL[front] > VAL[back]) && back !== PAWN && back !== KING;
    const isRelativePin = !isAbsolutePin && !isSkewer && VAL[back] > VAL[front];
    if (!isAbsolutePin && !isSkewer && !isRelativePin) continue;
    if (sameLineBefore(a, hit)) continue;
    if (!safe(s)) continue;

    if (isSkewer) {
      let gain: number;
      if (front === KING) {
        gain = kingSkewerGain(a, s, p2);
      } else {
        if (seeCapture(after, s, p1) <= 0 || !frontCannotTake(a, p1, s)) continue;
        gain = gainBehind(after, s, p1, p2);
      }
      if (gain <= 0) continue;
      events.push(
        a.event('pincho', skewerIntensity(gain), { actor: s, targets: [p1, p2], lines: [[s, p2]] }),
      );
      usedLines.add(s * 8 + dir);
      if (front === KING) kingTargeted = true;
      continue;
    }

    // Clavadas: la pieza clavada tiene que ser una pieza (un peón tapando no se celebra).
    if (front === PAWN) continue;
    if (!frontCannotTake(a, p1, s)) continue;
    const winsPinned = bestCaptureOn(after, p1, me).gain > 0;
    if (isAbsolutePin) {
      let intensity = 3;
      if (front === QUEEN) intensity = 5;
      else if (front === ROOK && typeOf(sq[s]) === BISHOP) intensity = 4;
      else if (winsPinned) intensity = 4;
      events.push(
        a.event('clavada-absoluta', intensity, { actor: s, through: [p1], targets: [p2], lines: [[s, p2]] }),
      );
      usedLines.add(s * 8 + dir);
    } else {
      if (gainBehind(after, s, p1, p2) <= 0) continue;
      events.push(
        a.event('clavada-relativa', winsPinned ? 4 : 3, { actor: s, through: [p1], targets: [p2], lines: [[s, p2]] }),
      );
      usedLines.add(s * 8 + dir);
    }
  }

  // ── Batería: dos piezas de largo alcance juntas en una línea que apunta a campo rival ──
  const battery = findBattery(a, hits);
  if (battery) {
    events.push(battery.event);
    for (const key of battery.lines) usedLines.add(key);
  }

  // ── Rayos X: S alineada con rey, dama (o torre, si S es alfil) con una sola pieza en medio ──
  let best: { hit: LineHit; score: number } | null = null;
  for (const hit of hits) {
    const { s, dir, p1, p2 } = hit;
    if (p2 < 0 || sideOf(sq[p2]) !== opp) continue;
    const target = typeOf(sq[p2]);
    const st = typeOf(sq[s]);
    if (!(target === KING || target === QUEEN || (target === ROOK && st === BISHOP))) continue;
    // Una torre tras su propio peón (la de a8 vista desde g2 en cualquier fianchetto) es paisaje.
    if (target === ROOK && typeOf(sq[p1]) === PAWN) continue;
    if (usedLines.has(s * 8 + dir)) continue;
    const mid = sq[p1];
    if (sideOf(mid) === me) {
      // Otra pieza propia que recorre la misma línea delante: eso es una batería, no rayos X.
      // Y «ver a través» del propio rey no tiene ninguna gracia.
      if (slidesAlong(typeOf(mid), dir) || typeOf(mid) === KING) continue;
    } else {
      // El rey en medio es un jaque; una pieza que mira de vuelta a S es un cara a cara.
      if (typeOf(mid) === KING || attacksSquare(after, p1, s)) continue;
    }
    // ¿Nueva? Antes S no debía estar ya alineada con el objetivo con cero o una pieza en medio.
    const sPrev = a.prevSquare(s);
    if (sPrev >= 0 && a.before.sq[sPrev] === sq[s]) {
      const d0 = lineDir(sPrev, p2);
      if (d0 >= 0 && slidesAlong(st, d0)) {
        const between = countBetween(a.before, sPrev, p2);
        if (between >= 0 && between <= 1) continue;
      }
    }
    if (!safe(s)) continue;
    const score = VAL[target] * 2 + (s === to ? 1 : 0);
    if (!best || score > best.score) best = { hit, score };
  }
  if (best) {
    const { s, p1, p2 } = best.hit;
    events.push(a.event('rayos-x', 2, { actor: s, through: [p1], targets: [p2], lines: [[s, p2]] }));
  }

  // ── Interferencia ──
  const interference = findInterference(a);
  if (interference) events.push(interference);

  return { events, kingTargeted };
}

function findBattery(a: Analysis, hits: LineHit[]): { event: TacticEvent; lines: number[] } | null {
  const { after, before, me, opp, oppKing } = a;
  const sq = after.sq;
  let best: { back: number; front: number; dir: number; aim: number; target: number; score: number } | null = null;
  for (const hit of hits) {
    const { s, dir, p1, p2 } = hit;
    const frontPiece = sq[p1];
    if (sideOf(frontPiece) !== me || !slidesAlong(typeOf(frontPiece), dir)) continue;
    // ¿Hacia dónde apunta? A una pieza rival, o a campo rival por una línea despejada.
    let aim = -1;
    let target = -1;
    if (p2 >= 0) {
      if (sideOf(sq[p2]) !== opp) continue;
      aim = p2;
      target = p2;
    } else {
      const ray = RAYS[p1][dir];
      if (ray.length === 0) continue;
      const end = ray[ray.length - 1];
      let deep = relRank(end, me) >= 7;
      for (let i = 0; i < ray.length && !deep; i++) if (inKingZone(ray[i], oppKing, opp)) deep = true;
      if (!deep) continue;
      aim = end;
    }
    // ¿Nueva? Antes estas dos piezas no estaban ya juntas en una línea.
    const backPrev = a.prevSquare(s);
    const frontPrev = a.prevSquare(p1);
    if (backPrev >= 0 && frontPrev >= 0 && before.sq[backPrev] === sq[s] && before.sq[frontPrev] === frontPiece) {
      const d0 = lineDir(backPrev, frontPrev);
      if (
        d0 >= 0 &&
        slidesAlong(typeOf(sq[s]), d0) &&
        slidesAlong(typeOf(frontPiece), d0) &&
        firstPiece(before, backPrev, d0) === frontPrev
      ) {
        continue;
      }
    }
    if (a.oppCaptureGain(s) > 0 || a.oppCaptureGain(p1) > 0) continue;
    const score = target >= 0 ? 10 + VAL[sq[target] & 7] : 1;
    if (!best || score > best.score) best = { back: s, front: p1, dir, aim, target, score };
  }
  if (!best) return null;
  const { back, front, dir, aim, target } = best;
  // Más fiesta si la batería apunta a la zona del rey.
  let nearKing = inKingZone(aim, oppKing, opp);
  for (const s of RAYS[front][dir]) {
    if (s === aim) break;
    if (inKingZone(s, oppKing, opp)) nearKing = true;
  }
  const actor = front === a.to || back === a.to ? a.to : front;
  const partner = actor === front ? back : front;
  const event = a.event('bateria', nearKing ? 3 : 2, {
    actor,
    partner,
    targets: target >= 0 ? [target] : [],
    lines: [[back, aim]],
  });
  const od = oppositeDir(dir);
  return { event, lines: [back * 8 + dir, front * 8 + dir, back * 8 + od, front * 8 + od] };
}

/**
 * Interferencia: la pieza movida se planta entre un defensor rival de largo alcance D y la
 * pieza P que defendía, y por eso P pasa a poder capturarse con ganancia.
 */
function findInterference(a: Analysis): TacticEvent | null {
  const { after, before, me, opp, to } = a;
  if (a.move.captured) return null;
  if (a.oppCaptureGain(to) > 0) return null;
  let best: { defender: number; piece: number; gain: number } | null = null;
  for (let d = 0; d < 8; d++) {
    const dSq = firstPiece(after, to, d);
    if (dSq < 0) continue;
    const dp = after.sq[dSq];
    const toward = oppositeDir(d);
    if (sideOf(dp) !== opp || !slidesAlong(typeOf(dp), toward)) continue;
    const pSq = firstPiece(after, to, toward);
    if (pSq < 0) continue;
    const pp = after.sq[pSq];
    if (sideOf(pp) !== opp || typeOf(pp) === KING) continue;
    // Antes, D defendía a P sin nada en medio.
    if (firstPiece(before, dSq, toward) !== pSq) continue;
    if (bestCaptureOn(before, pSq, me).gain > 0) continue;
    const gain = bestCaptureOn(after, pSq, me).gain;
    if (gain <= 0) continue;
    // Causa y efecto: sin D en el tablero, P ya habría estado perdida antes.
    const saved = before.sq[dSq];
    before.sq[dSq] = 0;
    const withoutDefender = bestCaptureOn(before, pSq, me).gain;
    before.sq[dSq] = saved;
    if (withoutDefender <= 0) continue;
    if (!best || gain > best.gain) best = { defender: dSq, piece: pSq, gain };
  }
  if (!best) return null;
  return a.event('interferencia', best.gain >= 5 ? 4 : 3, {
    actor: to,
    targets: [best.piece],
    lines: [[best.defender, best.piece]],
  });
}

