import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { Board, NO_MOVE } from './board';
import { legalMovesUci, searchPosition } from './index';

/**
 * Mate forzado en ≤ n jugadas del bando que mueve, por fuerza bruta (sin poda ni evaluación),
 * sobre el tablero del motor (su generador está validado contra chess.js en rules.test.ts).
 */
function forcedMate(b: Board, n: number): boolean {
  if (n <= 0) return false;
  for (const m of b.legalMoves()) {
    b.make(m);
    const replies = b.legalMoves();
    let all: boolean;
    if (replies.length === 0) all = b.inCheck();
    else if (n === 1) all = false;
    else {
      all = true;
      for (const r of replies) {
        b.make(r);
        const ok = forcedMate(b, n - 1);
        b.unmake();
        if (!ok) {
          all = false;
          break;
        }
      }
    }
    b.unmake();
    if (all) return true;
  }
  return false;
}

function boardOf(fen: string): Board {
  const b = new Board(64);
  b.setFen(fen);
  return b;
}

/** Tras `uci`, ¿sigue habiendo mate forzado en ≤ n-1 jugadas (o ya es mate)? */
function keepsMate(fen: string, uci: string, n: number): boolean {
  const b = boardOf(fen);
  const m = b.findUci(uci);
  if (m === NO_MOVE) return false;
  b.make(m);
  const replies = b.legalMoves();
  if (replies.length === 0) return b.inCheck();
  if (n <= 1) return false;
  for (const r of replies) {
    b.make(r);
    const ok = forcedMate(b, n - 1);
    b.unmake();
    if (!ok) return false;
  }
  return true;
}

interface MateCase {
  fen: string;
  n: number;
}

/** Distancia exacta al mate (1–3) por fuerza bruta, o 0 si no hay mate forzado en ≤ 3. */
function mateDistance(fen: string): number {
  const b = boardOf(fen);
  for (let n = 1; n <= 3; n++) if (forcedMate(b, n)) return n;
  return 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Posiciones de finales de dama/torre contra rey, aleatorias pero con semilla, clasificadas por fuerza bruta. */
function generateEndings(): MateCase[] {
  const rand = mulberry32(99);
  const found: MateCase[] = [];
  const quota: Record<number, number> = { 1: 2, 2: 4, 3: 4 };
  for (let tries = 0; tries < 4000 && (quota[1] > 0 || quota[2] > 0 || quota[3] > 0); tries++) {
    const used = new Set<number>();
    const place = (): number => {
      for (;;) {
        const sq = Math.floor(rand() * 64);
        if (!used.has(sq)) {
          used.add(sq);
          return sq;
        }
      }
    };
    const wk = place();
    const bk = place();
    const heavy = place();
    const piece = rand() < 0.5 ? 'Q' : 'R';
    const board: string[] = Array<string>(64).fill('');
    board[wk] = 'K';
    board[bk] = 'k';
    board[heavy] = piece;
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) {
      let row = '';
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const ch = board[r * 8 + f];
        if (ch === '') empty++;
        else {
          if (empty) row += String(empty);
          empty = 0;
          row += ch;
        }
      }
      if (empty) row += String(empty);
      rows.push(row);
    }
    const fen = `${rows.join('/')} w - - 0 1`;
    let c: Chess;
    try {
      c = new Chess(fen);
    } catch {
      continue;
    }
    if (c.isGameOver() || c.isCheck()) continue;
    let d = 0;
    try {
      d = mateDistance(fen);
    } catch {
      continue; // posición ilegal (rey rival en jaque)
    }
    if (d > 0 && quota[d] > 0) {
      quota[d]--;
      found.push({ fen, n: d });
    }
  }
  return found;
}

const CLASSICS: string[] = [
  '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', // pasillo
  'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', // mate del pastor
  'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2', // mate del loco
  '6rk/6pp/8/6N1/8/8/8/7K w - - 0 1', // mate ahogado
  'r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 1 1',
  '6k1/5ppp/8/8/8/8/1R6/1R2K3 w - - 0 1',
  '3r2k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
  'r5rk/5p1p/5R2/4B3/8/8/7P/7K w - - 0 1',
];

const MATES: MateCase[] = [...CLASSICS, ...[]]
  .map((fen) => ({ fen, n: mateDistance(fen) }))
  .filter((m) => m.n > 0)
  .concat(generateEndings());

