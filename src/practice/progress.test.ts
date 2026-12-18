import { describe, expect, it } from 'vitest';
import { PuzzleBank, pickInWindow } from './bank';
import type { Puzzle } from './data';
import {
  PracticeStore,
  bitCount,
  bitGet,
  bitSet,
  createPracticeState,
  currentStreak,
  decodeBits,
  encodeBits,
  loadPracticeState,
  serializePracticeState,
  themeAccuracy,
  todayStats,
  type StorageLike,
} from './progress';
import { START_RATING, expectedScore, kFactor, targetRating, updateRating } from './rating';
import type { PuzzleThemeId } from './themes';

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

const DAY = 24 * 3600 * 1000;
const T0 = new Date(2026, 5, 10, 12, 0, 0).getTime();

describe('rating', () => {
  it('empieza en 1000 y la K baja con la experiencia', () => {
    expect(START_RATING).toBe(1000);
    expect(kFactor(0)).toBeGreaterThan(kFactor(50));
    expect(kFactor(500)).toBeCloseTo(16, 0);
  });
  it('ganar sube, perder baja; contra lo fácil se gana poco', () => {
    expect(expectedScore(1000, 1000)).toBeCloseTo(0.5);
    const easy = updateRating(1000, 0, 600, true);
    const hard = updateRating(1000, 0, 1400, true);
    expect(easy.delta).toBeGreaterThanOrEqual(1);
    expect(hard.delta).toBeGreaterThan(easy.delta);
    expect(updateRating(1000, 0, 1400, false).delta).toBeLessThanOrEqual(-1);
    expect(updateRating(1000, 0, 600, false).delta).toBeLessThan(updateRating(1000, 0, 1400, false).delta);
  });
  it('la dificultad desplaza el objetivo', () => {
    expect(targetRating(1000, 'easier')).toBeLessThan(1000);
    expect(targetRating(1000, 'harder')).toBeGreaterThan(1000);
  });
});

describe('bitset', () => {
  it('pone, lee, cuenta y viaja en base64', () => {
    let b: Uint8Array = new Uint8Array(0);
    for (const i of [0, 7, 8, 26785, 1000]) b = bitSet(b, i);
    expect(bitGet(b, 7)).toBe(true);
    expect(bitGet(b, 6)).toBe(false);
    expect(bitGet(b, 999999)).toBe(false);
    expect(bitCount(b)).toBe(5);
    const back = decodeBits(encodeBits(b));
    expect(bitCount(back)).toBe(5);
    expect(bitGet(back, 26785)).toBe(true);
    expect(decodeBits('%%%no-base64')).toEqual(new Uint8Array(0));
    expect(encodeBits(new Uint8Array(4000)).length).toBe(0);
  });
});

describe('PracticeStore', () => {
  const themes: PuzzleThemeId[] = ['fork', 'pin'];

  it('solo puntúa el primer intento y persiste', () => {
    const storage = new MemStorage();
    let now = T0;
    const store = new PracticeStore({ storage, now: () => now });
    const r1 = store.record({ gi: 42, puzzleRating: 1000, themes, win: true });
    expect(r1.rated).toBe(true);
    expect(r1.delta).toBeGreaterThan(0);
    const again = store.record({ gi: 42, puzzleRating: 1000, themes, win: false });
    expect(again).toMatchObject({ rated: false, delta: 0, rating: r1.rating });
    const r2 = store.record({ gi: 43, puzzleRating: 1000, themes: ['fork'], win: false });
    expect(r2.delta).toBeLessThan(0);
    store.addTime(60_000);

    const reloaded = new PracticeStore({ storage, now: () => now });
    const s = reloaded.get();
    expect(s.rating).toBe(r2.rating);
    expect(s.games).toBe(2);
    expect(s.wins).toBe(1);
    expect(reloaded.isPlayed(42)).toBe(true);
    expect(reloaded.isPlayed(43)).toBe(true);
    expect(reloaded.isPlayed(44)).toBe(false);
    expect(reloaded.cleanCount()).toBe(1);
    expect(themeAccuracy(s, 'fork')).toBe(50);
    expect(themeAccuracy(s, 'pin')).toBe(100);
    expect(themeAccuracy(s, 'skewer')).toBeNull();
    expect(todayStats(s, now)).toMatchObject({ ms: 60_000, count: 3 });
    // Mañana: hoy vuelve a cero.
    now += DAY;
    expect(todayStats(reloaded.get(), now)).toMatchObject({ ms: 0, count: 0 });
  });

  it('racha de días: sube con días seguidos y se rompe si saltas uno', () => {
    let now = T0;
    const store = new PracticeStore({ storage: null, now: () => now });
    store.record({ gi: 1, puzzleRating: 1000, themes, win: true });
    store.record({ gi: 2, puzzleRating: 1000, themes, win: true });
    expect(currentStreak(store.get(), now)).toBe(1);
    now += DAY;
    expect(currentStreak(store.get(), now)).toBe(1); // ayer cuenta todavía
    store.record({ gi: 3, puzzleRating: 1000, themes, win: true });
    expect(currentStreak(store.get(), now)).toBe(2);
    now += 2 * DAY;
    expect(currentStreak(store.get(), now)).toBe(0);
    store.record({ gi: 4, puzzleRating: 1000, themes, win: true });
    expect(currentStreak(store.get(), now)).toBe(1);
    expect(store.get().streak.best).toBe(2);
  });

  it('aguanta datos corruptos sin lanzar', () => {
    for (const raw of ['', '{', 'null', '[]', '{"rating":"x","played":5,"themes":{"fork":"a","zzz":[1,2]},"today":{"day":"ayer"}}', '{"rating":1e99,"games":-4}']) {
      const s = loadPracticeState(raw, T0);
      expect(s.rating).toBeGreaterThanOrEqual(400);
      expect(s.rating).toBeLessThanOrEqual(3200);
      expect(s.games).toBeGreaterThanOrEqual(0);
      expect(s.themes).not.toHaveProperty('zzz');
    }
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('lleno');
      },
      removeItem: () => undefined,
    };
    const store = new PracticeStore({ storage: broken, now: () => T0 });
    expect(store.record({ gi: 5, puzzleRating: 900, themes, win: true }).rated).toBe(true);
  });

  it('ida y vuelta de serialización', () => {
    const s = { ...createPracticeState(T0), rating: 1234, played: bitSet(new Uint8Array(0), 99) };
    const back = loadPracticeState(serializePracticeState(s), T0);
    expect(back.rating).toBe(1234);
    expect(bitGet(back.played, 99)).toBe(true);
  });

  it('otra pestaña: se parte de lo último guardado', () => {
    const storage = new MemStorage();
    const a = new PracticeStore({ storage, now: () => T0 });
    const b = new PracticeStore({ storage, now: () => T0 });
    a.record({ gi: 10, puzzleRating: 1000, themes, win: true });
    b.record({ gi: 11, puzzleRating: 1000, themes, win: true });
    expect(b.get().games).toBe(2);
    expect(b.isPlayed(10)).toBe(true);
  });
});

