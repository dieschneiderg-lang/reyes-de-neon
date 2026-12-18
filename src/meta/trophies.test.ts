import { describe, expect, it } from 'vitest';
import type { BotLevel } from '../shared/types';
import { ProfileStore } from './store';
import { matchInput, seededRandom } from './test-helpers';
import {
  BOT_DRAW,
  BOT_LOSS,
  BOT_TROPHY_CAPS,
  BOT_WIN,
  botDelta,
  MAX_TROPHIES,
  MAX_TROPHY_GAP,
  onlineDelta,
  sanitizeTrophies,
  trophyDelta,
} from './trophies';
import type { Outcome } from './trophies';

const LEVELS: readonly BotLevel[] = [1, 2, 3, 4];
const OUTCOMES: readonly Outcome[] = ['win', 'loss', 'draw'];

/** Store en memoria colocado en `trophies` a base de partidas (solo con la API pública). */
function storeAt(trophies: number): ProfileStore {
  const store = new ProfileStore({ storage: null, random: seededRandom(7) });
  // El nivel 4 no tiene tope: se sube con victorias y se afina bajando de 3 en 3 con el nivel 1.
  while (store.get().trophies < trophies) store.applyMatch(matchInput({ mode: 'bot', botLevel: 4 }));
  while (store.get().trophies - trophies >= 3) store.applyMatch(matchInput({ mode: 'bot', botLevel: 1, outcome: 'loss', reason: 'resign' }));
  // Lo que quede (1 o 2) se ajusta con tablas online contra un rival algo inferior (−1 cada una).
  while (store.get().trophies > trophies) {
    const before = store.get().trophies;
    store.applyMatch(matchInput({ outcome: 'draw', reason: 'agreement', opponent: { name: 'x', trophies: Math.max(0, before - 50) } }));
    if (store.get().trophies >= before) throw new Error(`no se puede colocar el store en ${trophies}`);
  }
  expect(store.get().trophies).toBe(trophies);
  return store;
}

