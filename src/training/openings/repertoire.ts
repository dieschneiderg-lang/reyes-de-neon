/**
 * Repertorio de aperturas del jugador: líneas para blancas y negras (del catálogo, predefinidas o propias),
 * índice por posición, repetición espaciada por posición y detección de desviaciones en partidas reales.
 *
 * Guardado (localStorage, clave propia, versión 1):
 *   { v: 1, lines: [{ id, c, n, m, s }], rev: [clave, caja, vence, …], done: [clave, …] }
 *     c = 'w' | 'b'; n = nombre; m = jugadas UCI separadas por espacios; s = 'p' (predefinida) | 'c' (catálogo) | 'u' (propia)
 *     clave de posición = hash corto de «color + EPD» (las transposiciones comparten clave).
 *
 * Repetición espaciada por posición (las del turno del jugador), con los intervalos de src/practice/srs.ts:
 *   - posición nueva acertada a la primera → caja 1 (vuelve en 3 días); fallada → caja 0 (mañana);
 *   - en repaso: acierto sube de caja (7, 16, 35 días); tras la caja 4, «aprendida» (sale de la cola);
 *   - un fallo en una posición ya aprendida la devuelve a la cola.
 */
import { Rules } from '../../core';
import { dayNumber, srsDue, srsDueCount, srsEncode, srsDecode, srsInsert, srsRecord, type SrsEntry } from '../../practice/srs';
import { START_FEN, uciToMove, type MoveRecord } from '../../shared/types';
import { VersionedStore, isRecord, type VersionedStoreOptions } from '../storage';
import { epdOf, parseMove, replay, tokenizeMoves } from './moves';
import { PRESET_LINES } from './presets';
import type { RepertoireColor } from './types';

export const REPERTOIRE_STORAGE_KEY = 'reyes-de-neon:repertorio';
export const REPERTOIRE_VERSION = 1;
export const MAX_LINES = 300;
export const MAX_LINE_PLIES = 60;
const MAX_QUEUE = 4000;
const MAX_DONE = 4000;

export type LineSource = 'preset' | 'catalog' | 'custom';

export interface RepertoireLine {
  id: string;
  color: RepertoireColor;
  name: string;
  /** UCI desde la posición inicial. */
  moves: string[];
  source: LineSource;
}

export interface RepertoireState {
  lines: RepertoireLine[];
  review: SrsEntry<string>[];
  /** Posiciones aprendidas (salieron de la cola). */
  done: string[];
}

// ── Claves ───────────────────────────────────────────────────────────────────

/** FNV-1a de 32 bits en base 36: corto y estable. */
export function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export function positionKey(color: RepertoireColor, epd: string): string {
  return shortHash(`${color}|${epd}`);
}

function lineId(color: RepertoireColor, moves: readonly string[]): string {
  return shortHash(`${color}|${moves.join(' ')}`);
}

// ── Índice por posición ──────────────────────────────────────────────────────

export interface PositionInfo {
  epd: string;
  fen: string;
  /** true si en esta posición mueve el dueño del repertorio. */
  mine: boolean;
  /** Jugadas del repertorio en esta posición: UCI → SAN. */
  moves: Map<string, string>;
  /** Líneas que pasan por aquí. */
  lineIds: Set<string>;
}

export class RepertoireIndex {
  readonly color: RepertoireColor;
  private readonly byEpd = new Map<string, PositionInfo>();

  constructor(color: RepertoireColor, lines: readonly RepertoireLine[]) {
    this.color = color;
    for (const line of lines) {
      if (line.color !== color) continue;
      const rules = new Rules();
      for (const uci of line.moves) {
        const fen = rules.fen();
        const m = uciToMove(uci);
        const rec = m ? rules.play(m) : null;
        if (!rec) break;
        const epd = epdOf(fen);
        let info = this.byEpd.get(epd);
        if (!info) {
          info = { epd, fen, mine: rec.color === color, moves: new Map(), lineIds: new Set() };
          this.byEpd.set(epd, info);
        }
        info.moves.set(uci, rec.san);
        info.lineIds.add(line.id);
      }
    }
  }

  get(fenOrEpd: string): PositionInfo | undefined {
    return this.byEpd.get(epdOf(fenOrEpd));
  }

  /** Posiciones en las que le toca al jugador (las que se entrenan). */
  playerPositions(): PositionInfo[] {
    return [...this.byEpd.values()].filter((p) => p.mine);
  }

  get size(): number {
    return this.byEpd.size;
  }
}

// ── Validación de líneas ─────────────────────────────────────────────────────

export type LineParse = { ok: true; moves: string[]; records: MoveRecord[] } | { ok: false; error: string };

