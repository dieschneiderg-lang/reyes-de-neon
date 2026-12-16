import { describe, expect, it } from 'vitest';
import type { Square } from '../shared/types';
import { bannerCenterY } from './banner';
import { BoardView } from './board/view';
import { FxLayer } from './fx/layer';

/** Fila de pantalla (0 = arriba) que ocupa el centro vertical `y`. */
const rowAt = (v: BoardView, y: number): number => (y - v.y) / v.sq;

describe('colocación del cartel grande (bannerCenterY)', () => {
  it('con banda de decorado alta, va sobre ella (encima del tablero), sin pisar las cabezas de la última fila', () => {
    const v = new BoardView();
    v.layout(390, 720);
    expect(v.bandTop).toBeGreaterThan(70);
    const h = 60;
    const y = bannerCenterY(v, h, ['e4', 'd5']);
    expect(y + h / 2).toBeLessThanOrEqual(v.y - 0.35 * v.sq);
    expect(y - h / 2).toBeGreaterThanOrEqual(0);
  });

  it('sin banda, en la franja del tablero más alejada de los protagonistas', () => {
    const v = new BoardView();
    v.layout(390, 420);
    const h = 56;
    // Protagonistas abajo (filas 1–2 de las blancas = abajo con orientación blanca) → cartel arriba.
    const low: Square[] = ['e2', 'd1', 'f3'];
    expect(rowAt(v, bannerCenterY(v, h, low))).toBeLessThan(2);
    // Protagonistas arriba → cartel abajo.
    const high: Square[] = ['e8', 'g7', 'c6'];
    expect(rowAt(v, bannerCenterY(v, h, high))).toBeGreaterThan(6);
    // Con la orientación negra, al revés.
    v.orientation = 'b';
    expect(rowAt(v, bannerCenterY(v, h, low))).toBeGreaterThan(6);
  });

  it('nunca encima de los protagonistas si hay una franja libre, y siempre dentro del lienzo', () => {
    const v = new BoardView();
    v.layout(360, 400);
    const h = 54;
    for (const sq of ['a1', 'h8', 'e4', 'd5', 'b7', 'g2'] as Square[]) {
      const y = bannerCenterY(v, h, [sq]);
      expect(y - h / 2, sq).toBeGreaterThanOrEqual(0);
      expect(y + h / 2, sq).toBeLessThanOrEqual(v.height);
      const r = v.squareRect(sq);
      const overlaps = y + h / 2 > r.y - 0.4 * v.sq && y - h / 2 < r.y + r.height;
      expect(overlaps, sq).toBe(false);
    }
  });
});

describe('formas de neón y trazo fino', () => {
  it('se crean como efectos (y no mientras se salta)', () => {
    const fx = new FxLayer();
    fx.shape('e4', 'lock', { size: 0.4 });
    fx.shape('e4', 'heart');
    fx.shape('e4', 'crown');
    fx.line('a1', 'h8', { width: 0.04 });
    expect(fx.effects.map((e) => e.kind)).toEqual(['shape', 'shape', 'shape', 'line']);
    fx.muted = true;
    fx.shape('e4', 'lock');
    fx.line('a1', 'h8');
    expect(fx.effects).toHaveLength(4);
    fx.muted = false;
    fx.update(5000);
    expect(fx.effects).toHaveLength(0);
  });
});

describe('cartel con protagonistas arriba y abajo', () => {
  it('se va entre filas, sin pisar a ninguno', () => {
    const v = new BoardView();
    v.layout(390, 420);
    const h = 40;
    const sqs: Square[] = ['f8', 'f1', 'g1'];
    const y = bannerCenterY(v, h, sqs);
    for (const sq of sqs) {
      const r = v.squareRect(sq);
      expect(y + h / 2 > r.y - 0.4 * v.sq && y - h / 2 < r.y + r.height, sq).toBe(false);
    }
  });
});
