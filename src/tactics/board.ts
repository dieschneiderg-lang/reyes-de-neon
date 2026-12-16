/**
 * Modelo ligero de tablero para el detector de tácticas.
 *
 * chess.js es cómodo pero lento para lo que hace falta aquí (decenas de consultas de
 * atacantes e intercambios por jugada, en un móvil). Este módulo guarda el tablero en un
 * array de 64 bytes y ofrece justo lo necesario: rayos, atacantes, piezas intermedias,
 * generación de jugadas legales y SEE (evaluación estática de intercambios).
 *
 * Convenciones:
 *   - Casilla = índice 0…63, con a1 = 0, h1 = 7, a8 = 56, h8 = 63.
 *   - Pieza   = tipo (1…6) | bando << 3. 0 = casilla vacía.
 *   - Bando   = 0 blancas, 1 negras.
 *   - Dirección = 0…7 en el sentido de las agujas del reloj empezando por el norte
 *     (N, NE, E, SE, S, SO, O, NO). Las pares son ortogonales; las impares, diagonales.
 */
import type { Square } from '../shared/types';

export type Side = 0 | 1;

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

/** Valor por tipo de pieza. El rey vale «infinito» para ordenar y para el SEE. */
export const VAL: readonly number[] = [0, 1, 3, 3, 5, 9, 100];
/** Resultado de «no hay captura posible». */
export const NO_CAPTURE = -1000;
/** Ganancia simbólica de una amenaza sobre el rey (un jaque). */
export const KING_GAIN = 99;

export function typeOf(piece: number): number {
  return piece & 7;
}
export function sideOf(piece: number): Side {
  return (piece >> 3) as Side;
}
export function makePiece(type: number, side: Side): number {
  return type | (side << 3);
}
export function other(side: Side): Side {
  return (1 - side) as Side;
}
export function fileOf(s: number): number {
  return s & 7;
}
export function rankOf(s: number): number {
  return s >> 3;
}
/** Fila relativa 1…8 vista desde `side` (la 1 es su fila de piezas). */
export function relRank(s: number, side: Side): number {
  return side === 0 ? (s >> 3) + 1 : 8 - (s >> 3);
}
export function oppositeDir(d: number): number {
  return (d + 4) & 7;
}
/** ¿Una pieza de este tipo se desliza en esa dirección? */
export function slidesAlong(type: number, dir: number): boolean {
  return type === QUEEN || (type === ROOK && (dir & 1) === 0) || (type === BISHOP && (dir & 1) === 1);
}
export function isSlider(type: number): boolean {
  return type === BISHOP || type === ROOK || type === QUEEN;
}

// ── Geometría precalculada ────────────────────────────────────────────────────

const DF = [0, 1, 1, 1, 0, -1, -1, -1];
const DR = [1, 1, 0, -1, -1, -1, 0, 1];

export const SQUARE_NAMES: Square[] = [];
/** RAYS[casilla][dirección] = casillas en esa dirección, de más cerca a más lejos. */
export const RAYS: number[][][] = [];
export const KNIGHT_STEPS: number[][] = [];
export const KING_STEPS: number[][] = [];
/** PAWN_ATTACKS[bando][casilla] = casillas que ataca un peón de ese bando desde ahí. */
export const PAWN_ATTACKS: number[][][] = [[], []];
/** LINE_DIR[a * 64 + b] = dirección de a hacia b si están alineadas; -1 si no. */
export const LINE_DIR = new Int8Array(4096).fill(-1);

(function buildTables(): void {
  const inside = (f: number, r: number): boolean => f >= 0 && f < 8 && r >= 0 && r < 8;
  const knight = [
    [1, 2],
    [2, 1],
    [2, -1],
    [1, -2],
    [-1, -2],
    [-2, -1],
    [-2, 1],
    [-1, 2],
  ];
  for (let s = 0; s < 64; s++) {
    const f = s & 7;
    const r = s >> 3;
    SQUARE_NAMES.push((String.fromCharCode(97 + f) + String(r + 1)) as Square);
    const rays: number[][] = [];
    const king: number[] = [];
    for (let d = 0; d < 8; d++) {
      const ray: number[] = [];
      let ff = f + DF[d];
      let rr = r + DR[d];
      while (inside(ff, rr)) {
        const t = rr * 8 + ff;
        ray.push(t);
        LINE_DIR[s * 64 + t] = d;
        ff += DF[d];
        rr += DR[d];
      }
      rays.push(ray);
      if (ray.length > 0) king.push(ray[0]);
    }
    RAYS.push(rays);
    KING_STEPS.push(king);
    const ks: number[] = [];
    for (const [df, dr] of knight) if (inside(f + df, r + dr)) ks.push((r + dr) * 8 + f + df);
    KNIGHT_STEPS.push(ks);
    const w: number[] = [];
    const b: number[] = [];
    for (const df of [-1, 1]) {
      if (inside(f + df, r + 1)) w.push((r + 1) * 8 + f + df);
      if (inside(f + df, r - 1)) b.push((r - 1) * 8 + f + df);
    }
    PAWN_ATTACKS[0].push(w);
    PAWN_ATTACKS[1].push(b);
  }
})();

