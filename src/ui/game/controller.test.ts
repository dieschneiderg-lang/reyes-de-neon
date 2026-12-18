import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileStore } from '../../meta';
import { MemoryNetwork, NetSession, type StartInfo } from '../../net';
import { Emitter } from '../../shared/emitter';
import { SILENT_AUDIO, type AudioPort, type SfxId } from '../../shared/sfx';
import { TIME_CONTROLS, uciToMove, type Color, type MoveInput, type MoveRecord } from '../../shared/types';
import type { Highlights, InteractionConfig, StageEvents } from '../../stage';
import {
  BOT_FALLBACK_TEXT,
  BOT_INTRO_MS,
  BOT_LOADING_TEXT,
  BOT_READY_TEXT,
  botFallbackLevel,
  botStatusTexts,
  GameController,
  REMOTE_FLAG_GRACE_MS,
  type BotLoadStatus,
  type BotPort,
  type BotRequest,
  type StagePort,
} from './controller';

// ── Dobles ───────────────────────────────────────────────────────────────────

class FakeStage implements StagePort {
  readonly events = new Emitter<StageEvents>();
  played: MoveRecord[] = [];
  interaction: InteractionConfig | null = null;
  highlights: Highlights = {};
  fen = '';
  orientation: Color = 'w';
  setPositionFromFen(fen: string): void {
    this.fen = fen;
  }
  setOrientation(color: Color): void {
    this.orientation = color;
  }
  setInteraction(cfg: InteractionConfig): void {
    this.interaction = cfg;
  }
  setHighlights(h: Highlights): void {
    this.highlights = { ...this.highlights, ...h };
  }
  clearSelection(): void {}
  playMove(record: MoveRecord): Promise<void> {
    this.played.push(record);
    return Promise.resolve();
  }
  tap(from: string, to: string, premove = false): void {
    const m = uciToMove(from + to) as MoveInput;
    this.events.emit('moveIntent', { from: m.from, to: m.to, premove });
  }
}

class RecordingAudio implements AudioPort {
  sounds: SfxId[] = [];
  moods: string[] = [];
  play(id: SfxId): void {
    this.sounds.push(id);
  }
  setMood(m: string): void {
    this.moods.push(m);
  }
}

/** Bot de guion: contesta en el acto con las jugadas que se le dan. */
class ScriptBot implements BotPort {
  requests: BotRequest[] = [];
  disposed = false;
  constructor(private readonly script: string[]) {}
  think(req: BotRequest): Promise<{ move: MoveInput }> {
    this.requests.push(req);
    const uci = this.script.shift();
    if (!uci) return new Promise(() => undefined);
    return Promise.resolve({ move: uciToMove(uci) as MoveInput });
  }
  cancel(): void {}
  dispose(): void {
    this.disposed = true;
  }
}

function memoryStore(): ProfileStore {
  return new ProfileStore({ storage: null, random: () => 0.5 });
}

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

function botGame(opts: { color: Color; script: string[]; startFen?: string; tc?: 'bala' | 'turbo' | 'blitz' }) {
  const stage = new FakeStage();
  const audio = new RecordingAudio();
  const store = memoryStore();
  const bot = new ScriptBot(opts.script);
  const applySpy = vi.spyOn(store, 'applyMatch');
  const ctl = new GameController({
    setup: { mode: 'bot', level: 1, timeControl: opts.tc ?? 'turbo', color: opts.color },
    stage,
    audio,
    store,
    createBot: () => bot,
    startFen: opts.startFen,
    random: () => 0.99,
  });
  return { ctl, stage, audio, store, bot, applySpy };
}

// ── Contra el bot ────────────────────────────────────────────────────────────

