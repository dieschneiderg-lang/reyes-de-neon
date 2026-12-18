import { describe, expect, it } from 'vitest';
import { RepertoireIndex, checkGameAgainstRepertoire, parseLine, type RepertoireLine } from '../../../training/openings';
import { toEngineScore } from './engine';
import { numberedSan, repertoireMessage, sanLine } from './state';

const line = (color: 'w' | 'b', text: string): RepertoireLine => {
  const p = parseLine(text);
  if (!p.ok) throw new Error(p.error);
  return { id: text, color, name: '', moves: p.moves, source: 'custom' };
};
const ucis = (text: string): string[] => {
  const p = parseLine(text);
  if (!p.ok) throw new Error(p.error);
  return p.moves;
};

describe('puntuación de Stockfish para los finales', () => {
  const W = '8/8/8/8/8/8/8/K6k w - - 0 1';
  const B = '8/8/8/8/8/8/8/K6k b - - 0 1';
  it('pasa de «desde blancas» a «desde el que mueve»', () => {
    expect(toEngineScore({ cp: 120, mate: null }, W)).toEqual({ cp: 120 });
    expect(toEngineScore({ cp: 120, mate: null }, B)).toEqual({ cp: -120 });
    expect(toEngineScore({ cp: 29_990, mate: 5 }, B)).toEqual({ mate: -5 });
    expect(toEngineScore({ cp: -29_990, mate: -3 }, B)).toEqual({ mate: 3 });
  });
});

describe('textos del repertorio', () => {
  it('numera las jugadas', () => {
    expect(numberedSan(0, 'e4')).toBe('1.e4');
    expect(numberedSan(5, 'Nf6')).toBe('3…Nf6');
    expect(sanLine(ucis('e4 c6 d4 d5'))).toBe('1.e4 c6 2.d4 d5');
  });

  it('explica quién se salió y dónde', () => {
    const idx = new RepertoireIndex('w', [line('w', 'e4 c6 d4 d5 e5 Bf5')]);
    const mine = repertoireMessage(checkGameAgainstRepertoire(idx, ucis('e4 c6 d4 d5 Nc3')));
    expect(mine).toBe('Seguiste tu repertorio hasta la jugada 2; te saliste con 3.Nc3 (tu repertorio dice 3.e5).');
    const theirs = repertoireMessage(checkGameAgainstRepertoire(idx, ucis('e4 e5')));
    expect(theirs).toBe('Tu rival se salió de tu repertorio en la jugada 1 con 1…e5 (tenías preparado 1…c6).');
    const end = repertoireMessage(checkGameAgainstRepertoire(idx, ucis('e4 c6 d4 d5 e5 Bf5 Nf3 e6')));
    expect(end).toMatch(/hasta el final de tu preparación/);
    expect(repertoireMessage(checkGameAgainstRepertoire(new RepertoireIndex('w', []), ucis('e4')))).toBeNull();
  });
});