/** Índice de una casilla en notación algebraica; -1 si no es válida. */
export function sqIndex(name: string): number {
  if (name.length !== 2) return -1;
  const f = name.charCodeAt(0) - 97;
  const r = name.charCodeAt(1) - 49;
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1;
}

export function lineDir(a: number, b: number): number {
  return LINE_DIR[a * 64 + b];
}

export function areAdjacent(a: number, b: number): boolean {
  if (a === b) return false;
  const df = (a & 7) - (b & 7);
  const dr = (a >> 3) - (b >> 3);
  return df >= -1 && df <= 1 && dr >= -1 && dr <= 1;
}

/**
 * Zona del rey: sus casillas vecinas y las tres de «dos filas por delante»
 * (hacia el campo contrario). Es donde un sacrificio huele a ataque.
 */
export function inKingZone(s: number, king: number, kingSide: Side): boolean {
  const df = (s & 7) - (king & 7);
  if (df < -1 || df > 1) return false;
  const forward = ((s >> 3) - (king >> 3)) * (kingSide === 0 ? 1 : -1);
  return forward >= -1 && forward <= 2;
}

// ── Tablero ───────────────────────────────────────────────────────────────────

export const CASTLE_WK = 1;
export const CASTLE_WQ = 2;
export const CASTLE_BK = 4;
export const CASTLE_BQ = 8;

export class Board {
  sq: Uint8Array;
  turn: Side = 0;
  /** Bits CASTLE_*. */
  castling = 0;
  /** Casilla de captura al paso, o -1. */
  ep = -1;
  /** Casilla del rey de cada bando (-1 si el FEN no lo trae). */
  king: [number, number] = [-1, -1];
  fullmove = 1;

  constructor(squares?: Uint8Array) {
    this.sq = squares ? new Uint8Array(squares) : new Uint8Array(64);
  }

  clone(): Board {
    const b = new Board(this.sq);
    b.turn = this.turn;
    b.castling = this.castling;
    b.ep = this.ep;
    b.king = [this.king[0], this.king[1]];
    b.fullmove = this.fullmove;
    return b;
  }
}

/** Lee un FEN sin validar reglas (tolera campos ausentes). */
export function parseFen(fen: string): Board {
  const b = new Board();
  const parts = fen.trim().split(/\s+/);
  const placement = parts[0] ?? '';
  let rank = 7;
  let file = 0;
  for (let i = 0; i < placement.length; i++) {
    const ch = placement.charCodeAt(i);
    if (ch === 47) {
      // '/'
      rank--;
      file = 0;
      continue;
    }
    if (ch >= 49 && ch <= 56) {
      file += ch - 48;
      continue;
    }
    let type = 0;
    switch (ch | 32) {
      case 112:
        type = PAWN;
        break;
      case 110:
        type = KNIGHT;
        break;
      case 98:
        type = BISHOP;
        break;
      case 114:
        type = ROOK;
        break;
      case 113:
        type = QUEEN;
        break;
      case 107:
        type = KING;
        break;
    }
    if (type !== 0 && rank >= 0 && file < 8) {
      const side: Side = ch >= 97 ? 1 : 0;
      const s = rank * 8 + file;
      b.sq[s] = type | (side << 3);
      if (type === KING) b.king[side] = s;
    }
    file++;
  }
  b.turn = parts[1] === 'b' ? 1 : 0;
  const rights = parts[2] ?? '-';
  if (rights.includes('K')) b.castling |= CASTLE_WK;
  if (rights.includes('Q')) b.castling |= CASTLE_WQ;
  if (rights.includes('k')) b.castling |= CASTLE_BK;
  if (rights.includes('q')) b.castling |= CASTLE_BQ;
  b.ep = parts[3] ? sqIndex(parts[3]) : -1;
  const full = Number.parseInt(parts[5] ?? '1', 10);
  b.fullmove = Number.isFinite(full) && full > 0 ? full : 1;
  return b;
}

