/**
 * Tablero del motor: representación 0x88 con listas de piezas.
 *
 *  - Casilla = fila * 16 + columna (a1 = 0, h1 = 7, a8 = 112, h8 = 119). `sq & 0x88` ≠ 0 ⇒ fuera.
 *  - Pieza = color << 3 | tipo (blancas 1..6, negras 9..14; 0 = vacía).
 *  - Jugada = entero de 22 bits: origen (7) | destino (7) | tipo capturado (3) | coronación (3) | bandera (2).
 *  - Hash Zobrist en dos mitades de 32 bits (sin BigInt).
 *  - El material y las tablas pieza-casilla se mantienen de forma incremental en `mg` / `eg` / `phase`.
 *
 * Nota de rendimiento: todo lo que se usa en los bucles calientes es local a este módulo o
 * es un método de `Board` (los `import` entre módulos son lentos bajo el runner de Vitest).
 */
import { buildPieceSquareTables, PHASE_WEIGHT } from './psqt';

export const WHITE = 0;
export const BLACK = 1;

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

export const FLAG_EP = 1;
export const FLAG_CASTLE = 2;
export const FLAG_DOUBLE = 3;

/** Jugada nula / «ninguna» (a1a1 no existe como jugada real). */
export const NO_MOVE = 0;
/** Máximo de jugadas pseudo-legales en una posición (el récord conocido es 218). */
export const MAX_MOVES = 256;

export const START_POSITION_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const CASTLE_WK = 1;
const CASTLE_WQ = 2;
const CASTLE_BK = 4;
const CASTLE_BQ = 8;

const A1 = 0;
const E1 = 4;
const H1 = 7;
const A8 = 112;
const E8 = 116;
const H8 = 119;

/** Entradas por jugada en la pila de deshacer. */
const UNDO_STRIDE = 8;

// ── Tablas geométricas ──────────────────────────────────────────────────────────────

/** Bits de ATTACK / TYPE_BIT. */
const BIT_WPAWN = 1;
const BIT_BPAWN = 2;
const BIT_KNIGHT = 4;
const BIT_DIAG = 8;
const BIT_ORTHO = 16;
const BIT_KING = 32;

/** ATTACK[destino - origen + 119]: qué tipos de pieza pueden atacar con esa diferencia. */
const ATTACK = new Uint8Array(240);
/** STEP[destino - origen + 119]: paso para ir de origen a destino si están alineadas (0 si no). */
const STEP = new Int8Array(240);
/** Bit(s) de ATTACK que corresponden a cada código de pieza. */
const TYPE_BIT = new Uint8Array([
  0, BIT_WPAWN, BIT_KNIGHT, BIT_DIAG, BIT_ORTHO, BIT_DIAG | BIT_ORTHO, BIT_KING, 0,
  0, BIT_BPAWN, BIT_KNIGHT, BIT_DIAG, BIT_ORTHO, BIT_DIAG | BIT_ORTHO, BIT_KING, 0,
]);

const KNIGHT_DIRS = new Int8Array([-33, -31, -18, -14, 14, 18, 31, 33]);
/** Primero las 4 ortogonales (torre), luego las 4 diagonales (alfil). Dama y rey usan las 8. */
const DIRS = new Int8Array([-16, -1, 1, 16, -17, -15, 15, 17]);
/** Rango [inicio, fin) dentro de DIRS para cada tipo deslizante. */
const DIR_START = new Uint8Array([0, 0, 0, 4, 0, 0, 0]);
const DIR_END = new Uint8Array([0, 0, 0, 8, 4, 8, 8]);

/** Derechos de enroque que sobreviven cuando una jugada toca cada casilla. */
const CASTLE_MASK = new Uint8Array(128).fill(15);

(function initGeometry(): void {
  for (let from = 0; from < 128; from++) {
    if (from & 0x88) continue;
    for (let to = 0; to < 128; to++) {
      if (to & 0x88 || to === from) continue;
      const df = (to & 7) - (from & 7);
      const dr = (to >> 4) - (from >> 4);
      const adf = Math.abs(df);
      const adr = Math.abs(dr);
      const i = to - from + 119;
      if ((adf === 1 && adr === 2) || (adf === 2 && adr === 1)) ATTACK[i] |= BIT_KNIGHT;
      if (df === 0 || dr === 0) {
        ATTACK[i] |= BIT_ORTHO;
        STEP[i] = Math.sign(dr) * 16 + Math.sign(df);
      }
      if (adf === adr) {
        ATTACK[i] |= BIT_DIAG;
        STEP[i] = Math.sign(dr) * 16 + Math.sign(df);
      }
      if (adf <= 1 && adr <= 1) ATTACK[i] |= BIT_KING;
      if (adf === 1 && dr === 1) ATTACK[i] |= BIT_WPAWN;
      if (adf === 1 && dr === -1) ATTACK[i] |= BIT_BPAWN;
    }
  }
  CASTLE_MASK[A1] = 15 & ~CASTLE_WQ;
  CASTLE_MASK[E1] = 15 & ~(CASTLE_WK | CASTLE_WQ);
  CASTLE_MASK[H1] = 15 & ~CASTLE_WK;
  CASTLE_MASK[A8] = 15 & ~CASTLE_BQ;
  CASTLE_MASK[E8] = 15 & ~(CASTLE_BK | CASTLE_BQ);
  CASTLE_MASK[H8] = 15 & ~CASTLE_BK;
})();

