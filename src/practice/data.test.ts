// Validación de TODOS los ejercicios de public/puzzles con las reglas del juego.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseChunk, parseIndex, parsePuzzleRow, type Puzzle } from './data';
import { PuzzleSession } from './session';
import { PUZZLE_THEME_IDS, PUZZLE_THEMES, isPuzzleThemeId } from './themes';

const DIR = join(process.cwd(), 'public', 'puzzles');
const readJson = (file: string): unknown => JSON.parse(readFileSync(join(DIR, file), 'utf8'));

describe('formato', () => {
  it('parsePuzzleRow rechaza filas rotas', () => {
    expect(parsePuzzleRow(null, 0)).toBeNull();
    expect(parsePuzzleRow(['a', 'fen', 'e2e4', 1000, ''], 0)).toBeNull(); // una sola jugada
    expect(parsePuzzleRow(['a', '8/8/8/8/8/8/8/8 w - -', 'e2e4 zz99', 1000, ''], 0)).toBeNull();
    const p = parsePuzzleRow(['a', '8/8/8/8/8/8/8/8 w - - 0 1', 'e2e4 e7e5', 1000.4, 'fork raro'], 7);
    expect(p).toMatchObject({ gi: 7, rating: 1000, themes: ['fork'], moves: ['e2e4', 'e7e5'] });
  });

  it('parseIndex calcula el índice global de cada trozo', () => {
    const idx = parseIndex({ chunks: [{ file: 'a.json', count: 3, minRating: 1, maxRating: 2 }, { file: 'b.json', count: 2, minRating: 2, maxRating: 3 }] });
    expect(idx.total).toBe(5);
    expect(idx.chunks[1].start).toBe(3);
    expect(() => parseIndex({ chunks: [{ file: '../x', count: 1 }] })).toThrow();
  });
});

describe('datos de public/puzzles', () => {
  const index = parseIndex(readJson('index.json'));

  it('el catálogo de temas cubre todos los del índice', () => {
    for (const t of Object.keys((readJson('index.json') as { themes: object }).themes)) expect(isPuzzleThemeId(t), t).toBe(true);
    for (const id of PUZZLE_THEME_IDS) expect(PUZZLE_THEMES[id].name.length).toBeGreaterThan(0);
  });

  it('todas las jugadas de todas las soluciones son legales', () => {
    const problems: string[] = [];
    let total = 0;
    let prevMax = 0;
    for (const chunk of index.chunks) {
      const raw = readJson(chunk.file) as unknown[];
      expect(raw.length, chunk.file).toBe(chunk.count);
      const list: Puzzle[] = parseChunk(raw, chunk.start);
      if (list.length !== raw.length) problems.push(`${chunk.file}: ${raw.length - list.length} filas mal formadas`);
      for (const p of list) {
        total++;
        if (p.rating < prevMax - 1) problems.push(`${p.id}: fuera de orden de rating`);
        prevMax = Math.max(prevMax, p.rating);
        if (p.rating < chunk.minRating || p.rating > chunk.maxRating) problems.push(`${p.id}: rating fuera del rango del trozo`);
        if (p.moves.length % 2 !== 0) problems.push(`${p.id}: la solución no acaba en jugada del jugador`);
        try {
          // Se juega la solución entera a través de la sesión (que valida cada jugada con las reglas).
          const s = new PuzzleSession(p);
          let last = s.start().record;
          while (s.phase !== 'done') {
            if (s.phase === 'turn') {
              const r = s.attempt(s.expected()!);
              if (r.kind !== 'correct') throw new Error(`jugada ${s.step + 1} (${p.moves[s.step]}): ${r.kind}`);
              last = r.played.record;
            } else last = s.advance()!.record;
          }
          if (p.themes.some((t) => t.startsWith('mateIn')) && !last.isCheckmate) problems.push(`${p.id}: tema de mate pero la última jugada no es mate`);
          if (s.outcome !== 'clean') problems.push(`${p.id}: la sesión no lo da por resuelto`);
        } catch (err) {
          problems.push(`${p.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    expect(total).toBe(index.total);
    expect(problems.slice(0, 30)).toEqual([]);
  });
});
