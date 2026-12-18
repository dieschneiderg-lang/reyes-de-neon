import { describe, expect, it } from 'vitest';
import {
  MAX_FRAME_CHARS,
  MAX_PLIES,
  PROTOCOL_VERSION,
  cleanPlayerInfo,
  decodeFrame,
  playerInfoOf,
  encodeFrame,
  parseMessage,
  sanitizeName,
  sanitizeTrophies,
} from './protocol';
import type { NetMessage } from './protocol';
import { isPrefix, mergeStates, statesDiffer } from './sync';
import type { LocalGameState } from './types';

const G = 'game1234';

const VALID: NetMessage[] = [
  { t: 'hello', v: PROTOCOL_VERSION, sid: 'seat123456', epoch: 'epoch12345', name: 'Ana', trophies: 120 },
  { t: 'welcome', v: PROTOCOL_VERSION, name: 'Beto', trophies: 0, tc: 'turbo' },
  { t: 'reject', reason: 'full' },
  { t: 'bye', reason: 'leave' },
  { t: 'ping', id: 3, g: null, n: 0, r: 0 },
  { t: 'pong', id: 3 },
  { t: 'start', g: G, hostColor: 'w', tc: 'bala', startsInMs: 3000 },
  { t: 'move', g: G, ply: 1, from: 'e2', to: 'e4', clock: 60000 },
  { t: 'move', g: G, ply: 9, from: 'e7', to: 'e8', promo: 'n', clock: 1 },
  { t: 'ack', g: G, ply: 1 },
  { t: 'emote', id: 'gg' },
  { t: 'resign', g: G },
  { t: 'drawOffer', g: G },
  { t: 'drawAnswer', g: G, accepted: true },
  { t: 'gameOver', g: G, winner: 'b', reason: 'timeout' },
  { t: 'gameOver', g: G, winner: null, reason: 'timeout-insufficient' },
  { t: 'rematchOffer', g: G },
  { t: 'rematchDeclined', g: G },
  { t: 'me', name: 'Ana', trophies: 5 },
  {
    t: 'sync',
    g: G,
    moves: ['e2e4', 'e7e5', 'a7a8q'],
    clocks: { w: 1000, b: 2000 },
    running: 'b',
    result: null,
    rematch: false,
    draw: true,
    ask: true,
    game: { hostColor: 'b', tc: 'blitz', startsInMs: 0 },
  },
];

