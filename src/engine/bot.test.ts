import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { BotEngine, humanDelayMs, planTime, searchPosition, THINK_CAP_MS } from './index';
import { handleRequest, type WorkerRequest, type WorkerResponse } from './protocol';

/** Worker de mentira que ejecuta el protocolo real en este mismo proceso, de forma asíncrona. */
class FakeWorker {
  static created = 0;
  static terminated = 0;
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  private dead = false;
  constructor(private readonly mode: 'ok' | 'silent' | 'slow' = 'ok') {
    FakeWorker.created++;
  }
  postMessage(msg: WorkerRequest): void {
    if (this.mode === 'silent') return;
    setTimeout(() => {
      if (this.dead) return;
      const res = handleRequest(msg);
      this.onmessage?.({ data: res } as MessageEvent<WorkerResponse>);
    }, this.mode === 'slow' ? 300 : 0);
  }
  terminate(): void {
    this.dead = true;
    FakeWorker.terminated++;
  }
}
const asWorker = (w: FakeWorker): Worker => w as unknown as Worker;

const req = (moves: string[], level: 1 | 2 | 3 | 4 = 3, clockMs = 60_000, extra: object = {}) => ({ moves, level, clockMs, incMs: 0, ...extra });

describe('gestión de tiempo', () => {
  it('con 3000 ms de reloj responde en < 100 ms (búsqueda real, varias posiciones y niveles)', () => {
    const lines = [[], ['e2e4', 'e7e5', 'g1f3'], ['d2d4', 'g8f6', 'c2c4', 'e7e6', 'b1c3', 'f8b4', 'e2e3', 'e8g8', 'f1d3', 'd7d5']];
    let worst = 0;
    for (const level of [1, 2, 3, 4] as const) {
      for (const moves of lines) {
        const t0 = performance.now();
        const r = searchPosition(req(moves, level, 3000), { seed: 1, useBook: false });
        const wall = performance.now() - t0;
        worst = Math.max(worst, wall);
        expect(wall, `nivel ${level}`).toBeLessThan(100);
        expect(r.searchMs).toBeLessThan(100);
      }
    }
    console.log(`TIEMPO reloj 3000: peor respuesta ${worst.toFixed(1)} ms`);
  });

  it('con menos de 1,5 s es instantáneo', () => {
    const t0 = performance.now();
    searchPosition(req(['e2e4', 'e7e5', 'g1f3', 'b8c6'], 4, 1200), { seed: 1, useBook: false });
    expect(performance.now() - t0).toBeLessThan(40);
  });

  it('con 60 000 ms no supera su presupuesto (tope del nivel y reloj/30)', () => {
    const moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6', 'd2d3', 'd7d6'];
    for (const level of [3, 4] as const) {
      const t0 = performance.now();
      const r = searchPosition(req(moves, level, 60_000), { seed: 1, useBook: false });
      const wall = performance.now() - t0;
      const budget = Math.min(THINK_CAP_MS[level], 60_000 / 30);
      console.log(`TIEMPO reloj 60000 nivel ${level}: ${wall.toFixed(0)} ms (tope ${budget} ms), profundidad ${r.depth}, nodos ${r.nodes}`);
      expect(wall).toBeLessThan(budget + 150);
    }
  });

  it('el presupuesto nunca supera clock/30 + 0.6·inc y es 0-seguro con valores raros', () => {
    for (const clock of [0, 1, 500, 1499, 1500, 4999, 5000, 10_000, 60_000, 180_000, NaN, -5, Infinity]) {
      for (const inc of [0, 1000, 2000, NaN]) {
        for (const level of [1, 2, 3, 4] as const) {
          const p = planTime(level, clock, inc);
          expect(Number.isFinite(p.hardMs)).toBe(true);
          expect(p.hardMs).toBeGreaterThan(0);
          if (Number.isFinite(clock) && clock >= 5000) {
            expect(p.hardMs).toBeLessThanOrEqual(clock / 30 + 0.6 * (Number.isFinite(inc) ? inc : 0) + 1e-9);
          }
          if (clock < 5000 || !Number.isFinite(clock)) expect(p.hardMs).toBeLessThan(80);
        }
      }
    }
  });

  it('retardo humano: 350–900 ms con reloj holgado, menor en recapturas y jugadas únicas, nunca sobre el presupuesto', () => {
    const plan = planTime(3, 60_000, 0);
    const hints = { legalCount: 30, isRecapture: false, complexity: 0.5 };
    for (let i = 0; i < 20; i++) {
      const d = humanDelayMs(plan, 60_000, undefined, hints, i / 20);
      expect(d).toBeGreaterThanOrEqual(300);
      expect(d).toBeLessThanOrEqual(1100);
      expect(d).toBeLessThanOrEqual(plan.totalMs);
    }
    const base = humanDelayMs(plan, 60_000, undefined, hints, 0.5);
    expect(humanDelayMs(plan, 60_000, undefined, { ...hints, isRecapture: true }, 0.5)).toBeLessThan(base);
    expect(humanDelayMs(plan, 60_000, undefined, { ...hints, legalCount: 1 }, 0.5)).toBeLessThan(base);
    expect(humanDelayMs(plan, 60_000, undefined, { ...hints, complexity: 1 }, 0.5)).toBeGreaterThan(humanDelayMs(plan, 60_000, undefined, { ...hints, complexity: 0 }, 0.5));
    // Con poco reloj se encoge hasta desaparecer.
    expect(humanDelayMs(planTime(3, 8000, 0), 8000, undefined, hints, 0.5)).toBeLessThan(base / 2);
    expect(humanDelayMs(planTime(3, 4000, 0), 4000, undefined, hints, 0.5)).toBe(0);
    // Nunca supera el total permitido, aunque el reloj sea corto.
    for (const clock of [5000, 6000, 9000, 20_000]) {
      const p = planTime(4, clock, 0);
      expect(humanDelayMs(p, clock, undefined, hints, 0.99)).toBeLessThanOrEqual(p.totalMs);
    }
  });
});