// ── Rayos y ataques ───────────────────────────────────────────────────────────

/** Primera pieza que se encuentra desde `from` en la dirección `dir`; -1 si no hay. */
export function firstPiece(b: Board, from: number, dir: number): number {
  const ray = RAYS[from][dir];
  const sq = b.sq;
  for (let i = 0; i < ray.length; i++) if (sq[ray[i]] !== 0) return ray[i];
  return -1;
}

/** Número de piezas estrictamente entre dos casillas alineadas (-1 si no lo están). */
export function countBetween(b: Board, from: number, to: number): number {
  const d = LINE_DIR[from * 64 + to];
  if (d < 0) return -1;
  const ray = RAYS[from][d];
  let n = 0;
  for (let i = 0; i < ray.length; i++) {
    if (ray[i] === to) return n;
    if (b.sq[ray[i]] !== 0) n++;
  }
  return -1;
}

/** ¿La pieza de `from` ataca (o defiende) la casilla `to` con la ocupación actual? */
export function attacksSquare(b: Board, from: number, to: number): boolean {
  const p = b.sq[from];
  if (p === 0 || from === to) return false;
  const type = p & 7;
  switch (type) {
    case PAWN: {
      const a = PAWN_ATTACKS[p >> 3][from];
      return a[0] === to || a[1] === to;
    }
    case KNIGHT: {
      const df = Math.abs((from & 7) - (to & 7));
      const dr = Math.abs((from >> 3) - (to >> 3));
      return (df === 1 && dr === 2) || (df === 2 && dr === 1);
    }
    case KING:
      return areAdjacent(from, to);
    default: {
      const d = LINE_DIR[from * 64 + to];
      if (d < 0 || !slidesAlong(type, d)) return false;
      const ray = RAYS[from][d];
      for (let i = 0; i < ray.length; i++) {
        if (ray[i] === to) return true;
        if (b.sq[ray[i]] !== 0) return false;
      }
      return false;
    }
  }
}

/** Casillas de las piezas de `side` que atacan `to` (sin rayos X). */
export function attackersOf(b: Board, to: number, side: Side): number[] {
  const sq = b.sq;
  const out: number[] = [];
  const base = side << 3;
  const pawn = PAWN | base;
  const knight = KNIGHT | base;
  const king = KING | base;
  const pa = PAWN_ATTACKS[1 - side][to];
  for (let i = 0; i < pa.length; i++) if (sq[pa[i]] === pawn) out.push(pa[i]);
  const ks = KNIGHT_STEPS[to];
  for (let i = 0; i < ks.length; i++) if (sq[ks[i]] === knight) out.push(ks[i]);
  const kk = KING_STEPS[to];
  for (let i = 0; i < kk.length; i++) if (sq[kk[i]] === king) out.push(kk[i]);
  const rays = RAYS[to];
  for (let d = 0; d < 8; d++) {
    const ray = rays[d];
    for (let i = 0; i < ray.length; i++) {
      const p = sq[ray[i]];
      if (p === 0) continue;
      if (p >> 3 === side) {
        const t = p & 7;
        if (t === QUEEN || (t === ROOK && (d & 1) === 0) || (t === BISHOP && (d & 1) === 1)) out.push(ray[i]);
      }
      break;
    }
  }
  return out;
}

/** ¿Alguna pieza de `side` ataca `to`? */
export function isAttacked(b: Board, to: number, side: Side): boolean {
  const sq = b.sq;
  const base = side << 3;
  const pawn = PAWN | base;
  const knight = KNIGHT | base;
  const king = KING | base;
  const pa = PAWN_ATTACKS[1 - side][to];
  for (let i = 0; i < pa.length; i++) if (sq[pa[i]] === pawn) return true;
  const ks = KNIGHT_STEPS[to];
  for (let i = 0; i < ks.length; i++) if (sq[ks[i]] === knight) return true;
  const kk = KING_STEPS[to];
  for (let i = 0; i < kk.length; i++) if (sq[kk[i]] === king) return true;
  const rays = RAYS[to];
  for (let d = 0; d < 8; d++) {
    const ray = rays[d];
    for (let i = 0; i < ray.length; i++) {
      const p = sq[ray[i]];
      if (p === 0) continue;
      if (p >> 3 === side) {
        const t = p & 7;
        if (t === QUEEN || (t === ROOK && (d & 1) === 0) || (t === BISHOP && (d & 1) === 1)) return true;
      }
      break;
    }
  }
  return false;
}