describe('GameController contra el bot', () => {
  it('nivel 5 (Stockfish): pasa el nivel a la fábrica y avisa de la carga, de que está listo y del plan B', async () => {
    let status: BotLoadStatus = 'loading';
    const listeners = new Set<(s: BotLoadStatus) => void>();
    const setStatus = (s: BotLoadStatus): void => {
      status = s;
      for (const l of listeners) l(s);
    };
    const bot: BotPort & { level?: number } = {
      think: () => new Promise(() => undefined),
      cancel() {},
      dispose() {},
      onStatus(l) {
        listeners.add(l);
        l(status);
        return () => listeners.delete(l);
      },
    };
    const notices: string[] = [];
    let factoryLevel = 0;
    const ctl = new GameController({
      setup: { mode: 'bot', level: 5, timeControl: 'turbo', color: 'w' },
      stage: new FakeStage(),
      audio: new RecordingAudio(),
      store: memoryStore(),
      createBot: (level) => {
        factoryLevel = level;
        return bot;
      },
    });
    ctl.events.on('notice', ({ text }) => notices.push(text));
    expect(factoryLevel).toBe(5);
    expect(ctl.opponent.value.name).toBe('Oráculo');
    expect(ctl.botStatus.value).toBe('loading');
    await advance(1000);
    expect(notices).toEqual([BOT_LOADING_TEXT]);
    setStatus('ready');
    await advance(10);
    expect(notices).toEqual([BOT_LOADING_TEXT, BOT_READY_TEXT]);
    setStatus('fallback');
    setStatus('fallback');
    await advance(10);
    expect(notices).toEqual([BOT_LOADING_TEXT, BOT_READY_TEXT, BOT_FALLBACK_TEXT]);
    expect(ctl.botStatus.value).toBe('fallback');
    ctl.destroy();
    expect(listeners.size).toBe(0);
  });

  it('nivel 5 con Stockfish en caché: sin aviso de carga si está listo enseguida', async () => {
    let listener: ((s: BotLoadStatus) => void) | null = null;
    const bot: BotPort = {
      think: () => new Promise(() => undefined),
      cancel() {},
      dispose() {},
      onStatus(l) {
        listener = l;
        l('loading');
        return () => (listener = null);
      },
    };
    const notices: string[] = [];
    const ctl = new GameController({
      setup: { mode: 'bot', level: 5, timeControl: 'turbo', color: 'w' },
      stage: new FakeStage(),
      audio: new RecordingAudio(),
      store: memoryStore(),
      createBot: () => bot,
    });
    ctl.events.on('notice', ({ text }) => notices.push(text));
    await advance(100);
    listener!('ready');
    await advance(2000);
    expect(notices).toEqual([]);
    ctl.destroy();
  });

  it('juega una partida completa hasta el mate y aplica los premios una sola vez', async () => {
    const { ctl, stage, audio, bot, applySpy, store } = botGame({ color: 'b', script: ['f2f3', 'g2g4'] });
    expect(ctl.phase.value).toBe('intro');
    expect(ctl.opponent.value.name).toBe('Peón');
    expect(stage.orientation).toBe('b');
    await advance(BOT_INTRO_MS + 100);
    expect(ctl.phase.value).toBe('playing');
    expect(audio.sounds).toContain('countdown-tick');
    expect(audio.sounds).toContain('countdown-go');
    // El bot (blancas) abre en cuanto arranca.
    await advance(10);
    expect(stage.played.map((r) => r.uci)).toEqual(['f2f3']);
    expect(stage.interaction?.color).toBe('b');
    stage.tap('e7', 'e5');
    await advance(10);
    expect(stage.played.map((r) => r.uci)).toEqual(['f2f3', 'e7e5', 'g2g4']);
    expect(bot.requests[1].moves).toEqual(['f2f3', 'e7e5']);
    stage.tap('d8', 'h4');
    await advance(10);
    expect(ctl.phase.value).toBe('over');
    expect(ctl.result.value).toEqual({ winner: 'b', reason: 'checkmate' });
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(applySpy.mock.calls[0][0]).toMatchObject({ mode: 'bot', botLevel: 1, outcome: 'win', reason: 'checkmate', plies: 4 });
    expect(ctl.rewards.value?.trophiesDelta).toBeGreaterThan(0);
    expect(store.get().stats.wins).toBe(1);
    expect(audio.moods).toContain('victory');
    expect(audio.sounds).toContain('victory');
    expect(ctl.myTactics.value.length).toBeGreaterThan(0);
    // Destruir después no vuelve a aplicar nada.
    ctl.destroy();
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(bot.disposed).toBe(true);
    expect(audio.moods.at(-1)).toBe('menu');
  });

  it('coronación: abre el selector y corona con la pieza elegida', async () => {
    const { ctl, stage } = botGame({ color: 'w', script: [], startFen: '8/P5k1/8/8/8/8/6K1/8 w - - 0 1' });
    await advance(BOT_INTRO_MS + 100);
    stage.tap('a7', 'a8');
    expect(ctl.promotion.value).toEqual({ from: 'a7', to: 'a8' });
    expect(stage.interaction?.color).toBeNull();
    expect(stage.played).toHaveLength(0);
    ctl.choosePromotion('n');
    expect(stage.played.at(-1)?.uci).toBe('a7a8n');
    expect(ctl.promotion.value).toBeNull();
  });

  it('cancelar la coronación no juega nada', async () => {
    const { ctl, stage } = botGame({ color: 'w', script: [], startFen: '8/P5k1/8/8/8/8/6K1/8 w - - 0 1' });
    await advance(BOT_INTRO_MS + 100);
    stage.tap('a7', 'a8');
    ctl.choosePromotion(null);
    expect(stage.played).toHaveLength(0);
    expect(stage.interaction?.color).toBe('w');
  });

  it('prejugada: se marca, se dispara al contestar el bot y se puede cancelar', async () => {
    const stage = new FakeStage();
    const audio = new RecordingAudio();
    let release: ((m: { move: MoveInput }) => void) | null = null;
    const bot: BotPort = {
      think: () => new Promise((r) => (release = r)),
      cancel() {},
      dispose() {},
    };
    const ctl = new GameController({
      setup: { mode: 'bot', level: 2, timeControl: 'turbo', color: 'w' },
      stage,
      audio,
      store: memoryStore(),
      createBot: () => bot,
    });
    await advance(BOT_INTRO_MS + 100);
    stage.tap('e2', 'e4');
    expect(stage.interaction?.color).toBeNull();
    expect(stage.interaction?.premoveFor).toBe('w');
    // Premove, cancelación tocando otra vez y premove de nuevo.
    stage.tap('g1', 'f3', true);
    expect(stage.highlights.premove).toEqual({ from: 'g1', to: 'f3' });
    stage.tap('g1', 'f3', true);
    expect(stage.highlights.premove).toBeNull();
    stage.tap('g1', 'f3', true);
    stage.events.emit('premoveCancel', {});
    expect(stage.highlights.premove).toBeNull();
    stage.tap('g1', 'f3', true);
    expect(ctl.snapshot.value.premove.w).toEqual({ from: 'g1', to: 'f3' });
    release!({ move: { from: 'e7', to: 'e5' } });
    await advance(10);
    expect(stage.played.map((r) => r.uci)).toEqual(['e2e4', 'e7e5', 'g1f3']);
    expect(audio.sounds).toContain('premove-fire');
    expect(stage.highlights.premove).toBeNull();
    ctl.destroy();
  });

  it('caída de bandera: pierdes por tiempo y suena la bandera', async () => {
    const { ctl, audio, applySpy } = botGame({ color: 'w', script: [], tc: 'bala' });
    await advance(BOT_INTRO_MS + 100);
    await advance(50_000);
    expect(audio.sounds).toContain('tick-low');
    expect(audio.sounds).toContain('frenzy-start');
    expect(audio.moods).toContain('frenzy');
    await advance(11_000);
    expect(ctl.result.value).toEqual({ winner: 'b', reason: 'timeout' });
    expect(audio.sounds).toContain('flag');
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(applySpy.mock.calls[0][0].outcome).toBe('loss');
    ctl.destroy();
  });

  it('rendición y revancha con los colores cambiados', async () => {
    const { ctl, stage, applySpy } = botGame({ color: 'w', script: [] });
    await advance(BOT_INTRO_MS + 100);
    ctl.resign();
    expect(ctl.result.value).toEqual({ winner: 'b', reason: 'resign' });
    expect(applySpy).toHaveBeenCalledTimes(1);
    ctl.requestRematch();
    expect(ctl.phase.value).toBe('intro');
    expect(ctl.myColor.value).toBe('b');
    expect(stage.orientation).toBe('b');
    expect(ctl.result.value).toBeNull();
    ctl.destroy();
  });

  it('salir a media partida contra el bot cuenta como rendición', async () => {
    const { ctl, applySpy } = botGame({ color: 'w', script: [] });
    await advance(BOT_INTRO_MS + 100);
    ctl.destroy();
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(applySpy.mock.calls[0][0]).toMatchObject({ outcome: 'loss', reason: 'resign' });
  });

  it('salir durante la intro contra el bot no cuenta', async () => {
    const { ctl, applySpy } = botGame({ color: 'w', script: [] });
    await advance(500);
    ctl.destroy();
    expect(applySpy).not.toHaveBeenCalled();
  });

  it('el gancho de pruebas juega UCI y lista jugadas legales', async () => {
    const { ctl } = botGame({ color: 'w', script: [] });
    await advance(BOT_INTRO_MS + 100);
    expect(ctl.legalUcis()).toHaveLength(20);
    expect(ctl.tryUci('e2e5')).toBe(false);
    expect(ctl.tryUci('e2e4')).toBe(true);
    expect(ctl.tryUci('d2d4')).toBe(false); // no es tu turno
    ctl.destroy();
  });
});

