import { describe, expect, it } from 'vitest';
import { FILES, RANKS, START_FEN, type Square } from '../../shared/types';
import { parseFenPlacement, toFenPlacement } from './fen';
import { pointToSquare, squareRectPx, squareToScreen } from './geometry';
import { BoardView, TOP_MARGIN_SQ } from './view';

const ALL: Square[] = FILES.flatMap((f) => RANKS.map((r) => `${f}${r}` as Square));

describe('casilla ↔ píxel', () => {
  it('blancas abajo: a1 abajo a la izquierda, h8 arriba a la derecha', () => {
    expect(squareToScreen('a1', 'w')).toEqual({ col: 0, row: 7 });
    expect(squareToScreen('h8', 'w')).toEqual({ col: 7, row: 0 });
    expect(squareRectPx('e4', 'w', 400)).toEqual({ x: 200, y: 200, width: 50, height: 50 });
  });
  it('negras abajo: h8 abajo a la izquierda', () => {
    expect(squareToScreen('h8', 'b')).toEqual({ col: 0, row: 7 });
    expect(squareRectPx('e4', 'b', 400)).toEqual({ x: 150, y: 150, width: 50, height: 50 });
  });
  it('ida y vuelta en las dos orientaciones, también con el encaje real (BoardView)', () => {
    const view = new BoardView();
    view.layout(390, 420);
    for (const o of ['w', 'b'] as const) {
      view.orientation = o;
      for (const sq of ALL) {
        const r = squareRectPx(sq, o, 400);
        expect(pointToSquare(r.x + 25, r.y + 25, o, 400)).toBe(sq);
        const vr = view.squareRect(sq);
        expect(view.squareAt(vr.x + vr.width / 2, vr.y + vr.height / 2)).toBe(sq);
        expect(view.squareAt(vr.x + 0.01, vr.y + 0.01)).toBe(sq);
        const c = view.squareCenterCss(sq, { x: 0, y: 0 });
        const b = view.cssToBoard(c.x, c.y, { bx: 0, by: 0 });
        expect(view.squareAt(c.x, c.y)).toBe(sq);
        expect(b.bx % 1).toBeCloseTo(0.5, 6);
        expect(b.by % 1).toBeCloseTo(0.5, 6);
      }
    }
  });
  it('fuera del tablero no hay casilla', () => {
    const view = new BoardView();
    view.layout(390, 420);
    expect(view.squareAt(view.x - 1, view.y + 10)).toBeNull();
    expect(view.squareAt(view.x + 10, view.y - 1)).toBeNull();
    expect(view.squareAt(view.x + view.size, view.y + 10)).toBeNull();
    expect(pointToSquare(-1, 5, 'w', 400)).toBeNull();
  });
  it('el encaje deja margen arriba para las cabezas y cabe en el lienzo', () => {
    const view = new BoardView();
    for (const [w, h] of [[390, 390], [390, 800], [800, 390], [45 * 8, 45 * 8]]) {
      view.layout(w, h);
      expect(view.y - view.sq * TOP_MARGIN_SQ).toBeGreaterThanOrEqual(-1e-6);
      expect(view.y + view.size).toBeLessThanOrEqual(h + 1e-6);
      expect(view.x).toBeGreaterThanOrEqual(0);
      expect(view.x + view.size).toBeLessThanOrEqual(w + 1e-6);
    }
    view.layout(0, 0);
    expect(view.squareAt(0, 0)).toBeNull();
  });
});

describe('FEN', () => {
  it('ida y vuelta de la posición inicial', () => {
    const pos = parseFenPlacement(START_FEN);
    expect(Object.keys(pos)).toHaveLength(32);
    expect(pos.e1).toEqual({ color: 'w', type: 'k' });
    expect(pos.d8).toEqual({ color: 'b', type: 'q' });
    expect(toFenPlacement(pos)).toBe(START_FEN.split(' ')[0]);
  });
  it('ignora basura sin romper', () => {
    expect(parseFenPlacement('')).toEqual({});
    expect(Object.keys(parseFenPlacement('zz9/8/x'))).toHaveLength(0);
  });
});