// ── Zobrist ─────────────────────────────────────────────────────────────────────────

const Z_LO = new Int32Array(16 * 128);
const Z_HI = new Int32Array(16 * 128);
const Z_CASTLE_LO = new Int32Array(16);
const Z_CASTLE_HI = new Int32Array(16);
const Z_EP_LO = new Int32Array(8);
const Z_EP_HI = new Int32Array(8);
let Z_SIDE_LO = 0;
let Z_SIDE_HI = 0;

(function initZobrist(): void {
  // xorshift32 con semilla fija: las claves son las mismas en todas las ejecuciones.
  let s = 0x2f6e2b1d;
  const next = (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return s | 0;
  };
  for (let i = 0; i < Z_LO.length; i++) {
    Z_LO[i] = next();
    Z_HI[i] = next();
  }
  for (let i = 0; i < 16; i++) {
    Z_CASTLE_LO[i] = next();
    Z_CASTLE_HI[i] = next();
  }
  for (let i = 0; i < 8; i++) {
    Z_EP_LO[i] = next();
    Z_EP_HI[i] = next();
  }
  Z_SIDE_LO = next();
  Z_SIDE_HI = next();
})();

// ── Tablas de evaluación incremental ────────────────────────────────────────────────

const PST = buildPieceSquareTables();
const PST_MG = PST.mg;
const PST_EG = PST.eg;
const PHASE = Int32Array.from(PHASE_WEIGHT);

/** Valores para el intercambio estático (SEE), por tipo de pieza. */
const SEE_VALUE = new Int32Array([0, 100, 320, 330, 500, 950, 20000]);
const SEE_GAIN = new Int32Array(40);
const SEE_SQ = new Int32Array(40);
const SEE_PIECE = new Int32Array(40);

// ── Utilidades de notación ──────────────────────────────────────────────────────────

const FILE_CHARS = 'abcdefgh';
const PIECE_CHARS = '.PNBRQK..pnbrqk.';
const PROMO_CHARS = '..nbrq';

export function squareName(sq: number): string {
  return FILE_CHARS[sq & 7] + String((sq >> 4) + 1);
}

/** Devuelve la casilla 0x88 o -1 si el texto no es una casilla. */
export function parseSquare(text: string): number {
  if (text.length !== 2) return -1;
  const file = text.charCodeAt(0) - 97;
  const rank = text.charCodeAt(1) - 49;
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return -1;
  return rank * 16 + file;
}

export function moveFrom(m: number): number {
  return m & 127;
}
export function moveTo(m: number): number {
  return (m >> 7) & 127;
}
export function moveCaptured(m: number): number {
  return (m >> 14) & 7;
}
export function movePromotion(m: number): number {
  return (m >> 17) & 7;
}
export function moveFlag(m: number): number {
  return (m >> 20) & 3;
}

export function moveToUci(m: number): string {
  const promo = (m >> 17) & 7;
  return squareName(m & 127) + squareName((m >> 7) & 127) + (promo ? PROMO_CHARS[promo] : '');
}

// ── Tablero ─────────────────────────────────────────────────────────────────────────

export class Board {
  /** Pieza en cada casilla 0x88. */
  readonly sq = new Uint8Array(128);
  /** Casillas de las piezas: [0..15] blancas, [16..31] negras. El rey ocupa siempre el índice 0. */
  readonly list = new Uint8Array(32);
  /** Índice dentro de la lista de su color de la pieza que hay en cada casilla. */
  readonly idx = new Uint8Array(128);
  /** Número de piezas de cada color. */
  readonly num = new Int32Array(2);
  /** Número de piezas por código de pieza. */
  readonly pieces = new Int32Array(16);

  side = WHITE;
  castle = 0;
  /** Casilla de captura al paso, o -1. Solo se guarda si hay un peón que pueda capturar. */
  ep = -1;
  halfmove = 0;
  fullmove = 1;
  hashLo = 0;
  hashHi = 0;
  /** Material + tablas pieza-casilla, desde las blancas. */
  mg = 0;
  eg = 0;
  phase = 0;
  /** Jugadas hechas desde que se cargó la posición (altura de la pila de deshacer). */
  sp = 0;
  /** Casilla de la última pieza que daba jaque según `computeCheckers`. */
  checkerSq = -1;

  private undo: Int32Array;

  constructor(capacity = 512) {
    this.undo = new Int32Array(Math.max(16, capacity) * UNDO_STRIDE);
    this.setFen(START_POSITION_FEN);
  }

  /** Garantiza sitio en la pila para `plies` jugadas más. */
  ensureCapacity(plies: number): void {
    const needed = (this.sp + plies + 1) * UNDO_STRIDE;
    if (needed <= this.undo.length) return;
    const bigger = new Int32Array(Math.max(needed, this.undo.length * 2));
    bigger.set(this.undo);
    this.undo = bigger;
  }

  // ── FEN ─────────────────────────────────────────────────────────────────────────

