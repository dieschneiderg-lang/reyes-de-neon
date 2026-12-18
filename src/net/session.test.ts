/**
 * Flujo completo de NetSession sobre MemoryTransport con relojes simulados (sin tiempo real).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TIME_CONTROLS, moveToUci, opposite, uciToMove } from '../shared/types';
import type { Color, GameResult } from '../shared/types';
import { MemoryNetwork } from './memory-transport';
import type { MemoryChannel } from './memory-transport';
import { NET_TIMING, NetSession } from './session';
import { NetError } from './types';
import type { NetEvents, StartInfo } from './types';

const OPENING = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5', 'e1g1', 'e8g8'];
const TC = TIME_CONTROLS.turbo;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Entry = { [K in keyof NetEvents]: { type: K; payload: NetEvents[K] } }[keyof NetEvents];

/** Imita a la UI: guarda la partida tal como la ve este lado y se la da a la sesión. */
class FakeUi {
  readonly log: Entry[] = [];
  gameId: string | null = null;
  color: Color = 'w';
  moves: string[] = [];
  clocks: Record<Color, number> = { w: 0, b: 0 };
  result: GameResult | null = null;
  starts: StartInfo[] = [];

  constructor(readonly s: NetSession) {
    const types: Array<keyof NetEvents> = [
      'status', 'error', 'opponent', 'start', 'move', 'emote', 'resign', 'drawOffer', 'drawAnswer',
      'gameOver', 'rematchOffer', 'rematchDeclined', 'latency', 'resync',
    ];
    for (const type of types) {
      s.events.on(type, (payload) => this.log.push({ type, payload } as Entry));
    }
    s.setStateProvider(() => ({
      gameId: this.gameId,
      moves: this.moves.slice(),
      clocks: { ...this.clocks },
      running: this.result || this.gameId === null ? null : this.moves.length % 2 === 0 ? 'w' : 'b',
      result: this.result,
    }));
    s.events.on('start', (info) => {
      this.starts.push(info);
      this.gameId = info.gameId;
      this.color = info.youAre;
      this.moves = [];
      this.clocks = { w: info.timeControl.baseMs, b: info.timeControl.baseMs };
      this.result = null;
    });
    s.events.on('move', ({ move, clockMs }) => {
      this.moves.push(moveToUci(move));
      this.clocks[opposite(this.color)] = clockMs;
    });
    s.events.on('resync', (e) => {
      this.moves = e.moves.slice();
      this.clocks = { ...e.clocks };
      this.result = e.result;
    });
    s.events.on('resign', () => (this.result = { winner: this.color, reason: 'resign' }));
    s.events.on('gameOver', ({ result }) => (this.result = result));
    s.events.on('drawAnswer', ({ accepted }) => {
      if (accepted) this.result = { winner: null, reason: 'agreement' };
    });
  }

  get myTurn(): boolean {
    return (this.moves.length % 2 === 0 ? 'w' : 'b') === this.color;
  }

  play(uci: string, clockMs = this.clocks[this.color] - 500): void {
    const ply = this.moves.length + 1;
    this.moves.push(uci);
    this.clocks[this.color] = clockMs;
    const move = uciToMove(uci);
    if (!move) throw new Error('uci mala');
    this.s.sendMove(move, ply, clockMs);
  }

  resign(): void {
    this.result = { winner: opposite(this.color), reason: 'resign' };
    this.s.resign();
  }

  of<K extends keyof NetEvents>(type: K): Array<NetEvents[K]> {
    return this.log.filter((e) => e.type === type).map((e) => e.payload as NetEvents[K]);
  }

  statuses(): string[] {
    return this.of('status').map((s) => s.status);
  }
}

let net: MemoryNetwork;
let seed = 1;

function make(name: string, rng: () => number = seeded(seed++)): FakeUi {
  return new FakeUi(new NetSession({ me: { name, trophies: 100 }, transport: net.factory, rng }));
}

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

/** Avanza el reloj simulado hasta que la promesa se resuelva (o falla pasado `maxMs`). */
async function settle<T>(promise: Promise<T>, maxMs = 30_000): Promise<T> {
  let done = false;
  let value: T | undefined;
  let error: unknown = null;
  promise.then(
    (v) => {
      done = true;
      value = v;
    },
    (e: unknown) => {
      done = true;
      error = e;
    },
  );
  for (let t = 0; t < maxMs && !done; t += 100) await advance(100);
  if (!done) throw new Error('la promesa no se resolvió a tiempo');
  if (error) throw error;
  return value as T;
}