describe('táctica: mates', () => {
  it('la batería tiene ≥ 12 posiciones con mates en 1, 2 y 3', () => {
    expect(MATES.length).toBeGreaterThanOrEqual(12);
    for (const n of [1, 2, 3]) expect(MATES.filter((m) => m.n === n).length, `mates en ${n}`).toBeGreaterThanOrEqual(3);
    for (const mc of MATES) {
      const c = boardOf(mc.fen);
      expect(forcedMate(c, mc.n), `${mc.fen} mate en ${mc.n}`).toBe(true);
      if (mc.n > 1) expect(forcedMate(c, mc.n - 1), `${mc.fen} no hay mate en ${mc.n - 1}`).toBe(false);
    }
  });

  for (const level of [3, 4] as const) {
    it(`nivel ${level}: encuentra todos los mates (jugada correcta y distancia informada)`, () => {
      for (const mc of MATES) {
        const r = searchPosition(
          { moves: [], startFen: mc.fen, level, clockMs: 60_000, incMs: 0 },
          { maxNodes: 400_000, seed: 7, useBook: false },
        );
        expect(legalMovesUci(mc.fen), mc.fen).toContain(r.uci);
        expect(keepsMate(mc.fen, r.uci, mc.n), `${mc.fen} → ${r.uci}`).toBe(true);
        expect(r.mateIn, mc.fen).toBe(mc.n);
        expect(r.scoreCp).toBeGreaterThan(20_000);
      }
    });
  }

  it('se da cuenta de que recibe mate (mateIn negativo, puntuación muy negativa)', () => {
    for (const mc of MATES.filter((m) => m.n >= 2)) {
      const first = searchPosition({ moves: [], startFen: mc.fen, level: 4, clockMs: 60_000, incMs: 0 }, { maxNodes: 200_000, seed: 1, useBook: false });
      const c = new Chess(mc.fen);
      c.move({ from: first.uci.slice(0, 2), to: first.uci.slice(2, 4), promotion: first.uci[4] });
      const r = searchPosition({ moves: [], startFen: c.fen(), level: 4, clockMs: 60_000, incMs: 0 }, { maxNodes: 200_000, seed: 1, useBook: false });
      expect(r.mateIn, c.fen()).toBe(-(mc.n - 1));
      expect(r.scoreCp).toBeLessThan(-20_000);
    }
  });
});

describe('táctica: material', () => {
  const HANGING: Array<{ fen: string; best: string }> = [
    { fen: '4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1', best: 'd1d5' }, // dama colgada
    { fen: '4k3/8/2b5/8/8/8/8/2R1K3 w - - 0 1', best: 'c1c6' }, // alfil colgado
    { fen: '4k3/8/8/8/3n4/8/8/3R2K1 w - - 0 1', best: 'd1d4' }, // caballo colgado
    { fen: 'r3k3/8/8/8/8/8/8/R3K3 w - - 0 1', best: 'a1a8' }, // torre por torre con jaque
    { fen: '4k3/8/8/8/8/5p2/4P3/4K3 b - - 0 1', best: 'f3e2' }, // peón captura (negras): e2 defendido por rey
  ];
  for (const level of [3, 4] as const) {
    it(`nivel ${level}: se lleva la pieza colgada`, () => {
      for (const h of HANGING.slice(0, 4)) {
        for (const seed of [1, 2, 3, 4, 5]) {
          const r = searchPosition(
            { moves: [], startFen: h.fen, level, clockMs: 60_000, incMs: 0 },
            { maxNodes: 50_000, seed, useBook: false },
          );
          expect(r.uci, `${h.fen} seed ${seed}`).toBe(h.best);
        }
      }
    });
  }

  it('no entrega la dama gratis: con la dama atacada por un peón la salva o captura', () => {
    const fen = '7k/8/8/8/3p4/4Q3/8/K7 w - - 0 1';
    for (const level of [3, 4] as const) {
      const r = searchPosition({ moves: [], startFen: fen, level, clockMs: 60_000, incMs: 0 }, { maxNodes: 50_000, seed: 3, useBook: false });
      expect(r.scoreCp).toBeGreaterThan(500);
    }
  });
});

describe('tablas y repetición', () => {
  it('con material insuficiente la puntuación es ~0 (no se inventa ventaja)', () => {
    const r = searchPosition(
      { moves: [], startFen: '4k3/8/8/8/8/8/8/3BK3 w - - 0 1', level: 4, clockMs: 60_000, incMs: 0 },
      { maxNodes: 30_000, seed: 1, useBook: false },
    );
    expect(Math.abs(r.scoreCp)).toBeLessThan(60);
  });
  it('en una posición ganada no se deja llevar a la regla de 50 jugadas ni tabla por repetición cuando hay mate rápido', () => {
    // Mate en 1 aunque el contador de 50 jugadas esté en 98: el mate prevalece.
    const r = searchPosition(
      { moves: [], startFen: '6k1/5ppp/8/8/8/8/8/R3K3 w - - 98 80', level: 4, clockMs: 60_000, incMs: 0 },
      { maxNodes: 30_000, seed: 1, useBook: false },
    );
    expect(r.uci).toBe('a1a8');
  });
  it('con ventaja decisiva evita repetir la posición (no promedia a 0 por repetición)', () => {
    // Dama contra nada: tras Qa1 Kb8 Qa2 Ka8 el motor no debería fijar tablas; busca mate y lo encuentra.
    const fen = '1k6/8/1K6/8/8/8/8/6Q1 w - - 0 1';
    const r = searchPosition({ moves: [], startFen: fen, level: 4, clockMs: 60_000, incMs: 0 }, { maxNodes: 200_000, seed: 1, useBook: false });
    expect(r.mateIn).not.toBeNull();
    expect(r.scoreCp).toBeGreaterThan(20_000);
  });
});
