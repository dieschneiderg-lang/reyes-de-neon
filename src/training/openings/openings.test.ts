import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dayNumber } from '../../practice/srs';
import type { StorageLike } from '../storage';
import {
  LineDrill,
  OpeningBook,
  PRESET_LINES,
  RepertoireStore,
  loadOpeningBook,
  loadRepertoire,
  parseLine,
  parseOpeningData,
  replay,
  serializeRepertoire,
  tokenizeMoves,
} from './index';

class MemStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
}

const RAW = JSON.parse(readFileSync(join(process.cwd(), 'public', 'openings', 'openings.json'), 'utf8')) as unknown;
const book = new OpeningBook(parseOpeningData(RAW));
const DAY = 24 * 3600 * 1000;
const T0 = new Date(2026, 5, 10, 12).getTime();
const uci = (text: string): string[] => {
  const r = replay(tokenizeMoves(text));
  if (!r.ok) throw new Error(`línea rota: ${text}`);
  return r.records.map((m) => m.uci);
};

describe('base de aperturas', () => {
  it('carga entera y con nombres en español', () => {
    expect(book.size).toBeGreaterThan(3000);
    expect(book.lines.some((l) => l.name.startsWith('Defensa Siciliana'))).toBe(true);
    expect(book.lines.some((l) => l.name.startsWith('Apertura Española'))).toBe(true);
  });

  it('explora: nombre, ECO y continuaciones', () => {
    const r = book.explore(uci('e4 c5 c3'));
    expect(r.opening).toMatchObject({ eco: 'B22', ply: 3 });
    expect(r.opening?.name).toContain('Alapin');
    expect(r.inBook).toBe(true);
    const d5 = r.continuations.find((c) => c.san === 'd5');
    expect(d5?.name).toContain('Siciliana');
  });

  it('reconoce transposiciones por posición', () => {
    // Gambito de Dama Rehusado por orden distinto: 1.c4 e6 2.Nc3 d5 3.d4 → mismo nombre que 1.d4 d5 2.c4 e6 3.Nc3.
    const a = book.explore(uci('d4 d5 c4 e6 Nc3'));
    const b = book.explore(uci('c4 e6 Nc3 d5 d4'));
    expect(a.opening?.name).toBe(b.opening?.name);
    expect(a.opening?.name).toContain('Gambito de Dama Rehusado');
  });

  it('sin jugadas: continuaciones desde el principio; fuera de libro: vacío', () => {
    const start = book.explore([]);
    expect(start.opening).toBeNull();
    expect(start.continuations.map((c) => c.san)).toContain('e4');
    const out = book.explore(uci('a3 h6 h3 a6 g3 b6 b3 g6'));
    expect(out.inBook).toBe(false);
    expect(out.continuations).toEqual([]);
  });

  it('busca por nombre sin acentos y rechaza datos rotos', () => {
    const a = book.search('caro kann');
    expect(a.length).toBeGreaterThan(5);
    expect(book.search('Caro-Kann').map((l) => l.index)).toEqual(a.map((l) => l.index));
    expect(book.search('CARO  KANN').map((l) => l.index)).toEqual(a.map((l) => l.index));
    // La más corta (la defensa a secas) sale primero.
    expect(a[0].name).toBe('Defensa Caro-Kann');
    expect(book.search('siciliana alapin').every((l) => /Siciliana/.test(l.name) && /Alapin/.test(l.name))).toBe(true);
    expect(book.search('  ').length).toBe(0);
    expect(book.search('nimzoindia').length).toBeGreaterThan(5);
    expect(() => parseOpeningData({ v: 9 })).toThrow();
    expect(parseOpeningData({ v: 1, names: ['x'], lines: [['Z99', 0, 'e2e4', 'e'], ['A00', 0, 'e2e4', 'e'], ['A00', 5, 'e2e4', 'e']] })).toHaveLength(1);
  });

  it('loadOpeningBook carga una vez y reintenta si falla', async () => {
    let calls = 0;
    await expect(
      loadOpeningBook(async () => {
        calls++;
        throw new Error('sin red');
      }),
    ).rejects.toThrow();
    const b = await loadOpeningBook(async () => {
      calls++;
      return RAW;
    });
    const again = await loadOpeningBook(async () => {
      calls++;
      return RAW;
    });
    expect(b).toBe(again);
    expect(calls).toBe(2);
  });
});

