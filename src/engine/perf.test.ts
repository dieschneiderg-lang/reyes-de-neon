import { describe, expect, it } from 'vitest';
import { Board, START_POSITION_FEN } from './board';
import { searchPosition } from './index';

describe('rendimiento (se informa; los umbrales son holgados porque la máquina es compartida)', () => {
  it('perft: nodos por segundo', () => {
    const fens = [
      START_POSITION_FEN,
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    ];
    const depths = [5, 4];
    let best = 0;
    for (let rep = 0; rep < 3; rep++) {
      let nodes = 0;
      const t0 = performance.now();
      for (let i = 0; i < fens.length; i++) {
        const b = new Board(64);
        b.setFen(fens[i]);
        nodes += b.perft(depths[i]);
      }
      const nps = nodes / ((performance.now() - t0) / 1000);
      best = Math.max(best, nps);
    }
    console.log(`PERF perft: ${(best / 1e6).toFixed(2)} M nps (mejor de 3)`);
    expect(best).toBeGreaterThan(1_000_000);
  });

  it('perft sin conteo en bloque (hace y deshace cada jugada hasta las hojas)', () => {
    const walk = (b: Board, depth: number): number => {
      if (depth === 0) return 1;
      let n = 0;
      for (const m of b.legalMoves()) {
        b.make(m);
        n += walk(b, depth - 1);
        b.unmake();
      }
      return n;
    };
    const b = new Board(64);
    b.setFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
    const t0 = performance.now();
    const n = walk(b, 3);
    const nps = n / ((performance.now() - t0) / 1000);
    expect(n).toBe(97862);
    console.log(`PERF perft sin conteo en bloque: ${(nps / 1e6).toFixed(2)} M nps (kiwipete d3, con legalMoves() que reserva arrays)`);
  });

  it('búsqueda: nodos por segundo', () => {
    const fens = [
      ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6', 'd2d3', 'd7d6'],
      ['d2d4', 'd7d5', 'c2c4', 'e7e6', 'b1c3', 'g8f6', 'c1g5', 'f8e7', 'e2e3', 'e8g8'],
    ];
    let best = 0;
    let totalNodes = 0;
    for (let rep = 0; rep < 3; rep++) {
      let nodes = 0;
      const t0 = performance.now();
      for (const moves of fens) {
        const r = searchPosition({ moves, level: 4, clockMs: 600_000, incMs: 0 }, { maxNodes: 300_000, seed: 1, useBook: false });
        nodes += r.nodes;
      }
      totalNodes = nodes;
      best = Math.max(best, nodes / ((performance.now() - t0) / 1000));
    }
    console.log(`PERF búsqueda: ${(best / 1e3).toFixed(0)} k nps (mejor de 3; ${totalNodes} nodos por tanda)`);
    expect(best).toBeGreaterThan(150_000);
  });
});