/** Crea sala, se une el invitado y espera a que los dos tengan la partida. */
async function pair(): Promise<{ host: FakeUi; guest: FakeUi; code: string }> {
  const host = make('Ana');
  const guest = make('Beto');
  const created = host.s.createRoom(TC);
  await advance(100);
  const code = await created;
  await settle(guest.s.joinRoom(code.toLowerCase()));
  return { host, guest, code };
}

/** Juega `plies` medias jugadas alternando lados, con margen para que lleguen. */
async function playOpening(host: FakeUi, guest: FakeUi, plies: number, from = 0): Promise<void> {
  for (let i = from; i < from + plies; i++) {
    const mover = host.myTurn ? host : guest;
    mover.play(OPENING[i]);
    await advance(300);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 });
  net = new MemoryNetwork({ latencyMs: 20 });
  seed = 1;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('crear y unirse', () => {
  it('createRoom resuelve con el código cuando la sala está registrada', async () => {
    const host = make('Ana');
    const p = host.s.createRoom(TC);
    expect(host.s.status).toBe('opening');
    await advance(50);
    const code = await p;
    expect(code).toMatch(/^[A-Z2-9]{5}$/);
    expect(host.s.status).toBe('waiting');
    expect(host.s.roomCode).toBe(code);
    expect(host.s.isHost).toBe(true);
    expect(net.registeredIds()).toContain('rdn1-' + code);
    host.s.leave();
  });

  it('flujo básico: rivales, colores coherentes y cuenta atrás sincronizada', async () => {
    net.latencyMs = 100;
    const { host, guest } = await pair();
    expect(host.s.status).toBe('connected');
    expect(guest.s.status).toBe('connected');
    expect(guest.s.isHost).toBe(false);
    expect(host.s.opponent).toEqual({ name: 'Beto', trophies: 100 });
    expect(guest.s.opponent).toEqual({ name: 'Ana', trophies: 100 });
    expect(host.starts).toHaveLength(1);
    expect(guest.starts).toHaveLength(1);
    const [h] = host.starts;
    const [g] = guest.starts;
    expect(h.gameId).toBe(g.gameId);
    expect(h.youAre).toBe(opposite(g.youAre));
    expect(h.timeControl).toEqual(TC);
    expect(g.timeControl).toEqual(TC);
    expect(h.opponent.name).toBe('Beto');
    expect(g.opponent.name).toBe('Ana');
    expect(h.startsInMs).toBe(NET_TIMING.startCountdownMs);
    // El invitado descuenta media ida y vuelta (~100 ms): los dos relojes arrancan casi a la vez.
    expect(g.startsInMs).toBeLessThan(h.startsInMs);
    expect(g.startsInMs).toBeGreaterThan(h.startsInMs - 200);
    expect(guest.s.latencyMs).toBeGreaterThan(150);
    expect(guest.statuses()).toEqual(['connecting', 'connected']);
    expect(host.statuses()).toEqual(['opening', 'waiting', 'connected']);
  });

  it('los colores de la primera partida salen al azar', async () => {
    const seen = new Set<Color>();
    for (let i = 0; i < 12; i++) {
      const { host, guest } = await pair();
      seen.add(host.color);
      host.s.leave();
      guest.s.leave();
      await advance(1000);
    }
    expect(seen.size).toBe(2);
  });

  it('si el id de la sala está cogido, prueba con otro código', async () => {
    const a = make('A', seeded(77));
    const b = make('B', seeded(77)); // mismo azar → mismo primer código
    const codeA = a.s.createRoom(TC);
    await advance(50);
    const codeB = b.s.createRoom(TC);
    await advance(200);
    expect(await codeB).not.toBe(await codeA);
    expect(b.s.status).toBe('waiting');
  });

  it('sala inexistente → room-not-found', async () => {
    const guest = make('Beto');
    const p = guest.s.joinRoom('ABCDE');
    const caught = p.catch((e: unknown) => e);
    await advance(30_000);
    const err = await caught;
    expect(err).toBeInstanceOf(NetError);
    expect((err as NetError).code).toBe('room-not-found');
    expect(guest.of('error')[0].message).toMatch(/No encontramos esa sala/);
    expect(guest.s.status).toBe('closed');
  });

  it('código mal escrito → error inmediato', async () => {
    const guest = make('Beto');
    await expect(guest.s.joinRoom('AB')).rejects.toMatchObject({ code: 'room-not-found' });
  });

  it('señalización inalcanzable al crear → signal-unreachable', async () => {
    net.setSignal(false);
    const host = make('Ana');
    const caught = host.s.createRoom(TC).catch((e: unknown) => e);
    await advance(NET_TIMING.signalTimeoutMs + 100);
    expect((await caught as NetError).code).toBe('signal-unreachable');
    expect(host.s.status).toBe('closed');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sala llena: un tercero recibe room-full y la partida sigue', async () => {
    const { host, guest, code } = await pair();
    const third = make('Colado');
    const caught = third.s.joinRoom(code).catch((e: unknown) => e);
    await advance(2000);
    const err = (await caught) as NetError;
    expect(err.code).toBe('room-full');
    expect(third.of('error')[0].message).toMatch(/completa/);
    expect(third.s.status).toBe('closed');
    expect(host.s.status).toBe('connected');
    expect(guest.s.status).toBe('connected');
    await playOpening(host, guest, 2);
    expect(host.moves).toEqual(guest.moves);
    expect(host.moves).toHaveLength(2);
  });

  it('versión distinta → version-mismatch (en los dos sentidos)', async () => {
    const host = make('Ana');
    const code = await (async () => {
      const p = host.s.createRoom(TC);
      await advance(50);
      return p;
    })();
    // El invitado habla «v: 2».
    net.tap = (frame) => frame.replace('"t":"hello","v":1', '"t":"hello","v":2');
    const guest = make('Beto');
    const caught = guest.s.joinRoom(code).catch((e: unknown) => e);
    await advance(2000);
    expect(((await caught) as NetError).code).toBe('version-mismatch');
    expect(host.s.status).toBe('waiting');

    // Ahora es el anfitrión quien contesta con otra versión.
    net.tap = (frame) => frame.replace('"t":"welcome","v":1', '"t":"welcome","v":9');
    const guest2 = make('Caro');
    const caught2 = guest2.s.joinRoom(code).catch((e: unknown) => e);
    await advance(2000);
    expect(((await caught2) as NetError).code).toBe('version-mismatch');
    expect(guest2.of('error')[0].message).toMatch(/versión/);
  });

  it('ritmo largo: una versión antigua (sin «long» en el hello) recibe version-mismatch; la nueva entra', async () => {
    const host = make('Ana');
    const outdated: string[] = [];
    host.s.events.on('peerOutdated', ({ message }) => outdated.push(message));
    const code = await (async () => {
      const p = host.s.createRoom(TIME_CONTROLS.torneo);
      await advance(50);
      return p;
    })();
    // Versión antigua: no manda `long`.
    net.tap = (frame) => frame.replace(',"long":true', '');
    const old = make('Viejo');
    const caught = old.s.joinRoom(code).catch((e: unknown) => e);
    await advance(2000);
    expect(((await caught) as NetError).code).toBe('version-mismatch');
    expect(host.s.status).toBe('waiting');
    expect(outdated[0]).toMatch(/actualizar/);

    net.tap = null;
    const fresh = make('Nueva');
    const joined = fresh.s.joinRoom(code);
    await advance(3000);
    await joined;
    expect(fresh.starts[0]?.timeControl.id).toBe('torneo');
  });

  it('relámpago: una versión antigua (sin «long») sigue pudiendo jugar', async () => {
    const host = make('Ana');
    const code = await (async () => {
      const p = host.s.createRoom(TC);
      await advance(50);
      return p;
    })();
    net.tap = (frame) => frame.replace(',"long":true', '');
    const old = make('Viejo');
    const joined = old.s.joinRoom(code);
    await advance(3000);
    await joined;
    expect(old.starts[0]?.timeControl.id).toBe(TC.id);
  });
});

