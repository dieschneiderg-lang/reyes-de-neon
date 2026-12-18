import { describe, expect, it } from 'vitest';
import { Rules } from '../../core';
import { dayNumber } from '../../practice/srs';
import {
  ENDGAME_CATALOG,
  ENDGAME_THEMES,
  EndgameProgressStore,
  EndgameSession,
  endgameById,
  endgamesByTheme,
  isDecisiveMaterial,
  keyMoveInput,
  loadEndgameProgress,
  type EndgameEntry,
  type EndgameOpponent,
  type EngineScore,
} from './index';
import type { StorageLike } from '../storage';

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

/** Rival falso: juega las jugadas de la lista en orden (UCI). */
function scripted(moves: string[]): EndgameOpponent & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    bestMove: async (fen: string) => {
      calls.push(fen);
      const m = moves.shift();
      if (!m) throw new Error('sin jugadas');
      return m;
    },
  };
}

/** Rival falso: la primera jugada legal (determinista). */
const firstLegal: EndgameOpponent = {
  bestMove: async (fen) => {
    const m = new Rules(fen).legalMoves()[0];
    return m.from + m.to + (m.promotion ?? '');
  },
};

const entry = (over: Partial<EndgameEntry>): EndgameEntry => ({
  id: 'prueba',
  theme: 'mates',
  fen: '8/8/8/8/8/8/8/8 w - - 0 1',
  side: 'w',
  goal: 'gana',
  title: 't',
  idea: 'i',
  hint: 'h',
  difficulty: 1,
  ...over,
});

describe('catálogo', () => {
  it('ids únicos, FEN legal, turno del jugador y textos', () => {
    const ids = new Set<string>();
    for (const e of ENDGAME_CATALOG) {
      expect(ids.has(e.id), e.id).toBe(false);
      ids.add(e.id);
      const r = new Rules(e.fen);
      expect(r.turn(), e.id).toBe(e.side);
      expect(r.status().over, e.id).toBe(false);
      expect(e.title.length > 3 && e.idea.length > 40 && e.hint.length > 3, e.id).toBe(true);
      if (e.keyMove) expect(keyMoveInput(e), e.id).not.toBeNull();
    }
    expect(ENDGAME_CATALOG.length).toBeGreaterThanOrEqual(60);
  });
  it('todos los temas tienen finales, ordenados por dificultad', () => {
    for (const t of ENDGAME_THEMES) {
      const list = endgamesByTheme(t.id);
      expect(list.length, t.id).toBeGreaterThan(0);
      for (let i = 1; i < list.length; i++) expect(list[i].difficulty).toBeGreaterThanOrEqual(list[i - 1].difficulty);
    }
    expect(endgameById('torre-lucena-1')?.goal).toBe('gana');
  });
});

