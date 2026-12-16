import { it } from 'vitest';
import { searchPosition } from './index';

it('scratch levels', () => {
  for (const level of [1, 2, 3, 4] as const) {
    const t = performance.now();
    let nodes = 0;
    const out: string[] = [];
    const moves: string[] = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5', 'e1g1', 'd7d6', 'c2c3', 'e8g8'];
    for (let i = 0; i < 10; i++) {
      const r = searchPosition({ moves, level, clockMs: 180000, incMs: 2000 }, { seed: 7, maxNodes: level === 4 ? 20000 : level === 3 ? 5000 : 1e9 });
      nodes += r.nodes;
      out.push(`${r.uci}(${r.scoreCp},d${r.depth},n${r.nodes})`);
      moves.push(r.uci);
    }
    console.log('L' + level, (performance.now() - t).toFixed(0) + 'ms', 'nodes', nodes, out.join(' '));
  }
});
