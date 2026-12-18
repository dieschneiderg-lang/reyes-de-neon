import { describe, expect, it } from 'vitest';
import { ReviewMixer } from './mix';
import {
  MAX_REVIEW_QUEUE,
  PracticeStore,
  loadPracticeState,
  serializePracticeState,
  type StorageLike,
} from './progress';
import { dayNumber, srsCap, srsDecode, srsDue, srsEncode, srsInsert, srsRecord, type SrsEntry } from './srs';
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
const D0 = dayNumber(T0);
const isNum = (x: unknown): x is number => typeof x === 'number';

describe('srs (Leitner)', () => {
  it('dayNumber cuenta días locales', () => {
    expect(dayNumber(T0 + DAY) - dayNumber(T0)).toBe(1);
    expect(dayNumber(new Date(2026, 5, 10, 0, 1).getTime())).toBe(dayNumber(new Date(2026, 5, 10, 23, 59).getTime()));
  });

  it('fallo → mañana; aciertos en repaso → 3, 7, 16, 35 días y fuera', () => {
    let q: SrsEntry<number>[] = [];
    let r = srsRecord(q, 7, false, D0);
    expect(r.change).toEqual({ kind: 'added', key: 7, box: 0, due: D0 + 1 });
    q = r.queue;
    let day = D0 + 1;
    for (const [box, gap] of [
      [1, 3],
      [2, 7],
      [3, 16],
      [4, 35],
    ]) {
      r = srsRecord(q, 7, true, day, { review: true });
      expect(r.change).toEqual({ kind: 'promoted', key: 7, box, due: day + gap });
      q = r.queue;
      day += gap;
    }
    r = srsRecord(q, 7, true, day, { review: true });
    expect(r.change.kind).toBe('graduated');
    expect(r.queue).toHaveLength(0);
  });

  it('un fallo en repaso devuelve a la caja 0', () => {
    let q = srsRecord<number>([], 1, false, D0).queue;
    q = srsRecord(q, 1, true, D0 + 1, { review: true }).queue;
    const r = srsRecord(q, 1, false, D0 + 4, { review: true });
    expect(r.change).toEqual({ kind: 'reset', key: 1, box: 0, due: D0 + 5 });
  });

  it('acertar fuera de repaso o antes de tiempo no cambia nada', () => {
    const q = srsRecord<number>([], 1, false, D0).queue;
    expect(srsRecord(q, 1, true, D0 + 1).change.kind).toBe('none');
    expect(srsRecord(q, 1, true, D0, { review: true }).change.kind).toBe('none');
    expect(srsRecord(q, 2, true, D0, { review: true }).change.kind).toBe('none');
  });

  it('vencidos en orden y recorte que protege lo recién fallado', () => {
    const q: SrsEntry<number>[] = [
      { key: 1, box: 2, due: D0 - 1 },
      { key: 2, box: 0, due: D0 - 3 },
      { key: 3, box: 4, due: D0 + 9 },
      { key: 4, box: 0, due: D0 },
    ];
    expect(srsDue(q, D0).map((e) => e.key)).toEqual([2, 1, 4]);
    expect(srsCap(q, 2).map((e) => e.key)).toEqual([2, 4]);
    expect(srsInsert(q, 9, 1, D0)).toContainEqual({ key: 9, box: 1, due: D0 + 3 });
  });

  it('codifica compacto y decodifica sin fiarse', () => {
    const q: SrsEntry<number>[] = [
      { key: 5, box: 1, due: D0 + 3 },
      { key: 9, box: 0, due: D0 + 1 },
    ];
    expect(srsDecode(srsEncode(q), isNum, 100)).toEqual(q);
    expect(srsDecode('nada', isNum, 100)).toEqual([]);
    expect(srsDecode([5, 1, D0, 5, 2, D0, 'x', 1, D0, 6, 99, D0, 7, 1, -5, 8], isNum, 100)).toEqual([
      { key: 5, box: 1, due: D0 },
      { key: 6, box: 4, due: D0 },
    ]);
  });
});