describe('EndgameSession', () => {
  it('gana con mate', async () => {
    // Mate de torre: Th8# tras una jugada de espera del rival.
    const e = entry({ fen: '2k5/8/3K4/8/8/8/8/7R w - - 0 1' });
    const opp = scripted(['c8d8']);
    const ends: boolean[] = [];
    const s = new EndgameSession(e, { opponent: opp, onEnd: (o) => ends.push(o.success) });
    expect(s.phase).toBe('player');
    const r1 = s.play({ from: 'h1', to: 'h7' });
    expect(r1).toMatchObject({ kind: 'played', outcome: null });
    expect(s.phase).toBe('opponent');
    expect(s.play({ from: 'h7', to: 'h8' }).kind).toBe('ignored');
    const rep = await s.reply();
    expect(rep?.record?.uci).toBe('c8d8');
    expect(s.phase).toBe('player');
    const r2 = s.play({ from: 'h7', to: 'h8' });
    expect(r2.kind === 'played' && r2.outcome).toMatchObject({ success: true, reason: 'mate' });
    expect(s.phase).toBe('success');
    expect(ends).toEqual([true]);
  });

  it('ahogar cuando había que ganar es fallo', () => {
    const e = entry({ fen: 'k7/8/1Q6/8/8/8/8/4K3 w - - 0 1' });
    const s = new EndgameSession(e, { opponent: firstLegal });
    const r = s.play({ from: 'e1', to: 'd2' });
    expect(r.kind === 'played' && r.outcome).toMatchObject({ success: false, reason: 'drawn' });
  });

  it('ilegal, coronación pendiente y abandono', () => {
    const e = entry({ fen: '7k/4P3/8/8/8/8/8/K7 w - - 0 1' });
    const s = new EndgameSession(e, { opponent: firstLegal });
    expect(s.play({ from: 'e7', to: 'e6' }).kind).toBe('illegal');
    expect(s.play({ from: 'e7', to: 'e8' }).kind).toBe('promotion');
    s.resign();
    expect(s.outcome?.reason).toBe('resigned');
    expect(s.play({ from: 'a1', to: 'a2' }).kind).toBe('ignored');
  });

  it('sin evaluador: coronar con el rival sin nada es «convertido»', () => {
    const e = entry({ fen: '7k/4P3/8/8/8/8/8/K7 w - - 0 1' });
    const s = new EndgameSession(e, { opponent: firstLegal });
    const r = s.play({ from: 'e7', to: 'e8', promotion: 'q' });
    expect(r.kind === 'played' && r.outcome).toMatchObject({ success: true, reason: 'converted' });
  });

  it('el mate de dama no se da por convertido de salida: hace falta el mate', () => {
    const e = entry({ fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1' });
    const s = new EndgameSession(e, { opponent: firstLegal });
    expect(isDecisiveMaterial(new Rules(e.fen), 'w')).toBe(true);
    const r = s.play({ from: 'd1', to: 'd2' });
    expect(r.kind === 'played' && r.outcome).toBeNull();
  });

  it('límite de jugadas al ganar', async () => {
    const e = entry({ fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1', moves: 1 });
    const s = new EndgameSession(e, { opponent: firstLegal });
    s.play({ from: 'd1', to: 'd2' });
    const rep = await s.reply();
    expect(rep?.outcome).toMatchObject({ success: false, reason: 'limit' });
  });

  it('tablas: aguantar N jugadas, o tablas reglamentarias', async () => {
    const e = entry({ fen: 'k7/8/1K6/P7/8/8/8/8 b - - 0 1', side: 'b', goal: 'tablas', moves: 2 });
    const s = new EndgameSession(e, { opponent: scripted(['b6c6', 'c6b6']) });
    s.play({ from: 'a8', to: 'b8' });
    expect((await s.reply())?.outcome).toBeNull();
    s.play({ from: 'b8', to: 'a8' });
    expect((await s.reply())?.outcome).toMatchObject({ success: true, reason: 'held' });

    // Material insuficiente tras comer el último peón.
    const e2 = entry({ fen: '8/8/8/8/8/2k5/1P6/7K b - - 0 1', side: 'b', goal: 'tablas' });
    const s2 = new EndgameSession(e2, { opponent: firstLegal });
    const r = s2.play({ from: 'c3', to: 'b2' });
    expect(r.kind === 'played' && r.outcome).toMatchObject({ success: true, reason: 'draw' });
  });

  it('tablas: recibir mate es fallo', async () => {
    const e = entry({ fen: '6k1/8/6K1/8/8/8/8/R7 b - - 0 1', side: 'b', goal: 'tablas' });
    const s = new EndgameSession(e, { opponent: scripted(['a1a8']) });
    s.play({ from: 'g8', to: 'h8' });
    expect((await s.reply())?.outcome).toMatchObject({ success: false, reason: 'mated' });
  });

  it('con evaluador: dos evaluaciones de tablas seguidas = ventaja perdida', async () => {
    const e = entry({ fen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1' });
    const scores: EngineScore[] = [{ cp: 20 }, { cp: 10 }];
    const s = new EndgameSession(e, { opponent: firstLegal, evaluator: { evaluate: async () => scores.shift() ?? { cp: 0 } } });
    s.play({ from: 'e1', to: 'd2' });
    expect((await s.reply())?.outcome).toBeNull();
    const legal = new Rules(s.fen()).legalMoves()[0];
    s.play(legal);
    expect((await s.reply())?.outcome).toMatchObject({ success: false, reason: 'advantage-lost' });
  });

  it('con evaluador: posición perdida en un final de tablas', async () => {
    const e = entry({ fen: '3k4/8/r7/3PK3/8/8/8/7R b - - 0 1', side: 'b', goal: 'tablas' });
    const s = new EndgameSession(e, { opponent: firstLegal, evaluator: { evaluate: async () => ({ mate: -3 }) } });
    s.play({ from: 'a6', to: 'b6' });
    expect((await s.reply())?.outcome).toMatchObject({ success: false, reason: 'lost' });
  });

  it('rival que falla o juega ilegal corta la sesión sin culpa', async () => {
    const e = entry({ fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1' });
    const s = new EndgameSession(e, { opponent: scripted(['a1a1']) });
    s.play({ from: 'd1', to: 'd2' });
    expect((await s.reply())?.outcome?.reason).toBe('opponent-error');
  });

  it('una respuesta que llega tras abandonar se ignora', async () => {
    const e = entry({ fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1' });
    let release!: (m: string) => void;
    const s = new EndgameSession(e, { opponent: { bestMove: () => new Promise((r) => (release = r)) } });
    s.play({ from: 'd1', to: 'd2' });
    const p = s.reply();
    s.resign();
    release('e5e4');
    expect(await p).toBeNull();
    expect(s.outcome?.reason).toBe('resigned');
  });

  it('pistas: texto y luego la jugada clave', () => {
    const e = endgameById('torre-lucena-1');
    if (!e) throw new Error('falta');
    const s = new EndgameSession(e, { opponent: firstLegal });
    expect(s.hint().keyMove).toBeUndefined();
    expect(s.hint().keyMove).toBe('Rf4');
    expect(keyMoveInput(e)).toEqual({ from: 'f1', to: 'f4' });
  });
});

describe('EndgameProgressStore', () => {
  const DAY = 24 * 3600 * 1000;
  const T0 = new Date(2026, 5, 10, 12).getTime();

  it('dominada tras 2 éxitos seguidos; fallos al repaso', () => {
    const storage = new MemStorage();
    let now = T0;
    const store = new EndgameProgressStore({ storage, now: () => now });
    expect(store.record('torre-lucena-1', true).newlyMastered).toBe(false);
    expect(store.record('torre-lucena-1', false).srs.kind).toBe('added');
    expect(store.stats('torre-lucena-1')).toEqual({ attempts: 2, successes: 1, streak: 0, mastered: false });
    store.record('torre-lucena-1', true);
    expect(store.record('torre-lucena-1', true).newlyMastered).toBe(true);
    expect(store.dueCount()).toBe(0);
    now = T0 + DAY;
    expect(store.dueIds()).toEqual(['torre-lucena-1']);
    expect(store.record('torre-lucena-1', true, true).srs).toMatchObject({ kind: 'promoted', box: 1 });
    const again = new EndgameProgressStore({ storage, now: () => now });
    expect(again.stats('torre-lucena-1').mastered).toBe(true);
    expect(again.get().review).toEqual([{ key: 'torre-lucena-1', box: 1, due: dayNumber(now) + 3 }]);
    expect(again.masteredCount(['torre-lucena-1', 'x'])).toBe(1);
  });

  it('lo guardado roto no tumba nada', () => {
    expect(loadEndgameProgress('{roto')).toEqual({ items: {}, review: [] });
    const s = loadEndgameProgress(JSON.stringify({ v: 1, items: { ok: [3, 9, 9, 1], 'MAL id': [1, 1, 1, 1] }, rev: 'x' }));
    expect(s.items).toEqual({ ok: { attempts: 3, successes: 3, streak: 3, mastered: true } });
  });
});