describe('partida', () => {
  it('10 jugadas en los dos sentidos, con relojes y confirmaciones', async () => {
    const { host, guest } = await pair();
    await advance(NET_TIMING.startCountdownMs);
    await playOpening(host, guest, 10);
    expect(host.moves).toEqual(OPENING);
    expect(guest.moves).toEqual(OPENING);
    const hostMoves = host.of('move');
    const guestMoves = guest.of('move');
    expect(hostMoves.length + guestMoves.length).toBe(10);
    for (const m of [...hostMoves, ...guestMoves]) {
      expect(m.clockMs).toBeGreaterThan(0);
      expect(m.clockMs).toBeLessThanOrEqual(TC.baseMs + TC.incMs);
    }
    // Sin pérdidas no hay reenvíos que lleguen como jugadas repetidas.
    await advance(10_000);
    expect(host.of('move').length + guest.of('move').length).toBe(10);
    expect(host.of('resync')).toHaveLength(0);
    expect(guest.of('resync')).toHaveLength(0);
  });

  it('jugadas duplicadas o fuera de turno no se entregan dos veces', async () => {
    const { host, guest } = await pair();
    const white = host.color === 'w' ? host : guest;
    const black = white === host ? guest : host;
    white.play('e2e4');
    await advance(200);
    // Reenvío manual de la misma jugada (como tras un corte).
    white.s.sendMove({ from: 'e2', to: 'e4' }, 1, 1000);
    await advance(200);
    expect(black.of('move')).toHaveLength(1);
    // Una jugada «mía» con la numeración del rival se ignora.
    white.s.sendMove({ from: 'd2', to: 'd4' }, 2, 1000);
    await advance(200);
    expect(black.of('move')).toHaveLength(1);
  });

  it('emotes, con límite de ráfaga', async () => {
    const { host, guest } = await pair();
    host.s.sendEmote('gg');
    await advance(100);
    expect(guest.of('emote')).toEqual([{ id: 'gg' }]);
    for (let i = 0; i < 10; i++) guest.s.sendEmote('risa');
    host.s.sendEmote('nope' as never);
    await advance(100);
    expect(host.of('emote')).toHaveLength(6);
    await advance(NET_TIMING.heartbeatMs * 3);
    guest.s.sendEmote('corona');
    await advance(100);
    expect(host.of('emote')).toHaveLength(7);
  });

  it('rendición', async () => {
    const { host, guest } = await pair();
    await playOpening(host, guest, 3);
    guest.resign();
    await advance(100);
    expect(host.of('resign')).toHaveLength(1);
    expect(host.result).toEqual({ winner: host.color, reason: 'resign' });
    // Tras el final no se aceptan más jugadas.
    const mover = host.myTurn ? host : guest;
    const other = mover === host ? guest : host;
    mover.s.sendMove(uciToMove(OPENING[3])!, 4, 1000);
    await advance(200);
    expect(other.of('move').length).toBeLessThanOrEqual(2);
  });

  it('tablas: oferta rechazada, oferta que se contesta jugando y oferta aceptada', async () => {
    const { host, guest } = await pair();
    host.s.offerDraw();
    await advance(100);
    expect(guest.of('drawOffer')).toHaveLength(1);
    guest.s.answerDraw(false);
    await advance(100);
    expect(host.of('drawAnswer')).toEqual([{ accepted: false }]);

    // Oferta y el rival juega sin contestar: es un no.
    const white = host.color === 'w' ? host : guest;
    const black = white === host ? guest : host;
    black.s.offerDraw();
    await advance(100);
    white.play('e2e4');
    await advance(100);
    expect(black.of('drawAnswer').at(-1)).toEqual({ accepted: false });

    // answerDraw sin oferta pendiente no hace nada.
    host.s.answerDraw(true);
    await advance(100);
    expect(guest.of('drawAnswer').filter((a) => a.accepted)).toHaveLength(0);

    guest.s.offerDraw();
    await advance(100);
    host.s.answerDraw(true);
    await advance(100);
    expect(guest.of('drawAnswer').at(-1)).toEqual({ accepted: true });
    expect(guest.result).toEqual({ winner: null, reason: 'agreement' });
  });

  it('ofertas de tablas cruzadas son un acuerdo', async () => {
    const { host, guest } = await pair();
    host.s.offerDraw();
    guest.s.offerDraw();
    await advance(200);
    expect(host.of('drawAnswer').at(-1)).toEqual({ accepted: true });
    expect(guest.of('drawAnswer').at(-1)).toEqual({ accepted: true });
  });

  it('bandera imposible (al rival le sobra tiempo) se ignora', async () => {
    const { host, guest } = await pair();
    const loser = host.color === 'w' ? host : guest;
    const winner = loser === host ? guest : host;
    winner.s.declareResult({ winner: winner.color, reason: 'timeout' });
    await advance(100);
    expect(loser.of('gameOver')).toHaveLength(0);
    expect(loser.result).toBeNull();
  });

  it('bandera declarada por el rival', async () => {
    const { host, guest } = await pair();
    const loser = host.color === 'w' ? host : guest;
    const winner = loser === host ? guest : host;
    loser.clocks[loser.color] = 0;
    winner.s.declareResult({ winner: winner.color, reason: 'timeout' });
    await advance(100);
    expect(loser.of('gameOver')).toEqual([{ result: { winner: winner.color, reason: 'timeout' } }]);
  });

  it('revancha: colores cambiados y nueva partida en los dos lados', async () => {
    const { host, guest } = await pair();
    const firstHostColor = host.color;
    guest.resign();
    await advance(100);
    guest.s.offerRematch();
    await advance(100);
    expect(host.of('rematchOffer')).toHaveLength(1);
    host.s.offerRematch();
    await advance(200);
    expect(host.starts).toHaveLength(2);
    expect(guest.starts).toHaveLength(2);
    expect(host.color).toBe(opposite(firstHostColor));
    expect(guest.color).toBe(firstHostColor);
    expect(host.starts[1].gameId).toBe(guest.starts[1].gameId);
    expect(host.starts[1].gameId).not.toBe(host.starts[0].gameId);
    await playOpening(host, guest, 4);
    expect(guest.moves).toEqual(OPENING.slice(0, 4));
    // Otra revancha vuelve a cambiar los colores.
    host.resign();
    host.s.offerRematch();
    guest.s.offerRematch();
    await advance(300);
    expect(host.starts).toHaveLength(3);
    expect(host.color).toBe(firstHostColor);
  });

  it('los dos ofrecen revancha a la vez: una sola partida nueva', async () => {
    const { host, guest } = await pair();
    host.resign();
    await advance(100);
    host.s.offerRematch();
    guest.s.offerRematch();
    await advance(500);
    expect(host.starts).toHaveLength(2);
    expect(guest.starts).toHaveLength(2);
    expect(host.starts[1].gameId).toBe(guest.starts[1].gameId);
  });

  it('revancha rechazada', async () => {
    const { host, guest } = await pair();
    host.resign();
    host.s.offerRematch();
    await advance(100);
    guest.s.declineRematch();
    await advance(100);
    expect(host.of('rematchDeclined')).toHaveLength(1);
    expect(host.starts).toHaveLength(1);
  });

  it('updateMe avisa al rival', async () => {
    const { host, guest } = await pair();
    guest.s.updateMe({ name: 'Beto\u0000 el Grande del Ajedrez', trophies: 250.4 });
    await advance(100);
    expect(host.of('opponent').at(-1)).toEqual({ info: { name: 'Beto el Grande d', trophies: 250 } });
  });

  it('el Elo viaja en el saludo y en updateMe; si cambia, el rival se entera', async () => {
    const host = new FakeUi(new NetSession({ me: { name: 'Ana', trophies: 1, rating: 1712.4, ratingRd: 64 }, transport: net.factory, rng: seeded(seed++) }));
    const guest = new FakeUi(new NetSession({ me: { name: 'Beto', trophies: 2, rating: 1400, ratingRd: 300 }, transport: net.factory, rng: seeded(seed++) }));
    const created = host.s.createRoom(TC);
    await advance(100);
    const code = await created;
    await settle(guest.s.joinRoom(code));
    await advance(500);
    expect(guest.s.opponent).toEqual({ name: 'Ana', trophies: 1, rating: 1712, ratingRd: 64 });
    expect(host.s.opponent).toEqual({ name: 'Beto', trophies: 2, rating: 1400, ratingRd: 300 });
    expect(guest.starts.at(-1)?.opponent.rating).toBe(1712);
    await advance(1_500);
    guest.s.updateMe({ name: 'Beto', trophies: 2, rating: 1412, ratingRd: 280 });
    await advance(100);
    expect(host.of('opponent').at(-1)).toEqual({ info: { name: 'Beto', trophies: 2, rating: 1412, ratingRd: 280 } });
    host.s.leave();
    guest.s.leave();
  });

  it('latencia alta con variación: todo llega en orden', async () => {
    net.latencyMs = 600;
    net.jitterMs = 400;
    const { host, guest } = await pair();
    await advance(3000);
    for (let i = 0; i < 10; i++) {
      const mover = host.myTurn ? host : guest;
      mover.play(OPENING[i]);
      await advance(1200);
    }
    expect(host.moves).toEqual(OPENING);
    expect(guest.moves).toEqual(OPENING);
    expect(host.s.status).toBe('connected');
    expect(host.s.latencyMs).toBeGreaterThan(1100);
    expect(host.of('latency').length).toBeGreaterThan(3);
  });
});