/** Convierte texto («1.e4 c6 2.d4 d5», SAN o UCI) o lista de tokens a UCI validado. */
export function parseLine(input: string | readonly string[]): LineParse {
  const tokens = typeof input === 'string' ? tokenizeMoves(input) : [...input];
  if (tokens.length === 0) return { ok: false, error: 'La línea está vacía.' };
  if (tokens.length > MAX_LINE_PLIES) return { ok: false, error: `Demasiado larga: máximo ${MAX_LINE_PLIES / 2} jugadas.` };
  const r = replay(tokens);
  if (!r.ok) {
    const n = (r.failedAt ?? 0) + 1;
    return { ok: false, error: `La jugada «${r.failedToken}» (media jugada ${n}) no es legal ahí.` };
  }
  return { ok: true, moves: r.records.map((x) => x.uci), records: r.records };
}

// ── Carga y guardado ─────────────────────────────────────────────────────────

const KEY_RE = /^[0-9a-z]{1,8}$/;
const isKey = (x: unknown): x is string => typeof x === 'string' && KEY_RE.test(x);
const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export function emptyRepertoire(): RepertoireState {
  return { lines: [], review: [], done: [] };
}

export function loadRepertoire(raw: string | null): RepertoireState {
  const base = emptyRepertoire();
  if (!raw) return base;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return base;
  }
  if (!isRecord(data)) return base;
  const lines: RepertoireLine[] = [];
  const seen = new Set<string>();
  if (Array.isArray(data.lines)) {
    for (const l of data.lines) {
      if (!isRecord(l) || lines.length >= MAX_LINES) continue;
      const color = l.c === 'w' || l.c === 'b' ? l.c : null;
      const moves = typeof l.m === 'string' ? l.m.split(' ').filter(Boolean) : [];
      if (!color || moves.length === 0 || moves.length > MAX_LINE_PLIES || !moves.every((m) => UCI_RE.test(m))) continue;
      const id = lineId(color, moves);
      if (seen.has(id)) continue;
      seen.add(id);
      const source: LineSource = l.s === 'p' ? 'preset' : l.s === 'c' ? 'catalog' : 'custom';
      const name = typeof l.n === 'string' ? l.n.slice(0, 120) : '';
      lines.push({ id, color, name, moves, source });
    }
  }
  const done = Array.isArray(data.done) ? [...new Set(data.done.filter(isKey))].slice(0, MAX_DONE) : [];
  return { lines, review: srsDecode(data.rev, isKey, MAX_QUEUE), done };
}

export function serializeRepertoire(s: RepertoireState): string {
  return JSON.stringify({
    v: REPERTOIRE_VERSION,
    lines: s.lines.map((l) => ({ id: l.id, c: l.color, n: l.name, m: l.moves.join(' '), s: l.source === 'preset' ? 'p' : l.source === 'catalog' ? 'c' : 'u' })),
    rev: srsEncode(s.review),
    done: s.done,
  });
}

// ── Lógica pura de repetición por posición ───────────────────────────────────

export type PositionStatus = 'new' | 'learning' | 'due' | 'learned';

export function positionStatus(s: RepertoireState, key: string, today: number): PositionStatus {
  const e = s.review.find((x) => x.key === key);
  if (e) return e.due <= today ? 'due' : 'learning';
  return s.done.includes(key) ? 'learned' : 'new';
}

export function applyPositionResult(s: RepertoireState, key: string, ok: boolean, today: number): RepertoireState {
  const inQueue = s.review.some((x) => x.key === key);
  if (inQueue) {
    const r = srsRecord(s.review, key, ok, today, { review: true, max: MAX_QUEUE });
    if (r.change.kind === 'graduated') return { ...s, review: r.queue, done: [...s.done, key].slice(-MAX_DONE) };
    return r.change.kind === 'none' ? s : { ...s, review: r.queue };
  }
  const learned = s.done.includes(key);
  if (ok) return learned ? s : { ...s, review: srsInsert(s.review, key, 1, today, MAX_QUEUE) };
  return {
    ...s,
    done: learned ? s.done.filter((k) => k !== key) : s.done,
    review: srsRecord(s.review, key, false, today, { max: MAX_QUEUE }).queue,
  };
}

// ── Detección en partidas reales ─────────────────────────────────────────────

export interface RepertoireDeviation {
  /** Índice de media jugada (0 = 1.ª jugada de blancas). */
  ply: number;
  /** Número de jugada visible («7» para 7.Nf3 o 7…Nf6). */
  moveNumber: number;
  by: 'player' | 'opponent';
  played: string;
  /** Jugadas del repertorio en esa posición (SAN). */
  expected: string[];
}