/** ¿Está en jaque el rey de `side`? */
export function inCheck(b: Board, side: Side): boolean {
  const k = b.king[side];
  return k >= 0 && isAttacked(b, k, other(side));
}

/** Piezas rivales que la pieza de `s` ataca directamente (para las de largo alcance, la primera de cada rayo). */
export function directTargets(b: Board, s: number): number[] {
  const p = b.sq[s];
  const out: number[] = [];
  if (p === 0) return out;
  const side = p >> 3;
  const type = p & 7;
  const sq = b.sq;
  const isEnemy = (t: number): boolean => sq[t] !== 0 && sq[t] >> 3 !== side;
  if (type === PAWN) {
    for (const t of PAWN_ATTACKS[side][s]) if (isEnemy(t)) out.push(t);
  } else if (type === KNIGHT) {
    for (const t of KNIGHT_STEPS[s]) if (isEnemy(t)) out.push(t);
  } else if (type === KING) {
    for (const t of KING_STEPS[s]) if (isEnemy(t)) out.push(t);
  } else {
    for (let d = 0; d < 8; d++) {
      if (!slidesAlong(type, d)) continue;
      const t = firstPiece(b, s, d);
      if (t >= 0 && isEnemy(t)) out.push(t);
    }
  }
  return out;
}

/** Piezas propias (no el rey) que la pieza de `s` defiende directamente. */
export function directlyDefended(b: Board, s: number): number[] {
  const p = b.sq[s];
  const out: number[] = [];
  if (p === 0) return out;
  const side = p >> 3;
  const type = p & 7;
  const sq = b.sq;
  const isFriend = (t: number): boolean => sq[t] !== 0 && sq[t] >> 3 === side && (sq[t] & 7) !== KING;
  if (type === PAWN) {
    for (const t of PAWN_ATTACKS[side][s]) if (isFriend(t)) out.push(t);
  } else if (type === KNIGHT) {
    for (const t of KNIGHT_STEPS[s]) if (isFriend(t)) out.push(t);
  } else if (type === KING) {
    for (const t of KING_STEPS[s]) if (isFriend(t)) out.push(t);
  } else {
    for (let d = 0; d < 8; d++) {
      if (!slidesAlong(type, d)) continue;
      const t = firstPiece(b, s, d);
      if (t >= 0 && isFriend(t)) out.push(t);
    }
  }
  return out;
}

// ── Jugadas ───────────────────────────────────────────────────────────────────

export const MV_NORMAL = 0;
export const MV_EP = 1;
export const MV_CASTLE_K = 2;
export const MV_CASTLE_Q = 3;
export const MV_DOUBLE = 4;

export interface Mv {
  from: number;
  to: number;
  /** Tipo de la pieza que mueve. */
  piece: number;
  /** Tipo de la pieza capturada; 0 si no captura. */
  captured: number;
  /** Tipo al que corona; 0 si no corona. */
  promo: number;
  kind: number;
}

/** Casilla donde está la pieza que captura la jugada (distinta de `to` solo al paso). */
export function capturedSquareOf(mv: Mv, side: Side): number {
  if (mv.captured === 0) return -1;
  return mv.kind === MV_EP ? mv.to + (side === 0 ? -8 : 8) : mv.to;
}

/** Material que gana la jugada por sí sola: lo capturado más el plus de coronar. */
export function materialOf(mv: Mv): number {
  return VAL[mv.captured] + (mv.promo !== 0 ? VAL[mv.promo] - VAL[PAWN] : 0);
}

function kingSafeAfter(b: Board, mv: Mv, side: Side): boolean {
  const sq = b.sq;
  const from = mv.from;
  const to = mv.to;
  const pFrom = sq[from];
  const pTo = sq[to];
  let epSq = -1;
  let epPiece = 0;
  sq[from] = 0;
  sq[to] = pFrom;
  if (mv.kind === MV_EP) {
    epSq = to + (side === 0 ? -8 : 8);
    epPiece = sq[epSq];
    sq[epSq] = 0;
  }
  const k = (pFrom & 7) === KING ? to : b.king[side];
  const safe = k < 0 || !isAttacked(b, k, other(side));
  sq[from] = pFrom;
  sq[to] = pTo;
  if (epSq >= 0) sq[epSq] = epPiece;
  return safe;
}

