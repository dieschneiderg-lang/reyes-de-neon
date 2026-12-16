/**
 * Página de prueba del módulo de red. Crea una NetSession, lleva una partida mínima (lista de
 * jugadas, relojes y resultado, sin reglas de ajedrez) y lo expone todo en `window.rdn` para
 * probarla a mano o desde Playwright.
 */
import { NetSession, parseRoomFromUrl, roomLink } from '../../src/net';
import type { LocalGameState, NetEvents } from '../../src/net';
import { TIME_CONTROLS, moveToUci, opposite, uciToMove } from '../../src/shared/types';
import type { Color, GameResult } from '../../src/shared/types';

interface LogEntry {
  t: number;
  type: keyof NetEvents;
  payload: unknown;
}

const log: LogEntry[] = [];
const game = {
  gameId: null as string | null,
  color: 'w' as Color,
  moves: [] as string[],
  clocks: { w: 0, b: 0 } as Record<Color, number>,
  result: null as GameResult | null,
};

const params = new URLSearchParams(location.search);
const net = new NetSession({ me: { name: params.get('name') ?? 'Dev', trophies: Number(params.get('trophies') ?? 0) } });

function state(): LocalGameState {
  const toMove: Color = game.moves.length % 2 === 0 ? 'w' : 'b';
  return {
    gameId: game.gameId,
    moves: game.moves.slice(),
    clocks: { ...game.clocks },
    running: game.result || !game.gameId ? null : toMove,
    result: game.result,
  };
}
net.setStateProvider(state);

const types: Array<keyof NetEvents> = [
  'status', 'error', 'opponent', 'start', 'move', 'emote', 'resign', 'drawOffer', 'drawAnswer',
  'gameOver', 'rematchOffer', 'rematchDeclined', 'latency', 'resync',
];
for (const type of types) {
  net.events.on(type, (payload) => {
    log.push({ t: Date.now(), type, payload });
    render();
  });
}
net.events.on('start', (info) => {
  game.gameId = info.gameId;
  game.color = info.youAre;
  game.moves = [];
  game.clocks = { w: info.timeControl.baseMs, b: info.timeControl.baseMs };
  game.result = null;
});
net.events.on('move', ({ move, clockMs }) => {
  game.moves.push(moveToUci(move));
  game.clocks[opposite(game.color)] = clockMs;
});
net.events.on('resync', (e) => {
  game.moves = e.moves.slice();
  game.clocks = { ...e.clocks };
  game.result = e.result;
});
net.events.on('resign', () => (game.result = { winner: game.color, reason: 'resign' }));
net.events.on('gameOver', ({ result }) => (game.result = result));
net.events.on('drawAnswer', ({ accepted }) => {
  if (accepted) game.result = { winner: null, reason: 'agreement' };
});

const rdn = {
  net,
  log,
  game,
  state,
  async create(tc: keyof typeof TIME_CONTROLS = 'turbo'): Promise<string> {
    const code = await net.createRoom(TIME_CONTROLS[tc]);
    const link = roomLink(code, location.href);
    const el = document.getElementById('link');
    if (el) el.textContent = link;
    return code;
  },
  join(code: string): Promise<void> {
    return net.joinRoom(code);
  },
  /** Juega una jugada propia (sin validar reglas). Devuelve false si no te toca. */
  play(uci: string, clockMs?: number): boolean {
    const move = uciToMove(uci);
    const toMove: Color = game.moves.length % 2 === 0 ? 'w' : 'b';
    if (!move || toMove !== game.color || game.result) return false;
    const clock = clockMs ?? Math.max(0, game.clocks[game.color] - 700);
    game.moves.push(uci);
    game.clocks[game.color] = clock;
    net.sendMove(move, game.moves.length, clock);
    render();
    return true;
  },
  resign(): void {
    game.result = { winner: opposite(game.color), reason: 'resign' };
    net.resign();
  },
  count(type: keyof NetEvents): number {
    return log.filter((e) => e.type === type).length;
  },
};
(window as unknown as { rdn: typeof rdn; net: NetSession }).rdn = rdn;
(window as unknown as { net: NetSession }).net = net;

function render(): void {
  const st = document.getElementById('state');
  if (st) {
    st.textContent = JSON.stringify(
      { status: net.status, room: net.roomCode, host: net.isHost, rtt: net.latencyMs, opponent: net.opponent, ...state(), color: game.color },
      null,
      1,
    );
  }
  const lg = document.getElementById('log');
  if (lg) lg.textContent = log.slice(-30).map((e) => `${e.type} ${JSON.stringify(e.payload)}`).join('\n');
}

function on(id: string, fn: () => void): void {
  document.getElementById(id)?.addEventListener('click', fn);
}
const input = (id: string): string => (document.getElementById(id) as HTMLInputElement | null)?.value ?? '';
on('create', () => void rdn.create().catch(() => undefined));
on('join', () => void rdn.join(input('code')).catch(() => undefined));
on('leave', () => net.leave());
on('move', () => rdn.play(input('uci').trim()));
on('emote', () => net.sendEmote('gg'));
on('resign', () => rdn.resign());
on('draw', () => net.offerDraw());
on('rematch', () => net.offerRematch());

const fromUrl = parseRoomFromUrl(location.href);
if (fromUrl && params.get('autojoin') !== '0') void rdn.join(fromUrl).catch(() => undefined);
render();