export interface RepertoireCheck {
  /**
   * - 'deviated': alguien se salió (ver deviation);
   * - 'end-of-line': se siguió el repertorio hasta su última jugada preparada;
   * - 'in-book': la partida terminó (o se cortó) dentro del repertorio;
   * - 'no-repertoire': no hay líneas para ese color o la primera posición no está.
   */
  status: 'deviated' | 'end-of-line' | 'in-book' | 'no-repertoire';
  /** Medias jugadas que siguieron el repertorio. */
  followedPlies: number;
  deviation: RepertoireDeviation | null;
}

/** ¿Hasta dónde siguió la partida el repertorio de `color`? `moves`: UCI o SAN desde la posición inicial. */
export function checkGameAgainstRepertoire(index: RepertoireIndex, moves: readonly string[], startFen: string = START_FEN): RepertoireCheck {
  if (index.size === 0 || startFen !== START_FEN) return { status: 'no-repertoire', followedPlies: 0, deviation: null };
  const rules = new Rules(startFen);
  for (let i = 0; i < moves.length; i++) {
    const info = index.get(rules.fen());
    const m = parseMove(rules, moves[i]);
    if (!m) return { status: 'in-book', followedPlies: i, deviation: null };
    if (!info) return { status: i === 0 ? 'no-repertoire' : 'end-of-line', followedPlies: i, deviation: null };
    const rec = rules.clone().play(m);
    if (!rec) return { status: 'in-book', followedPlies: i, deviation: null };
    if (!info.moves.has(rec.uci)) {
      return {
        status: 'deviated',
        followedPlies: i,
        deviation: { ply: i, moveNumber: Math.floor(i / 2) + 1, by: info.mine ? 'player' : 'opponent', played: rec.san, expected: [...info.moves.values()] },
      };
    }
    rules.play(m);
  }
  const after = index.get(rules.fen());
  return { status: after ? 'in-book' : 'end-of-line', followedPlies: moves.length, deviation: null };
}

// ── Elegir la siguiente línea a entrenar ─────────────────────────────────────

export interface LinePick {
  line: RepertoireLine;
  /** 'due': tiene posiciones vencidas; 'new': tiene posiciones sin ver; 'extra': repaso libre. */
  reason: 'due' | 'new' | 'extra';
  dueCount: number;
  newCount: number;
}

/** Claves de las posiciones del jugador de una línea, en orden. */
export function linePositionKeys(line: RepertoireLine): string[] {
  const rules = new Rules();
  const keys: string[] = [];
  for (const uci of line.moves) {
    const fen = rules.fen();
    const m = uciToMove(uci);
    const rec = m ? rules.play(m) : null;
    if (!rec) break;
    if (rec.color === line.color) keys.push(positionKey(line.color, epdOf(fen)));
  }
  return keys;
}

export function pickNextLine(s: RepertoireState, today: number, color?: RepertoireColor, random: () => number = Math.random, exclude?: ReadonlySet<string>): LinePick | null {
  const cands = s.lines.filter((l) => (!color || l.color === color) && !exclude?.has(l.id));
  if (cands.length === 0) return null;
  let best: LinePick | null = null;
  for (const line of cands) {
    let due = 0;
    let fresh = 0;
    for (const k of linePositionKeys(line)) {
      const st = positionStatus(s, k, today);
      if (st === 'due') due++;
      else if (st === 'new') fresh++;
    }
    const pick: LinePick = { line, reason: due ? 'due' : fresh ? 'new' : 'extra', dueCount: due, newCount: fresh };
    if (!best || due > best.dueCount || (due === best.dueCount && best.dueCount === 0 && fresh > 0 && best.newCount === 0)) best = pick;
  }
  if (best && best.reason !== 'extra') return best;
  return { ...(best as LinePick), line: cands[Math.min(cands.length - 1, Math.floor(random() * cands.length))], reason: 'extra' };
}

// ── Almacén ──────────────────────────────────────────────────────────────────

export type AddLineResult =
  | { ok: true; line: RepertoireLine; added: boolean; conflicts: { ply: number; played: string; existing: string[] }[] }
  | { ok: false; error: string };

export class RepertoireStore extends VersionedStore<RepertoireState> {
  private cache: { lines: RepertoireLine[]; w: RepertoireIndex; b: RepertoireIndex } | null = null;

  constructor(opts: VersionedStoreOptions = {}) {
    super(REPERTOIRE_STORAGE_KEY, (raw) => loadRepertoire(raw), serializeRepertoire, opts);
  }

  lines(color?: RepertoireColor): RepertoireLine[] {
    return this.state.lines.filter((l) => !color || l.color === color);
  }

