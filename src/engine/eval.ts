/**
 * Evaluación estática «tapered»: mezcla una puntuación de medio juego y otra de final según
 * el material que queda. El material y las tablas pieza-casilla ya vienen sumados de forma
 * incremental en el tablero; aquí se añaden movilidad, estructura de peones (pasados,
 * doblados, aislados), torres en columnas abiertas, pareja de alfiles, seguridad del rey
 * (escudo de peones + atacantes sobre su zona) y los ajustes de final (rey solo, tablas
 * por material).
 */
import * as BD from './board';

type Board = BD.Board;

// Copias locales de las constantes del tablero (ver nota de rendimiento en board.ts).
const WHITE = BD.WHITE;
const PAWN = BD.PAWN;
const KNIGHT = BD.KNIGHT;
const BISHOP = BD.BISHOP;
const ROOK = BD.ROOK;
const QUEEN = BD.QUEEN;

const KNIGHT_DIRS = new Int8Array([-33, -31, -18, -14, 14, 18, 31, 33]);
const DIRS = new Int8Array([-16, -1, 1, 16, -17, -15, 15, 17]);
const DIR_START = new Uint8Array([0, 0, 0, 4, 0, 0, 0]);
const DIR_END = new Uint8Array([0, 0, 0, 8, 4, 8, 8]);

/** Distancia de rey (Chebyshev) entre dos casillas, indexada por diferencia 0x88 + 119. */
const DIST = new Uint8Array(240);
/** Distancia Manhattan, mismo índice. */
const MANHATTAN = new Uint8Array(240);
/** 1 si las casillas son la misma o adyacentes (zona del rey). */
const NEAR = new Uint8Array(240);
/** Distancia al centro (0 en las cuatro casillas centrales … 6 en las esquinas). */
const CENTER_DIST = new Uint8Array(128);

(function initTables(): void {
  for (let a = 0; a < 128; a++) {
    if (a & 0x88) continue;
    const f = a & 7;
    const r = a >> 4;
    CENTER_DIST[a] = (f < 4 ? 3 - f : f - 4) + (r < 4 ? 3 - r : r - 4);
    for (let b = 0; b < 128; b++) {
      if (b & 0x88) continue;
      const df = Math.abs((b & 7) - f);
      const dr = Math.abs((b >> 4) - r);
      const i = b - a + 119;
      DIST[i] = Math.max(df, dr);
      MANHATTAN[i] = df + dr;
      NEAR[i] = df <= 1 && dr <= 1 ? 1 : 0;
    }
  }
})();

/** Fila del peón más retrasado (lo) y más avanzado (hi) por color y columna; con centinelas. */
const NO_PAWN_LO = 8;
const NO_PAWN_HI = -1;
const pawnLo = new Int8Array(20);
const pawnHi = new Int8Array(20);

/** Bonificación de peón pasado según su fila relativa (0..7). */
const PASSED_MG = new Int32Array([0, 0, 4, 8, 18, 32, 50, 0]);
const PASSED_EG = new Int32Array([0, 6, 10, 22, 42, 70, 105, 0]);

/** Penalización de medio juego según las «unidades de ataque» sobre la zona del rey. */
const KING_DANGER = new Int32Array(64);
for (let i = 0; i < 64; i++) KING_DANGER[i] = Math.min(320, Math.round((i * i) / 5));

const BISHOP_PAIR_MG = 24;
const BISHOP_PAIR_EG = 44;
const TEMPO = 10;

// Resultados parciales de `evalSide` (así no hay que devolver objetos).
let sideMg = 0;
let sideEg = 0;
let sideUnits = 0;
let sideAttackers = 0;

function collectPawns(b: Board, color: number): void {
  const sq = b.sq;
  const list = b.list;
  const base = color << 4;
  const n = b.num[color];
  const off = color * 10 + 1;
  const pawn = (color << 3) | PAWN;
  for (let i = 1; i < n; i++) {
    const s = list[base + i];
    if (sq[s] !== pawn) continue;
    const f = off + (s & 7);
    const r = s >> 4;
    if (r < pawnLo[f]) pawnLo[f] = r;
    if (r > pawnHi[f]) pawnHi[f] = r;
  }
}