// ── Online ───────────────────────────────────────────────────────────────────

const OPENING = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];

interface Side {
  session: NetSession;
  start: StartInfo;
  stage: FakeStage;
  audio: RecordingAudio;
  store: ProfileStore;
  ctl: GameController;
}

async function onlinePair(): Promise<{ host: Side; guest: Side; net: MemoryNetwork }> {
  const net = new MemoryNetwork({ latencyMs: 20 });
  let seed = 7;
  const rng = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const hs = new NetSession({ me: { name: 'Ana', trophies: 100 }, transport: net.factory, rng });
  const gs = new NetSession({ me: { name: 'Beto', trophies: 100 }, transport: net.factory, rng });
  const starts = new Map<NetSession, { info: StartInfo; at: number }>();
  for (const s of [hs, gs]) s.events.on('start', (info) => (starts.has(s) ? undefined : starts.set(s, { info, at: Date.now() })));
  const created = hs.createRoom(TIME_CONTROLS.turbo);
  await advance(100);
  const code = await created;
  const joined = gs.joinRoom(code);
  for (let i = 0; i < 100 && (!starts.has(hs) || !starts.has(gs)); i++) await advance(100);
  await joined;
  const make = (session: NetSession): Side => {
    const s = starts.get(session);
    if (!s) throw new Error('sin start');
    const stage = new FakeStage();
    const audio = new RecordingAudio();
    const store = memoryStore();
    const ctl = new GameController({ setup: { mode: 'online', session, start: s.info, receivedAt: s.at }, stage, audio, store });
    return { session, start: s.info, stage, audio, store, ctl };
  };
  const host = make(hs);
  const guest = make(gs);
  await advance(3_200);
  return { host, guest, net };
}