/** Jugadas legales del bando al que le toca. Nunca incluye «capturas» del rey. */
export function genLegal(b: Board): Mv[] {
  const out: Mv[] = [];
  const side = b.turn;
  const opp = other(side);
  const sq = b.sq;
  const add = (from: number, to: number, piece: number, captured: number, promo: number, kind: number): void => {
    if (captured === KING) return;
    const mv: Mv = { from, to, piece, captured, promo, kind };
    if (kingSafeAfter(b, mv, side)) out.push(mv);
  };
  const addPawn = (from: number, to: number, captured: number): void => {
    const r = to >> 3;
    if (r === 7 || r === 0) {
      add(from, to, PAWN, captured, QUEEN, MV_NORMAL);
      add(from, to, PAWN, captured, ROOK, MV_NORMAL);
      add(from, to, PAWN, captured, BISHOP, MV_NORMAL);
      add(from, to, PAWN, captured, KNIGHT, MV_NORMAL);
    } else {
      add(from, to, PAWN, captured, 0, MV_NORMAL);
    }
  };
  for (let s = 0; s < 64; s++) {
    const p = sq[s];
    if (p === 0 || p >> 3 !== side) continue;
    const type = p & 7;
    if (type === PAWN) {
      const step = side === 0 ? 8 : -8;
      const one = s + step;
      if (one >= 0 && one < 64 && sq[one] === 0) {
        addPawn(s, one, 0);
        const startRank = side === 0 ? 1 : 6;
        if (s >> 3 === startRank && sq[one + step] === 0) add(s, one + step, PAWN, 0, 0, MV_DOUBLE);
      }
      const caps = PAWN_ATTACKS[side][s];
      for (let i = 0; i < caps.length; i++) {
        const c = caps[i];
        const pc = sq[c];
        if (pc !== 0) {
          if (pc >> 3 !== side) addPawn(s, c, pc & 7);
        } else if (c === b.ep && sq[c - step] === (PAWN | (opp << 3))) {
          add(s, c, PAWN, PAWN, 0, MV_EP);
        }
      }
    } else if (type === KNIGHT || type === KING) {
      const steps = type === KNIGHT ? KNIGHT_STEPS[s] : KING_STEPS[s];
      for (let i = 0; i < steps.length; i++) {
        const t = steps[i];
        const pc = sq[t];
        if (pc === 0) add(s, t, type, 0, 0, MV_NORMAL);
        else if (pc >> 3 !== side) add(s, t, type, pc & 7, 0, MV_NORMAL);
      }
    } else {
      for (let d = 0; d < 8; d++) {
        if (!slidesAlong(type, d)) continue;
        const ray = RAYS[s][d];
        for (let i = 0; i < ray.length; i++) {
          const t = ray[i];
          const pc = sq[t];
          if (pc === 0) {
            add(s, t, type, 0, 0, MV_NORMAL);
            continue;
          }
          if (pc >> 3 !== side) add(s, t, type, pc & 7, 0, MV_NORMAL);
          break;
        }
      }
    }
  }
  // Enroques.
  const home = side === 0 ? 4 : 60;
  if (b.king[side] === home && sq[home] === (KING | (side << 3))) {
    const rook = ROOK | (side << 3);
    const kBit = side === 0 ? CASTLE_WK : CASTLE_BK;
    const qBit = side === 0 ? CASTLE_WQ : CASTLE_BQ;
    if ((b.castling & (kBit | qBit)) !== 0 && !isAttacked(b, home, opp)) {
      if (
        (b.castling & kBit) !== 0 &&
        sq[home + 1] === 0 &&
        sq[home + 2] === 0 &&
        sq[home + 3] === rook &&
        !isAttacked(b, home + 1, opp) &&
        !isAttacked(b, home + 2, opp)
      ) {
        out.push({ from: home, to: home + 2, piece: KING, captured: 0, promo: 0, kind: MV_CASTLE_K });
      }
      if (
        (b.castling & qBit) !== 0 &&
        sq[home - 1] === 0 &&
        sq[home - 2] === 0 &&
        sq[home - 3] === 0 &&
        sq[home - 4] === rook &&
        !isAttacked(b, home - 1, opp) &&
        !isAttacked(b, home - 2, opp)
      ) {
        out.push({ from: home, to: home - 2, piece: KING, captured: 0, promo: 0, kind: MV_CASTLE_Q });
      }
    }
  }
  return out;
}