describe('trofeos online', () => {
  it('contra un igual: +30 por ganar, −20 por perder, 0 por tablas', () => {
    for (const t of [0, 100, 777, 1300, 5000]) {
      expect(onlineDelta(t, t, 'win')).toBe(30);
      expect(onlineDelta(t, t, 'loss')).toBe(-20);
      expect(onlineDelta(t, t, 'draw')).toBe(0);
    }
  });

  it('la tabla por diferencia de trofeos es la documentada', () => {
    // diferencia (rival − yo) → [victoria, derrota, tablas]
    const table: Array<[number, number, number, number]> = [
      [-1000, 12, -32, -6],
      [-600, 13, -31, -6],
      [-400, 15, -30, -5],
      [-300, 17, -28, -4],
      [-150, 23, -25, -2],
      [-50, 27, -22, -1],
      [0, 30, -20, 0],
      [50, 32, -18, 1],
      [150, 36, -15, 2],
      [300, 40, -12, 4],
      [400, 42, -10, 5],
      [600, 44, -9, 6],
      [1000, 45, -8, 6],
    ];
    for (const [gap, win, loss, draw] of table) {
      expect([gap, onlineDelta(1500, 1500 + gap, 'win'), onlineDelta(1500, 1500 + gap, 'loss'), onlineDelta(1500, 1500 + gap, 'draw')]).toEqual([
        gap,
        win,
        loss,
        draw,
      ]);
    }
  });

  it('límites: victoria +12…+45, derrota −32…−8, tablas −6…+6, y los extremos se alcanzan', () => {
    const seen = { win: new Set<number>(), loss: new Set<number>(), draw: new Set<number>() };
    for (let me = 0; me <= 3000; me += 25) {
      for (let opp = 0; opp <= 3000; opp += 25) {
        for (const outcome of OUTCOMES) {
          const delta = onlineDelta(me, opp, outcome);
          expect(Number.isInteger(delta)).toBe(true);
          expect(Object.is(delta, -0)).toBe(false);
          seen[outcome].add(delta);
        }
      }
    }
    expect([Math.min(...seen.win), Math.max(...seen.win)]).toEqual([12, 45]);
    expect([Math.min(...seen.loss), Math.max(...seen.loss)]).toEqual([-32, -8]);
    expect([Math.min(...seen.draw), Math.max(...seen.draw)]).toEqual([-6, 6]);
  });

  it('cuanto más fuerte es el rival, más se gana y menos se pierde (monótona)', () => {
    for (const outcome of OUTCOMES) {
      let previous = Number.NEGATIVE_INFINITY;
      for (let opp = 0; opp <= 3000; opp += 5) {
        const delta = onlineDelta(1500, opp, outcome);
        expect(delta).toBeGreaterThanOrEqual(previous);
        previous = delta;
      }
    }
  });

  it('simetría: las tablas suman cero exacto y el ganador recibe algo más de lo que pierde el perdedor', () => {
    const random = seededRandom(11);
    for (let i = 0; i < 5000; i++) {
      const a = Math.floor(random() * 3000);
      const b = Math.floor(random() * 3000);
      // Lo que para A son +x en unas tablas, para B son −x.
      expect(onlineDelta(a, b, 'draw') + onlineDelta(b, a, 'draw')).toBe(0);
      // A gana a B: A sube más de lo que B baja, pero la diferencia es pequeña y está acotada.
      const inflation = onlineDelta(a, b, 'win') + onlineDelta(b, a, 'loss');
      expect(inflation).toBeGreaterThanOrEqual(4);
      expect(inflation).toBeLessThanOrEqual(13);
    }
    // Espejo: lo que gana el modesto contra el favorito es lo máximo, y lo que pierde, lo mínimo.
    expect(onlineDelta(200, 1200, 'win')).toBe(45);
    expect(onlineDelta(1200, 200, 'loss')).toBe(-32);
    expect(onlineDelta(1200, 200, 'win')).toBe(12);
    expect(onlineDelta(200, 1200, 'loss')).toBe(-8);
  });

  it('la diferencia se satura en ±1000: más allá no cambia nada', () => {
    for (const outcome of OUTCOMES) {
      expect(onlineDelta(0, MAX_TROPHY_GAP, outcome)).toBe(onlineDelta(0, 90_000, outcome));
      expect(onlineDelta(MAX_TROPHY_GAP, 0, outcome)).toBe(onlineDelta(90_000, 0, outcome));
    }
  });

  it('los trofeos del rival que llegan de fuera se acotan; si no son un número, se le trata como un igual', () => {
    const store = storeAt(500);
    const preview = (trophies: unknown) =>
      store.previewTrophies({ mode: 'online', opponent: { name: 'x', trophies: trophies as number } });
    const equal = { win: 30, loss: -20, draw: 0 };
    expect(preview(500)).toEqual(equal);
    expect(preview(Number.NaN)).toEqual(equal);
    expect(preview(Number.POSITIVE_INFINITY)).toEqual(equal);
    expect(preview('9999')).toEqual(equal);
    expect(preview(null)).toEqual(equal);
    expect(preview(undefined)).toEqual(equal);
    // Negativos → 0; disparates → MAX_TROPHIES (y la diferencia, además, se satura).
    expect(preview(-1e9)).toEqual(preview(0));
    expect(preview(1e12)).toEqual({ win: 45, loss: -8, draw: 6 });
    expect(preview(1e12)).toEqual(preview(MAX_TROPHIES));
    // Sin objeto rival tampoco se rompe.
    expect(store.previewTrophies({ mode: 'online', opponent: undefined as never })).toEqual(equal);
    expect(store.previewTrophies(undefined as never)).toEqual(store.previewTrophies({ mode: 'bot', opponent: { name: '', trophies: 0 } }));
  });

  it('sanitizeTrophies deja siempre un entero entre 0 y el máximo', () => {
    expect(sanitizeTrophies(12.6)).toBe(13);
    expect(sanitizeTrophies(-3)).toBe(0);
    expect(sanitizeTrophies(1e12)).toBe(MAX_TROPHIES);
    expect(sanitizeTrophies(Number.NaN, 7)).toBe(7);
    expect(sanitizeTrophies('12', 7)).toBe(7);
    expect(sanitizeTrophies(undefined)).toBe(0);
  });
});