describe('PracticeStore: repaso', () => {
  const themes: PuzzleThemeId[] = ['fork'];

  it('fallar mete en la cola; el repaso no toca el rating', () => {
    const storage = new MemStorage();
    let now = T0;
    const store = new PracticeStore({ storage, now: () => now });
    store.record({ gi: 10, puzzleRating: 1000, themes, win: true });
    const fail = store.record({ gi: 11, puzzleRating: 1000, themes, win: false });
    expect(fail.rated).toBe(true);
    expect(fail.srs.kind).toBe('added');
    expect(store.dueReviewCount()).toBe(0);
    expect(store.reviewQueueSize()).toBe(1);

    now = T0 + DAY;
    expect(store.dueReviewCount()).toBe(1);
    expect(store.nextDueReview()).toBe(11);
    expect(store.nextDueReview(new Set([11]))).toBeNull();
    const rating = store.get().rating;
    const games = store.get().games;
    const rev = store.record({ gi: 11, puzzleRating: 1000, themes, win: true, review: true });
    expect(rev).toMatchObject({ rated: false, delta: 0, srs: { kind: 'promoted', box: 1 } });
    expect(store.get().rating).toBe(rating);
    expect(store.get().games).toBe(games);
    expect(store.dueReviewCount()).toBe(0);

    // Persiste y se recarga.
    const again = new PracticeStore({ storage, now: () => now });
    expect(again.get().review).toEqual([{ key: 11, box: 1, due: dayNumber(now) + 3 }]);
  });

  it('volver a fallar un ejercicio ya jugado (repetición) también entra en la cola', () => {
    const store = new PracticeStore({ storage: null, now: () => T0 });
    store.record({ gi: 3, puzzleRating: 900, themes, win: true });
    expect(store.record({ gi: 3, puzzleRating: 900, themes, win: false }).srs.kind).toBe('added');
  });

  it('la cola tiene tope', () => {
    let now = T0;
    const store = new PracticeStore({ storage: null, now: () => now });
    for (let i = 0; i < MAX_REVIEW_QUEUE + 50; i++) {
      store.record({ gi: i, puzzleRating: 900, themes, win: false });
      now += 1000;
    }
    expect(store.reviewQueueSize()).toBe(MAX_REVIEW_QUEUE);
    expect(store.get().review.some((e) => e.key === MAX_REVIEW_QUEUE + 49)).toBe(true);
  });
});

describe('migración v1 → v2', () => {
  // Tal cual lo guardaba la versión 1 en los teléfonos.
  const V1 = JSON.stringify({
    v: 1,
    rating: 1432,
    games: 211,
    wins: 150,
    peak: 1500,
    difficulty: 'harder',
    played: btoa(String.fromCharCode(0xff, 0x01)),
    clean: btoa(String.fromCharCode(0x0f)),
    themes: { fork: [30, 10], pin: [5, 7] },
    streak: { current: 4, best: 9, lastDay: '2026-06-09' },
    today: { day: '2026-06-10', ms: 120000, count: 6 },
  });

  it('conserva todo el progreso y empieza con la cola vacía', () => {
    const s = loadPracticeState(V1, T0);
    expect(s).toMatchObject({ rating: 1432, games: 211, wins: 150, peak: 1500, difficulty: 'harder' });
    expect(s.themes.fork).toEqual({ ok: 30, fail: 10 });
    expect(s.streak).toEqual({ current: 4, best: 9, lastDay: '2026-06-09' });
    expect(s.today).toEqual({ day: '2026-06-10', ms: 120000, count: 6 });
    expect(s.review).toEqual([]);
    const v2 = JSON.parse(serializePracticeState(s)) as { v: number; rev: unknown[] };
    expect(v2.v).toBe(2);
    expect(v2.rev).toEqual([]);
  });

  it('el store migra al primer cambio sin perder nada', () => {
    const storage = new MemStorage();
    storage.setItem('reyes-de-neon:practica', V1);
    const store = new PracticeStore({ storage, now: () => T0 });
    expect(store.get().rating).toBe(1432);
    expect(store.playedCount()).toBe(9);
    store.record({ gi: 100, puzzleRating: 1400, themes: ['fork'], win: false });
    const saved = JSON.parse(storage.getItem('reyes-de-neon:practica') ?? '{}') as { v: number; games: number; rev: number[] };
    expect(saved.v).toBe(2);
    expect(saved.games).toBe(212);
    expect(saved.rev).toEqual([100, 0, dayNumber(T0) + 1]);
  });

  it('una cola rota no tumba el resto', () => {
    const broken = JSON.stringify({ ...JSON.parse(V1), v: 2, rev: { roto: true } });
    const s = loadPracticeState(broken, T0);
    expect(s.rating).toBe(1432);
    expect(s.review).toEqual([]);
  });
});

describe('ReviewMixer', () => {
  it('al azar: 1 de cada 4 es repaso si hay vencidos', () => {
    const m = new ReviewMixer('mixed');
    const kinds = Array.from({ length: 8 }, () => m.next(42).kind);
    expect(kinds).toEqual(['new', 'new', 'new', 'review', 'new', 'new', 'new', 'review']);
  });
  it('al azar sin vencidos: siempre nuevos, y el hueco espera al primer vencido', () => {
    const m = new ReviewMixer('mixed');
    for (let i = 0; i < 6; i++) expect(m.next(null).kind).toBe('new');
    expect(m.next(5)).toEqual({ kind: 'review', gi: 5 });
  });
  it('solo repasos y por tema', () => {
    expect(new ReviewMixer('reviews').next(3)).toEqual({ kind: 'review', gi: 3 });
    expect(new ReviewMixer('reviews').next(null)).toEqual({ kind: 'done' });
    const t = new ReviewMixer('new');
    for (let i = 0; i < 8; i++) expect(t.next(1).kind).toBe('new');
  });
});