function clearRightsAt(b: Board, s: number): void {
  if (s === 0) b.castling &= ~CASTLE_WQ;
  else if (s === 7) b.castling &= ~CASTLE_WK;
  else if (s === 56) b.castling &= ~CASTLE_BQ;
  else if (s === 63) b.castling &= ~CASTLE_BK;
}

/** Aplica la jugada sobre el propio tablero (no se puede deshacer: clona antes si hace falta). */
export function applyMove(b: Board, mv: Mv): void {
  const side = b.turn;
  const sq = b.sq;
  const p = sq[mv.from];
  sq[mv.from] = 0;
  if (mv.kind === MV_EP) sq[mv.to + (side === 0 ? -8 : 8)] = 0;
  sq[mv.to] = mv.promo !== 0 ? mv.promo | (side << 3) : p;
  if (mv.kind === MV_CASTLE_K) {
    sq[mv.to + 1] = 0;
    sq[mv.to - 1] = ROOK | (side << 3);
  } else if (mv.kind === MV_CASTLE_Q) {
    sq[mv.to - 2] = 0;
    sq[mv.to + 1] = ROOK | (side << 3);
  }
  if ((p & 7) === KING) {
    b.king[side] = mv.to;
    b.castling &= side === 0 ? ~(CASTLE_WK | CASTLE_WQ) : ~(CASTLE_BK | CASTLE_BQ);
  }
  clearRightsAt(b, mv.from);
  clearRightsAt(b, mv.to);
  b.ep = mv.kind === MV_DOUBLE ? (mv.from + mv.to) >> 1 : -1;
  if (side === 1) b.fullmove++;
  b.turn = other(side);
}

/** Copia del tablero con la jugada hecha. */
export function boardAfter(b: Board, mv: Mv): Board {
  const nb = b.clone();
  applyMove(nb, mv);
  return nb;
}

/** Primera jugada que da mate en una para el bando al que le toca, o null. */
export function mateInOne(b: Board): Mv | null {
  const side = b.turn;
  const opp = other(side);
  const moves = genLegal(b);
  for (let i = 0; i < moves.length; i++) {
    const nb = boardAfter(b, moves[i]);
    if (!inCheck(nb, opp)) continue;
    if (genLegal(nb).length === 0) return moves[i];
  }
  return null;
}

/** ¿El bando al que le toca tiene alguna jugada que dé jaque? */
export function hasCheckingMove(b: Board): boolean {
  const opp = other(b.turn);
  const moves = genLegal(b);
  for (let i = 0; i < moves.length; i++) {
    if (inCheck(boardAfter(b, moves[i]), opp)) return true;
  }
  return false;
}

// ── SEE: evaluación estática de intercambios ──────────────────────────────────
//
// Los intercambios se simulan moviendo de verdad las piezas sobre el array (y deshaciendo
// al volver), así que los rayos X salen solos: cuando una pieza captura y desaparece de su
// casilla, la que tenía detrás pasa a atacar. Además se respetan las clavadas absolutas
// (una pieza clavada no cuenta como atacante fuera de su línea) y el rey solo captura si
// la casilla queda sin atacar.

/**
 * ¿La pieza de `from` (del bando `side`) está clavada contra su rey de forma que no
 * puede ir a `to`? (Sí puede si `to` está en la misma línea de la clavada.)
 */
export function pinnedAgainst(b: Board, from: number, to: number, side: Side): boolean {
  const k = b.king[side];
  if (k < 0 || k === from) return false;
  const d = LINE_DIR[k * 64 + from];
  if (d < 0) return false;
  const ray = RAYS[k][d];
  const sq = b.sq;
  let i = 0;
  for (; i < ray.length; i++) {
    if (ray[i] === from) break;
    if (sq[ray[i]] !== 0) return false;
  }
  for (i++; i < ray.length; i++) {
    const p = sq[ray[i]];
    if (p === 0) continue;
    if (p >> 3 !== side && slidesAlong(p & 7, d)) return LINE_DIR[k * 64 + to] !== d;
    return false;
  }
  return false;
}

function kingCanTake(b: Board, k: number, to: number, side: Side): boolean {
  const sq = b.sq;
  const pk = sq[k];
  const pt = sq[to];
  sq[k] = 0;
  sq[to] = pk;
  const attacked = isAttacked(b, to, other(side));
  sq[k] = pk;
  sq[to] = pt;
  return !attacked;
}