/** Escudo de peones delante del rey (solo cuenta en el medio juego). */
function pawnShield(color: number, king: number): number {
  const kr = king >> 4;
  const kf = king & 7;
  const rel = color === WHITE ? kr : 7 - kr;
  if (rel > 1) return -12;
  const own = color * 10 + 1;
  const opp = (color ^ 1) * 10 + 1;
  let score = 0;
  const from = kf > 0 ? kf - 1 : 0;
  const to = kf < 7 ? kf + 1 : 7;
  for (let f = from; f <= to; f++) {
    let dist: number;
    if (color === WHITE) {
      const lo = pawnLo[own + f];
      dist = lo === NO_PAWN_LO ? -1 : lo - kr;
    } else {
      const hi = pawnHi[own + f];
      dist = hi === NO_PAWN_HI ? -1 : kr - hi;
    }
    if (dist < 0) {
      // Sin peón propio en la columna; peor todavía si tampoco hay peón rival (columna abierta).
      score -= pawnLo[opp + f] === NO_PAWN_LO ? 32 : 20;
    } else if (dist <= 1) {
      score += 10;
    } else if (dist === 2) {
      score += 2;
    } else {
      score -= 8;
    }
  }
  return score;
}

function evalSide(b: Board, us: number): void {
  const sq = b.sq;
  const list = b.list;
  const them = us ^ 1;
  const base = us << 4;
  const n = b.num[us];
  const own = us * 10 + 1;
  const opp = them * 10 + 1;
  const ownKing = list[base];
  const enemyKing = list[them << 4];
  const fwd = us === WHITE ? 16 : -16;
  let mg = 0;
  let eg = 0;
  let units = 0;
  let attackers = 0;

  for (let i = 1; i < n; i++) {
    const s = list[base + i];
    const type = sq[s] & 7;

    if (type === PAWN) {
      const f = s & 7;
      const r = s >> 4;
      let passed: boolean;
      let doubled: boolean;
      if (us === WHITE) {
        passed = pawnHi[opp + f - 1] <= r && pawnHi[opp + f] <= r && pawnHi[opp + f + 1] <= r;
        doubled = pawnHi[own + f] > r;
      } else {
        passed = pawnLo[opp + f - 1] >= r && pawnLo[opp + f] >= r && pawnLo[opp + f + 1] >= r;
        doubled = pawnLo[own + f] < r;
      }
      if (doubled) {
        mg -= 8;
        eg -= 18;
      } else if (passed) {
        const rel = us === WHITE ? r : 7 - r;
        const front = s + fwd;
        let bonus = PASSED_EG[rel];
        if (sq[front] !== 0) bonus = (bonus * 5) >> 3; // bloqueado
        if (rel >= 3) {
          // En el final importa quién llega antes a la casilla de delante del peón.
          bonus += (DIST[enemyKing - front + 119] * 4 - DIST[ownKing - front + 119] * 2) * (rel - 2);
        }
        mg += PASSED_MG[rel];
        eg += bonus;
      }
      if (pawnLo[own + f - 1] === NO_PAWN_LO && pawnLo[own + f + 1] === NO_PAWN_LO) {
        mg -= 9;
        eg -= 12;
      }
      continue;
    }

    let mob = 0;
    let att = 0;
    if (type === KNIGHT) {
      for (let j = 0; j < 8; j++) {
        const to = s + KNIGHT_DIRS[j];
        if (to & 0x88) continue;
        const p = sq[to];
        if (p !== 0 && p >> 3 === us) continue;
        mob++;
        att += NEAR[to - enemyKing + 119];
      }
      mg += (mob - 4) * 4;
      eg += (mob - 4) * 4;
      if (att) {
        attackers++;
        units += att * 2;
      }
      continue;
    }

    const end = DIR_END[type];
    for (let j = DIR_START[type]; j < end; j++) {
      const step = DIRS[j];
      let to = s + step;
      while ((to & 0x88) === 0) {
        const p = sq[to];
        if (p !== 0) {
          if (p >> 3 !== us) {
            mob++;
            att += NEAR[to - enemyKing + 119];
          }
          break;
        }
        mob++;
        att += NEAR[to - enemyKing + 119];
        to += step;
      }
    }

    if (type === BISHOP) {
      mg += (mob - 6) * 4;
      eg += (mob - 6) * 4;
      if (att) {
        attackers++;
        units += att * 2;
      }
    } else if (type === ROOK) {
      mg += (mob - 7) * 2;
      eg += (mob - 7) * 4;
      const f = s & 7;
      if (pawnLo[own + f] === NO_PAWN_LO) {
        if (pawnLo[opp + f] === NO_PAWN_LO) {
          mg += 18;
          eg += 8;
        } else {
          mg += 9;
          eg += 4;
        }
      }
      if (att) {
        attackers++;
        units += att * 3;
      }
    } else {
      mg += mob - 14;
      eg += (mob - 14) * 2;
      if (att) {
        attackers++;
        units += att * 5;
      }
    }
  }

  if (b.pieces[(us << 3) | BISHOP] >= 2) {
    mg += BISHOP_PAIR_MG;
    eg += BISHOP_PAIR_EG;
  }
  mg += pawnShield(us, ownKing);

  sideMg = mg;
  sideEg = eg;
  sideUnits = units;
  sideAttackers = attackers;
}

