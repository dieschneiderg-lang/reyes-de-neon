import { describe, expect, it } from 'vitest';
import type { Piece, Square } from '../../shared/types';
import { InteractionController, type InteractionHost } from './interaction';

/** Tablero de juguete: casillas de 10 px, blancas abajo (a1 en la esquina inferior izquierda). */
function setup(pieces: Partial<Record<Square, Piece>>) {
  const log: string[] = [];
  const at = (sq: Square) => ({ x: (sq.charCodeAt(0) - 97) * 10 + 5, y: (8 - Number(sq[1])) * 10 + 5 });
  const host: InteractionHost = {
    squareAt: (x, y) => (x < 0 || y < 0 || x >= 80 || y >= 80 ? null : (`${String.fromCharCode(97 + Math.floor(x / 10))}${8 - Math.floor(y / 10)}` as Square)),
    pieceAt: (sq) => pieces[sq] ?? null,
    select: (sq) => log.push(`select ${sq}`),
    moveIntent: (f, t, p) => log.push(`move ${f}${t}${p ? ' pre' : ''}`),
    dragStart: (f) => log.push(`drag ${f}`),
    dragMove: () => undefined,
    dragEnd: (f, t, ok) => log.push(`drop ${f} ${t} ${ok}`),
    tapEmpty: () => log.push('empty'),
  };
  const c = new InteractionController(host);
  c.setConfig({ color: 'w', legalMovesFrom: (sq) => (sq === 'e2' ? [{ from: 'e2', to: 'e3' }, { from: 'e2', to: 'd3' }] : []), premoveFor: null });
  const tap = (sq: Square, id = 1) => {
    const p = at(sq);
    c.pointerDown(id, p.x, p.y, true);
    c.pointerUp(id, p.x, p.y);
  };
  return { c, log, at, tap };
}

describe('InteractionController', () => {
  const W: Piece = { color: 'w', type: 'p' };
  const B: Piece = { color: 'b', type: 'p' };

  it('tocar-tocar, capturas marcadas y deselección', () => {
    const { c, log, tap } = setup({ e2: W, d3: B, a7: B });
    tap('e2');
    expect([...c.dests]).toEqual(['e3', 'd3']);
    expect([...c.captures]).toEqual(['d3']);
    tap('a7'); // pieza rival que no es destino → deselecciona
    expect(c.selected).toBeNull();
    tap('e2');
    tap('e3');
    expect(log).toEqual(['select e2', 'select null', 'select e2', 'select null', 'move e2e3']);
  });

  it('arrastre: umbral, soltar fuera devuelve y conserva la selección; pointercancel no emite', () => {
    const { c, log, at } = setup({ e2: W });
    const a = at('e2');
    c.pointerDown(1, a.x, a.y, true);
    c.pointerMove(1, a.x + 3, a.y); // por debajo del umbral táctil
    expect(c.dragging).toBe(false);
    c.pointerMove(1, a.x, a.y - 30);
    expect(c.dragging).toBe(true);
    c.pointerUp(1, 75, 5); // h8: no es destino
    expect(c.selected).toBe('e2');
    c.pointerDown(2, a.x, a.y, true);
    c.pointerMove(2, a.x, a.y - 30);
    c.pointerCancel(2);
    expect(log).toEqual(['select e2', 'drag e2', 'drop e2 null false', 'drag e2', 'drop e2 null false']);
    const d3 = at('e3');
    c.pointerDown(3, a.x, a.y, true);
    c.pointerMove(3, d3.x, d3.y);
    c.pointerUp(3, d3.x, d3.y);
    expect(log.slice(-3)).toEqual(['drop e2 e3 true', 'select null', 'move e2e3']);
  });

  it('un segundo dedo se ignora mientras dura el gesto del primero', () => {
    const { c, log, at } = setup({ e2: W, d2: W });
    const a = at('e2');
    c.pointerDown(1, a.x, a.y, true);
    const b = at('d2');
    c.pointerDown(2, b.x, b.y, true);
    c.pointerMove(2, 70, 70);
    c.pointerUp(2, b.x, b.y);
    expect(c.selected).toBe('e2');
    expect(log).toEqual(['select e2']);
  });

  it('premove: cualquier destino vale y sale marcado; tocar vacío sin selección avisa al anfitrión', () => {
    const { c, log, tap } = setup({ e2: W, e7: B });
    c.setConfig({ color: 'b', legalMovesFrom: () => [], premoveFor: 'w' });
    tap('e2');
    expect(c.premoveMode).toBe(true);
    tap('e5');
    tap('h4');
    expect(log).toEqual(['select e2', 'select null', 'move e2e5 pre', 'empty']);
  });

  it('cambiar la configuración invalida una selección que ya no vale', () => {
    const { c, tap } = setup({ e2: W });
    tap('e2');
    c.setConfig({ color: null, legalMovesFrom: () => [] });
    expect(c.selected).toBeNull();
  });
});
