/**
 * Progreso de práctica guardado en el teléfono (localStorage, clave propia y versionada).
 *
 *  - Rating de práctica, ejercicios puntuados y aciertos.
 *  - Jugados y resueltos a la primera: bitsets compactos por índice global del ejercicio (base64).
 *  - Aciertos y fallos por tema; tiempo y ejercicios de hoy (meta: 15 min al día); racha de días.
 *  - Cola de repaso espaciado (v2): los ejercicios fallados vuelven a 1, 3, 7, 16 y 35 días (ver srs.ts).
 *
 * Versiones: v1 no tenía cola de repaso; se lee igual (los campos son los mismos) y la cola empieza vacía.
 * El rating NO se toca en los repasos (peso 0): repetir un ejercicio que ya viste mide memoria, no visión
 * táctica, y el rating debe seguir comparándose con el de los ejercicios nuevos (como en Lichess).
 *
 * Robusto: si lo guardado está roto o es de otra versión, se rescata lo que se pueda y nunca lanza.
 * Antes de cada cambio se relee lo guardado por si otra pestaña escribió algo más nuevo.
 */
import { START_RATING, isDifficulty, updateRating, MIN_RATING, MAX_RATING, type Difficulty } from './rating';
import { isPuzzleThemeId, type PuzzleThemeId } from './themes';
import { dayNumber, srsDecode, srsDue, srsDueCount, srsEncode, srsRecord, type SrsChange, type SrsEntry } from './srs';

export const PRACTICE_STORAGE_KEY = 'reyes-de-neon:practica';
export const PRACTICE_VERSION = 2;
/** Tope de la cola de repaso (~6 bytes por entrada guardada: sobra para años de práctica). */
export const MAX_REVIEW_QUEUE = 600;
/** Meta diaria: 15 minutos. */
export const DAILY_GOAL_MS = 15 * 60 * 1000;
/** Tope del bitset (bits): de sobra para la base actual y protege ante datos absurdos. */
const MAX_BITS = 1 << 21;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

// ── Bitset ───────────────────────────────────────────────────────────────────

export function bitGet(bits: Uint8Array, i: number): boolean {
  if (!Number.isInteger(i) || i < 0) return false;
  const byte = i >> 3;
  return byte < bits.length && (bits[byte] & (1 << (i & 7))) !== 0;
}

/** Devuelve un bitset NUEVO con el bit puesto (crece si hace falta). */
export function bitSet(bits: Uint8Array, i: number): Uint8Array {
  if (!Number.isInteger(i) || i < 0 || i >= MAX_BITS) return bits;
  const byte = i >> 3;
  const out = new Uint8Array(Math.max(bits.length, byte + 1));
  out.set(bits);
  out[byte] |= 1 << (i & 7);
  return out;
}

export function bitCount(bits: Uint8Array): number {
  let n = 0;
  for (let b of bits) {
    while (b) {
      b &= b - 1;
      n++;
    }
  }
  return n;
}

export function encodeBits(bits: Uint8Array): string {
  // Sin ceros al final: lo que no está, está a 0.
  let end = bits.length;
  while (end > 0 && bits[end - 1] === 0) end--;
  let s = '';
  for (let i = 0; i < end; i += 0x2000) s += String.fromCharCode(...bits.subarray(i, Math.min(end, i + 0x2000)));
  return btoa(s);
}

