import { describe, expect, it } from 'vitest';
import { FILES, RANKS, type Square } from '../../shared/types';
import { ClassicGeometry } from './geometry';
import { slideProgress } from './anim';

const ALL: Square[] = FILES.flatMap((f) => RANKS.map((r) => `${f}${r}` as Square));

describe('tablero clásico: encaje', () => {
  it('es un cuadrado centrado que llena el lado menor, con casillas de px de dispositivo enteros', () => {
    const g = new ClassicGeometry();
    g.layout(900, 700, 2);
    expect(g.sqDev).toBe(Math.floor(1400 / 8));
    expect(Number.isInteger(g.xDev) && Number.isInteger(g.yDev)).toBe(true);
    expect(g.size).toBeLessThanOrEqual(700);
    expect(g.size).toBeGreaterThan(700 - 8 / 2);
    // Centrado en horizontal (±1 px de dispositivo).
    expect(Math.abs(g.x - (900 - g.size) / 2)).toBeLessThanOrEqual(0.5);
    const a1 = g.squareRect('a1');
    expect(a1.width).toBe(a1.height);
  });

  it('con un dpr fraccionario sigue cuadrando al píxel de dispositivo', () => {
    const g = new ClassicGeometry();
    g.layout(391, 391, 2.625);
    expect(Number.isInteger(g.sqDev)).toBe(true);
    const r = g.squareRectDev('h8');
    expect(Number.isInteger(r.x) && Number.isInteger(r.y)).toBe(true);
  });

  it('lienzo vacío: no hay casillas y no se rompe', () => {
    const g = new ClassicGeometry();
    g.layout(0, 0, 1);
    expect(g.squareAt(0, 0)).toBeNull();
  });
});

describe('tablero clásico: casilla ↔ píxel', () => {
  it('blancas abajo: a1 abajo a la izquierda; negras abajo: h8 abajo a la izquierda', () => {
    const g = new ClassicGeometry();
    g.layout(400, 400, 1);
    expect(g.squareRect('a1')).toEqual({ x: 0, y: 350, width: 50, height: 50 });
    expect(g.squareRect('h8')).toEqual({ x: 350, y: 0, width: 50, height: 50 });
    expect(g.squareAt(10, 390)).toBe('a1');
    g.orientation = 'b';
    expect(g.squareRect('h8')).toEqual({ x: 0, y: 350, width: 50, height: 50 });
    expect(g.squareAt(10, 390)).toBe('h8');
    expect(g.squareAt(390, 10)).toBe('a1');
  });

  it('ida y vuelta en las dos orientaciones y varios tamaños', () => {
    const g = new ClassicGeometry();
    for (const [w, h, dpr] of [
      [390, 600, 3],
      [1000, 820, 1],
      [777, 777, 1.5],
    ] as const) {
      g.layout(w, h, dpr);
      for (const o of ['w', 'b'] as const) {
        g.orientation = o;
        for (const sq of ALL) {
          const r = g.squareRect(sq);
          expect(g.squareAt(r.x + r.width / 2, r.y + r.height / 2)).toBe(sq);
          expect(g.squareAt(r.x + 0.01, r.y + 0.01)).toBe(sq);
          expect(g.squareAt(r.x + r.width - 0.01, r.y + r.height - 0.01)).toBe(sq);
        }
      }
    }
  });

  it('fuera del tablero no hay casilla', () => {
    const g = new ClassicGeometry();
    g.layout(500, 400, 1);
    expect(g.squareAt(g.x - 1, g.y + 10)).toBeNull();
    expect(g.squareAt(g.x + g.size, g.y + 10)).toBeNull();
    expect(g.squareAt(g.x + 10, g.y + g.size)).toBeNull();
  });
});

describe('tablero clásico: deslizamiento', () => {
  it('va de 0 a 1 en la duración y sin duración llega al instante', () => {
    expect(slideProgress(0, 140)).toBe(0);
    expect(slideProgress(140, 140)).toBe(1);
    expect(slideProgress(500, 140)).toBe(1);
    expect(slideProgress(0, 0)).toBe(1);
    const mid = slideProgress(70, 140);
    expect(mid).toBeGreaterThan(0.5);
    expect(mid).toBeLessThan(1);
  });
});