describe('cortes y reconexión', () => {
  async function cutAndMove(moverIsHost: boolean): Promise<void> {
    const { host, guest } = await pair();
    await advance(NET_TIMING.startCountdownMs);
    await playOpening(host, guest, 4);
    // Hacemos que le toque a quien queremos.
    if ((host.myTurn ? host : guest) !== (moverIsHost ? host : guest)) await playOpening(host, guest, 1, 4);
    const mover = moverIsHost ? host : guest;
    const other = moverIsHost ? guest : host;
    const ply = mover.moves.length;

    net.cut();
    mover.play(OPENING[ply], 42_000); // se queda en la bandeja de salida
    await advance(NET_TIMING.livenessTimeoutMs + NET_TIMING.heartbeatMs + 100);
    expect(host.s.status).toBe('reconnecting');
    expect(guest.s.status).toBe('reconnecting');

    net.heal();
    await advance(15_000);
    expect(host.s.status).toBe('connected');
    expect(guest.s.status).toBe('connected');
    // Quien iba por detrás recibe el estado entero; la jugada reenviada no llega dos veces.
    expect(other.moves).toEqual(mover.moves);
    expect(other.of('resync').length + other.of('move').length).toBeGreaterThan(0);
    const resyncs = other.of('resync');
    const lastMoveCount = other.of('move').filter((m) => m.ply === ply + 1).length;
    expect(resyncs.length + lastMoveCount).toBe(1);
    expect(other.clocks[mover.color]).toBe(42_000);
    expect(mover.of('resync')).toHaveLength(0);

    // Y la partida sigue.
    other.play(OPENING[ply + 1]);
    await advance(300);
    expect(mover.moves).toEqual(other.moves);
    expect(host.of('error')).toHaveLength(0);
    expect(guest.of('error')).toHaveLength(0);
  }

  it('el invitado mueve durante el corte', async () => {
    await cutAndMove(false);
  });

  it('el anfitrión mueve durante el corte', async () => {
    await cutAndMove(true);
  });

  it('canal cerrado de golpe (ICE failed): reconecta enseguida', async () => {
    const { host, guest } = await pair();
    await playOpening(host, guest, 2);
    net.dropLinks();
    await advance(50);
    expect(guest.s.status).toBe('reconnecting');
    await advance(3000);
    expect(guest.s.status).toBe('connected');
    expect(host.s.status).toBe('connected');
    await playOpening(host, guest, 2, 2);
    expect(host.moves).toEqual(OPENING.slice(0, 4));
    expect(guest.moves).toEqual(OPENING.slice(0, 4));
  });

  it('atasco breve: el canal viejo revive sin reconectar', async () => {
    const { host, guest } = await pair();
    net.stall();
    await advance(NET_TIMING.livenessTimeoutMs + NET_TIMING.heartbeatMs);
    expect(host.s.status).toBe('reconnecting');
    net.resume();
    await advance(3000);
    expect(host.s.status).toBe('connected');
    expect(guest.s.status).toBe('connected');
  });

  it('rendición enviada durante el corte se conoce al reconectar', async () => {
    const { host, guest } = await pair();
    await playOpening(host, guest, 2);
    net.cut();
    await advance(NET_TIMING.livenessTimeoutMs + NET_TIMING.heartbeatMs);
    guest.resign();
    net.heal();
    await advance(15_000);
    expect(host.s.status).toBe('connected');
    expect(host.result).toEqual({ winner: host.color, reason: 'resign' });
  });

  it('pasados 60 s sin poder reconectar → lost y closed, sin temporizadores vivos', async () => {
    const { host, guest } = await pair();
    net.cut();
    await advance(NET_TIMING.livenessTimeoutMs + 2000);
    expect(guest.s.status).toBe('reconnecting');
    await advance(NET_TIMING.reconnectWindowMs - 3000);
    expect(guest.s.status).toBe('reconnecting');
    await advance(5000);
    for (const side of [host, guest]) {
      expect(side.s.status).toBe('closed');
      expect(side.of('error').map((e) => e.code)).toEqual(['lost']);
      expect(side.statuses().at(-1)).toBe('closed');
    }
    expect(guest.of('error')[0].message).toMatch(/Se perdió la conexión/);
    await advance(1000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('al volver a primer plano comprueba la conexión al momento', async () => {
    const listeners = new Map<string, () => void>();
    const doc = {
      visibilityState: 'visible',
      addEventListener: (t: string, fn: () => void) => listeners.set(t, fn),
      removeEventListener: (t: string) => listeners.delete(t),
    };
    (globalThis as { document?: unknown }).document = doc;
    try {
      const { host, guest } = await pair();
      doc.visibilityState = 'hidden';
      listeners.get('visibilitychange')?.();
      net.killLinks(); // el canal murió en silencio mientras la pestaña dormía
      await advance(1000);
      doc.visibilityState = 'visible';
      listeners.get('visibilitychange')?.();
      await advance(NET_TIMING.resumeGraceMs + 100);
      // Sin esperar a los 6 s del latido.
      expect(guest.s.status).not.toBe('connected');
      await advance(6000);
      expect(guest.s.status).toBe('connected');
      host.s.leave();
      guest.s.leave();
      expect(listeners.size).toBe(0);
    } finally {
      delete (globalThis as { document?: unknown }).document;
    }
  });
});

describe('leave()', () => {
  it('el invitado se va: el anfitrión vuelve a esperar y puede entrar otro', async () => {
    const { host, guest, code } = await pair();
    guest.s.leave();
    expect(guest.s.status).toBe('closed');
    await advance(1000);
    expect(host.of('opponent').at(-1)).toEqual({ info: null });
    expect(host.s.status).toBe('waiting');
    const other = make('Caro');
    const p = other.s.joinRoom(code);
    await advance(1000);
    await p;
    expect(host.s.opponent?.name).toBe('Caro');
    expect(other.starts).toHaveLength(1);
  });

  it('el anfitrión se va: el invitado queda cerrado y se entera', async () => {
    const { host, guest } = await pair();
    host.s.leave();
    await advance(1000);
    expect(guest.of('opponent').at(-1)).toEqual({ info: null });
    expect(guest.s.status).toBe('closed');
    expect(guest.of('error')).toHaveLength(0);
    await advance(1000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('durante createRoom y joinRoom: rechaza y no deja nada vivo', async () => {
    const host = make('Ana');
    const created = host.s.createRoom(TC).catch((e: unknown) => e);
    host.s.leave();
    expect(((await created) as NetError).code).toBe('lost');
    const guest = make('Beto');
    const joined = guest.s.joinRoom('ABCDE').catch((e: unknown) => e);
    await advance(3);
    guest.s.leave();
    expect(((await joined) as NetError).code).toBe('lost');
    await advance(10_000);
    expect(vi.getTimerCount()).toBe(0);
    expect(net.registeredIds()).toEqual([]);
    expect(host.of('error')).toHaveLength(0);
  });

  it('leave() dentro de un listener de status no rompe nada', async () => {
    const host = make('Ana');
    const guest = make('Beto');
    const p = host.s.createRoom(TC);
    await advance(50);
    const code = await p;
    guest.s.events.on('status', ({ status }) => {
      if (status === 'reconnecting') guest.s.leave();
    });
    await settle(guest.s.joinRoom(code));
    net.cut();
    await advance(10_000);
    expect(guest.s.status).toBe('closed');
    host.s.leave();
    await advance(2000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('la sesión se puede reutilizar tras leave()', async () => {
    const { host, guest } = await pair();
    host.s.leave();
    guest.s.leave();
    await advance(1000);
    const p = host.s.createRoom(TIME_CONTROLS.bala);
    await advance(50);
    const code = await p;
    const j = guest.s.joinRoom(code);
    await advance(1000);
    await j;
    expect(guest.starts.at(-1)?.timeControl.id).toBe('bala');
  });
});

describe('rival malicioso', () => {
  /** Canal del extremo `ui` hacia su rival, para inyectar lo que haría un cliente modificado. */
  function rawChannelOf(ui: FakeUi): MemoryChannel {
    const prefix = ui.s.isHost ? 'rdn1-' : 'rdn1g-';
    const transport = net.transports.find((t) => !t.isClosed && t.channels.size > 0 && (t.peerId ?? '').startsWith(prefix));
    const channel = transport ? [...transport.channels][0] : undefined;
    if (!channel) throw new Error('sin canal');
    return channel;
  }

  it('basura, mensajes imposibles y trampas no rompen ni corrompen la partida', async () => {
    const { host, guest } = await pair();
    const evil = guest;
    const victim = host;
    const ch = rawChannelOf(evil);
    const g = victim.gameId;
    const evilColor = evil.color;
    const victimColor = victim.color;
    const junk: unknown[] = [
      'no es json',
      '{"t":"move"',
      '[]',
      'null',
      JSON.stringify({ t: 'move', g, ply: 1, from: 'e2', to: 'e9', clock: 1 }),
      JSON.stringify({ t: 'emote', id: 'x'.repeat(10_000) }),
      'x'.repeat(100_000),
      new Uint8Array(10),
      12345,
      // Tablas aceptadas sin oferta, rendición en nombre de la víctima, «abandono» a su favor.
      JSON.stringify({ t: 'drawAnswer', g, accepted: true }),
      JSON.stringify({ t: 'gameOver', g, winner: evilColor, reason: 'abandon' }),
      JSON.stringify({ t: 'gameOver', g, winner: evilColor, reason: 'checkmate' }),
      JSON.stringify({ t: 'sync', g, moves: [], clocks: { w: 1, b: 1 }, running: null, result: { winner: evilColor, reason: 'resign' }, rematch: false, draw: false, ask: false }),
      JSON.stringify({ t: 'sync', g, moves: [], clocks: { w: 1, b: 1 }, running: null, result: { winner: null, reason: 'agreement' }, rematch: false, draw: false, ask: false }),
      JSON.stringify({ t: 'hello', v: 1, sid: 'otroasiento', epoch: 'otraepoca1', name: 'x', trophies: 1 }),
      JSON.stringify({ t: 'start', g: 'otrapartida', hostColor: 'w', tc: 'bala', startsInMs: 0 }),
    ];
    for (const item of junk) ch.sendRaw(item);
    await advance(500);
    expect(victim.s.status).toBe('connected');
    expect(victim.result).toBeNull();
    expect(victim.of('gameOver')).toHaveLength(0);
    expect(victim.of('drawAnswer')).toHaveLength(0);
    // Su sync falso solo pudo tocar SU reloj (y nunca hacia arriba); el mío y el resultado, intactos.
    expect(victim.clocks[victimColor]).toBe(TC.baseMs);
    expect(victim.clocks[evilColor]).toBeLessThanOrEqual(TC.baseMs);
    expect(victim.of('start')).toHaveLength(1);
    // Un sync que se regala una hora de reloj no cuela.
    ch.sendRaw(JSON.stringify({ t: 'sync', g, moves: [], clocks: { w: 3_600_000, b: 3_600_000 }, running: null, result: null, rematch: false, draw: false, ask: false }));
    await advance(300);
    expect(victim.clocks[evilColor]).toBeLessThanOrEqual(TC.baseMs + 1000);
    expect(victim.clocks[victimColor]).toBe(TC.baseMs);
    expect(victim.of('emote')).toHaveLength(0);

    // Jugada con un reloj inflado: se recorta a lo que tenía más el incremento.
    if (evilColor === 'b') {
      victim.play('e2e4');
      await advance(200);
    }
    const ply = victim.moves.length + 1;
    ch.sendRaw(JSON.stringify({ t: 'move', g, ply, from: 'd7', to: 'd5', clock: 3_000_000 }));
    // Jugada que no le toca (dos seguidas).
    ch.sendRaw(JSON.stringify({ t: 'move', g, ply: ply + 1, from: 'g8', to: 'f6', clock: 1000 }));
    // Jugada de otra partida.
    ch.sendRaw(JSON.stringify({ t: 'move', g: 'otrapartida', ply: ply + 2, from: 'a7', to: 'a6', clock: 1000 }));
    await advance(300);
    const moves = victim.of('move');
    expect(moves).toHaveLength(1);
    expect(moves[0].clockMs).toBeLessThanOrEqual(TC.baseMs + TC.incMs);
    expect(victim.moves).toHaveLength(ply);

    // Inundación de emotes y de cambios de nombre: acotada.
    for (let i = 0; i < 200; i++) {
      ch.sendRaw(JSON.stringify({ t: 'emote', id: 'risa' }));
      ch.sendRaw(JSON.stringify({ t: 'me', name: `n${i}`, trophies: i }));
    }
    await advance(300);
    expect(victim.of('emote').length).toBeLessThanOrEqual(6);
    expect(victim.of('opponent').length).toBeLessThanOrEqual(3);
    expect(victim.s.status).toBe('connected');
  });
});