describe('BotEngine (sin Worker: plan B en el hilo principal)', () => {
  it('responde con una jugada legal, con el retardo humano y dentro del presupuesto', async () => {
    const bot = new BotEngine({ seed: 3 });
    const moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6'];
    const r = await bot.think(req(moves, 3, 60_000));
    const c = new Chess();
    for (const m of moves) c.move({ from: m.slice(0, 2), to: m.slice(2, 4) });
    expect(() => c.move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] })).not.toThrow();
    expect(r.elapsedMs).toBeGreaterThanOrEqual(340);
    expect(r.elapsedMs).toBeLessThanOrEqual(60_000 / 30);
    expect(r.searchMs).toBeLessThanOrEqual(r.elapsedMs);
    expect(r.move.from + r.move.to + (r.move.promotion ?? '')).toBe(r.uci);
    bot.dispose();
  });

  it('noDelay: responde en cuanto termina de buscar', async () => {
    const bot = new BotEngine({ noDelay: true, seed: 1 });
    const t0 = performance.now();
    const r = await bot.think(req(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6'], 4, 60_000));
    expect(performance.now() - t0).toBeLessThan(400);
    expect(r.elapsedMs).toBeLessThan(400);
    bot.dispose();
  });

  it('con 3000 ms de reloj contesta en < 100 ms aun con retardo humano activo', async () => {
    const bot = new BotEngine({ seed: 1 });
    const t0 = performance.now();
    await bot.think(req(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6'], 4, 3000));
    expect(performance.now() - t0).toBeLessThan(100);
    bot.dispose();
  });

  it('cancel() rechaza con AbortError durante el retardo; después sigue funcionando', async () => {
    const bot = new BotEngine({ seed: 1 });
    const p = bot.think(req(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6'], 4));
    setTimeout(() => bot.cancel(), 50);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    bot.cancel(); // sin nada pendiente: no hace nada
    const r = await new BotEngine({ noDelay: true }).think(req(['e2e4'], 2));
    expect(r.uci).toMatch(/^[a-h][1-8][a-h][1-8]/);
    bot.dispose();
  });

  it('una petición nueva cancela la anterior', async () => {
    const bot = new BotEngine({ seed: 1 });
    const first = bot.think(req(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6'], 3));
    const second = bot.think(req(['d2d4', 'd7d5', 'c2c4', 'e7e6'], 3));
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(second).resolves.toBeDefined();
    bot.dispose();
  });

  it('rechaza sin jugadas legales, con jugadas ilegales y tras dispose()', async () => {
    const bot = new BotEngine({ noDelay: true });
    await expect(bot.think({ moves: [], startFen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', level: 1, clockMs: 60_000, incMs: 0 })).rejects.toThrow(/legales/);
    await expect(bot.think({ moves: [], startFen: '7k/5QK1/8/8/8/8/8/8 b - - 0 1', level: 1, clockMs: 60_000, incMs: 0 })).rejects.toThrow();
    await expect(bot.think(req(['e2e5']))).rejects.toThrow(/ilegal/i);
    await expect(bot.think({ moves: [], startFen: 'basura', level: 3, clockMs: 60_000, incMs: 0 })).rejects.toThrow();
    // Un error de petición no deja el motor roto.
    await expect(bot.think(req(['e2e4']))).resolves.toBeDefined();
    bot.dispose();
    await expect(bot.think(req([]))).rejects.toThrow();
  });

  it('jugada única: respuesta rápida y válida', async () => {
    const bot = new BotEngine({ seed: 1 });
    // Rey negro en h8 acorralado: solo puede ir a g8? (Qf7 controla g8) → única: Kh7? usamos posición con 1 jugada.
    const fen = '7k/8/5K2/8/8/8/8/6R1 b - - 0 1';
    const r = await bot.think({ moves: [], startFen: fen, level: 3, clockMs: 60_000, incMs: 0 });
    expect(['h8h7']).toContain(r.uci);
    expect(r.elapsedMs).toBeLessThan(500);
    bot.dispose();
  });
});

describe('BotEngine con Worker simulado', () => {
  it('usa el worker, devuelve la jugada y cancel() termina el worker y crea otro', async () => {
    FakeWorker.created = 0;
    FakeWorker.terminated = 0;
    const bot = new BotEngine({ noDelay: true, createWorker: () => asWorker(new FakeWorker('ok')) });
    expect(FakeWorker.created).toBe(1);
    const r = await bot.think(req(['e2e4', 'e7e5'], 3));
    expect(r.uci).toMatch(/^[a-h][1-8]/);
    expect(FakeWorker.created).toBe(1);

    const slow = new BotEngine({ noDelay: true, createWorker: () => asWorker(new FakeWorker('slow')) });
    const p = slow.think(req(['e2e4', 'e7e5'], 3));
    setTimeout(() => slow.cancel(), 20);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeWorker.terminated).toBeGreaterThanOrEqual(1);
    expect(FakeWorker.created).toBe(3); // 1 + 1 (slow) + 1 recreado tras cancelar
    // El worker de recambio ya funciona.
    const again = await slow.think(req(['e2e4', 'e7e5'], 3));
    expect(again.uci).toBeTruthy();
    bot.dispose();
    slow.dispose();
  });

  it('si createWorker lanza, cae al hilo principal sin romperse', async () => {
    const bot = new BotEngine({
      noDelay: true,
      createWorker: () => {
        throw new Error('sin workers');
      },
    });
    const r = await bot.think(req(['e2e4', 'e7e5'], 4));
    expect(r.uci).toBeTruthy();
    expect(r.searchMs).toBeLessThanOrEqual(130);
    bot.dispose();
  });

  it('si el worker no contesta, el perro guardián hace que el bot juegue igualmente', async () => {
    const bot = new BotEngine({ noDelay: true, createWorker: () => asWorker(new FakeWorker('silent')) });
    const t0 = performance.now();
    const r = await bot.think(req(['e2e4', 'e7e5'], 3, 4000));
    expect(r.uci).toBeTruthy();
    expect(performance.now() - t0).toBeLessThan(1500);
    bot.dispose();
  });

  it('si el worker falla al cargar (onerror) cae al hilo principal', async () => {
    class Broken extends FakeWorker {
      override postMessage(): void {
        setTimeout(() => this.onerror?.({ preventDefault() {} } as unknown as ErrorEvent), 0);
      }
    }
    const bot = new BotEngine({ noDelay: true, createWorker: () => asWorker(new Broken()) });
    const r = await bot.think(req(['e2e4', 'e7e5'], 3));
    expect(r.uci).toBeTruthy();
    bot.dispose();
  });
});

describe('gestión de tiempo en ritmos largos', () => {
  it('relámpago igual que siempre; en largos, los niveles fuertes piensan 3–8 s y los calibrados no cambian', async () => {
    const { thinkCapMs, LONG_THINK_CAP_MS } = await import('./timeman');
    for (const level of [1, 2, 3, 4, 5] as const) {
      expect(thinkCapMs(level, 180_000)).toBe(THINK_CAP_MS[level]);
      expect(planTime(level, 180_000, 2000)).toEqual(planTime(level, 180_000, 2000));
    }
    for (const level of [1, 2, 3] as const) expect(planTime(level, 3_600_000, 30_000).hardMs).toBe(THINK_CAP_MS[level]);
    // 10+0 al empezar: entre 3 y 8 s; 15+10, 30+0 y 60+30: el tope largo.
    expect(planTime(4, 600_000, 0).hardMs).toBeGreaterThan(3000);
    expect(planTime(5, 600_000, 0).hardMs).toBeLessThanOrEqual(8000);
    expect(planTime(4, 900_000, 10_000).hardMs).toBe(LONG_THINK_CAP_MS[4]);
    expect(planTime(5, 1_800_000, 0).hardMs).toBe(LONG_THINK_CAP_MS[5]);
    expect(planTime(5, 3_600_000, 30_000).hardMs).toBe(LONG_THINK_CAP_MS[5]);
    // Regla de oro: la respuesta nunca pasa de clock/30 + 0,6·inc.
    for (let clock = 1000; clock <= 3_600_000; clock *= 1.7) {
      for (const inc of [0, 10_000, 30_000]) {
        const p = planTime(5, clock, inc);
        expect(p.hardMs).toBeLessThanOrEqual(clock / 30 + 0.6 * inc + 1e-9);
      }
    }
    // Simulación de 10+0 a 60 jugadas con el bot gastando su tope: no se queda sin reloj.
    let clock = 600_000;
    for (let i = 0; i < 60; i++) clock -= planTime(5, clock, 0).hardMs;
    expect(clock).toBeGreaterThan(200_000);
  });
});

describe('retardo humano en ritmos largos', () => {
  it('1–4 s (antes de los ajustes) solo con pace long; relámpago no cambia', () => {
    const hints = { legalCount: 30, isRecapture: false, complexity: 0.5 };
    for (const level of [1, 2, 3] as const) {
      const plan = planTime(level, 1_800_000, 0);
      for (let i = 0; i < 20; i++) {
        const r = i / 20;
        const long = humanDelayMs(plan, 1_800_000, undefined, hints, r, 'long');
        expect(long).toBeGreaterThanOrEqual(1000 * 0.85);
        expect(long).toBeLessThanOrEqual(4000 * 1.3);
        expect(humanDelayMs(plan, 1_800_000, undefined, hints, r)).toBeLessThan(1200);
      }
    }
    // Con el reloj bajo, aunque sea ritmo largo, el bot se da prisa igual.
    expect(humanDelayMs(planTime(2, 4000, 0), 4000, undefined, hints, 0.5, 'long')).toBe(0);
  });
});
