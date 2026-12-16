import { describe, expect, it } from 'vitest';
import { isSquare, moveToUci, opposite, uciToMove } from './types';

describe('shared/types', () => {
  it('convierte jugadas a UCI y de vuelta', () => {
    expect(moveToUci({ from: 'e2', to: 'e4' })).toBe('e2e4');
    expect(moveToUci({ from: 'e7', to: 'e8', promotion: 'q' })).toBe('e7e8q');
    expect(uciToMove('e7e8n')).toEqual({ from: 'e7', to: 'e8', promotion: 'n' });
    expect(uciToMove('e2e4')).toEqual({ from: 'e2', to: 'e4' });
    expect(uciToMove('z9e4')).toBeNull();
    expect(uciToMove('e2e4k')).toBeNull();
  });
  it('valida casillas y bandos', () => {
    expect(isSquare('a1')).toBe(true);
    expect(isSquare('i1')).toBe(false);
    expect(isSquare(42)).toBe(false);
    expect(opposite('w')).toBe('b');
    expect(opposite('b')).toBe('w');
  });
});
