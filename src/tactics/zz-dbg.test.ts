import { it } from 'vitest';
import { parseFen, genLegal, SQUARE_NAMES, boardAfter, bestCaptureAnywhere, materialOf, inCheck, directTargets, seeCapture } from './board';
import { last } from './testkit';
const cases: Array<[string, string]> = [
  ['rnbqk1nr/p2p2pp/1pp5/2b1pp2/P5P1/1P3P1P/2PPP3/RNBQKBNR w KQkq - 1 6', 'g5'],
  ['1r6/1nr4p/2q5/1P3pk1/R7/P2pPQNP/1R3PK1/2b5 w - - 3 60', 'Rh4'],
];
it('dbg', () => {
  for (const [fen, san] of cases) {
    const s = last(fen, san);
    console.log(san, s.ids);
    const after = parseFen(s.move.fenAfter);
    const me = after.turn === 0 ? 1 : 0;
    for (const acc of genLegal(after)) {
      if (SQUARE_NAMES[acc.to] !== s.move.to) continue;
      const nb = boardAfter(after, acc);
      console.log(' accept', SQUARE_NAMES[acc.from], 'static', bestCaptureAnywhere(nb, me as 0|1));
      for (const m2 of genLegal(nb)) {
        const b2 = boardAfter(nb, m2);
        const thr = directTargets(b2, m2.to).filter((t) => seeCapture(b2, m2.to, t) > 0 || (b2.sq[t]&7)===6);
        if (!inCheck(b2, (1 - me) as 0|1) && thr.length < 2) continue;
        let worst = Infinity;
        for (const r of genLegal(b2)) { const b3 = boardAfter(b2, r); worst = Math.min(worst, materialOf(m2) - materialOf(r) + bestCaptureAnywhere(b3, me as 0|1)); }
        console.log('  m2', SQUARE_NAMES[m2.from]+SQUARE_NAMES[m2.to], 'worst', worst);
      }
    }
  }
});