describe('líneas', () => {
  it('acepta SAN con números, UCI y enroques con ceros', () => {
    const r = parseLine('1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.0-0');
    expect(r.ok && r.moves).toEqual(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1']);
    expect(parseLine(['e2e4', 'e7e5']).ok).toBe(true);
    const bad = parseLine('1.e4 e5 2.Ke3');
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.error).toContain('Ke3');
    expect(parseLine('').ok).toBe(false);
    // Desambiguación de más (el caballo de c6 está clavado): se acepta como en chess.js.
    expect(parseLine('e4 c5 c3 e6 d4 d5 exd5 exd5 Nf3 Nc6 Bb5 Bd6 dxc5 Bxc5 O-O Nge7').ok).toBe(true);
    expect(parseLine('e4 e5 Nf3 Nc6 Nc3 Nf6 Nge2').ok).toBe(false);
  });

  it('el repertorio predefinido es legal y tiene 15–40 líneas de 8–12 jugadas', () => {
    expect(PRESET_LINES.length).toBeGreaterThanOrEqual(15);
    for (const p of PRESET_LINES) {
      const r = parseLine(p.san);
      expect(r.ok, p.name).toBe(true);
      if (r.ok) {
        expect(Math.ceil(r.moves.length / 2), p.name).toBeGreaterThanOrEqual(8);
        expect(Math.ceil(r.moves.length / 2), p.name).toBeLessThanOrEqual(12);
      }
    }
  });
});

describe('RepertoireStore', () => {
  it('predefinido sin contradicciones; guarda y recarga', () => {
    const storage = new MemStorage();
    const rep = new RepertoireStore({ storage, now: () => T0 });
    const n = rep.addPresets('both');
    expect(n).toBe(PRESET_LINES.length);
    expect(rep.addPresets('both')).toBe(0);
    for (const c of ['w', 'b'] as const) {
      for (const p of rep.index(c).playerPositions()) expect(p.moves.size, p.fen).toBe(1);
    }
    const again = new RepertoireStore({ storage, now: () => T0 });
    expect(again.lines()).toHaveLength(n);
    expect(again.stats('w').positions).toBeGreaterThan(50);
  });

  it('avisa de conflictos al añadir', () => {
    const rep = new RepertoireStore({ storage: null });
    rep.addLine('w', '1.e4 e5 2.Nf3');
    const r = rep.addLine('w', '1.e4 e5 2.Bc4');
    expect(r.ok && r.conflicts).toEqual([{ ply: 2, played: 'Bc4', existing: ['Nf3'] }]);
    const r2 = rep.addLine('b', '1.e4 e5 2.Bc4');
    expect(r2.ok && r2.conflicts).toEqual([]);
  });

  it('lo guardado roto no tumba nada', () => {
    expect(loadRepertoire('{roto').lines).toEqual([]);
    const s = loadRepertoire(JSON.stringify({ v: 1, lines: [{ c: 'w', m: 'e2e4 e7e5', n: 'ok' }, { c: 'x', m: 'e2e4' }, { c: 'w', m: 'zz' }], rev: 7, done: ['abc', 5] }));
    expect(s.lines).toHaveLength(1);
    expect(s.done).toEqual(['abc']);
    expect(loadRepertoire(serializeRepertoire(s))).toEqual(s);
  });
});