export function decodeBits(text: unknown): Uint8Array {
  if (typeof text !== 'string' || text === '') return new Uint8Array(0);
  try {
    const s = atob(text);
    const len = Math.min(s.length, MAX_BITS >> 3);
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch {
    return new Uint8Array(0);
  }
}

// ── Fechas (día local) ───────────────────────────────────────────────────────

export function dayKey(ms: number): string {
  const d = new Date(ms);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${d.getFullYear()}-${m < 10 ? '0' : ''}${m}-${day < 10 ? '0' : ''}${day}`;
}

function previousDayKey(ms: number): string {
  const d = new Date(ms);
  d.setDate(d.getDate() - 1);
  return dayKey(d.getTime());
}

// ── Estado ───────────────────────────────────────────────────────────────────

export interface ThemeStats {
  ok: number;
  fail: number;
}

export interface PracticeState {
  rating: number;
  /** Ejercicios puntuados (primer intento). */
  games: number;
  /** De ellos, resueltos a la primera. */
  wins: number;
  /** Mejor rating alcanzado. */
  peak: number;
  difficulty: Difficulty;
  played: Uint8Array;
  clean: Uint8Array;
  themes: Partial<Record<PuzzleThemeId, ThemeStats>>;
  streak: { current: number; best: number; lastDay: string | null };
  today: { day: string; ms: number; count: number };
  /** Cola de repaso: clave = índice global del ejercicio. */
  review: SrsEntry<number>[];
}

export function createPracticeState(now: number): PracticeState {
  return {
    rating: START_RATING,
    games: 0,
    wins: 0,
    peak: START_RATING,
    difficulty: 'normal',
    played: new Uint8Array(0),
    clean: new Uint8Array(0),
    themes: {},
    streak: { current: 0, best: 0, lastDay: null },
    today: { day: dayKey(now), ms: 0, count: 0 },
    review: [],
  };
}

function int(x: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : fallback;
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function isPuzzleIndex(x: unknown): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < MAX_BITS;
}

/** De texto guardado a estado válido. Nunca lanza. */
export function loadPracticeState(raw: string | null, now: number): PracticeState {
  const base = createPracticeState(now);
  if (!raw) return base;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return base;
  }
  if (!isRecord(data)) return base;
  // Versión futura desconocida: se rescata lo que entendemos (mismos nombres de campo).
  const themes: Partial<Record<PuzzleThemeId, ThemeStats>> = {};
  if (isRecord(data.themes)) {
    for (const [k, v] of Object.entries(data.themes)) {
      if (!isPuzzleThemeId(k) || !Array.isArray(v)) continue;
      themes[k] = { ok: int(v[0], 0), fail: int(v[1], 0) };
    }
  }
  const streak = isRecord(data.streak) ? data.streak : {};
  const today = isRecord(data.today) ? data.today : {};
  const rating = int(data.rating, START_RATING, MIN_RATING, MAX_RATING);
  const games = int(data.games, 0);
  return {
    rating,
    games,
    wins: Math.min(games, int(data.wins, 0)),
    peak: Math.max(rating, int(data.peak, rating, MIN_RATING, MAX_RATING)),
    difficulty: isDifficulty(data.difficulty) ? data.difficulty : 'normal',
    played: decodeBits(data.played),
    clean: decodeBits(data.clean),
    themes,
    streak: {
      current: int(streak.current, 0),
      best: Math.max(int(streak.best, 0), int(streak.current, 0)),
      lastDay: typeof streak.lastDay === 'string' && DAY_RE.test(streak.lastDay) ? streak.lastDay : null,
    },
    today:
      typeof today.day === 'string' && DAY_RE.test(today.day)
        ? { day: today.day, ms: int(today.ms, 0, 0, 24 * 3600 * 1000), count: int(today.count, 0) }
        : base.today,
    // v1 no tiene `rev`: cola vacía. Lo demás se conserva tal cual.
    review: srsDecode(data.rev, isPuzzleIndex, MAX_REVIEW_QUEUE),
  };
}

export function serializePracticeState(s: PracticeState): string {
  const themes: Record<string, [number, number]> = {};
  for (const [k, v] of Object.entries(s.themes)) if (v) themes[k] = [v.ok, v.fail];
  return JSON.stringify({
    v: PRACTICE_VERSION,
    rating: s.rating,
    games: s.games,
    wins: s.wins,
    peak: s.peak,
    difficulty: s.difficulty,
    played: encodeBits(s.played),
    clean: encodeBits(s.clean),
    themes,
    streak: s.streak,
    today: s.today,
    rev: srsEncode(s.review),
  });
}

/** Racha vigente: si el último día de práctica no es hoy ni ayer, ya se rompió. */
export function currentStreak(s: PracticeState, now: number): number {
  const last = s.streak.lastDay;
  if (!last) return 0;
  return last === dayKey(now) || last === previousDayKey(now) ? s.streak.current : 0;
}

/** Lo de hoy (a cero si lo guardado es de otro día). */
export function todayStats(s: PracticeState, now: number): { ms: number; count: number; goalReached: boolean } {
  const t = s.today.day === dayKey(now) ? s.today : { ms: 0, count: 0 };
  return { ms: t.ms, count: t.count, goalReached: t.ms >= DAILY_GOAL_MS };
}

/** % de acierto (0–100) en un tema, o null si no has hecho ninguno. */
export function themeAccuracy(s: PracticeState, theme: PuzzleThemeId): number | null {
  const t = s.themes[theme];
  if (!t || t.ok + t.fail === 0) return null;
  return Math.round((100 * t.ok) / (t.ok + t.fail));
}

export interface RecordInput {
  gi: number;
  puzzleRating: number;
  themes: readonly PuzzleThemeId[];
  /** Resuelto a la primera (sin errores, pistas ni solución). */
  win: boolean;
  /** true si se sirvió como repaso (de la cola). Nunca puntúa. */
  review?: boolean;
}

export interface RecordResult {
  /** false si el ejercicio ya estaba jugado o era un repaso: no puntúa. */
  rated: boolean;
  delta: number;
  rating: number;
  /** Qué le pasó en la cola de repaso. */
  srs: SrsChange<number>;
}

// ── Repaso ───────────────────────────────────────────────────────────────────

/** Repasos vencidos hoy. */
export function dueReviewCount(s: PracticeState, now: number): number {
  return srsDueCount(s.review, dayNumber(now));
}

/** Siguiente repaso vencido (índice global), o null. `exclude`: el actual o los recientes. */
export function nextDueReview(s: PracticeState, now: number, exclude?: ReadonlySet<number>): number | null {
  for (const e of srsDue(s.review, dayNumber(now))) if (!exclude?.has(e.key)) return e.key;
  return null;
}

/** ¿Está en la cola (vencido o no)? */
export function isInReview(s: PracticeState, gi: number): boolean {
  return s.review.some((e) => e.key === gi);
}

function rollToday(s: PracticeState, now: number): PracticeState['today'] {
  const day = dayKey(now);
  return s.today.day === day ? s.today : { day, ms: 0, count: 0 };
}

/** Aplica el resultado de un ejercicio (función pura). */
export function applyResult(s: PracticeState, input: RecordInput, now: number): { state: PracticeState; result: RecordResult } {
  const today = rollToday(s, now);
  const day = today.day;
  // Racha: cuenta cada día con al menos un ejercicio.
  let streak = s.streak;
  if (streak.lastDay !== day) {
    const current = streak.lastDay === previousDayKey(now) ? streak.current + 1 : 1;
    streak = { current, best: Math.max(streak.best, current), lastDay: day };
  }
  const srs = srsRecord(s.review, input.gi, input.win, dayNumber(now), { review: input.review === true, max: MAX_REVIEW_QUEUE });
  if (input.review === true || bitGet(s.played, input.gi)) {
    return {
      state: { ...s, streak, today: { ...today, count: today.count + 1 }, review: srs.queue, played: bitSet(s.played, input.gi) },
      result: { rated: false, delta: 0, rating: s.rating, srs: srs.change },
    };
  }
  const up = updateRating(s.rating, s.games, input.puzzleRating, input.win);
  const themes = { ...s.themes };
  for (const t of new Set(input.themes)) {
    const prev = themes[t] ?? { ok: 0, fail: 0 };
    themes[t] = input.win ? { ok: prev.ok + 1, fail: prev.fail } : { ok: prev.ok, fail: prev.fail + 1 };
  }
  const state: PracticeState = {
    ...s,
    rating: up.rating,
    games: s.games + 1,
    wins: s.wins + (input.win ? 1 : 0),
    peak: Math.max(s.peak, up.rating),
    played: bitSet(s.played, input.gi),
    clean: input.win ? bitSet(s.clean, input.gi) : s.clean,
    themes,
    streak,
    today: { ...today, count: today.count + 1 },
    review: srs.queue,
  };
  return { state, result: { rated: true, delta: up.delta, rating: up.rating, srs: srs.change } };
}

export interface PracticeStoreOptions {
  /** Sin indicar: localStorage si existe. null: solo memoria. */
  storage?: StorageLike | null;
  key?: string;
  now?: () => number;
}

function detectLocalStorage(): StorageLike | null {
  try {
    const c = (globalThis as { localStorage?: Partial<StorageLike> | null }).localStorage;
    if (c && typeof c.getItem === 'function' && typeof c.setItem === 'function' && typeof c.removeItem === 'function') return c as StorageLike;
  } catch {
    // Sin acceso: en memoria.
  }
  return null;
}

export class PracticeStore {
  private state: PracticeState;
  private readonly storage: StorageLike | null;
  private readonly key: string;
  private readonly now: () => number;
  private saved: string | null;
  private readonly listeners = new Set<(s: PracticeState) => void>();

  constructor(opts: PracticeStoreOptions = {}) {
    this.storage = opts.storage === undefined ? detectLocalStorage() : opts.storage;
    this.key = opts.key ?? PRACTICE_STORAGE_KEY;
    this.now = opts.now ?? Date.now;
    this.saved = this.read();
    this.state = loadPracticeState(this.saved, this.now());
  }

  get(): PracticeState {
    return this.state;
  }

  subscribe(fn: (s: PracticeState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  isPlayed(gi: number): boolean {
    return bitGet(this.state.played, gi);
  }

  playedCount(): number {
    return bitCount(this.state.played);
  }

  cleanCount(): number {
    return bitCount(this.state.clean);
  }

  record(input: RecordInput): RecordResult {
    let result: RecordResult = { rated: false, delta: 0, rating: this.state.rating, srs: { kind: 'none', key: input.gi } };
    this.update((s) => {
      const r = applyResult(s, input, this.now());
      result = r.result;
      return r.state;
    });
    return result;
  }

  /** Repasos vencidos hoy. */
  dueReviewCount(): number {
    return dueReviewCount(this.state, this.now());
  }

  /** Siguiente repaso vencido (índice global, para PuzzleBank.byGlobalIndex), o null. */
  nextDueReview(exclude?: ReadonlySet<number>): number | null {
    return nextDueReview(this.state, this.now(), exclude);
  }

  /** Tamaño total de la cola (vencidos o no). */
  reviewQueueSize(): number {
    return this.state.review.length;
  }

  /** Quita un ejercicio de la cola (p. ej. si ya no existe en la base). */
  dropReview(gi: number): void {
    this.update((s) => (isInReview(s, gi) ? { ...s, review: s.review.filter((e) => e.key !== gi) } : s));
  }

  /** Suma tiempo de práctica de hoy. */
  addTime(ms: number): void {
    if (!(ms > 0)) return;
    this.update((s) => {
      const today = rollToday(s, this.now());
      return { ...s, today: { ...today, ms: Math.min(24 * 3600 * 1000, today.ms + Math.round(ms)) } };
    });
  }

  setDifficulty(d: Difficulty): void {
    if (!isDifficulty(d)) return;
    this.update((s) => (s.difficulty === d ? s : { ...s, difficulty: d }));
  }

  private update(fn: (s: PracticeState) => PracticeState): void {
    // ¿Otra pestaña guardó algo más nuevo? Se parte de ahí.
    const raw = this.read();
    if (raw !== this.saved) {
      this.saved = raw;
      this.state = loadPracticeState(raw, this.now());
    }
    const next = fn(this.state);
    if (next === this.state) return;
    this.state = next;
    this.persist();
    for (const l of this.listeners) {
      try {
        l(next);
      } catch (err) {
        console.error('[practice] error en un suscriptor', err);
      }
    }
  }

  private read(): string | null {
    try {
      return this.storage?.getItem(this.key) ?? null;
    } catch {
      return this.saved ?? null;
    }
  }

  private persist(): void {
    if (!this.storage) return;
    const text = serializePracticeState(this.state);
    if (text === this.saved) return;
    try {
      this.storage.setItem(this.key, text);
      this.saved = text;
    } catch {
      // Lleno o bloqueado: seguimos en memoria.
    }
  }
}
