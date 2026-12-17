import { describe, expect, it } from 'vitest';
import type { Puzzle } from './data';
import { PuzzleSession } from './session';

// Mate en 2 (Lichess KRWGY): el rival juega Te3, y el jugador (negras) da mate en el pasillo.
const MATE2: Puzzle = {
  gi: 3,
  id: 'KRWGY',
  fen: '2r4k/p5p1/6bp/Q7/1P2N3/P2rqP2/6PP/3RR2K w - - 0 33',
  moves: ['e1e3', 'd3d1', 'e3e1', 'd1e1'],
  rating: 578,
  themes: ['backRankMate', 'hangingPiece', 'mateIn2'],
};

// Coronación: blancas coronan en e8 (inventado y comprobado con las reglas).
const PROMO: Puzzle = {
  gi: 9,
  id: 'promo',
  fen: '7k/4P3/8/8/8/7K/1p6/8 b - - 0 1',
  moves: ['b2b1q', 'e7e8q'],
  rating: 800,
  themes: ['promotion'],
};

describe('PuzzleSession', () => {
  it('juega la del rival, valida las del jugador y responde', () => {
    const verdicts: boolean[] = [];
    const s = new PuzzleSession(MATE2, { onVerdict: (w) => verdicts.push(w) });
    expect(s.playerColor).toBe('b');
    expect(s.phase).toBe('start');
    const first = s.start();
    expect(first.record.uci).toBe('e1e3');
    expect(s.phase).toBe('turn');
    expect(s.turn()).toBe('b');
    const r1 = s.attempt({ from: 'd3', to: 'd1' });
    expect(r1).toMatchObject({ kind: 'correct', done: false });
    expect(s.phase).toBe('reply');
    expect(s.attempt({ from: 'd1', to: 'e1' }).kind).toBe('ignored');
    expect(s.advance()?.record.uci).toBe('e3e1');
    const r2 = s.attempt({ from: 'd1', to: 'e1' });
    expect(r2).toMatchObject({ kind: 'correct', done: true });
    expect(s.phase).toBe('done');
    expect(s.outcome).toBe('clean');
    expect(verdicts).toEqual([true]);
  });

  it('un error cuenta como fallo (una sola vez) pero se puede seguir', () => {
    const verdicts: boolean[] = [];
    const s = new PuzzleSession(MATE2, { onVerdict: (w) => verdicts.push(w) });
    s.start();
    expect(s.attempt({ from: 'e3', to: 'e1' }).kind).toBe('illegal');
    expect(s.attempt({ from: 'g6', to: 'f7' }).kind).toBe('wrong');
    expect(s.attempt({ from: 'g6', to: 'h7' }).kind).toBe('wrong');
    expect(s.mistakes).toBe(2);
    expect(s.phase).toBe('turn');
    s.attempt({ from: 'd3', to: 'd1' });
    s.advance();
    s.attempt({ from: 'd1', to: 'e1' });
    expect(s.outcome).toBe('solved');
    expect(verdicts).toEqual([false]);
  });

  it('pista: primero la casilla de origen, luego la jugada; cuenta como fallo', () => {
    const verdicts: boolean[] = [];
    const s = new PuzzleSession(MATE2, { onVerdict: (w) => verdicts.push(w) });
    s.start();
    expect(s.hint()).toEqual({ level: 1, from: 'd3' });
    expect(s.hint()).toEqual({ level: 2, move: { from: 'd3', to: 'd1' } });
    expect(verdicts).toEqual([false]);
  });

  it('ver la solución reproduce el resto de jugadas', () => {
    const s = new PuzzleSession(MATE2);
    s.start();
    s.reveal();
    expect(s.phase).toBe('solution');
    const ucis: string[] = [];
    while (s.phase !== 'done') ucis.push(s.advance()!.record.uci);
    expect(ucis).toEqual(['d3d1', 'e3e1', 'd1e1']);
    expect(s.outcome).toBe('revealed');
    expect(s.verdict).toBe(false);
  });

  it('acepta un mate distinto al de la solución', () => {
    // Mate del pasillo con dos torres: la solución es Td8#, pero Ta8# también vale.
    const p: Puzzle = {
      gi: 1,
      id: 'dos-mates',
      fen: '6k1/5ppp/1p6/8/8/8/5PPP/R2R2K1 b - - 0 1',
      moves: ['b6b5', 'd1d8'],
      rating: 600,
      themes: ['mateIn1'],
    };
    const s = new PuzzleSession(p);
    s.start();
    const r = s.attempt({ from: 'a1', to: 'a8' });
    expect(r).toMatchObject({ kind: 'correct', done: true });
    expect(s.outcome).toBe('clean');
  });

  it('coronación: pide pieza y exige la correcta', () => {
    const s = new PuzzleSession(PROMO);
    s.start();
    expect(s.attempt({ from: 'e7', to: 'e8' }).kind).toBe('promotion');
    expect(s.needsPromotion('e7', 'e8')).toBe(true);
    expect(s.attempt({ from: 'e7', to: 'e8', promotion: 'n' }).kind).toBe('wrong');
    expect(s.attempt({ from: 'e7', to: 'e8', promotion: 'q' })).toMatchObject({ kind: 'correct', done: true });
  });
});
