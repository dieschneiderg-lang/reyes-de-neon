import { describe, expect, it } from 'vitest';
import type { PlyAnalysis } from '../../../analysis';
import { evalBarWhite, graphGeometry, moveLabel, nextMistake, plyFromGraphX, replayGame, retryVerdict, scoreAt } from './logic';

function ply(n: number, color: 'w' | 'b', classification: PlyAnalysis['classification'], cpAfter = 0): PlyAnalysis {
  return {
    ply: n,
    color,
    uci: 'e2e4',
    san: 'e4',
    fenBefore: null,
    fenAfter: null,
    evalBefore: { cp: 0, mate: null },
    evalAfter: { cp: cpAfter, mate: null },
    bestMove: 'e2e4',
    bestSan: 'e4',
    pv: { uci: [], san: [] },
    cpLoss: 0,
    winBefore: 50,
    winAfter: 50,
    winLoss: 0,
    accuracy: 100,
    classification,
    depth: 10,
  };
}

describe('análisis de partida: lógica', () => {
  it('reproduce la partida y corta en la primera jugada ilegal', () => {
    const g = replayGame(['e2e4', 'e7e5', 'd1h5', 'e1e8', 'g1f3']);
    expect(g.records.map((r) => r.san)).toEqual(['e4', 'e5', 'Qh5']);
    expect(g.fens).toHaveLength(4);
    expect(g.ucis).toEqual(['e2e4', 'e7e5', 'd1h5']);
    expect(moveLabel(g.records[1])).toBe('1… e5');
    expect(moveLabel(g.records[2])).toBe('2. Qh5');
    expect(replayGame(['e2e4'], 'basura').records).toHaveLength(0);
  });

  it('siguiente fallo tuyo, por color y después del cursor', () => {
    const plies = [ply(1, 'w', 'best'), ply(2, 'b', 'blunder'), ply(3, 'w', 'inaccuracy'), ply(4, 'b', 'good'), ply(5, 'w', 'mistake')];
    expect(nextMistake(plies, 'w', 0)).toBe(3);
    expect(nextMistake(plies, 'w', 3)).toBe(5);
    expect(nextMistake(plies, 'w', 5)).toBeNull();
    expect(nextMistake(plies, 'b', 0)).toBe(2);
  });

  it('evaluación de cada posición, barra y gráfica', () => {
    const plies = [ply(1, 'w', 'best', 30), ply(2, 'b', 'blunder', 900)];
    expect(scoreAt(plies, 0)).toEqual({ cp: 0, mate: null });
    expect(scoreAt(plies, 2)?.cp).toBe(900);
    expect(scoreAt(plies, 5)).toBeNull();
    expect(evalBarWhite(null)).toBe(50);
    expect(evalBarWhite({ cp: 900, mate: null })).toBeGreaterThan(90);
    expect(evalBarWhite({ cp: 0, mate: -2 })).toBeLessThan(5);
    const g = graphGeometry([{ cp: 0, mate: null }, null, { cp: 900, mate: null }], 100, 50);
    expect(g.points).toHaveLength(3);
    expect(g.points[1].y).toBeCloseTo(25);
    expect(g.points[2].y).toBeLessThan(10);
    expect(g.line.startsWith('M0 ')).toBe(true);
    expect(plyFromGraphX(51, 100, 10)).toBe(5);
    expect(plyFromGraphX(-5, 100, 10)).toBe(0);
    expect(plyFromGraphX(500, 100, 10)).toBe(10);
  });

  it('reintentar: vale la del motor o una casi igual de buena', () => {
    expect(retryVerdict(60, 10, true)).toBe(true);
    expect(retryVerdict(60, 59, false)).toBe(true);
    expect(retryVerdict(60, 50, false)).toBe(false);
  });
});