// ── Selección ───────────────────────────────────────────────────────────────

function fakePuzzles(n: number, start: number, r0: number, step: number, theme: (i: number) => PuzzleThemeId[]): unknown[] {
  return Array.from({ length: n }, (_, i) => [`p${start + i}`, '8/8/8/8/8/8/8/8 w - - 0 1', 'e2e4 e7e5', r0 + i * step, theme(start + i).join(' ')]);
}

function fakeBank(): { bank: PuzzleBank; loads: string[] } {
  // 4 trozos de 100: ratings 500–1290, 1300–2090, 2100–2890, 2900–3690. «pin» solo en el último.
  const files: Record<string, unknown> = {};
  const chunks = [];
  for (let c = 0; c < 4; c++) {
    const r0 = 500 + c * 800;
    files[`${c}.json`] = fakePuzzles(100, c * 100, r0, 8, (gi) => (gi >= 390 ? ['pin'] : ['fork']));
    chunks.push({ file: `${c}.json`, count: 100, minRating: r0, maxRating: r0 + 99 * 8 });
  }
  files['index.json'] = { version: 1, total: 400, chunks, themes: { fork: 390, pin: 10 } };
  const loads: string[] = [];
  const bank = new PuzzleBank(async (f) => {
    loads.push(f);
    return files[f];
  });
  return { bank, loads };
}

describe('PuzzleBank', () => {
  it('carga solo los trozos cerca del rating y elige dentro de la ventana', async () => {
    const { bank, loads } = fakeBank();
    const r = await bank.pick({ target: 1000, theme: null, isPlayed: () => false, random: () => 0.5 });
    expect(r?.repeat).toBe(false);
    expect(Math.abs(r!.puzzle.rating - 1000)).toBeLessThanOrEqual(100);
    expect(loads).toEqual(['index.json', '0.json']);
  });

  it('para un tema raro ensancha la ventana y carga más trozos', async () => {
    const { bank } = fakeBank();
    const r = await bank.pick({ target: 1000, theme: 'pin', isPlayed: () => false });
    expect(r?.puzzle.themes).toContain('pin');
    expect(bank.loadedChunks).toBe(4);
  });

  it('no repite lo jugado hasta agotar el tema', async () => {
    const { bank } = fakeBank();
    const played = new Set<number>();
    for (let i = 0; i < 10; i++) {
      const r = await bank.pick({ target: 1000, theme: 'pin', isPlayed: (gi) => played.has(gi) });
      expect(r?.repeat).toBe(false);
      expect(played.has(r!.puzzle.gi)).toBe(false);
      played.add(r!.puzzle.gi);
    }
    const again = await bank.pick({ target: 1000, theme: 'pin', isPlayed: (gi) => played.has(gi) });
    expect(again?.repeat).toBe(true);
  });

  it('pickInWindow respeta tema, exclusiones y jugados', () => {
    const pool: Puzzle[] = [
      { gi: 1, id: 'a', fen: '', moves: [], rating: 1000, themes: ['fork'] },
      { gi: 2, id: 'b', fen: '', moves: [], rating: 1050, themes: ['pin'] },
      { gi: 3, id: 'c', fen: '', moves: [], rating: 1500, themes: ['pin'] },
    ];
    const base = { target: 1000, isPlayed: (gi: number) => gi === 1, random: () => 0 };
    expect(pickInWindow(pool, { ...base, theme: null }, 100)?.gi).toBe(2);
    expect(pickInWindow(pool, { ...base, theme: 'fork' }, 100)).toBeNull();
    expect(pickInWindow(pool, { ...base, theme: 'pin', exclude: new Set([2]) }, 100)).toBeNull();
    expect(pickInWindow(pool, { ...base, theme: 'pin', exclude: new Set([2]) }, 600)?.gi).toBe(3);
  });
});
