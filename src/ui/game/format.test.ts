import { describe, expect, it } from 'vitest';
import { formatClock, groupCaptured, linkQuality, materialLead, outcomeFor, reasonText } from './format';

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
