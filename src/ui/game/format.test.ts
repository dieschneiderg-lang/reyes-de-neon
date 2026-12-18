import { describe, expect, it } from 'vitest';
import { formatClock, groupCaptured, linkQuality, materialLead, moveRows, outcomeFor, reasonText } from './format';

describe('formatClock', () => {
  it('m:ss por encima de 10 s y décimas por debajo', () => {
    expect(formatClock(180_000)).toBe('3:00');
    expect(formatClock(65_400)).toBe('1:05');
    expect(formatClock(10_000)).toBe('0:10');
    expect(formatClock(9_999)).toBe('9.9');
    expect(formatClock(420)).toBe('0.4');
    expect(formatClock(0)).toBe('0.0');
    expect(formatClock(-50)).toBe('0.0');
    expect(formatClock(Number.NaN)).toBe('0.0');
    // Ritmos largos: minutos de dos cifras y, desde una hora, horas.
    expect(formatClock(1_800_000)).toBe('30:00');
    expect(formatClock(3_599_999)).toBe('59:59');
    expect(formatClock(3_600_000)).toBe('1:00:00');
    expect(formatClock(3_600_000 + 30_000 + 5_000)).toBe('1:00:35');
    expect(formatClock(2 * 3_600_000 + 61_000)).toBe('2:01:01');
  });
});

describe('resultados', () => {
  it('outcome y motivo desde el punto de vista local', () => {
    expect(outcomeFor({ winner: 'w', reason: 'checkmate' }, 'w')).toBe('win');
    expect(outcomeFor({ winner: 'w', reason: 'checkmate' }, 'b')).toBe('loss');
    expect(outcomeFor({ winner: null, reason: 'stalemate' }, 'b')).toBe('draw');
    expect(reasonText('timeout', 'win')).toMatch(/tiempo/);
    expect(reasonText('resign', 'loss')).toMatch(/te rendiste/);
    expect(reasonText('stalemate', 'draw')).toMatch(/Ahogado/);
  });
});

describe('HUD', () => {
  it('calidad de enlace, ventaja material y capturas agrupadas', () => {
    expect(linkQuality(null)).toBe('unknown');
    expect(linkQuality(60)).toBe('good');
    expect(linkQuality(300)).toBe('fair');
    expect(linkQuality(900)).toBe('bad');
    expect(materialLead(3, 'w')).toBe(3);
    expect(materialLead(3, 'b')).toBe(0);
    expect(materialLead(-2, 'b')).toBe(2);
    expect(groupCaptured(['p', 'q', 'p', 'n'])).toEqual([
      ['q', 1],
      ['n', 1],
      ['p', 2],
    ]);
  });
});

describe('moveRows', () => {
  const rec = (color: 'w' | 'b', san: string, full: number) => ({ color, san, fenAfter: `8/8/8/8/8/8/8/8 ${color === 'w' ? 'b' : 'w'} - - 0 ${full}` });
  it('agrupa por número de jugada desde el principio', () => {
    expect(moveRows([rec('w', 'e4', 1), rec('b', 'e5', 2), rec('w', 'Nf3', 2)])).toEqual([
      { no: 1, w: 'e4', b: 'e5' },
      { no: 2, w: 'Nf3' },
    ]);
  });
  it('un ejercicio que empieza con negras deja la primera fila sin blancas', () => {
    expect(moveRows([rec('b', 'Qxd4', 25), rec('w', 'Rxe8+', 25), rec('b', 'Kh7', 26)])).toEqual([
      { no: 24, b: 'Qxd4' },
      { no: 25, w: 'Rxe8+', b: 'Kh7' },
    ]);
  });
  it('sin jugadas, sin filas; FEN raro → numera desde 1', () => {
    expect(moveRows([])).toEqual([]);
    expect(moveRows([{ color: 'w', san: 'e4', fenAfter: 'x' }, { color: 'b', san: 'e5', fenAfter: 'x' }])).toEqual([{ no: 1, w: 'e4', b: 'e5' }]);
  });
});
