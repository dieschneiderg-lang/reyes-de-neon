import { it } from 'vitest';
import { Board, moveToUci } from './board';
import { Searcher, mateIn } from './search';
import { searchPosition } from './index';

it('debug', () => {
  const s = new Searcher(16);
  const fen = 'r5rk/5p1p/5R2/4B3/8/8/7P/7K w - - 0 1';
  for (let d = 1; d <= 5; d++) {
    const b = new Board();
    b.setFen(fen);
    const r = s.think(b, { maxDepth: d });
    console.log('d', d, moveToUci(r.move), r.score, mateIn(r.score), r.nodes, r.depth);
  }
  const r = searchPosition({ moves: [], startFen: fen, level: 4, clockMs: 1e9, incMs: 0 }, { maxNodes: 200000, seed: 1 });
  console.log(JSON.stringify(r));
});
