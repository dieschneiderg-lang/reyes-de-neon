import { describe, expect, it } from 'vitest';
import type { BotLevel } from '../shared/types';
import { legalMovesUci, searchPosition } from './index';
import { playGame } from './testkit';

/** Nodos por jugada: fijos para que el torneo sea determinista (el reloj no interviene). */
const NODES: Partial<Record<BotLevel, number>> = { 1: 20_000, 2: 60_000, 3: 3_000, 4: 12_000, 5: 12_000 };
const GAMES = 20;

function match(lo: BotLevel, hi: BotLevel): { hi: number; lo: number; draws: number; score: number } {
  let hiWins = 0;
  let loWins = 0;
  let draws = 0;
  for (let g = 0; g < GAMES; g++) {
    const hiWhite = g % 2 === 0;
    const r = playGame({ white: hiWhite ? hi : lo, black: hiWhite ? lo : hi, seed: 5000 + lo * 100 + g, nodes: NODES, maxPlies: 300 });
    if (r.winner === null) draws++;
    else if ((r.winner === 'w') === hiWhite) hiWins++;
    else loWins++;
  }
  return { hi: hiWins, lo: loWins, draws, score: (hiWins + draws / 2) / GAMES };
}

describe('niveles: mini torneo (20 partidas por emparejamiento, colores alternados)', () => {
  for (const [lo, hi] of [[1, 2], [2, 3], [3, 4]] as Array<[BotLevel, BotLevel]>) {
    it(`el nivel ${hi} supera con claridad al ${lo}`, () => {
      const t0 = performance.now();
      const r = match(lo, hi);
      console.log(`TORNEO nivel ${hi} vs nivel ${lo}: +${r.hi} =${r.draws} -${r.lo}  (puntuación del ${hi}: ${(r.score * 100).toFixed(1)} %, ${Math.round(performance.now() - t0)} ms)`);
      expect(r.score).toBeGreaterThanOrEqual(0.7);
      expect(r.hi).toBeGreaterThan(r.lo);
    });
  }
});

describe('niveles: carácter humano', () => {
  const free = (fen: string, level: BotLevel, seed: number) =>
    searchPosition({ moves: [], startFen: fen, level, clockMs: 60_000, incMs: 0 }, { maxNodes: 20_000, seed, useBook: false }).uci;

  it('nivel 1: captura una pieza regalada la mayoría de las veces, pero no siempre', () => {
    // La dama negra cuelga en d5 sin defensa; la torre blanca la toma.
    const fen = '4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1';
    let taken = 0;
    const N = 200;
    for (let s = 0; s < N; s++) if (free(fen, 1, s) === 'd1d5') taken++;
    console.log(`NIVEL1 captura dama gratis: ${taken}/${N}`);
    expect(taken / N).toBeGreaterThan(0.6);
    // Con un peón colgado (menos llamativo) falla más a menudo.
    const pawn = '4k3/8/8/3p4/8/8/8/3RK3 w - - 0 1';
    let tp = 0;
    for (let s = 0; s < N; s++) if (free(pawn, 1, s) === 'd1d5') tp++;
    console.log(`NIVEL1 captura peón gratis: ${tp}/${N}`);
  });

  it('nivel 1: da mate en 1 en torno al 80 % o más (pero sin ser infalible)', () => {
    const fens = ['6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', '6rk/6pp/8/6N1/8/8/8/7K w - - 0 1', 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'];
    const mates = ['a1a8', 'g5f7', 'h5f7'];
    let ok = 0;
    let total = 0;
    for (let i = 0; i < fens.length; i++) {
      for (let s = 0; s < 100; s++) {
        total++;
        if (free(fens[i], 1, s) === mates[i]) ok++;
      }
    }
    console.log(`NIVEL1 mate en 1: ${ok}/${total}`);
    expect(ok / total).toBeGreaterThan(0.7);
    expect(ok / total).toBeLessThan(1);
  });

  it('nivel 2 casi nunca falla un mate en 1; nivel 3 y 4 jamás', () => {
    const fen = '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1';
    for (const lv of [3, 4] as const) for (let s = 0; s < 40; s++) expect(free(fen, lv, s)).toBe('a1a8');
    let ok = 0;
    for (let s = 0; s < 100; s++) if (free(fen, 2, s) === 'a1a8') ok++;
    console.log(`NIVEL2 mate en 1: ${ok}/100`);
    expect(ok).toBeGreaterThanOrEqual(90);
  });

  it('variedad: en las primeras jugadas las partidas no son idénticas, y con la misma semilla sí', () => {
    for (const level of [1, 2, 3, 4] as const) {
      const firsts = new Set<string>();
      for (let s = 1; s <= 30; s++) {
        firsts.add(searchPosition({ moves: [], level, clockMs: 60_000, incMs: 0 }, { maxNodes: 3000, seed: s }).uci);
      }
      expect(firsts.size, `nivel ${level} primera jugada`).toBeGreaterThanOrEqual(3);
      const a = searchPosition({ moves: ['e2e4', 'e7e5'], level, clockMs: 60_000, incMs: 0 }, { maxNodes: 3000, seed: 42 });
      const b = searchPosition({ moves: ['e2e4', 'e7e5'], level, clockMs: 60_000, incMs: 0 }, { maxNodes: 3000, seed: 42 });
      expect(a.uci).toBe(b.uci);
      expect(legalMovesUci('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2')).toContain(a.uci);
    }
  });

  it('variedad en jugadas 3–8 sin libro: el sesgo de apertura cambia la elección', () => {
    const moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6'];
    const set = new Set<string>();
    for (let s = 1; s <= 40; s++) set.add(searchPosition({ moves, level: 4, clockMs: 60_000, incMs: 0 }, { maxNodes: 4000, seed: s, useBook: false }).uci);
    expect(set.size).toBeGreaterThanOrEqual(2);
  });
});