function byColor(a: Side, b: Side, color: Color): Side {
  return a.ctl.myColor.value === color ? a : b;
}

describe('GameController: bots intermedios y ritmos largos', () => {
  it('ritmo largo: la petición al bot lleva pace long; el plan B del nivel 7 cuenta como el Caballo', async () => {
    const reqs: BotRequest[] = [];
    let listener: ((s: BotLoadStatus) => void) | null = null;
    const bot: BotPort = {
      think: (req) => {
        reqs.push(req);
        return new Promise(() => undefined);
      },
      cancel() {},
      dispose() {},
      onStatus(l) {
        listener = l;
        l('loading');
        return () => (listener = null);
      },
    };
    const store = memoryStore();
    const notices: string[] = [];
    const ctl = new GameController({
      setup: { mode: 'bot', level: 7, timeControl: 'rapida15', color: 'b' },
      stage: new FakeStage(),
      audio: new RecordingAudio(),
      store,
      createBot: () => bot,
    });
    ctl.events.on('notice', ({ text }) => notices.push(text));
    expect(ctl.opponent.value.name).toBe('Centinela');
    expect(ctl.opponent.value.rating).toBe(1600);
    (listener as ((s: BotLoadStatus) => void) | null)?.('fallback');
    await advance(3000);
    expect(reqs[0]?.pace).toBe('long');
    expect(reqs[0]?.level).toBe(7);
    expect(notices.some((t) => /no pudo cargar: juega el Caballo/.test(t))).toBe(true);
    ctl.resign();
    await advance(10);
    const h = store.get().history[0];
    expect(h.botLevel).toBe(7);
    expect(h.timeControl).toBe('rapida15');
    expect(h.color).toBeUndefined(); // el color solo se guarda junto a las jugadas
    // El bot no llegó a mover: sin jugadas no hay nada que guardar para el análisis.
    expect(h.moves).toBeUndefined();
    expect(botStatusTexts(7).ready).toMatch(/1600/);
    expect(botFallbackLevel(10)).toBe(3);
    expect(botFallbackLevel(3)).toBeNull();
    ctl.destroy();
  });
});