  index(color: RepertoireColor): RepertoireIndex {
    if (!this.cache || this.cache.lines !== this.state.lines) {
      this.cache = { lines: this.state.lines, w: new RepertoireIndex('w', this.state.lines), b: new RepertoireIndex('b', this.state.lines) };
    }
    return this.cache[color];
  }

  /** Añade una línea (texto con SAN/UCI, o lista). Avisa si contradice otra línea en alguna posición propia. */
  addLine(color: RepertoireColor, input: string | readonly string[], name = '', source: LineSource = 'custom'): AddLineResult {
    const parsed = parseLine(input);
    if (!parsed.ok) return parsed;
    const id = lineId(color, parsed.moves);
    const existing = this.state.lines.find((l) => l.id === id);
    if (existing) return { ok: true, line: existing, added: false, conflicts: [] };
    if (this.state.lines.length >= MAX_LINES) return { ok: false, error: `Máximo ${MAX_LINES} líneas en el repertorio.` };
    const idx = this.index(color);
    const conflicts: { ply: number; played: string; existing: string[] }[] = [];
    let fen = START_FEN;
    parsed.records.forEach((rec, ply) => {
      if (rec.color === color) {
        const info = idx.get(fen);
        if (info && info.mine && !info.moves.has(rec.uci)) conflicts.push({ ply, played: rec.san, existing: [...info.moves.values()] });
      }
      fen = rec.fenAfter;
    });
    const line: RepertoireLine = { id, color, name: name.slice(0, 120), moves: parsed.moves, source };
    this.update((s) => ({ ...s, lines: [...s.lines, line] }));
    return { ok: true, line, added: true, conflicts };
  }

  /** Añade el repertorio predefinido «de club». Devuelve cuántas líneas se añadieron. */
  addPresets(color: RepertoireColor | 'both' = 'both'): number {
    let n = 0;
    for (const p of PRESET_LINES) {
      if (color !== 'both' && p.color !== color) continue;
      const r = this.addLine(p.color, p.san, p.name, 'preset');
      if (r.ok && r.added) n++;
    }
    return n;
  }

  removeLine(id: string): void {
    this.update((s) => (s.lines.some((l) => l.id === id) ? { ...s, lines: s.lines.filter((l) => l.id !== id) } : s));
  }

  renameLine(id: string, name: string): void {
    this.update((s) => ({ ...s, lines: s.lines.map((l) => (l.id === id ? { ...l, name: name.slice(0, 120) } : l)) }));
  }

  /** Resultado del jugador en una posición (fen ANTES de su jugada). */
  recordPosition(color: RepertoireColor, fen: string, ok: boolean): PositionStatus {
    const key = positionKey(color, epdOf(fen));
    const today = dayNumber(this.now());
    this.update((s) => applyPositionResult(s, key, ok, today));
    return positionStatus(this.state, key, today);
  }

  statusOf(color: RepertoireColor, fen: string): PositionStatus {
    return positionStatus(this.state, positionKey(color, epdOf(fen)), dayNumber(this.now()));
  }

  /** Posiciones vencidas hoy (de las líneas actuales, del color pedido o de ambos). */
  dueCount(color?: RepertoireColor): number {
    const today = dayNumber(this.now());
    const keys = new Set<string>();
    for (const c of color ? [color] : (['w', 'b'] as const)) for (const p of this.index(c).playerPositions()) keys.add(positionKey(c, p.epd));
    return srsDueCount(
      this.state.review.filter((e) => keys.has(e.key)),
      today,
    );
  }

  /** Resumen por color: posiciones propias, nuevas, en aprendizaje, vencidas y aprendidas. */
  stats(color: RepertoireColor): { lines: number; positions: number; fresh: number; learning: number; due: number; learned: number } {
    const today = dayNumber(this.now());
    const out = { lines: this.lines(color).length, positions: 0, fresh: 0, learning: 0, due: 0, learned: 0 };
    for (const p of this.index(color).playerPositions()) {
      out.positions++;
      const st = positionStatus(this.state, positionKey(color, p.epd), today);
      if (st === 'new') out.fresh++;
      else if (st === 'learning') out.learning++;
      else if (st === 'due') out.due++;
      else out.learned++;
    }
    return out;
  }

  pickNextLine(color?: RepertoireColor, exclude?: ReadonlySet<string>, random?: () => number): LinePick | null {
    return pickNextLine(this.state, dayNumber(this.now()), color, random, exclude);
  }

  /** Vencidas primero: claves en orden (para diagnóstico). */
  dueKeys(): string[] {
    return srsDue(this.state.review, dayNumber(this.now())).map((e) => e.key);
  }

  checkGame(color: RepertoireColor, moves: readonly string[]): RepertoireCheck {
    return checkGameAgainstRepertoire(this.index(color), moves);
  }
}

