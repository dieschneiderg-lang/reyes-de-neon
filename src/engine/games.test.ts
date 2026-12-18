import { describe, expect, it } from 'vitest';
import type { BotLevel } from '../shared/types';
import { type EndReason, playGame } from './testkit';

const FAST: Partial<Record<BotLevel, number>> = { 1: 20_000, 2: 60_000, 3: 1500, 4: 1500, 5: 1500 };

describe('robustez: partidas completas motor contra motor', () => {
  it('32 partidas sin jugadas ilegales ni excepciones, todas terminan', () => {
    const pairs: Array<[BotLevel, BotLevel]> = [
      [4, 1], [1, 4], [3, 2], [2, 3], [4, 4], [3, 3], [2, 2], [1, 1],
      [4, 2], [2, 4], [3, 1], [1, 3], [4, 3], [3, 4], [1, 2], [2, 1],
    ];
    const reasons: Record<string, number> = {};
    const t0 = performance.now();
    let totalPlies = 0;
    for (let g = 0; g < 32; g++) {
      const [white, black] = pairs[g % pairs.length];
      const r = playGame({ white, black, seed: 100 + g, nodes: FAST, maxPlies: 600 });
      reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
      totalPlies += r.plies;
      expect(r.reason as EndReason, `partida ${g} (${white} vs ${black}): ${r.moves.join(' ')}`).not.toBe('límite');
    }
    console.log(`robustez: 32 partidas, ${totalPlies} jugadas, ${Math.round(performance.now() - t0)} ms, finales: ${JSON.stringify(reasons)}`);
    expect(Object.keys(reasons).length).toBeGreaterThanOrEqual(2);
  });

  it('finales ganados: el nivel 4 convierte dama/torre contra rey en mate (sin tablas por repetición ni 50 jugadas)', () => {
    const fens = [
      '8/8/8/4k3/8/8/2Q5/K7 w - - 0 1',
      '7k/8/8/8/8/8/8/R3K3 w - - 0 1',
      '8/8/4k3/8/8/8/8/K5R1 w - - 0 1',
      '4k3/8/8/8/8/8/8/K2Q4 b - - 0 1'.replace(' b ', ' w '),
      '8/8/8/8/2k5/8/1R6/K7 w - - 0 1',
      '8/5k2/8/8/8/8/8/K1Q5 w - - 0 1',
      '8/8/8/3k4/8/8/6R1/K7 b - - 0 1',
      '2k5/8/8/8/8/8/8/KQ6 w - - 0 1',
    ];
    const results: string[] = [];
    for (const [i, startFen] of fens.entries()) {
      const r = playGame({ white: 4, black: 4, seed: 900 + i, nodes: { 1: 1, 2: 1, 3: 1, 4: 3000, 5: 3000 }, startFen, maxPlies: 120 });
      results.push(`${r.reason}/${r.plies}`);
      expect(r.reason, `${startFen}: ${r.moves.join(' ')}`).toBe('mate');
    }
    console.log(`FINALES convertidos: ${results.join(' ')}`);
  });
});
