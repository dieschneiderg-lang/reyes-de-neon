import { describe, expect, it } from 'vitest';
import { Board, START_POSITION_FEN } from './board';

/** Posiciones de referencia con sus cuentas exactas (Chess Programming Wiki). */
const CASES: Array<{ name: string; fen: string; counts: number[] }> = [
  { name: 'inicial', fen: START_POSITION_FEN, counts: [20, 400, 8902, 197281, 4865609] },
  {
    name: 'kiwipete',
    fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    counts: [48, 2039, 97862, 4085603],
  },
  { name: 'final de torres', fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', counts: [14, 191, 2812, 43238, 674624] },
  {
    name: 'coronaciones',
    fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
    counts: [6, 264, 9467, 422333],
  },
  { name: 'posición 5', fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', counts: [44, 1486, 62379, 2103487] },
  {
    name: 'posición 6',
    fen: 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
    counts: [46, 2079, 89890, 3894594],
  },
];

describe('perft exacto', () => {
  for (const c of CASES) {
    it(`${c.name}: profundidades 1–${c.counts.length}`, () => {
      const b = new Board();
      b.setFen(c.fen);
      const before = b.toFen();
      const hash = [b.hashLo, b.hashHi, b.mg, b.eg, b.phase];
      for (let depth = 1; depth <= c.counts.length; depth++) {
        expect(b.perft(depth)).toBe(c.counts[depth - 1]);
      }
      // Hacer y deshacer deja el tablero exactamente como estaba.
      expect(b.toFen()).toBe(before);
      expect([b.hashLo, b.hashHi, b.mg, b.eg, b.phase]).toEqual(hash);
    });
  }
});