describe('nunca por debajo de 0', () => {
  it('perder con 0 trofeos deja 0 (y el delta es 0, no −20 ni −0)', () => {
    const store = new ProfileStore({ storage: null });
    const rewards = store.applyMatch(matchInput({ outcome: 'loss', reason: 'timeout' }));
    expect(rewards.trophiesBefore).toBe(0);
    expect(rewards.trophiesAfter).toBe(0);
    expect(Object.is(rewards.trophiesDelta, 0)).toBe(true);
    expect(store.get().trophies).toBe(0);
    expect(store.get().history[0].trophiesDelta).toBe(0);
    expect(store.previewTrophies({ mode: 'online', opponent: { name: 'x', trophies: 0 } })).toEqual({ win: 30, loss: 0, draw: 0 });
  });

  it('con pocos trofeos solo se pierde lo que se tiene', () => {
    const store = storeAt(6);
    expect(store.previewTrophies({ mode: 'online', opponent: { name: 'x', trophies: 6 } }).loss).toBe(-6);
    const rewards = store.applyMatch(matchInput({ outcome: 'loss', reason: 'resign', opponent: { name: 'x', trophies: 6 } }));
    expect(rewards.trophiesDelta).toBe(-6);
    expect(store.get().trophies).toBe(0);
  });

  it('trophyDelta nunca deja el total fuera de [0, MAX] y nunca devuelve −0', () => {
    const random = seededRandom(3);
    for (let i = 0; i < 20_000; i++) {
      const trophies = Math.floor(random() * 1500);
      const outcome = OUTCOMES[Math.floor(random() * 3)];
      const online = random() < 0.5;
      const delta = trophyDelta(
        trophies,
        { mode: online ? 'online' : 'bot', botLevel: LEVELS[Math.floor(random() * 4)], opponentTrophies: Math.floor(random() * 3000) },
        outcome,
      );
      expect(trophies + delta).toBeGreaterThanOrEqual(0);
      expect(trophies + delta).toBeLessThanOrEqual(MAX_TROPHIES);
      expect(Object.is(delta, -0)).toBe(false);
      if (outcome === 'win') expect(delta).toBeGreaterThanOrEqual(0);
      if (outcome === 'loss') expect(delta).toBeLessThanOrEqual(0);
    }
    expect(trophyDelta(MAX_TROPHIES - 5, { mode: 'online', botLevel: 1, opponentTrophies: MAX_TROPHIES }, 'win')).toBe(5);
    expect(trophyDelta(MAX_TROPHIES, { mode: 'bot', botLevel: 4, opponentTrophies: 0 }, 'win')).toBe(0);
  });

  it('la vista previa coincide siempre con lo que luego se aplica', () => {
    const random = seededRandom(21);
    const store = new ProfileStore({ storage: null, random });
    for (let i = 0; i < 3000; i++) {
      const online = random() < 0.6;
      const input = matchInput({
        mode: online ? 'online' : 'bot',
        botLevel: online ? undefined : LEVELS[Math.floor(random() * 4)],
        opponent: { name: 'x', trophies: Math.floor(random() * 2500) },
        outcome: OUTCOMES[Math.floor(random() * 3)],
        reason: 'resign',
      });
      const preview = store.previewTrophies(input);
      const before = store.get().trophies;
      const rewards = store.applyMatch(input);
      expect(rewards.trophiesDelta).toBe(preview[input.outcome]);
      expect(rewards.trophiesBefore).toBe(before);
      expect(rewards.trophiesAfter).toBe(before + rewards.trophiesDelta);
      expect(store.get().trophies).toBe(rewards.trophiesAfter);
      expect(store.get().trophies).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('trofeos contra el bot', () => {
  it('tabla por nivel: victoria +6/+10/+16/+24, derrota −3/−5/−8/−10, tablas 0/+1/+2/+4', () => {
    expect(LEVELS.map((level) => BOT_WIN[level])).toEqual([6, 10, 16, 24]);
    expect(LEVELS.map((level) => BOT_LOSS[level])).toEqual([3, 5, 8, 10]);
    expect(LEVELS.map((level) => BOT_DRAW[level])).toEqual([0, 1, 2, 4]);
    // Lejos de los topes (y del suelo) se aplica tal cual.
    expect(LEVELS.map((level) => botDelta(100, level, 'win'))).toEqual([6, 10, 16, 24]);
    expect(LEVELS.map((level) => botDelta(100, level, 'loss'))).toEqual([-3, -5, -8, -10]);
    expect(LEVELS.map((level) => botDelta(100, level, 'draw'))).toEqual([0, 1, 2, 4]);
  });

  it('los trofeos del rival no pintan nada contra el bot', () => {
    const store = storeAt(100);
    const a = store.previewTrophies({ mode: 'bot', botLevel: 2, opponent: { name: 'Caballo', trophies: 0 } });
    const b = store.previewTrophies({ mode: 'bot', botLevel: 2, opponent: { name: 'Caballo', trophies: 99_999 } });
    expect(a).toEqual({ win: 10, loss: -5, draw: 1 });
    expect(b).toEqual(a);
  });

  it('topes antiabuso: 150 / 350 / 650 / sin tope', () => {
    expect(LEVELS.map((level) => BOT_TROPHY_CAPS[level])).toEqual([150, 350, 650, Number.POSITIVE_INFINITY]);
    for (const level of [1, 2, 3] as const) {
      const cap = BOT_TROPHY_CAPS[level];
      // Justo por debajo: solo lo que falta hasta el tope.
      expect(botDelta(cap - 2, level, 'win')).toBe(2);
      expect(botDelta(cap - BOT_WIN[level], level, 'win')).toBe(BOT_WIN[level]);
      // En el tope y por encima: ganar o hacer tablas ya no da nada…
      for (const trophies of [cap, cap + 1, cap + 500]) {
        expect(botDelta(trophies, level, 'win')).toBe(0);
        expect(botDelta(trophies, level, 'draw')).toBe(0);
        // …pero perder sigue restando.
        expect(botDelta(trophies, level, 'loss')).toBe(-BOT_LOSS[level]);
      }
    }
    expect(botDelta(50_000, 4, 'win')).toBe(24);
    expect(botDelta(50_000, 4, 'draw')).toBe(4);
    expect(botDelta(50_000, 4, 'loss')).toBe(-10);
  });

  it('machacar al mismo nivel mil veces te deja exactamente en su tope', () => {
    for (const level of [1, 2, 3] as const) {
      const store = new ProfileStore({ storage: null });
      let lastDelta = -1;
      for (let i = 0; i < 1000; i++) lastDelta = store.applyMatch(matchInput({ mode: 'bot', botLevel: level })).trophiesDelta;
      expect(store.get().trophies).toBe(BOT_TROPHY_CAPS[level]);
      expect(store.get().bestTrophies).toBe(BOT_TROPHY_CAPS[level]);
      expect(lastDelta).toBe(0);
      // Y desde el tope, una derrota resta y la siguiente victoria solo recupera hasta el tope.
      expect(store.applyMatch(matchInput({ mode: 'bot', botLevel: level, outcome: 'loss', reason: 'checkmate' })).trophiesDelta).toBe(-BOT_LOSS[level]);
      expect(store.applyMatch(matchInput({ mode: 'bot', botLevel: level })).trophiesDelta).toBe(BOT_LOSS[level]);
      expect(store.get().trophies).toBe(BOT_TROPHY_CAPS[level]);
    }
  });

  it('con trofeos de sobra, el nivel fácil solo puede quitar', () => {
    const store = storeAt(400);
    expect(store.previewTrophies({ mode: 'bot', botLevel: 1, opponent: { name: 'Peón', trophies: 0 } })).toEqual({ win: 0, loss: -3, draw: 0 });
    expect(store.previewTrophies({ mode: 'bot', botLevel: 2, opponent: { name: 'Caballo', trophies: 0 } })).toEqual({ win: 0, loss: -5, draw: 0 });
    expect(store.previewTrophies({ mode: 'bot', botLevel: 3, opponent: { name: 'Torre', trophies: 0 } })).toEqual({ win: 16, loss: -8, draw: 2 });
    expect(store.previewTrophies({ mode: 'bot', botLevel: 4, opponent: { name: 'Rey', trophies: 0 } })).toEqual({ win: 24, loss: -10, draw: 4 });
  });

  it('sin nivel (o con uno inválido) se usa el último elegido', () => {
    const store = new ProfileStore({ storage: null });
    store.setLastChoices({ botLevel: 3 });
    expect(store.previewTrophies({ mode: 'bot', opponent: { name: '', trophies: 0 } }).win).toBe(16);
    expect(store.previewTrophies({ mode: 'bot', botLevel: 11 as BotLevel, opponent: { name: '', trophies: 0 } }).win).toBe(16);
    const rewards = store.applyMatch(matchInput({ mode: 'bot', botLevel: undefined }));
    expect(rewards.trophiesDelta).toBe(16);
    expect(store.get().history[0].botLevel).toBe(3);
  });
});