/** Pasa un mensaje por la red de verdad: JSON de ida y vuelta. */
function wire(value: unknown): unknown {
  const frame = JSON.stringify(value);
  return decodeFrame(frame);
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

describe('protocolo: mensajes válidos', () => {
  it('todos los tipos pasan la validación y quedan idénticos', () => {
    for (const msg of VALID) expect(parseMessage(wire(msg))).toEqual(msg);
  });

  it('la validación copia: los campos extra no pasan', () => {
    const parsed = parseMessage({ t: 'pong', id: 1, __proto__x: 1, evil: 'x' });
    expect(parsed).toEqual({ t: 'pong', id: 1 });
  });

  it('un saludo de otra versión se reconoce como ajeno', () => {
    expect(parseMessage({ t: 'hello', v: 2, sid: 'x', epoch: 'y' })).toEqual({ t: 'alien', v: 2 });
    expect(parseMessage({ t: 'welcome', v: 0 })).toEqual({ t: 'alien', v: 0 });
  });
});

describe('protocolo: entradas maliciosas o corruptas', () => {
  const bad: unknown[] = [
    null,
    undefined,
    42,
    'move',
    [],
    [{ t: 'move' }],
    {},
    { t: 'nada' },
    { t: 'toString' },
    { t: '__proto__' },
    { t: 'move', g: G, ply: 1, from: 'e2', to: 'e9', clock: 1000 },
    { t: 'move', g: G, ply: 1, from: 'i2', to: 'e4', clock: 1000 },
    { t: 'move', g: G, ply: 1, from: 'e2', to: 'e2', clock: 1000 },
    { t: 'move', g: G, ply: 0, from: 'e2', to: 'e4', clock: 1000 },
    { t: 'move', g: G, ply: 1.5, from: 'e2', to: 'e4', clock: 1000 },
    { t: 'move', g: G, ply: MAX_PLIES + 1, from: 'e2', to: 'e4', clock: 1000 },
    { t: 'move', g: G, ply: 1, from: 'e2', to: 'e4', clock: -1 },
    { t: 'move', g: G, ply: 1, from: 'e2', to: 'e4', clock: 'NaN' },
    { t: 'move', g: G, ply: 1, from: 'e2', to: 'e4', clock: 1e12 },
    { t: 'move', g: G, ply: 1, from: 'e2', to: 'e4', clock: 1000, promo: 'k' },
    { t: 'move', g: G, ply: 1, from: 'e2', to: 'e4', clock: 1000, promo: 'Q' },
    { t: 'move', g: 'x', ply: 1, from: 'e2', to: 'e4', clock: 1000 },
    { t: 'move', g: 'a b c d', ply: 1, from: 'e2', to: 'e4', clock: 1000 },
    { t: 'move', g: 'g'.repeat(41), ply: 1, from: 'e2', to: 'e4', clock: 1000 },
    { t: 'emote', id: 'nope' },
    { t: 'emote', id: 'constructor' },
    { t: 'emote', id: ['gg'] },
    { t: 'hello', v: 1, sid: 'seat123456', epoch: 'epoch12345', name: 5, trophies: 1 },
    { t: 'hello', v: 1, sid: 'x', epoch: 'epoch12345', name: 'a', trophies: 1 },
    { t: 'hello', v: 1, sid: 'seat123456', epoch: 'epoch12345', name: 'a', trophies: 'mil' },
    { t: 'hello', v: '1', sid: 'seat123456', epoch: 'epoch12345', name: 'a', trophies: 1 },
    { t: 'hello', v: 1.5 },
    { t: 'welcome', v: 1, name: 'a', trophies: 1, tc: 'constructor' },
    { t: 'welcome', v: 1, name: 'a', trophies: 1, tc: 'rapid' },
    { t: 'start', g: G, hostColor: 'x', tc: 'bala', startsInMs: 1 },
    { t: 'start', g: G, hostColor: 'w', tc: 'bala', startsInMs: -1 },
    { t: 'start', g: G, hostColor: 'w', tc: 'bala', startsInMs: 1e9 },
    { t: 'gameOver', g: G, winner: 'w', reason: 'checkmate' },
    { t: 'gameOver', g: G, winner: 'w', reason: 'resign' },
    { t: 'gameOver', g: G, winner: null, reason: 'timeout' },
    { t: 'gameOver', g: G, winner: 'w', reason: 'timeout-insufficient' },
    { t: 'drawAnswer', g: G, accepted: 'yes' },
    { t: 'ping', id: -1, g: null, n: 0, r: 0 },
    { t: 'ping', id: 1, g: null, n: 0, r: 2 },
    { t: 'reject', reason: 'otro' },
    { t: 'sync', g: G, moves: 'e2e4', clocks: { w: 1, b: 1 }, running: null, result: null, rematch: false, draw: false, ask: false },
    { t: 'sync', g: G, moves: ['e2e4', 'zz'], clocks: { w: 1, b: 1 }, running: null, result: null, rematch: false, draw: false, ask: false },
    { t: 'sync', g: G, moves: [], clocks: { w: -1, b: 1 }, running: null, result: null, rematch: false, draw: false, ask: false },
    { t: 'sync', g: G, moves: [], clocks: { w: 1 }, running: null, result: null, rematch: false, draw: false, ask: false },
    { t: 'sync', g: G, moves: [], clocks: { w: 1, b: 1 }, running: 'x', result: null, rematch: false, draw: false, ask: false },
    { t: 'sync', g: G, moves: [], clocks: { w: 1, b: 1 }, running: null, result: { winner: 'w', reason: 'agreement' }, rematch: false, draw: false, ask: false },
    { t: 'sync', g: G, moves: [], clocks: { w: 1, b: 1 }, running: null, result: null, rematch: 1, draw: false, ask: false },
    { t: 'sync', g: G, moves: new Array(MAX_PLIES + 1).fill('e2e4'), clocks: { w: 1, b: 1 }, running: null, result: null, rematch: false, draw: false, ask: false },
    { t: 'sync', g: G, moves: [], clocks: { w: 1, b: 1 }, running: null, result: null, rematch: false, draw: false, ask: false, game: { hostColor: 'w', tc: 'x', startsInMs: 0 } },
  ];

  it('descarta cada caso sin lanzar', () => {
    for (const value of bad) expect(parseMessage(value), JSON.stringify(value)?.slice(0, 80)).toBeNull();
  });

  it('getters hostiles no rompen nada', () => {
    const evil = {
      get t(): string {
        throw new Error('boom');
      },
    };
    expect(parseMessage(evil)).toBeNull();
    const proxy = new Proxy({}, { get: () => { throw new Error('x'); } });
    expect(parseMessage(proxy)).toBeNull();
  });

  it('decodeFrame solo acepta texto JSON acotado', () => {
    expect(decodeFrame('{"t":"pong","id":1}')).toEqual({ t: 'pong', id: 1 });
    expect(decodeFrame('{roto')).toBeUndefined();
    expect(decodeFrame('')).toBeUndefined();
    expect(decodeFrame(new Uint8Array([1, 2]))).toBeUndefined();
    expect(decodeFrame({ t: 'pong' })).toBeUndefined();
    expect(decodeFrame('"' + 'x'.repeat(MAX_FRAME_CHARS) + '"')).toBeUndefined();
  });

  it('encodeFrame rechaza lo que no cabe', () => {
    const big = { t: 'me', name: 'x'.repeat(MAX_FRAME_CHARS), trophies: 1 } as NetMessage;
    expect(encodeFrame(big)).toBeNull();
    const full: NetMessage = {
      t: 'sync',
      g: G,
      moves: new Array(MAX_PLIES).fill('e7e8q'),
      clocks: { w: 1, b: 1 },
      running: null,
      result: null,
      rematch: false,
      draw: false,
      ask: false,
    };
    // Una partida del tamaño máximo con las jugadas más largas tiene que caber en un mensaje.
    expect(encodeFrame(full)).not.toBeNull();
  });

  it('fuzz: mutaciones al azar de mensajes válidos nunca lanzan y lo aceptado está bien formado', () => {
    const rng = seeded(1234);
    const junk: unknown[] = [null, -1, 0, 1, 1e300, NaN, '', 'zz', 'e2', 'w', true, [], {}, 'x'.repeat(300), 'gg', 'turbo'];
    let accepted = 0;
    for (let i = 0; i < 20_000; i++) {
      const base = VALID[Math.floor(rng() * VALID.length)];
      const copy: Record<string, unknown> = JSON.parse(JSON.stringify(base));
      const keys = Object.keys(copy);
      const mutations = 1 + Math.floor(rng() * 3);
      for (let m = 0; m < mutations; m++) {
        const key = rng() < 0.9 ? keys[Math.floor(rng() * keys.length)] : 'extra';
        if (rng() < 0.15) delete copy[key];
        else copy[key] = junk[Math.floor(rng() * junk.length)];
      }
      const out = parseMessage(wire(copy) ?? copy);
      if (out === null) continue;
      accepted++;
      // Lo que se acepta vuelve a validar igual (es estable) y se puede serializar.
      if (out.t !== 'alien') {
        expect(parseMessage(wire(out))).toEqual(out);
        expect(encodeFrame(out)).not.toBeNull();
      }
      if (out.t === 'move') {
        expect(out.from).toMatch(/^[a-h][1-8]$/);
        expect(Number.isFinite(out.clock)).toBe(true);
      }
      if (out.t === 'hello' || out.t === 'welcome' || out.t === 'me') {
        expect(Array.from(out.name).length).toBeLessThanOrEqual(16);
        expect(Number.isInteger(out.trophies)).toBe(true);
      }
    }
    expect(accepted).toBeGreaterThan(100);
  });
});

describe('saneado de datos del jugador', () => {
  it('nombres: control, invisibles, espacios y longitud', () => {
    expect(sanitizeName('  Ana\u0000\u0007  López ')).toBe('Ana López');
    expect(sanitizeName('‮evil​')).toBe('evil');
    expect(sanitizeName('x'.repeat(100))).toBe('x'.repeat(16));
    expect(Array.from(sanitizeName('😀'.repeat(20))).length).toBe(16);
    expect(sanitizeName('\uD800abc')).toBe('abc');
    expect(sanitizeName('   ')).toBe('Rival');
    expect(sanitizeName(42)).toBe('Rival');
    expect(sanitizeName('\n\t', 'Jugador')).toBe('Jugador');
  });

  it('trofeos: enteros en [0, 99999]', () => {
    expect(sanitizeTrophies(12.6)).toBe(13);
    expect(sanitizeTrophies(-5)).toBe(0);
    expect(sanitizeTrophies(1e9)).toBe(99_999);
    expect(sanitizeTrophies(NaN)).toBeNull();
    expect(sanitizeTrophies('5')).toBeNull();
  });
});

describe('fusión de estados (sync)', () => {
  const st = (moves: string[], w: number, b: number, extra: Partial<LocalGameState> = {}): LocalGameState => ({
    gameId: G,
    moves,
    clocks: { w, b },
    running: moves.length % 2 === 0 ? 'w' : 'b',
    result: null,
    ...extra,
  });

  it('isPrefix', () => {
    expect(isPrefix([], ['a'])).toBe(true);
    expect(isPrefix(['a'], ['a'])).toBe(true);
    expect(isPrefix(['a', 'b'], ['a'])).toBe(false);
    expect(isPrefix(['b'], ['a', 'b'])).toBe(false);
  });

  it('gana la lista más larga y cada uno manda en su reloj', () => {
    // Anfitrión con blancas; el invitado (negras) jugó durante el corte.
    const host = st(['e2e4'], 50_000, 60_000);
    const guest = st(['e2e4', 'e7e5'], 53_000, 55_000);
    const merged = mergeStates(host, guest, 'w');
    expect(merged.moves).toEqual(['e2e4', 'e7e5']);
    expect(merged.clocks).toEqual({ w: 50_000, b: 55_000 });
    expect(merged.running).toBe('w');
    expect(merged.diverged).toBe(false);
    expect(statesDiffer(host, merged, 1000)).toBe(true);
    expect(statesDiffer(guest, merged, 1000)).toBe(true);
  });

  it('si divergen, manda el anfitrión', () => {
    const merged = mergeStates(st(['e2e4'], 1, 2), st(['d2d4'], 3, 4), 'b');
    expect(merged.diverged).toBe(true);
    expect(merged.moves).toEqual(['e2e4']);
    expect(merged.clocks).toEqual({ w: 1, b: 2 });
  });

  it('el resultado es pegajoso y para los relojes', () => {
    const result = { winner: 'w' as const, reason: 'resign' as const };
    const merged = mergeStates(st(['e2e4'], 1, 2), st(['e2e4'], 1, 2, { result }), 'w');
    expect(merged.result).toEqual(result);
    expect(merged.running).toBeNull();
  });

  it('pequeñas diferencias de reloj no provocan resync', () => {
    const a = st(['e2e4'], 50_000, 60_000);
    expect(statesDiffer(a, { ...a, clocks: { w: 50_400, b: 59_700 } }, 1000)).toBe(false);
    expect(statesDiffer(a, { ...a, clocks: { w: 52_000, b: 60_000 } }, 1000)).toBe(true);
  });
});

describe('Elo en el saludo (campos opcionales)', () => {
  const hello = { t: 'hello', v: PROTOCOL_VERSION, sid: 'seat123456', epoch: 'epoch12345', name: 'Ana', trophies: 5 };

  it('sin Elo (versión antigua) el mensaje vale y no trae campos de Elo', () => {
    const out = parseMessage(hello);
    expect(out).toEqual(hello);
    expect(playerInfoOf(out as { name: string; trophies: number })).toEqual({ name: 'Ana', trophies: 5 });
  });

  it('con Elo se acepta, se redondea y se satura (100–4000, RD 30–350)', () => {
    expect(parseMessage({ ...hello, rating: 1612.7, rd: 88.2 })).toEqual({ ...hello, rating: 1613, rd: 88 });
    expect(parseMessage({ ...hello, rating: 1e9, rd: 1 })).toEqual({ ...hello, rating: 4000, rd: 30 });
    expect(parseMessage({ ...hello, rating: -20, rd: 9e9 })).toEqual({ ...hello, rating: 100, rd: 350 });
    expect(parseMessage({ ...hello, rating: 1700 })).toEqual({ ...hello, rating: 1700, rd: 350 });
    const w = { t: 'welcome', v: PROTOCOL_VERSION, name: 'Beto', trophies: 0, tc: 'turbo' };
    expect(parseMessage({ ...w, rating: 1400, rd: 70 })).toEqual({ ...w, rating: 1400, rd: 70 });
    expect(parseMessage({ t: 'me', name: 'Ana', trophies: 1, rating: 2000, rd: 50 })).toEqual({ t: 'me', name: 'Ana', trophies: 1, rating: 2000, rd: 50 });
  });

  it('Elo basura no tumba el saludo: se ignora', () => {
    for (const rating of ['1500', NaN, Infinity, null, {}, [1500]]) {
      expect(parseMessage({ ...hello, rating, rd: 60 })).toEqual(hello);
    }
  });

  it('cleanPlayerInfo satura el Elo propio antes de enviarlo y no inventa uno si no hay', () => {
    expect(cleanPlayerInfo({ name: 'Ana', trophies: 3 })).toEqual({ name: 'Ana', trophies: 3 });
    expect(cleanPlayerInfo({ name: 'Ana', trophies: 3, rating: 5000, ratingRd: 10 })).toEqual({
      name: 'Ana',
      trophies: 3,
      rating: 4000,
      ratingRd: 30,
    });
  });
});

describe('ritmos largos en el protocolo', () => {
  it('acepta los ids nuevos y relojes de más de 60 min (60+30 con incrementos)', () => {
    for (const tc of ['rapida', 'rapida15', 'clasica', 'torneo']) {
      expect(parseMessage({ t: 'start', g: G, hostColor: 'w', tc, startsInMs: 3000 })).not.toBeNull();
    }
    expect(parseMessage({ t: 'start', g: G, hostColor: 'w', tc: 'eterna', startsInMs: 3000 })).toBeNull();
    const move = parseMessage({ t: 'move', g: G, ply: 1, from: 'e2', to: 'e4', clock: 3_600_000 + 30_000 });
    expect(move).not.toBeNull();
  });
});