/** Material sin peones en «puntos» clásicos (3/3/5/9). */
function pieceUnits(b: Board, color: number): number {
  const p = b.pieces;
  const c = color << 3;
  return 3 * (p[c | KNIGHT] + p[c | BISHOP]) + 5 * p[c | ROOK] + 9 * p[c | QUEEN];
}

/**
 * Sin peones en el bando que va por delante la ventaja puede no bastar para ganar:
 * una pieza menor sola no da mate, torre contra alfil suele ser tablas, etc.
 */
function scaleWithoutPawns(b: Board, strong: number, score: number): number {
  const strongUnits = pieceUnits(b, strong);
  const weakUnits = pieceUnits(b, strong ^ 1);
  if (strongUnits <= 3) return 0;
  const p = b.pieces;
  const c = strong << 3;
  if (p[c | KNIGHT] === 2 && strongUnits === 6 && weakUnits === 0) return (score / 16) | 0; // dos caballos
  if (strongUnits - weakUnits <= 3) return (score / 4) | 0;
  return score;
}

/** Rey solo contra material de mate: empujarlo al borde y acercar el rey propio. */
function mopUp(b: Board, strong: number): number {
  const strongKing = b.list[strong << 4];
  const weakKing = b.list[(strong ^ 1) << 4];
  return CENTER_DIST[weakKing] * 12 + (14 - MANHATTAN[strongKing - weakKing + 119]) * 5;
}

/** Evaluación en centipeones desde el punto de vista del bando al que le toca mover. */
export function evaluate(b: Board): number {
  let mg = b.mg;
  let eg = b.eg;

  pawnLo.fill(NO_PAWN_LO);
  pawnHi.fill(NO_PAWN_HI);
  collectPawns(b, 0);
  collectPawns(b, 1);

  evalSide(b, 0);
  mg += sideMg;
  eg += sideEg;
  const whiteUnits = sideUnits;
  const whiteAttackers = sideAttackers;
  evalSide(b, 1);
  mg -= sideMg;
  eg -= sideEg;
  const blackUnits = sideUnits;
  const blackAttackers = sideAttackers;

  // Seguridad del rey: hacen falta al menos dos atacantes; sin dama el peligro baja a la mitad.
  if (whiteAttackers >= 2) {
    const danger = KING_DANGER[whiteUnits > 63 ? 63 : whiteUnits];
    mg += b.pieces[QUEEN] > 0 ? danger : danger >> 1;
  }
  if (blackAttackers >= 2) {
    const danger = KING_DANGER[blackUnits > 63 ? 63 : blackUnits];
    mg -= b.pieces[8 | QUEEN] > 0 ? danger : danger >> 1;
  }

  // Rey solo: técnica de mate.
  if (b.num[1] === 1 && b.num[0] > 1) eg += mopUp(b, 0);
  else if (b.num[0] === 1 && b.num[1] > 1) eg -= mopUp(b, 1);

  const phase = b.phase > 24 ? 24 : b.phase;
  let score = ((mg * phase + eg * (24 - phase)) / 24) | 0;

  if (score > 0) {
    if (b.pieces[PAWN] === 0) score = scaleWithoutPawns(b, 0, score);
  } else if (score < 0) {
    if (b.pieces[8 | PAWN] === 0) score = scaleWithoutPawns(b, 1, score);
  }
  // Cuanto más cerca de la regla de las 50 jugadas, menos vale la ventaja: empuja a progresar.
  if (b.halfmove > 8) score = ((score * (200 - (b.halfmove > 100 ? 100 : b.halfmove))) / 200) | 0;

  return (b.side === WHITE ? score : -score) + TEMPO;
}
