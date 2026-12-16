import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  NO_CAPTURE,
  SQUARE_NAMES,
  attackersOf,
  bestCaptureOn,
  boardAfter,
  genLegal,
  inCheck,
  mateInOne,
  parseFen,
  seeCapture,
  seeOfMove,
  sqIndex,
} from './board';
import type { Mv } from './board';

const PROMO = ['', '', 'n', 'b', 'r', 'q'];
function uci(mv: Mv): string {
  return SQUARE_NAMES[mv.from] + SQUARE_NAMES[mv.to] + (mv.promo ? PROMO[mv.promo] : '');
}

/** Generador pseudoaleatorio determinista (mulberry32). */
export function rng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

describe('tactics/board: jugadas legales', () => {
  it('coincide con chess.js en miles de posiciones de partidas aleatorias', () => {
    const random = rng(20251216);
    let positions = 0;
    for (let game = 0; game < 60; game++) {
      const chess = new Chess();
      for (let ply = 0; ply < 160 && !chess.isGameOver(); ply++) {
        const fen = chess.fen();
        const expected = chess
          .moves({ verbose: true })
          .map((m) => m.from + m.to + (m.promotion ?? ''))
          .sort();
        const board = parseFen(fen);
        const mine = genLegal(board).map(uci).sort();
        expect(mine, fen).toEqual(expected);
        expect(inCheck(board, board.turn), fen).toBe(chess.isCheck());
        positions++;
        const pick = expected[Math.floor(random() * expected.length)];
        chess.move({ from: pick.slice(0, 2), to: pick.slice(2, 4), promotion: pick[4] });
        // El tablero tras aplicar la jugada coincide con el FEN de chess.js.
        const mv = genLegal(board).find((m) => uci(m) === pick) as Mv;
        const next = boardAfter(board, mv);
        const ref = parseFen(chess.fen());
        expect(Array.from(next.sq), fen + ' ' + pick).toEqual(Array.from(ref.sq));
        expect(next.castling).toBe(ref.castling);
        // chess.js solo anota la casilla al paso cuando la captura es posible.
        if (ref.ep >= 0) expect(next.ep).toBe(ref.ep);
        expect(next.turn).toBe(ref.turn);
        expect(next.king).toEqual(ref.king);
      }
    }
    expect(positions).toBeGreaterThan(3000);
  });

  it('resuelve los casos raros: al paso clavado, enroques, coronaciones', () => {
    // Al paso ilegal: dejaría al rey en jaque por la quinta fila.
    const pinnedEp = parseFen('8/8/8/K2pP2r/8/8/8/7k w - d6 0 1');
    expect(genLegal(pinnedEp).map(uci)).not.toContain('e5d6');
    // No se enroca pasando por una casilla atacada.
    const noCastle = parseFen('r3k2r/8/8/8/8/8/5r2/R3K2R w KQkq - 0 1');
    const moves = genLegal(noCastle).map(uci);
    expect(moves).not.toContain('e1g1');
    expect(moves).toContain('e1c1');
    // Cuatro coronaciones por casilla.
    const promo = parseFen('1n6/P7/8/8/8/8/8/K6k w - - 0 1');
    expect(genLegal(promo).map(uci).filter((m) => m.startsWith('a7')).sort()).toEqual(
      ['a7a8b', 'a7a8n', 'a7a8q', 'a7a8r', 'a7b8b', 'a7b8n', 'a7b8q', 'a7b8r'].sort(),
    );
  });

  it('encuentra el mate en una', () => {
    expect(mateInOne(parseFen('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1'))).not.toBeNull();
    expect(mateInOne(parseFen('6k1/5pp1/7p/8/8/8/8/R5K1 w - - 0 1'))).toBeNull();
  });
});

describe('tactics/board: atacantes y SEE', () => {
  const s = sqIndex;
  it('lista atacantes sin atravesar piezas', () => {
    const b = parseFen('4k3/8/8/3p4/4P3/8/3R4/3QK3 w - - 0 1');
    expect(attackersOf(b, s('d5'), 0).map((x) => SQUARE_NAMES[x]).sort()).toEqual(['d2', 'e4']);
  });

  it('pieza indefensa: se gana entera', () => {
    const b = parseFen('4k3/8/8/3n4/8/8/3R4/4K3 w - - 0 1');
    expect(seeCapture(b, s('d2'), s('d5'))).toBe(3);
  });

  it('pieza defendida por un peón: la torre sale perdiendo', () => {
    const b = parseFen('4k3/8/4p3/3n4/8/8/3R4/4K3 w - - 0 1');
    expect(seeCapture(b, s('d2'), s('d5'))).toBe(-2);
    expect(bestCaptureOn(b, s('d5'), 0).gain).toBe(-2);
  });

  it('rayos X: la torre de detrás se suma al intercambio', () => {
    // Txd5 exd5 Txd5: dos torres contra caballo + peón defensor.
    const b = parseFen('4k3/8/4p3/3n4/8/8/3R4/3RK3 w - - 0 1');
    expect(seeCapture(b, s('d2'), s('d5'))).toBe(-1);
    // Con alfil delante: Axd5 exd5 Txd5 = +3 -3 +1.
    const c = parseFen('4k3/8/4p3/3n4/8/5B2/8/3RK3 w - - 0 1');
    expect(seeCapture(c, s('f3'), s('d5'))).toBe(1);
  });

  it('un defensor clavado contra su rey no defiende', () => {
    // El peón e6 está clavado por la torre e1: no puede recapturar en d5.
    const b = parseFen('4k3/8/4p3/3n4/8/8/3R4/4RK2 w - - 0 1');
    expect(seeCapture(b, s('d2'), s('d5'))).toBe(3);
  });

  it('el rey solo captura si la casilla queda sin atacar', () => {
    const defended = parseFen('4k3/8/8/8/8/2b5/3n4/4K3 w - - 0 1');
    expect(seeCapture(defended, s('e1'), s('d2'))).toBe(NO_CAPTURE);
    const loose = parseFen('4k3/8/8/8/8/8/3n4/4K3 w - - 0 1');
    expect(seeCapture(loose, s('e1'), s('d2'))).toBe(3);
  });

  it('un peón que captura en la última fila corona', () => {
    const b = parseFen('3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1');
    expect(seeCapture(b, s('e7'), s('d8'))).toBe(5 + 8);
  });

  it('SEE de una jugada legal: mover a una casilla atacada pierde la pieza', () => {
    const b = parseFen('4k3/8/4p3/8/8/8/3R4/4K3 w - - 0 1');
    const mv = genLegal(b).find((m) => uci(m) === 'd2d5') as Mv;
    expect(seeOfMove(b, mv)).toBe(-5);
  });
});
