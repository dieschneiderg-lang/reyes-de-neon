import { it } from 'vitest';
import { parseFen, genLegal, seeOfMove, SQUARE_NAMES, boardAfter, bestCaptureAnywhere, mateInOne, bestCaptureOn, sqIndex } from '/home/user/reyes-de-neon/src/tactics/board';
import { playGame } from '/home/user/reyes-de-neon/src/tactics/testkit';
it('dbg', () => {
  const steps = playGame('1.d4 Nf6 2.Nf3 e6 3.Bg5 c5 4.e3 cxd4 5.exd4 Be7 6.Nbd2 d6 7.c3 Nbd7 8.Bd3 b6 9.Nc4 Bb7 10.Qe2 Qc7 11.O-O O-O 12.Rfe1 Rfe8 13.Rad1 Nf8 14.Bc1 Nd5 15.Ng5 b5 16.Na3 b4 17.cxb4 Nxb4 18.Qh5 Bxg5 19.Bxg5 Nxd3 20.Rxd3 Qa5 21.b4 Qf5 22.Rg3 h6 23.Nc4 Qd5 24.Ne3 Qb5 25.Bf6');
  const s = steps[steps.length - 1];
  console.log(s.move.fenAfter);
  const after = parseFen(s.move.fenAfter);
  for (const mv of genLegal(after)) {
    if (mv.captured) console.log(SQUARE_NAMES[mv.from], SQUARE_NAMES[mv.to], mv.captured, seeOfMove(after, mv));
  }
  const g = genLegal(after).find((m) => SQUARE_NAMES[m.from] === 'g7' && SQUARE_NAMES[m.to] === 'f6')!;
  const nb = boardAfter(after, g);
  console.log('mate', mateInOne(nb), 'best', bestCaptureAnywhere(nb, 0), bestCaptureOn(nb, sqIndex('b5'), 0));
  console.log('beforeBest', bestCaptureAnywhere(parseFen(s.ctx.fenBefore), 0));
});