describe('GameController online', () => {
  it('juegan los dos hasta el mate y cada uno apunta su resultado', async () => {
    const { host, guest } = await onlinePair();
    expect(host.ctl.phase.value).toBe('playing');
    expect(guest.ctl.phase.value).toBe('playing');
    expect(host.ctl.myColor.value).not.toBe(guest.ctl.myColor.value);
    for (let i = 0; i < OPENING.length; i++) {
      const side = byColor(host, guest, i % 2 === 0 ? 'w' : 'b');
      expect(side.ctl.tryUci(OPENING[i])).toBe(true);
      await advance(200);
    }
    const black = byColor(host, guest, 'b');
    const white = byColor(host, guest, 'w');
    expect(black.ctl.result.value).toEqual({ winner: 'b', reason: 'checkmate' });
    expect(white.ctl.result.value).toEqual({ winner: 'b', reason: 'checkmate' });
    expect(black.store.get().stats.wins).toBe(1);
    expect(white.store.get().stats.losses).toBe(1);
    host.ctl.destroy();
    guest.ctl.destroy();
  });

  it('Elo: tras el mate el ganador sube y el perdedor baja; la revancha usa el Elo nuevo y no cuenta doble', async () => {
    const { host, guest } = await onlinePair();
    for (let i = 0; i < OPENING.length; i++) {
      byColor(host, guest, i % 2 === 0 ? 'w' : 'b').ctl.tryUci(OPENING[i]);
      await advance(200);
    }
    const winner = byColor(host, guest, 'b');
    const loser = byColor(host, guest, 'w');
    const up = winner.ctl.rewards.value?.elo;
    const down = loser.ctl.rewards.value?.elo;
    expect(up && up.delta > 0).toBe(true);
    expect(down && down.delta < 0).toBe(true);
    expect(winner.store.get().elo.games).toBe(1);
    expect(loser.store.get().elo.games).toBe(1);
    // Cada uno avisa al otro de su Elo nuevo (para la revancha).
    await advance(1_500);
    winner.ctl.requestRematch();
    await advance(200);
    loser.ctl.requestRematch();
    await advance(300);
    expect(winner.ctl.opponent.value.rating).toBe(down?.after);
    expect(loser.ctl.opponent.value.rating).toBe(up?.after);
    // La revancha no vuelve a aplicar la partida anterior: nada cambia hasta que acabe la nueva.
    await advance(3_200);
    expect(winner.store.get().elo.games).toBe(1);
    expect(loser.store.get().elo.games).toBe(1);
    expect(winner.store.get().history).toHaveLength(1);
    host.ctl.destroy();
    guest.ctl.destroy();
  });

  it('tablas acordadas', async () => {
    const { host, guest } = await onlinePair();
    host.ctl.offerDraw();
    expect(host.ctl.drawState.value).toBe('sent');
    await advance(200);
    expect(guest.ctl.drawState.value).toBe('received');
    expect(guest.audio.sounds).toContain('draw-offer');
    guest.ctl.answerDraw(true);
    await advance(200);
    expect(guest.ctl.result.value).toEqual({ winner: null, reason: 'agreement' });
    expect(host.ctl.result.value).toEqual({ winner: null, reason: 'agreement' });
    expect(host.store.get().stats.draws).toBe(1);
    expect(guest.store.get().stats.draws).toBe(1);
    host.ctl.destroy();
    guest.ctl.destroy();
  });

  it('tablas rechazadas: la partida sigue', async () => {
    const { host, guest } = await onlinePair();
    const notices: string[] = [];
    host.ctl.events.on('notice', ({ text }) => notices.push(text));
    host.ctl.offerDraw();
    await advance(200);
    guest.ctl.answerDraw(false);
    await advance(200);
    expect(host.ctl.drawState.value).toBe('none');
    expect(host.ctl.phase.value).toBe('playing');
    expect(notices.length).toBe(1);
    host.ctl.destroy();
    guest.ctl.destroy();
  });

  it('rendición y revancha con colores cambiados', async () => {
    const { host, guest } = await onlinePair();
    const hostColor = host.ctl.myColor.value;
    host.ctl.resign();
    await advance(200);
    expect(guest.ctl.result.value).toEqual({ winner: guest.ctl.myColor.value, reason: 'resign' });
    expect(host.store.get().stats.losses).toBe(1);
    expect(guest.store.get().stats.wins).toBe(1);
    guest.ctl.requestRematch();
    expect(guest.ctl.rematch.value).toBe('sent');
    await advance(200);
    expect(host.ctl.rematch.value).toBe('received');
    host.ctl.requestRematch();
    await advance(300);
    expect(host.ctl.phase.value).toBe('intro');
    expect(guest.ctl.phase.value).toBe('intro');
    expect(host.ctl.myColor.value).toBe(hostColor === 'w' ? 'b' : 'w');
    await advance(3_200);
    expect(host.ctl.phase.value).toBe('playing');
    const white = byColor(host, guest, 'w');
    expect(white.ctl.tryUci('e2e4')).toBe(true);
    await advance(200);
    expect(byColor(host, guest, 'b').ctl.snapshot.value.ply).toBe(1);
    host.ctl.destroy();
    guest.ctl.destroy();
  });

  it('una jugada remota ilegal no rompe nada y pide comprobar la conexión', async () => {
    const { host, guest } = await onlinePair();
    const white = byColor(host, guest, 'w');
    const black = byColor(host, guest, 'b');
    const spy = vi.spyOn(black.session, 'checkConnection');
    black.session.events.emit('move', { move: { from: 'e2', to: 'e5' }, ply: 1, clockMs: 100_000 });
    expect(black.ctl.snapshot.value.ply).toBe(0);
    expect(spy).toHaveBeenCalledTimes(1);
    // Descuadrada: ply equivocado.
    black.session.events.emit('move', { move: { from: 'e2', to: 'e4' }, ply: 3, clockMs: 100_000 });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(black.ctl.phase.value).toBe('playing');
    // Y la partida sigue con normalidad.
    expect(white.ctl.tryUci('e2e4')).toBe(true);
    await advance(200);
    expect(black.ctl.snapshot.value.ply).toBe(1);
    host.ctl.destroy();
    guest.ctl.destroy();
  });

  it('resync válido: adopta jugadas y relojes', async () => {
    const { host, guest } = await onlinePair();
    const black = byColor(host, guest, 'b');
    black.session.events.emit('resync', {
      moves: ['e2e4', 'e7e5', 'g1f3'],
      clocks: { w: 90_000, b: 80_000 },
      running: 'b',
      result: null,
    });
    const s = black.ctl.snapshot.value;
    expect(s.ply).toBe(3);
    expect(s.turn).toBe('b');
    expect(Math.round(s.clocks.w / 1000)).toBe(90);
    expect(black.stage.fen.startsWith('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2')).toBe(true);
    expect(black.ctl.phase.value).toBe('playing');
    expect(black.ctl.tryUci('b8c6')).toBe(true);
    host.ctl.destroy();
    guest.ctl.destroy();
  });

  it('resync inválido: se trata como abandono del rival', async () => {
    const { host, guest } = await onlinePair();
    const black = byColor(host, guest, 'b');
    black.session.events.emit('resync', { moves: ['e2e4', 'e2e4'], clocks: { w: 1, b: 1 }, running: 'w', result: null });
    expect(black.ctl.result.value).toEqual({ winner: 'b', reason: 'abandon' });
    expect(black.store.get().stats.wins).toBe(1);
    host.ctl.destroy();
    guest.ctl.destroy();
  });

  it('salir a media partida online: te rindes y el rival gana', async () => {
    const { host, guest } = await onlinePair();
    const leaveSpy = vi.spyOn(host.session, 'leave');
    host.ctl.destroy();
    expect(leaveSpy).toHaveBeenCalled();
    expect(host.store.get().stats.losses).toBe(1);
    await advance(500);
    expect(guest.ctl.result.value?.winner).toBe(guest.ctl.myColor.value);
    guest.ctl.destroy();
  });

  it('caída de bandera online: el dueño del reloj la declara y el rival da margen de gracia', async () => {
    const { host, guest, net } = await onlinePair();
    const white = byColor(host, guest, 'w');
    const black = byColor(host, guest, 'b');
    // Se pierde el aviso de bandera: el blanco tiene que decidir por su cuenta, con margen.
    net.tap = (frame) => (frame.includes('"t":"gameOver"') ? null : frame);
    expect(white.ctl.tryUci('e2e4')).toBe(true);
    await advance(120_000 + 300);
    expect(black.ctl.result.value).toEqual({ winner: 'w', reason: 'timeout' });
    expect(white.ctl.phase.value).toBe('playing');
    await advance(REMOTE_FLAG_GRACE_MS);
    expect(white.ctl.result.value).toEqual({ winner: 'w', reason: 'timeout' });
    expect(SILENT_AUDIO).toBeDefined();
    host.ctl.destroy();
    guest.ctl.destroy();
  });

  it('el rival se va a media partida: ganas por abandono', async () => {
    const { host, guest } = await onlinePair();
    guest.session.leave();
    await advance(500);
    expect(host.ctl.result.value).toEqual({ winner: host.ctl.myColor.value, reason: 'abandon' });
    expect(host.audio.sounds).toContain('opponent-left');
    host.ctl.destroy();
    guest.ctl.destroy();
  });
});