/** Atacante válido de menor valor de `side` sobre `to`; -1 si no hay. */
function pickAttacker(b: Board, to: number, side: Side): number {
  const list = attackersOf(b, to, side);
  let best = -1;
  let bestVal = 1000;
  let king = -1;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    const t = b.sq[a] & 7;
    if (t === KING) {
      king = a;
      continue;
    }
    const v = VAL[t];
    if (v < bestVal && !pinnedAgainst(b, a, to, side)) {
      best = a;
      bestVal = v;
    }
  }
  if (best >= 0) return best;
  if (king >= 0 && kingCanTake(b, king, to, side)) return king;
  return -1;
}

/** Valor de capturar a→to y seguir el mejor intercambio en `to`. Muta y restaura. */
function captureValue(b: Board, a: number, to: number, side: Side): number {
  const sq = b.sq;
  const pa = sq[a];
  const pt = sq[to];
  let gain = VAL[pt & 7];
  let placed = pa;
  if ((pa & 7) === PAWN && to >> 3 === (side === 0 ? 7 : 0)) {
    placed = QUEEN | (side << 3);
    gain += VAL[QUEEN] - VAL[PAWN];
  }
  sq[a] = 0;
  sq[to] = placed;
  const isKing = (pa & 7) === KING;
  const k0 = b.king[side];
  if (isKing) b.king[side] = to;
  const reply = exchange(b, to, other(side));
  if (isKing) b.king[side] = k0;
  sq[a] = pa;
  sq[to] = pt;
  return gain - reply;
}

/** Mejor ganancia (≥ 0) de `side`, que mueve, capturando en `to` con su atacante más barato. */
function exchange(b: Board, to: number, side: Side): number {
  const a = pickAttacker(b, to, side);
  if (a < 0) return 0;
  const v = captureValue(b, a, to, side);
  return v > 0 ? v : 0;
}

/**
 * SEE de la captura concreta `from`×`to` (estática: no exige que sea el turno de `from`).
 * NO_CAPTURE si la pieza está clavada fuera de la línea o es un rey que no puede tomar.
 */
export function seeCapture(b: Board, from: number, to: number): number {
  const p = b.sq[from];
  if (p === 0) return NO_CAPTURE;
  const side = sideOf(p);
  if ((p & 7) === KING) {
    if (!kingCanTake(b, from, to, side)) return NO_CAPTURE;
  } else if (pinnedAgainst(b, from, to, side)) {
    return NO_CAPTURE;
  }
  return captureValue(b, from, to, side);
}

export interface CaptureEval {
  /** Ganancia de la mejor captura; NO_CAPTURE si nadie puede capturar. */
  gain: number;
  /** Casilla de la pieza que haría esa captura; -1 si no hay. */
  from: number;
}

/** Mejor captura estática de `side` sobre la pieza de `to` (a igualdad, la del atacante más barato). */
export function bestCaptureOn(b: Board, to: number, side: Side): CaptureEval {
  const list = attackersOf(b, to, side);
  let gain = NO_CAPTURE;
  let from = -1;
  for (let i = 0; i < list.length; i++) {
    const g = seeCapture(b, list[i], to);
    if (g > gain || (g === gain && g !== NO_CAPTURE && VAL[b.sq[list[i]] & 7] < VAL[b.sq[from] & 7])) {
      gain = g;
      from = list[i];
    }
  }
  return { gain, from };
}

/** Mayor ganancia estática de `side` capturando cualquier pieza rival (0 si no hay nada que ganar). */
export function bestCaptureAnywhere(b: Board, side: Side): number {
  let best = 0;
  const sq = b.sq;
  for (let s = 0; s < 64; s++) {
    const p = sq[s];
    if (p === 0 || p >> 3 === side || (p & 7) === KING) continue;
    const g = bestCaptureOn(b, s, side).gain;
    if (g > best) best = g;
  }
  return best;
}

/**
 * SEE de una jugada legal del bando al que le toca: lo que captura (más el plus de
 * coronar) menos lo que el rival recupera capturando en la casilla de destino.
 */
export function seeOfMove(b: Board, mv: Mv): number {
  const side = b.turn;
  const nb = boardAfter(b, mv);
  return materialOf(mv) - exchange(nb, mv.to, other(side));
}