describe('LineDrill + repetición espaciada', () => {
  it('blancas: aciertos, fallo con la correcta y puntuación por posición', () => {
    let now = T0;
    const rep = new RepertoireStore({ storage: new MemStorage(), now: () => now });
    const add = rep.addLine('w', '1.e4 e5 2.Nf3 Nc6 3.Bc4', 'Italiana');
    if (!add.ok) throw new Error(add.error);
    const scored: boolean[] = [];
    const d = new LineDrill(add.line, {
      index: rep.index('w'),
      onPosition: (fen, ok) => {
        scored.push(ok);
        rep.recordPosition('w', fen, ok);
      },
    });
    expect(d.start()).toBeNull();
    expect(d.phase).toBe('turn');
    expect(d.attempt({ from: 'e2', to: 'e4' })).toMatchObject({ kind: 'correct', done: false });
    expect(d.advance()?.san).toBe('e5');
    const w = d.attempt({ from: 'b1', to: 'c3' });
    expect(w).toMatchObject({ kind: 'wrong', correct: { san: 'Nf3' } });
    expect(d.advance()?.san).toBe('Nc6');
    expect(d.attempt({ from: 'f1', to: 'c4' })).toMatchObject({ kind: 'correct', done: true });
    expect(d.phase).toBe('done');
    expect(scored).toEqual([true, false, true]);

    // 1.e4 y 3.Bc4: nuevas acertadas → caja 1 (3 días). 2.Nf3 fallada → mañana.
    expect(rep.stats('w')).toMatchObject({ positions: 3, learning: 3, due: 0 });
    now = T0 + DAY;
    expect(rep.dueCount('w')).toBe(1);
    expect(rep.pickNextLine('w')).toMatchObject({ reason: 'due', dueCount: 1 });
    const fen2 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    expect(rep.statusOf('w', fen2)).toBe('due');
    expect(rep.recordPosition('w', fen2, true)).toBe('learning');
    expect(rep.get().review.find((e) => e.box === 1 && e.due === dayNumber(now) + 3)).toBeDefined();
  });

  it('negras: el programa abre y las alternativas del repertorio no son error', () => {
    const rep = new RepertoireStore({ storage: null });
    const a = rep.addLine('b', '1.e4 c6 2.d4 d5');
    rep.addLine('b', '1.e4 c5');
    if (!a.ok) throw new Error('x');
    const d = new LineDrill(a.line, { index: rep.index('b') });
    expect(d.start()?.san).toBe('e4');
    expect(d.attempt({ from: 'c7', to: 'c5' })).toEqual({ kind: 'alternative', san: 'c5' });
    expect(d.attempt({ from: 'c7', to: 'c6' }).kind).toBe('correct');
    expect(d.advance()?.san).toBe('d4');
    expect(d.attempt({ from: 'd7', to: 'd5' })).toMatchObject({ kind: 'correct', done: true });
  });

  it('una posición aprendida vuelve a la cola si se falla', () => {
    let now = T0;
    const rep = new RepertoireStore({ storage: null, now: () => now });
    rep.addLine('w', '1.d4');
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    rep.recordPosition('w', start, true); // caja 1
    for (const gap of [3, 7, 16, 35]) {
      now += gap * DAY;
      rep.recordPosition('w', start, true);
    }
    expect(rep.statusOf('w', start)).toBe('learned');
    expect(rep.stats('w').learned).toBe(1);
    rep.recordPosition('w', start, false);
    expect(rep.statusOf('w', start)).toBe('learning');
  });
});

describe('desviaciones en partidas reales', () => {
  const rep = new RepertoireStore({ storage: null });
  rep.addPresets('both');

  it('el rival se sale del libro', () => {
    const r = rep.checkGame('w', uci('e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 h6'));
    expect(r.status).toBe('deviated');
    expect(r.followedPlies).toBe(9);
    expect(r.deviation).toMatchObject({ by: 'opponent', played: 'h6', moveNumber: 5 });
    expect(r.deviation?.expected).toEqual(expect.arrayContaining(['d6', 'O-O']));
  });

  it('el jugador se sale del libro', () => {
    const r = rep.checkGame('b', uci('e4 c6 d4 d5 Nc3 e6'));
    expect(r.deviation).toMatchObject({ by: 'player', played: 'e6', ply: 5, moveNumber: 3, expected: ['dxe4'] });
  });

  it('transposición dentro del repertorio y fin de línea', () => {
    // 1.c4 e6 2.Nf3 d5 es la línea contra la Inglesa: se sigue entera y luego se acaba el libro.
    const line = PRESET_LINES.find((p) => p.name === 'Contra la Inglesa');
    if (!line) throw new Error('falta');
    const moves = uci(line.san);
    expect(rep.checkGame('b', [...moves, 'a2a3'])).toMatchObject({ status: 'end-of-line', followedPlies: moves.length });
    expect(rep.checkGame('b', moves.slice(0, 4))).toMatchObject({ status: 'in-book', deviation: null });
    expect(rep.checkGame('b', uci('g3'))).toMatchObject({ status: 'deviated', deviation: { by: 'opponent', ply: 0 } });
    expect(new RepertoireStore({ storage: null }).checkGame('w', uci('e4'))).toMatchObject({ status: 'no-repertoire' });
  });
});
