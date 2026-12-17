import { describe, expect, it } from 'vitest';
import { START_FEN } from '../shared/types';
import { positionCommand, StockfishEngine, stockfishMoveTime, type StockfishStatus, type ThinkingEngine } from './stockfish';
import type { BotThinkRequest, BotThinkResult } from './think';

type Mode = 'ok' | 'silent' | 'hang' | 'error' | 'illegal';

/** Worker de mentira que habla UCI como Stockfish (respuestas asíncronas, como uno de verdad). */
class FakeStockfish {
  onmessage: ((e: MessageEvent<unknown>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly commands: string[] = [];
  terminated = false;
  private searching: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly mode: Mode = 'ok',
    private readonly best: (position: string) => string = () => 'e2e4',
    private readonly searchMs = 5,
  ) {
    if (mode === 'error') {
      setTimeout(() => this.onerror?.({ message: 'no carga', preventDefault() {} } as unknown as ErrorEvent), 1);
    }
  }

  postMessage(cmd: string): void {
    this.commands.push(cmd);
    if (this.terminated || this.mode === 'silent' || this.mode === 'error') return;
    if (cmd === 'uci') this.reply('id name Fake\nuciok');
    else if (cmd === 'isready') this.reply('readyok');
    else if (cmd.startsWith('go')) {
      if (this.mode === 'hang') return;
      const position = [...this.commands].reverse().find((c) => c.startsWith('position')) ?? '';
      const move = this.mode === 'illegal' ? 'a1a8' : this.best(position);
      this.searching = setTimeout(() => {
        this.searching = null;
        this.reply('info depth 14 seldepth 20 multipv 1 score cp 37 nodes 123456 nps 1000 pv ' + move);
        this.reply(`bestmove ${move}`);
      }, this.searchMs);
    } else if (cmd === 'stop' && this.searching) {
      clearTimeout(this.searching);
      this.searching = null;
      this.reply('bestmove h2h3');
    }
  }

  terminate(): void {
    this.terminated = true;
    if (this.searching) clearTimeout(this.searching);
  }

  private reply(text: string): void {
    setTimeout(() => {
      if (!this.terminated) this.onmessage?.({ data: text } as MessageEvent<unknown>);
    }, 0);
  }
}

/** Motor de plan B de mentira: contesta d2d4 (o lo que toque) y apunta lo que le piden. */
class FakeFallback implements ThinkingEngine {
  readonly requests: BotThinkRequest[] = [];
  cancelled = 0;
  disposed = false;
  think(req: BotThinkRequest): Promise<BotThinkResult> {
    this.requests.push(req);
    const uci = req.moves.length === 0 ? 'd2d4' : 'g1f3';
    return Promise.resolve({
      move: { from: uci.slice(0, 2), to: uci.slice(2, 4) } as BotThinkResult['move'],
      uci,
      scoreCp: 0,
      mateIn: null,
      depth: 1,
      nodes: 1,
      searchMs: 1,
      elapsedMs: 1,
    });
  }
  cancel(): void {
    this.cancelled++;
  }
  dispose(): void {
    this.disposed = true;
  }
}

const asWorker = (w: FakeStockfish): Worker => w as unknown as Worker;
const req = (moves: string[], extra: Partial<BotThinkRequest> = {}): BotThinkRequest => ({ moves, level: 5, clockMs: 120_000, incMs: 1000, ...extra });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setup(mode: Mode = 'ok', best?: (p: string) => string, searchMs?: number) {
  const worker = new FakeStockfish(mode, best, searchMs);
  const fallback = new FakeFallback();
  const statuses: StockfishStatus[] = [];
  const engine = new StockfishEngine({
    createWorker: () => asWorker(worker),
    createFallback: () => fallback,
    loadTimeoutMs: 60,
    hangGraceMs: 60,
    maxMoveMs: 20,
  });
  engine.onStatus((s) => statuses.push(s));
  return { worker, fallback, engine, statuses };
}

describe('Stockfish: comandos UCI', () => {
  it('position con y sin jugadas, y desde FEN', () => {
    expect(positionCommand({ moves: [] })).toBe('position startpos');
    expect(positionCommand({ moves: ['e2e4', 'e7e5'] })).toBe('position startpos moves e2e4 e7e5');
    expect(positionCommand({ moves: ['e2e4'], startFen: START_FEN })).toBe(`position fen ${START_FEN} moves e2e4`);
  });

  it('movetime según el reloj, con tope y nunca absurdo', () => {
    expect(stockfishMoveTime(180_000, 2000)).toBe(1200);
    expect(stockfishMoveTime(60_000, 0)).toBeLessThanOrEqual(1200);
    expect(stockfishMoveTime(60_000, 0)).toBeGreaterThan(500);
    expect(stockfishMoveTime(3000, 0)).toBeLessThan(80);
    expect(stockfishMoveTime(500, 0)).toBeGreaterThanOrEqual(10);
    expect(stockfishMoveTime(NaN, NaN)).toBeGreaterThanOrEqual(10);
  });
});

describe('Stockfish: protocolo', () => {
  it('arranca (uci → Hash 16 → isready), busca y devuelve la jugada con su valoración', async () => {
    const { worker, engine, statuses, fallback } = setup('ok', (p) => (p.endsWith('e7e5') ? 'g1f3' : 'e2e4'));
    const r = await engine.think(req(['e2e4', 'e7e5']));
    expect(r.uci).toBe('g1f3');
    expect(r.move).toEqual({ from: 'g1', to: 'f3' });
    expect(r.scoreCp).toBe(37);
    expect(r.depth).toBe(14);
    expect(r.nodes).toBe(123456);
    expect(statuses).toEqual(['loading', 'ready']);
    expect(engine.usingFallback).toBe(false);
    expect(fallback.requests).toHaveLength(0);
    const c = worker.commands;
    expect(c.slice(0, 3)).toEqual(['uci', 'setoption name Hash value 16', 'isready']);
    expect(c).toContain('position startpos moves e2e4 e7e5');
    expect(c.find((x) => x.startsWith('go'))).toMatch(/^go movetime \d+$/);
    expect(c.some((x) => /Skill Level/.test(x))).toBe(false);
    engine.dispose();
    expect(worker.terminated).toBe(true);
  });

  it('desde FEN usa position fen y valida contra esa posición', async () => {
    const fen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
    const { worker, engine } = setup('ok', () => 'a1a8');
    const r = await engine.think(req([], { startFen: fen }));
    expect(r.uci).toBe('a1a8');
    expect(worker.commands).toContain(`position fen ${fen}`);
    engine.dispose();
  });

  it('ucinewgame solo cuando la partida no continúa la anterior', async () => {
    const { worker, engine } = setup('ok', (p) => (p === 'position startpos' ? 'e2e4' : p.endsWith('e7e5') ? 'g1f3' : 'd2d4'));
    await engine.think(req([]));
    await engine.think(req(['e2e4', 'e7e5']));
    await engine.think(req([]));
    expect(worker.commands.filter((c) => c === 'ucinewgame')).toHaveLength(2);
    engine.dispose();
  });

  it('cancelar rechaza con AbortError, manda stop e ignora el bestmove viejo', async () => {
    const { worker, engine } = setup('ok', (p) => (p.endsWith('d7d5') ? 'c2c4' : 'e2e4'), 40);
    await sleep(10); // ya cargado
    const p1 = engine.think(req([]));
    await sleep(5);
    engine.cancel();
    await expect(p1).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.commands).toContain('stop');
    // La siguiente búsqueda no se queda con el «bestmove h2h3» de la cancelada.
    const r = await engine.think(req(['d2d4', 'd7d5']));
    expect(r.uci).toBe('c2c4');
    engine.dispose();
  });

  it('una petición nueva cancela la anterior', async () => {
    const { engine } = setup('ok', (p) => (p.endsWith('e2e4') ? 'e7e5' : 'e2e4'), 30);
    const p1 = engine.think(req([]));
    const p2 = engine.think(req(['e2e4']));
    await expect(p1).rejects.toMatchObject({ name: 'AbortError' });
    expect((await p2).uci).toBe('e7e5');
    engine.dispose();
  });

  it('posiciones sin jugadas o inválidas se rechazan sin hablar con el motor', async () => {
    const { engine } = setup();
    await expect(engine.think(req([], { startFen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1' }))).rejects.toThrow(/legales/);
    await expect(engine.think(req(['e2e5']))).rejects.toThrow();
    engine.dispose();
    await expect(engine.think(req([]))).rejects.toThrow(/cerrado/);
  });
});

describe('Stockfish: plan B (motor propio nivel 4)', () => {
  it('si no arranca a tiempo, juega el nivel 4 y lo avisa', async () => {
    const { worker, engine, statuses, fallback } = setup('silent');
    const r = await engine.think(req([]));
    expect(r.uci).toBe('d2d4');
    expect(fallback.requests[0].level).toBe(4);
    expect(statuses).toEqual(['loading', 'fallback']);
    expect(engine.usingFallback).toBe(true);
    expect(worker.terminated).toBe(true);
    // Las siguientes jugadas siguen con el plan B, sin volver a intentar.
    expect((await engine.think(req(['e2e4', 'e7e5']))).uci).toBe('g1f3');
    expect(fallback.requests).toHaveLength(2);
    engine.dispose();
    expect(fallback.disposed).toBe(true);
  });

  it('si el worker falla al cargar (error), plan B', async () => {
    const { engine, statuses } = setup('error');
    expect((await engine.think(req([]))).uci).toBe('d2d4');
    expect(statuses).toEqual(['loading', 'fallback']);
    engine.dispose();
  });

  it('si no se puede crear el worker, plan B desde el principio', async () => {
    const fallback = new FakeFallback();
    const engine = new StockfishEngine({
      createWorker: () => {
        throw new Error('sin workers');
      },
      createFallback: () => fallback,
    });
    const statuses: StockfishStatus[] = [];
    engine.onStatus((s) => statuses.push(s));
    expect(statuses).toEqual(['fallback']);
    expect((await engine.think(req([]))).uci).toBe('d2d4');
    engine.dispose();
  });

  it('si se cuelga en una jugada, esa jugada (y las siguientes) las hace el nivel 4', async () => {
    const { worker, engine, statuses, fallback } = setup('hang');
    const t0 = performance.now();
    const r = await engine.think(req([], { clockMs: 120_000 }));
    expect(r.uci).toBe('d2d4');
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(statuses).toEqual(['loading', 'ready', 'fallback']);
    expect(fallback.requests[0].level).toBe(4);
    expect(fallback.requests[0].clockMs).toBeLessThanOrEqual(120_000);
    expect(worker.terminated).toBe(true);
    engine.dispose();
  });

  it('un bestmove ilegal lo resuelve el plan B sin abandonar Stockfish', async () => {
    const { engine, statuses, fallback } = setup('illegal');
    expect((await engine.think(req([]))).uci).toBe('d2d4');
    expect(fallback.requests).toHaveLength(1);
    expect(statuses).toEqual(['loading', 'ready']);
    engine.dispose();
  });

  it('cancelar mientras juega el plan B rechaza con AbortError', async () => {
    const fallback = new FakeFallback();
    fallback.think = () => new Promise(() => {}); // nunca contesta
    const engine = new StockfishEngine({ createWorker: () => asWorker(new FakeStockfish('silent')), createFallback: () => fallback, loadTimeoutMs: 10 });
    const p = engine.think(req([]));
    await sleep(30);
    engine.cancel();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(fallback.cancelled).toBe(1);
    engine.dispose();
  });

  it('mientras carga, la petición espera y sale en cuanto está listo', async () => {
    const worker = new FakeStockfish('ok');
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    // Retrasa el arranque: no contesta a `uci` hasta abrir la puerta.
    const original = worker.postMessage.bind(worker);
    worker.postMessage = (cmd: string) => {
      if (cmd === 'uci') void gate.then(() => original(cmd));
      else original(cmd);
    };
    const engine = new StockfishEngine({ createWorker: () => asWorker(worker), createFallback: () => new FakeFallback(), loadTimeoutMs: 500, maxMoveMs: 20 });
    const p = engine.think(req([]));
    await sleep(20);
    expect(worker.commands.some((c) => c.startsWith('go'))).toBe(false);
    release();
    expect((await p).uci).toBe('e2e4');
    engine.dispose();
  });
});