  /** Carga una posición FEN. Lanza un Error con mensaje claro si no es válida. */
  setFen(fen: string): void {
    const parts = fen.trim().split(/\s+/);
    const rows = (parts[0] ?? '').split('/');
    if (rows.length !== 8) throw new Error(`FEN no válido (se esperaban 8 filas): "${fen}"`);

    const placed: number[] = [];
    for (let r = 0; r < 8; r++) {
      const rank = 7 - r;
      let file = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          file += ch.charCodeAt(0) - 48;
          continue;
        }
        const piece = PIECE_CHARS.indexOf(ch);
        if (piece <= 0 || ch === '.' || file > 7) throw new Error(`FEN no válido (fila ${rank + 1}): "${fen}"`);
        if ((piece & 7) === PAWN && (rank === 0 || rank === 7)) {
          throw new Error(`FEN no válido (peón en la fila ${rank + 1}): "${fen}"`);
        }
        placed.push((piece << 8) | (rank * 16 + file));
        file++;
      }
      if (file !== 8) throw new Error(`FEN no válido (fila ${rank + 1}): "${fen}"`);
    }

    const sideText = parts[1] ?? 'w';
    if (sideText !== 'w' && sideText !== 'b') throw new Error(`FEN no válido (turno): "${fen}"`);

    this.sq.fill(0);
    this.list.fill(0);
    this.idx.fill(0);
    this.num.fill(0);
    this.pieces.fill(0);
    this.hashLo = 0;
    this.hashHi = 0;
    this.mg = 0;
    this.eg = 0;
    this.phase = 0;
    this.sp = 0;
    this.checkerSq = -1;

    // Los reyes primero: así quedan en el índice 0 de su lista.
    const kings = placed.filter((p) => ((p >> 8) & 7) === KING);
    const others = placed.filter((p) => ((p >> 8) & 7) !== KING);
    const whiteKings = kings.filter((p) => p >> 11 === WHITE).length;
    const blackKings = kings.length - whiteKings;
    if (whiteKings !== 1 || blackKings !== 1) throw new Error(`FEN no válido (debe haber un rey por bando): "${fen}"`);
    for (const p of [...kings, ...others]) {
      const piece = p >> 8;
      if (this.num[piece >> 3] >= 16) throw new Error(`FEN no válido (demasiadas piezas): "${fen}"`);
      this.addPiece(piece, p & 255);
    }

    this.side = sideText === 'w' ? WHITE : BLACK;
    if (this.side === BLACK) {
      this.hashLo ^= Z_SIDE_LO;
      this.hashHi ^= Z_SIDE_HI;
    }

    // Derechos de enroque: solo los que son coherentes con la posición.
    let castle = 0;
    const castleText = parts[2] ?? '-';
    if (castleText !== '-') {
      for (const ch of castleText) {
        if (ch === 'K') castle |= CASTLE_WK;
        else if (ch === 'Q') castle |= CASTLE_WQ;
        else if (ch === 'k') castle |= CASTLE_BK;
        else if (ch === 'q') castle |= CASTLE_BQ;
        else throw new Error(`FEN no válido (enroques): "${fen}"`);
      }
    }
    const wk = this.sq[E1] === KING;
    const bk = this.sq[E8] === (8 | KING);
    if (!wk || this.sq[H1] !== ROOK) castle &= ~CASTLE_WK;
    if (!wk || this.sq[A1] !== ROOK) castle &= ~CASTLE_WQ;
    if (!bk || this.sq[H8] !== (8 | ROOK)) castle &= ~CASTLE_BK;
    if (!bk || this.sq[A8] !== (8 | ROOK)) castle &= ~CASTLE_BQ;
    this.castle = castle;
    this.hashLo ^= Z_CASTLE_LO[castle];
    this.hashHi ^= Z_CASTLE_HI[castle];

    // Al paso: solo si el peón que avanzó existe y hay un peón propio que pueda capturarlo.
    this.ep = -1;
    const epText = parts[3] ?? '-';
    if (epText !== '-') {
      const ep = parseSquare(epText);
      if (ep < 0) throw new Error(`FEN no válido (al paso): "${fen}"`);
      const us = this.side;
      const expectedRank = us === WHITE ? 5 : 2;
      const pawnSq = us === WHITE ? ep - 16 : ep + 16;
      const theirPawn = ((us ^ 1) << 3) | PAWN;
      const ourPawn = (us << 3) | PAWN;
      if (
        ep >> 4 === expectedRank &&
        this.sq[ep] === 0 &&
        this.sq[pawnSq] === theirPawn &&
        (this.sq[pawnSq - 1] === ourPawn || this.sq[pawnSq + 1] === ourPawn)
      ) {
        this.ep = ep;
        this.hashLo ^= Z_EP_LO[ep & 7];
        this.hashHi ^= Z_EP_HI[ep & 7];
      }
    }

    const half = Number.parseInt(parts[4] ?? '0', 10);
    const full = Number.parseInt(parts[5] ?? '1', 10);
    this.halfmove = Number.isFinite(half) && half > 0 ? half : 0;
    this.fullmove = Number.isFinite(full) && full > 0 ? full : 1;

    if (this.isAttacked(this.list[(this.side ^ 1) << 4], this.side)) {
      throw new Error(`FEN no válido (el bando que no mueve está en jaque): "${fen}"`);
    }
  }

  toFen(): string {
    let out = '';
    for (let rank = 7; rank >= 0; rank--) {
      let empty = 0;
      for (let file = 0; file < 8; file++) {
        const piece = this.sq[rank * 16 + file];
        if (piece === 0) {
          empty++;
          continue;
        }
        if (empty) {
          out += String(empty);
          empty = 0;
        }
        out += PIECE_CHARS[piece];
      }
      if (empty) out += String(empty);
      if (rank > 0) out += '/';
    }
    let castle = '';
    if (this.castle & CASTLE_WK) castle += 'K';
    if (this.castle & CASTLE_WQ) castle += 'Q';
    if (this.castle & CASTLE_BK) castle += 'k';
    if (this.castle & CASTLE_BQ) castle += 'q';
    const ep = this.ep >= 0 ? squareName(this.ep) : '-';
    return `${out} ${this.side === WHITE ? 'w' : 'b'} ${castle || '-'} ${ep} ${this.halfmove} ${this.fullmove}`;
  }

  private addPiece(piece: number, square: number): void {
    const color = piece >> 3;
    const n = this.num[color];
    this.sq[square] = piece;
    this.list[(color << 4) + n] = square;
    this.idx[square] = n;
    this.num[color] = n + 1;
    this.pieces[piece]++;
    const k = (piece << 7) | square;
    this.hashLo ^= Z_LO[k];
    this.hashHi ^= Z_HI[k];
    this.mg += PST_MG[k];
    this.eg += PST_EG[k];
    this.phase += PHASE[piece & 7];
  }

  // ── Hacer y deshacer ────────────────────────────────────────────────────────────

  /** Aplica una jugada pseudo-legal. No comprueba la legalidad (ver `isLegal`). */
  make(m: number): void {
    const sq = this.sq;
    const list = this.list;
    const idx = this.idx;
    const u = this.undo;
    const from = m & 127;
    const to = (m >> 7) & 127;
    const flag = (m >> 20) & 3;
    const us = this.side;
    const them = us ^ 1;
    const piece = sq[from];
    const base = this.sp << 3;

    let hLo = this.hashLo;
    let hHi = this.hashHi;
    let mg = this.mg;
    let eg = this.eg;
    const phaseBefore = this.phase;

    u[base] = m;
    u[base + 2] = this.halfmove;
    u[base + 3] = hLo;
    u[base + 4] = hHi;
    u[base + 5] = mg;
    u[base + 6] = eg;

    if (this.ep >= 0) {
      hLo ^= Z_EP_LO[this.ep & 7];
      hHi ^= Z_EP_HI[this.ep & 7];
    }
    hLo ^= Z_CASTLE_LO[this.castle];
    hHi ^= Z_CASTLE_HI[this.castle];
    this.halfmove++;

    let capIdx = 0;
    if ((m >> 14) & 7) {
      const capSq = flag === FLAG_EP ? (us === WHITE ? to - 16 : to + 16) : to;
      const cp = sq[capSq];
      capIdx = idx[capSq];
      const tb = them << 4;
      const last = --this.num[them];
      const lastSq = list[tb + last];
      list[tb + capIdx] = lastSq;
      idx[lastSq] = capIdx;
      sq[capSq] = 0;
      const k = (cp << 7) | capSq;
      hLo ^= Z_LO[k];
      hHi ^= Z_HI[k];
      mg -= PST_MG[k];
      eg -= PST_EG[k];
      this.phase -= PHASE[cp & 7];
      this.pieces[cp]--;
      this.halfmove = 0;
    }
    u[base + 1] = this.castle | ((this.ep + 1) << 4) | (capIdx << 12) | (phaseBefore << 16);

    // Mover la pieza.
    const pi = idx[from];
    sq[from] = 0;
    sq[to] = piece;
    idx[to] = pi;
    list[(us << 4) + pi] = to;
    const kf = (piece << 7) | from;
    const kt = (piece << 7) | to;
    hLo ^= Z_LO[kf] ^ Z_LO[kt];
    hHi ^= Z_HI[kf] ^ Z_HI[kt];
    mg += PST_MG[kt] - PST_MG[kf];
    eg += PST_EG[kt] - PST_EG[kf];

    this.ep = -1;
    if ((piece & 7) === PAWN) {
      this.halfmove = 0;
      const promo = (m >> 17) & 7;
      if (promo) {
        const np = (us << 3) | promo;
        sq[to] = np;
        const kn = (np << 7) | to;
        hLo ^= Z_LO[kt] ^ Z_LO[kn];
        hHi ^= Z_HI[kt] ^ Z_HI[kn];
        mg += PST_MG[kn] - PST_MG[kt];
        eg += PST_EG[kn] - PST_EG[kt];
        this.phase += PHASE[promo];
        this.pieces[piece]--;
        this.pieces[np]++;
      } else if (flag === FLAG_DOUBLE) {
        const theirPawn = (them << 3) | PAWN;
        if (sq[to - 1] === theirPawn || sq[to + 1] === theirPawn) {
          const ep = (from + to) >> 1;
          this.ep = ep;
          hLo ^= Z_EP_LO[ep & 7];
          hHi ^= Z_EP_HI[ep & 7];
        }
      }
    } else if (flag === FLAG_CASTLE) {
      const rf = to > from ? to + 1 : to - 2;
      const rt = to > from ? to - 1 : to + 1;
      const rook = sq[rf];
      const ri = idx[rf];
      sq[rf] = 0;
      sq[rt] = rook;
      idx[rt] = ri;
      list[(us << 4) + ri] = rt;
      const rkf = (rook << 7) | rf;
      const rkt = (rook << 7) | rt;
      hLo ^= Z_LO[rkf] ^ Z_LO[rkt];
      hHi ^= Z_HI[rkf] ^ Z_HI[rkt];
      mg += PST_MG[rkt] - PST_MG[rkf];
      eg += PST_EG[rkt] - PST_EG[rkf];
    }

    const castle = this.castle & CASTLE_MASK[from] & CASTLE_MASK[to];
    this.castle = castle;
    hLo ^= Z_CASTLE_LO[castle] ^ Z_SIDE_LO;
    hHi ^= Z_CASTLE_HI[castle] ^ Z_SIDE_HI;

    this.side = them;
    if (us === BLACK) this.fullmove++;
    this.hashLo = hLo;
    this.hashHi = hHi;
    this.mg = mg;
    this.eg = eg;
    this.sp++;
  }

  /** Deshace la última jugada hecha con `make`. */
  unmake(): void {
    const sq = this.sq;
    const list = this.list;
    const idx = this.idx;
    const u = this.undo;
    const base = --this.sp << 3;
    const m = u[base];
    const packed = u[base + 1];
    const us = this.side ^ 1;
    const them = us ^ 1;
    this.side = us;
    this.castle = packed & 15;
    this.ep = ((packed >> 4) & 255) - 1;
    this.phase = packed >>> 16;
    this.halfmove = u[base + 2];
    this.hashLo = u[base + 3];
    this.hashHi = u[base + 4];
    this.mg = u[base + 5];
    this.eg = u[base + 6];
    if (us === BLACK) this.fullmove--;

    const from = m & 127;
    const to = (m >> 7) & 127;
    const flag = (m >> 20) & 3;

    if (flag === FLAG_CASTLE) {
      const rf = to > from ? to + 1 : to - 2;
      const rt = to > from ? to - 1 : to + 1;
      const ri = idx[rt];
      sq[rf] = sq[rt];
      sq[rt] = 0;
      idx[rf] = ri;
      list[(us << 4) + ri] = rf;
    }

    let piece = sq[to];
    if ((m >> 17) & 7) {
      this.pieces[piece]--;
      piece = (us << 3) | PAWN;
      this.pieces[piece]++;
    }
    const pi = idx[to];
    sq[to] = 0;
    sq[from] = piece;
    idx[from] = pi;
    list[(us << 4) + pi] = from;

    const capType = (m >> 14) & 7;
    if (capType) {
      const capSq = flag === FLAG_EP ? (us === WHITE ? to - 16 : to + 16) : to;
      const capIdx = (packed >> 12) & 15;
      const cp = (them << 3) | capType;
      const tb = them << 4;
      const n = this.num[them];
      const movedSq = list[tb + capIdx];
      list[tb + n] = movedSq;
      idx[movedSq] = n;
      list[tb + capIdx] = capSq;
      idx[capSq] = capIdx;
      sq[capSq] = cp;
      this.num[them] = n + 1;
      this.pieces[cp]++;
    }
  }

  /** «Pasa» el turno (para la poda de jugada nula). Solo válido si no se está en jaque. */
  makeNull(): void {
    const u = this.undo;
    const base = this.sp << 3;
    u[base] = NO_MOVE;
    u[base + 1] = this.ep + 1;
    u[base + 2] = this.halfmove;
    u[base + 3] = this.hashLo;
    u[base + 4] = this.hashHi;
    if (this.ep >= 0) {
      this.hashLo ^= Z_EP_LO[this.ep & 7];
      this.hashHi ^= Z_EP_HI[this.ep & 7];
      this.ep = -1;
    }
    this.hashLo ^= Z_SIDE_LO;
    this.hashHi ^= Z_SIDE_HI;
    // Así la búsqueda de repeticiones no cruza una jugada nula.
    this.halfmove = 0;
    this.side ^= 1;
    this.sp++;
  }

  unmakeNull(): void {
    const u = this.undo;
    const base = --this.sp << 3;
    this.ep = u[base + 1] - 1;
    this.halfmove = u[base + 2];
    this.hashLo = u[base + 3];
    this.hashHi = u[base + 4];
    this.side ^= 1;
  }

  // ── Ataques ─────────────────────────────────────────────────────────────────────

  kingSquare(color: number): number {
    return this.list[color << 4];
  }

  /** ¿Alguna pieza del bando `by` ataca la casilla `target`? */
  isAttacked(target: number, by: number): boolean {
    const sq = this.sq;
    const list = this.list;
    const base = by << 4;
    const n = this.num[by];
    for (let i = 0; i < n; i++) {
      const from = list[base + i];
      const piece = sq[from];
      const d = target - from + 119;
      if ((ATTACK[d] & TYPE_BIT[piece]) === 0) continue;
      const type = piece & 7;
      if (type < BISHOP || type === KING) return true;
      const step = STEP[d];
      let s = from + step;
      while (s !== target && sq[s] === 0) s += step;
      if (s === target) return true;
    }
    return false;
  }

  /** ¿Está en jaque el bando al que le toca mover? */
  inCheck(): boolean {
    return this.isAttacked(this.list[this.side << 4], this.side ^ 1);
  }

  /**
   * Cuenta las piezas que dan jaque al bando que mueve y deja en `checkerSq` la casilla de
   * la última encontrada (suficiente: con dos jaques solo valen las jugadas de rey).
   */
  computeCheckers(): number {
    const sq = this.sq;
    const list = this.list;
    const us = this.side;
    const target = list[us << 4];
    const base = (us ^ 1) << 4;
    const n = this.num[us ^ 1];
    let count = 0;
    for (let i = 0; i < n; i++) {
      const from = list[base + i];
      const piece = sq[from];
      const d = target - from + 119;
      if ((ATTACK[d] & TYPE_BIT[piece]) === 0) continue;
      const type = piece & 7;
      if (type >= BISHOP && type !== KING) {
        const step = STEP[d];
        let s = from + step;
        while (s !== target && sq[s] === 0) s += step;
        if (s !== target) continue;
      }
      count++;
      this.checkerSq = from;
    }
    return count;
  }

  // ── Generación de jugadas ───────────────────────────────────────────────────────

  /** Escribe en `out` (desde `o`) todas las jugadas pseudo-legales. Devuelve cuántas. */
  genMoves(out: Int32Array, o: number): number {
    const sq = this.sq;
    const list = this.list;
    const us = this.side;
    const them = us ^ 1;
    const base = us << 4;
    const cnt = this.num[us];
    const ep = this.ep;
    const fwd = us === WHITE ? 16 : -16;
    const startRank = us === WHITE ? 1 : 6;
    const promoRank = us === WHITE ? 6 : 1;
    let n = o;

    for (let i = 0; i < cnt; i++) {
      const from = list[base + i];
      const type = sq[from] & 7;

      if (type === PAWN) {
        const rank = from >> 4;
        let to = from + fwd;
        if (sq[to] === 0) {
          if (rank === promoRank) {
            const mv = from | (to << 7);
            out[n++] = mv | (QUEEN << 17);
            out[n++] = mv | (KNIGHT << 17);
            out[n++] = mv | (ROOK << 17);
            out[n++] = mv | (BISHOP << 17);
          } else {
            out[n++] = from | (to << 7);
            if (rank === startRank && sq[to + fwd] === 0) {
              out[n++] = from | ((to + fwd) << 7) | (FLAG_DOUBLE << 20);
            }
          }
        }
        for (let d = -1; d <= 1; d += 2) {
          to = from + fwd + d;
          if (to & 0x88) continue;
          const cap = sq[to];
          if (cap !== 0) {
            if (cap >> 3 !== them) continue;
            const mv = from | (to << 7) | ((cap & 7) << 14);
            if (rank === promoRank) {
              out[n++] = mv | (QUEEN << 17);
              out[n++] = mv | (KNIGHT << 17);
              out[n++] = mv | (ROOK << 17);
              out[n++] = mv | (BISHOP << 17);
            } else {
              out[n++] = mv;
            }
          } else if (to === ep) {
            out[n++] = from | (to << 7) | (PAWN << 14) | (FLAG_EP << 20);
          }
        }
      } else if (type === KNIGHT) {
        for (let j = 0; j < 8; j++) {
          const to = from + KNIGHT_DIRS[j];
          if (to & 0x88) continue;
          const cap = sq[to];
          if (cap === 0) out[n++] = from | (to << 7);
          else if (cap >> 3 === them) out[n++] = from | (to << 7) | ((cap & 7) << 14);
        }
      } else if (type === KING) {
        for (let j = 0; j < 8; j++) {
          const to = from + DIRS[j];
          if (to & 0x88) continue;
          const cap = sq[to];
          if (cap === 0) out[n++] = from | (to << 7);
          else if (cap >> 3 === them) out[n++] = from | (to << 7) | ((cap & 7) << 14);
        }
      } else {
        const end = DIR_END[type];
        for (let j = DIR_START[type]; j < end; j++) {
          const step = DIRS[j];
          let to = from + step;
          while ((to & 0x88) === 0) {
            const cap = sq[to];
            if (cap === 0) {
              out[n++] = from | (to << 7);
            } else {
              if (cap >> 3 === them) out[n++] = from | (to << 7) | ((cap & 7) << 14);
              break;
            }
            to += step;
          }
        }
      }
    }

    // Enroques: se generan ya del todo legales (rey fuera de jaque y sin cruzar casillas atacadas).
    const rights = us === WHITE ? this.castle & 3 : this.castle >> 2;
    if (rights) {
      const k = us === WHITE ? E1 : E8;
      if (rights & 1 && sq[k + 1] === 0 && sq[k + 2] === 0) {
        if (!this.isAttacked(k, them) && !this.isAttacked(k + 1, them) && !this.isAttacked(k + 2, them)) {
          out[n++] = k | ((k + 2) << 7) | (FLAG_CASTLE << 20);
        }
      }
      if (rights & 2 && sq[k - 1] === 0 && sq[k - 2] === 0 && sq[k - 3] === 0) {
        if (!this.isAttacked(k, them) && !this.isAttacked(k - 1, them) && !this.isAttacked(k - 2, them)) {
          out[n++] = k | ((k - 2) << 7) | (FLAG_CASTLE << 20);
        }
      }
    }
    return n - o;
  }

  /** Solo capturas (incluida al paso) y coronaciones a dama: para la quiescence. */
  genCaptures(out: Int32Array, o: number): number {
    const sq = this.sq;
    const list = this.list;
    const us = this.side;
    const them = us ^ 1;
    const base = us << 4;
    const cnt = this.num[us];
    const ep = this.ep;
    const fwd = us === WHITE ? 16 : -16;
    const promoRank = us === WHITE ? 6 : 1;
    let n = o;

    for (let i = 0; i < cnt; i++) {
      const from = list[base + i];
      const type = sq[from] & 7;

      if (type === PAWN) {
        const rank = from >> 4;
        let to = from + fwd;
        if (rank === promoRank && sq[to] === 0) out[n++] = from | (to << 7) | (QUEEN << 17);
        for (let d = -1; d <= 1; d += 2) {
          to = from + fwd + d;
          if (to & 0x88) continue;
          const cap = sq[to];
          if (cap !== 0) {
            if (cap >> 3 !== them) continue;
            const mv = from | (to << 7) | ((cap & 7) << 14);
            out[n++] = rank === promoRank ? mv | (QUEEN << 17) : mv;
          } else if (to === ep) {
            out[n++] = from | (to << 7) | (PAWN << 14) | (FLAG_EP << 20);
          }
        }
      } else if (type === KNIGHT) {
        for (let j = 0; j < 8; j++) {
          const to = from + KNIGHT_DIRS[j];
          if (to & 0x88) continue;
          const cap = sq[to];
          if (cap !== 0 && cap >> 3 === them) out[n++] = from | (to << 7) | ((cap & 7) << 14);
        }
      } else if (type === KING) {
        for (let j = 0; j < 8; j++) {
          const to = from + DIRS[j];
          if (to & 0x88) continue;
          const cap = sq[to];
          if (cap !== 0 && cap >> 3 === them) out[n++] = from | (to << 7) | ((cap & 7) << 14);
        }
      } else {
        const end = DIR_END[type];
        for (let j = DIR_START[type]; j < end; j++) {
          const step = DIRS[j];
          let to = from + step;
          while ((to & 0x88) === 0) {
            const cap = sq[to];
            if (cap !== 0) {
              if (cap >> 3 === them) out[n++] = from | (to << 7) | ((cap & 7) << 14);
              break;
            }
            to += step;
          }
        }
      }
    }
    return n - o;
  }

  /**
   * ¿Es legal esta jugada pseudo-legal? No hace la jugada (salvo al paso).
   * `checkers` y `checkerSq` son el resultado de `computeCheckers()` en esta posición.
   */
  isLegal(m: number, checkers: number, checkerSq: number): boolean {
    const sq = this.sq;
    const from = m & 127;
    const to = (m >> 7) & 127;
    const flag = (m >> 20) & 3;
    const us = this.side;
    const them = us ^ 1;
    const k = this.list[us << 4];

    if (from === k) {
      if (flag === FLAG_CASTLE) return true;
      // Se quita el rey para que las piezas de largo alcance «vean» a través de él.
      const king = sq[k];
      sq[k] = 0;
      const attacked = this.isAttacked(to, them);
      sq[k] = king;
      return !attacked;
    }
    if (flag === FLAG_EP) {
      this.make(m);
      const ok = !this.isAttacked(this.list[us << 4], them);
      this.unmake();
      return ok;
    }
    if (checkers !== 0) {
      if (checkers > 1) return false;
      if (to !== checkerSq) {
        // Hay que interponerse entre el rey y la pieza que da jaque.
        const d = STEP[checkerSq - k + 119];
        if (d === 0 || STEP[to - k + 119] !== d || STEP[checkerSq - to + 119] !== d) return false;
      }
    }
    // ¿Clavada? Solo importa la línea rey → origen.
    const d = STEP[from - k + 119];
    if (d === 0) return true;
    if (STEP[to - k + 119] === d) return true;
    let s = k + d;
    while (s !== from) {
      if (sq[s] !== 0) return true;
      s += d;
    }
    s = from + d;
    while ((s & 0x88) === 0) {
      const piece = sq[s];
      if (piece !== 0) {
        if (piece >> 3 !== them) return true;
        const bit = (d & 15) === 0 || d === 1 || d === -1 ? BIT_ORTHO : BIT_DIAG;
        return (TYPE_BIT[piece] & bit) === 0 || (piece & 7) === KING;
      }
      s += d;
    }
    return true;
  }

  /** Lista de jugadas legales de la posición (cómoda, no para bucles calientes). */
  legalMoves(): number[] {
    const buffer = new Int32Array(MAX_MOVES);
    const n = this.genMoves(buffer, 0);
    const checkers = this.computeCheckers();
    const checkerSq = this.checkerSq;
    const legal: number[] = [];
    for (let i = 0; i < n; i++) {
      if (this.isLegal(buffer[i], checkers, checkerSq)) legal.push(buffer[i]);
    }
    return legal;
  }

  /** Busca la jugada legal que corresponde a un texto UCI ('e2e4', 'e7e8q'). 0 si no existe. */
  findUci(uci: string): number {
    for (const m of this.legalMoves()) {
      if (moveToUci(m) === uci) return m;
    }
    return NO_MOVE;
  }

  /** Cuenta las hojas del árbol de jugadas legales a la profundidad dada. */
  perft(depth: number): number {
    if (depth <= 0) return 1;
    const buffer = new Int32Array(depth * MAX_MOVES);
    return this.perftRec(depth, buffer, 0);
  }

  private perftRec(depth: number, buffer: Int32Array, o: number): number {
    const n = this.genMoves(buffer, o);
    const checkers = this.computeCheckers();
    const checkerSq = this.checkerSq;
    let total = 0;
    if (depth === 1) {
      for (let i = 0; i < n; i++) {
        if (this.isLegal(buffer[o + i], checkers, checkerSq)) total++;
      }
      return total;
    }
    for (let i = 0; i < n; i++) {
      const m = buffer[o + i];
      if (!this.isLegal(m, checkers, checkerSq)) continue;
      this.make(m);
      total += this.perftRec(depth - 1, buffer, o + MAX_MOVES);
      this.unmake();
    }
    return total;
  }

  // ── Tablas ──────────────────────────────────────────────────────────────────────

  /**
   * ¿Se ha repetido la posición actual? Dentro del árbol de búsqueda (desde `rootSp`) basta
   * una repetición; contra el historial de la partida hacen falta dos (triple repetición real).
   */
  isRepetition(rootSp: number): boolean {
    const u = this.undo;
    const lo = this.hashLo;
    const hi = this.hashHi;
    let limit = this.sp - this.halfmove;
    if (limit < 0) limit = 0;
    let seen = 0;
    for (let i = this.sp - 4; i >= limit; i -= 2) {
      const base = i << 3;
      if (u[base + 3] === lo && u[base + 4] === hi) {
        if (i >= rootSp) return true;
        if (++seen >= 2) return true;
      }
    }
    return false;
  }

  /** Veces que la posición actual apareció antes en el historial (0 = es nueva). */
  repetitionCount(): number {
    const u = this.undo;
    let limit = this.sp - this.halfmove;
    if (limit < 0) limit = 0;
    let seen = 0;
    for (let i = this.sp - 4; i >= limit; i -= 2) {
      const base = i << 3;
      if (u[base + 3] === this.hashLo && u[base + 4] === this.hashHi) seen++;
    }
    return seen;
  }

  /** Material insuficiente para dar mate: rey contra rey, o rey y una pieza menor contra rey. */
  isInsufficientMaterial(): boolean {
    const total = this.num[0] + this.num[1];
    if (total === 2) return true;
    if (total > 3) return false;
    const p = this.pieces;
    return p[KNIGHT] + p[BISHOP] + p[8 | KNIGHT] + p[8 | BISHOP] === 1;
  }

  /** ¿Tiene el bando alguna pieza que no sea rey ni peón? (Para la poda de jugada nula.) */
  hasNonPawnMaterial(color: number): boolean {
    return this.num[color] - this.pieces[(color << 3) | PAWN] > 1;
  }

  // ── Intercambio estático (SEE) ──────────────────────────────────────────────────

  /** Atacante menos valioso de `target` para el bando `by`, o -1. Ignora las casillas vaciadas. */
  private leastAttacker(target: number, by: number): number {
    const sq = this.sq;
    const list = this.list;
    const base = by << 4;
    const n = this.num[by];
    let best = -1;
    let bestValue = 1 << 30;
    for (let i = 0; i < n; i++) {
      const from = list[base + i];
      const piece = sq[from];
      const d = target - from + 119;
      if ((ATTACK[d] & TYPE_BIT[piece]) === 0) continue;
      const type = piece & 7;
      if (type >= BISHOP && type !== KING) {
        const step = STEP[d];
        let s = from + step;
        while (s !== target && sq[s] === 0) s += step;
        if (s !== target) continue;
      }
      const value = SEE_VALUE[type];
      if (value < bestValue) {
        bestValue = value;
        best = from;
        if (type === PAWN) break;
      }
    }
    return best;
  }

  /**
   * Resultado material (en centipeones, para quien mueve) de la secuencia de capturas
   * en la casilla de destino, suponiendo que ambos bandos capturan con su pieza menos
   * valiosa y pueden parar cuando les conviene. No tiene en cuenta clavadas.
   */
  see(m: number): number {
    const sq = this.sq;
    const from = m & 127;
    const to = (m >> 7) & 127;
    const flag = (m >> 20) & 3;
    const promo = (m >> 17) & 7;
    const gain = SEE_GAIN;
    let side = this.side;
    let removed = 0;

    let attacker = from;
    let attackerValue = SEE_VALUE[promo ? promo : sq[from] & 7];
    gain[0] = SEE_VALUE[(m >> 14) & 7] + (promo ? SEE_VALUE[promo] - SEE_VALUE[PAWN] : 0);

    let epSq = -1;
    let epPiece = 0;
    if (flag === FLAG_EP) {
      epSq = side === WHITE ? to - 16 : to + 16;
      epPiece = sq[epSq];
      sq[epSq] = 0;
    }

    let d = 0;
    for (;;) {
      d++;
      gain[d] = attackerValue - gain[d - 1];
      if (gain[d] < 0 && gain[d - 1] > 0) break; // max(-gain[d-1], gain[d]) < 0: ya no cambia el signo
      SEE_SQ[removed] = attacker;
      SEE_PIECE[removed++] = sq[attacker];
      sq[attacker] = 0;
      side ^= 1;
      const next = this.leastAttacker(to, side);
      if (next < 0) break;
      const piece = sq[next];
      if ((piece & 7) === KING) {
        // El rey no puede capturar si la casilla sigue defendida.
        sq[next] = 0;
        const defended = this.leastAttacker(to, side ^ 1) >= 0;
        sq[next] = piece;
        if (defended) break;
      }
      attacker = next;
      attackerValue = SEE_VALUE[piece & 7];
    }
    while (--d > 0) {
      const a = -gain[d - 1];
      gain[d - 1] = -(a > gain[d] ? a : gain[d]);
    }

    for (let i = 0; i < removed; i++) sq[SEE_SQ[i]] = SEE_PIECE[i];
    if (epSq >= 0) sq[epSq] = epPiece;
    return gain[0];
  }
}
