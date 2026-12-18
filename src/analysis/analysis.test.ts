import { describe, expect, it } from 'vitest';
import { parseUciInfo } from '../engine/uci';
import { Analyzer, infoToScore, type MovePort } from './analyzer';
import {
  centipawnLoss,
  classifyMove,
  formatScore,
  gameAccuracy,
  moveAccuracy,
  winPercent,
  winPercentFor,
  type Score,
} from './scoring';
import { EngineError } from './session';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cp = (n: number): Score => ({ cp: n, mate: null });

type Reply = { infos: string[]; bestmove: string } | 'hang' | 'crash';

/** Worker de mentira que habla UCI. `script(position, go, multipv)` decide qué contesta cada búsqueda. */
class FakeEngine {
  onmessage: ((e: MessageEvent<unknown>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly commands: string[] = [];
  terminated = false;
  private position = '';
  private multipv = 1;
  private pendingStop: (() => void) | null = null;

  constructor(private readonly script: (position: string, go: string, multipv: number) => Reply) {}

  postMessage(cmd: string): void {
    this.commands.push(cmd);
    if (this.terminated) return;
    if (cmd === 'uci') this.reply('id name Fake\noption name MultiPV type spin default 1 min 1 max 256\nuciok');
    else if (cmd === 'isready') this.reply('readyok');
    else if (cmd.startsWith('setoption name MultiPV value ')) this.multipv = Number(cmd.split(' ').pop());
    else if (cmd.startsWith('position')) this.position = cmd;
    else if (cmd.startsWith('go')) {
      const r = this.script(this.position, cmd, this.multipv);
      if (r === 'hang') return;
      if (r === 'crash') {
        setTimeout(() => this.onerror?.({ message: 'boom', preventDefault() {} } as unknown as ErrorEvent), 1);
        return;
      }
      if (cmd === 'go infinite') {
        for (const line of r.infos) this.reply(line);
        this.pendingStop = () => this.reply(`bestmove ${r.bestmove}`);
        return;
      }
      for (const line of r.infos) this.reply(line);
      this.reply(`bestmove ${r.bestmove}`);
    } else if (cmd === 'stop' && this.pendingStop) {
      const f = this.pendingStop;
      this.pendingStop = null;
      f();
    }
  }

  terminate(): void {
    this.terminated = true;
  }

  private reply(text: string): void {
    setTimeout(() => {
      if (!this.terminated) this.onmessage?.({ data: text } as MessageEvent<unknown>);
    }, 0);
  }
}

/** Reglas de mentira: SAN = UCI en mayúsculas y el «FEN» acumula las jugadas (basta para probar el cableado). */
const fakeRules: MovePort = (fen, uci) => {
  if (uci === 'a1a1') return null;
  const parts = fen.split(' ');
  const stm = parts[1] === 'w' ? 'b' : 'w';
  return { san: uci.toUpperCase(), fen: `${parts[0]}/${uci} ${stm} - - 0 1` };
};

describe('parseo de info UCI', () => {
  it('cp, mate, multipv, cotas y pv', () => {
    const a = parseUciInfo('info depth 18 seldepth 25 multipv 2 score cp -37 nodes 1234 nps 99 hashfull 3 time 40 pv e7e5 g1f3 b8c6');
    expect(a).toMatchObject({ depth: 18, seldepth: 25, multipv: 2, cp: -37, mate: null, bound: null, nodes: 1234, timeMs: 40 });
    expect(a?.pv).toEqual(['e7e5', 'g1f3', 'b8c6']);
    const b = parseUciInfo('info depth 9 score mate -3 lowerbound pv h7h8q');
    expect(b).toMatchObject({ mate: -3, cp: null, bound: 'lower', multipv: 1 });
    expect(parseUciInfo('info string NNUE evaluation using nn.nnue')).toBeNull();
    expect(parseUciInfo('info depth 0 score mate 0')).toMatchObject({ depth: 0, mate: 0, pv: [] });
    expect(parseUciInfo('info depth 5 currmove e2e4 currmovenumber 1')).toMatchObject({ depth: 5, pv: [] });
    expect(parseUciInfo('info depth 12 score cp 20 wdl 400 500 100 pv d2d4')?.pv).toEqual(['d2d4']);
  });

  it('pasa la puntuación del que mueve a blancas', () => {
    expect(infoToScore({ cp: 50, mate: null }, 'w')).toEqual({ cp: 50, mate: null });
    expect(infoToScore({ cp: 50, mate: null }, 'b')).toEqual({ cp: -50, mate: null });
    expect(infoToScore({ cp: null, mate: 2 }, 'b')).toEqual({ cp: -(30_000 - 2), mate: -2 });
    expect(infoToScore({ cp: null, mate: -1 }, 'w')).toEqual({ cp: -(30_000 - 1), mate: -1 });
    expect(infoToScore({ cp: null, mate: null }, 'w')).toBeNull();
  });
});

describe('cuentas de Lichess', () => {
  it('win% con la sigmoide de Lichess', () => {
    expect(winPercent(cp(0))).toBeCloseTo(50, 6);
    expect(winPercent(cp(100))).toBeCloseTo(59.1, 1);
    expect(winPercent(cp(-300))).toBeCloseTo(24.9, 1);
    expect(winPercent(cp(5000))).toBe(winPercent(cp(1000)));
    expect(winPercent({ cp: 29_997, mate: 3 })).toBe(winPercent(cp(1000)));
    expect(winPercentFor(cp(100), 'b')).toBeCloseTo(40.9, 1);
  });

  it('clasifica por pérdida de win%', () => {
    expect(classifyMove(0, true)).toBe('best');
    expect(classifyMove(0.3, false)).toBe('best');
    expect(classifyMove(5, false)).toBe('good');
    expect(classifyMove(10, false)).toBe('inaccuracy');
    expect(classifyMove(19.9, false)).toBe('inaccuracy');
    expect(classifyMove(20, false)).toBe('mistake');
    expect(classifyMove(30, true)).toBe('blunder');
  });

  it('precisión por jugada y pérdida en centipeones', () => {
    expect(moveAccuracy(60, 60)).toBe(100);
    expect(moveAccuracy(60, 70)).toBe(100);
    expect(moveAccuracy(60, 50)).toBeCloseTo(64.6, 1);
    expect(moveAccuracy(90, 10)).toBeCloseTo(1, 0); // como Lichess: nunca baja de ≈1 por el margen
    expect(centipawnLoss(cp(50), cp(-250), 'w')).toBe(300);
    expect(centipawnLoss(cp(50), cp(-250), 'b')).toBe(0);
    expect(centipawnLoss({ cp: 29_990, mate: 10 }, cp(0), 'w')).toBe(1000);
  });

  it('precisión de partida: sin errores ≈ 100, un error grave la hunde', () => {
    const clean = Array.from({ length: 41 }, () => cp(20));
    const acc = gameAccuracy(clean, 'w');
    expect(acc.w).toBeGreaterThan(99);
    expect(acc.b).toBeGreaterThan(99);
    const blunder = clean.map((s, i) => (i >= 21 ? cp(-900) : s)); // las blancas regalan la dama en la jugada 21
    const acc2 = gameAccuracy(blunder, 'w');
    expect(acc2.w).toBeLessThan(85);
    expect(acc2.b).toBeGreaterThan(98);
    expect(gameAccuracy([cp(0)], 'w')).toEqual({ w: null, b: null });
  });

  it('formatea evaluaciones', () => {
    expect(formatScore(cp(130))).toBe('+1,3');
    expect(formatScore(cp(-45))).toBe('−0,5');
    expect(formatScore(cp(2))).toBe('0,0');
    expect(formatScore({ cp: 29_997, mate: 3 })).toBe('M3');
    expect(formatScore({ cp: -29_998, mate: -2 })).toBe('−M2');
    expect(formatScore({ cp: -30_000, mate: 0 })).toBe('#');
  });
});

/** Guion: evaluación (desde el que mueve) y mejor jugada según el número de jugadas de la posición. */
function scripted(table: Record<number, { cp?: number; mate?: number; best: string; pv?: string }>) {
  return (position: string): Reply => {
    const n = position.includes(' moves ') ? position.split(' moves ')[1].split(' ').length : 0;
    const row = table[n];
    if (!row) return { infos: ['info depth 10 score cp 0 pv e2e4'], bestmove: 'e2e4' };
    if (row.best === '(none)') return { infos: [`info depth 0 score ${row.mate === 0 ? 'mate 0' : 'cp 0'}`], bestmove: '(none)' };
    const score = row.mate !== undefined ? `mate ${row.mate}` : `cp ${row.cp ?? 0}`;
    return {
      infos: [
        `info depth 4 score cp 999 pv ${row.best}`,
        `info depth 12 score ${score} upperbound pv ${row.best}`,
        `info depth 12 seldepth 16 multipv 1 score ${score} nodes 100 pv ${row.pv ?? row.best}`,
      ],
      bestmove: row.best,
    };
  };
}

describe('Analyzer: partida', () => {
  it('evalúa cada posición, clasifica y calcula la precisión', async () => {
    // 1.e4 e5 2.Qh5 Nc6 3.Qxf7?? (regala la dama: ahora las negras ganan +9)
    const moves = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'h5f7'];
    let worker: FakeEngine | null = null;
    const analyzer = new Analyzer({
      createWorker: () => (worker = new FakeEngine(
        scripted({
          0: { cp: 30, best: 'e2e4', pv: 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4' },
          1: { cp: -30, best: 'e7e5' },
          2: { cp: 30, best: 'g1f3' },
          3: { cp: -10, best: 'b8c6' },
          4: { cp: 20, best: 'g1f3' },
          5: { cp: 900, best: 'e8f7' },
        }),
      )) as unknown as Worker,
      rules: fakeRules,
    });
    const progress: number[] = [];
    const streamed: number[] = [];
    const result = await analyzer.analyzeGame({ moves }, { movetimeMs: 50, onProgress: (f) => progress.push(f), onPly: (p) => streamed.push(p.ply) });
    expect(progress.length).toBe(6);
    expect(progress[5]).toBe(1);
    expect(streamed).toEqual([1, 2, 3, 4, 5]);
    expect(result.plies.map((p) => p.classification)).toEqual(['best', 'best', 'good', 'best', 'blunder']);
    const last = result.plies[4];
    expect(last.color).toBe('w');
    expect(last.evalBefore).toEqual({ cp: 20, mate: null });
    expect(last.evalAfter).toEqual({ cp: -900, mate: null });
    expect(last.cpLoss).toBe(920);
    expect(last.bestMove).toBe('g1f3');
    expect(last.bestSan).toBe('G1F3');
    expect(last.san).toBe('H5F7');
    expect(result.plies[0].pv.uci).toEqual(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6']);
    expect(result.plies[0].pv.san[0]).toBe('E2E4');
    expect(result.plies[0].fenBefore).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(result.evals.map((e) => e.cp)).toEqual([30, 30, 30, 10, 20, -900]);
    expect(result.counts.w.blunder).toBe(1);
    expect(result.accuracy.w!).toBeLessThan(result.accuracy.b!);
    expect(result.acpl.b).toBe(0);
    // Mismo motor para todo, MultiPV 1 y movetime pedido.
    expect(worker!.commands.filter((c) => c === 'uci').length).toBe(1);
    expect(worker!.commands).toContain('go movetime 50');
    expect(worker!.commands).toContain('setoption name MultiPV value 1');
    expect(worker!.commands).toContain('position startpos moves e2e4 e7e5 d1h5 b8c6 h5f7');
    analyzer.dispose();
    expect(worker!.terminated).toBe(true);
  });

  it('posiciones terminales: mate y ahogado sin buscar jugadas', async () => {
    // Mate del loco: 1.f3 e5 2.g4 Qh4#
    const moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
    const analyzer = new Analyzer({
      createWorker: () =>
        new FakeEngine(
          scripted({ 0: { cp: 20, best: 'e2e4' }, 1: { cp: 60, best: 'e7e5' }, 2: { cp: -80, best: 'e2e4' }, 3: { mate: 1, best: 'd8h4' }, 4: { mate: 0, best: '(none)' } }),
        ) as unknown as Worker,
    });
    const r = await analyzer.analyzeGame({ moves });
    expect(r.terminal).toBe('checkmate');
    expect(r.evals[4]).toEqual({ cp: -30_000, mate: 0 });
    expect(r.evals[3]).toEqual({ cp: -(30_000 - 1), mate: -1 });
    expect(r.plies[2].classification).toBe('blunder'); // 2.g4?? permite el mate
    expect(r.plies[3].classification).toBe('best');
    expect(r.plies[3].san).toBe('d8h4'); // sin reglas, SAN = UCI
    expect(r.plies[3].fenAfter).toBeNull();

    const stale = new Analyzer({ createWorker: () => new FakeEngine(scripted({ 0: { best: '(none)' } })) as unknown as Worker });
    const s = await stale.analyzeGame({ moves: [], startFen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1' });
    expect(s.terminal).toBe('stalemate');
    expect(s.evals).toEqual([{ cp: 0, mate: null }]);
    expect(s.accuracy).toEqual({ w: null, b: null });
  });

  it('desde FEN con negras al turno', async () => {
    const analyzer = new Analyzer({
      createWorker: () => new FakeEngine(scripted({ 0: { cp: 50, best: 'a7a6' }, 1: { cp: 300, best: 'a2a3' } })) as unknown as Worker,
    });
    const r = await analyzer.analyzeGame({ moves: ['h7h6'], startFen: '4k3/p6p/8/8/8/8/P6P/4K3 b - - 0 1' });
    expect(r.plies[0].color).toBe('b');
    expect(r.evals).toEqual([{ cp: -50, mate: null }, { cp: 300, mate: null }]);
    expect(r.plies[0].classification).toBe('mistake');
  });

  it('jugada ilegal (con reglas) → error claro', async () => {
    const analyzer = new Analyzer({ createWorker: () => new FakeEngine(scripted({})) as unknown as Worker, rules: fakeRules });
    await expect(analyzer.analyzeGame({ moves: ['e2e4', 'a1a1'] })).rejects.toThrow(/ilegal.*2/);
  });

  it('cancelación a mitad: AbortError, y el motor sigue sirviendo', async () => {
    let calls = 0;
    const analyzer = new Analyzer({
      createWorker: () =>
        new FakeEngine(() => {
          calls++;
          return { infos: ['info depth 5 score cp 10 pv e2e4'], bestmove: 'e2e4' };
        }) as unknown as Worker,
    });
    const ctrl = new AbortController();
    const moves = Array.from({ length: 40 }, () => 'e2e4');
    const p = analyzer.analyzeGame({ moves }, {
      signal: ctrl.signal,
      onProgress: (f) => {
        if (f > 0.1) ctrl.abort();
      },
    });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toBeLessThan(10);
    const again = await analyzer.analyzeGame({ moves: ['e2e4'] });
    expect(again.plies.length).toBe(1);

    // cancel() del propio analizador y empezar otro análisis también cancelan.
    const q = analyzer.analyzeGame({ moves });
    analyzer.cancel();
    await expect(q).rejects.toMatchObject({ name: 'AbortError' });
    const r1 = analyzer.analyzeGame({ moves });
    const r2 = analyzer.analyzeGame({ moves: ['e2e4'] });
    await expect(r1).rejects.toMatchObject({ name: 'AbortError' });
    expect((await r2).plies.length).toBe(1);
    analyzer.dispose();
    await expect(analyzer.analyzeGame({ moves })).rejects.toBeInstanceOf(EngineError);
  });

  it('un motor colgado se reinicia y se reintenta la posición; si vuelve a fallar, EngineError', async () => {
    let workers = 0;
    const analyzer = new Analyzer({
      createWorker: () => {
        workers++;
        const first = workers === 1;
        return new FakeEngine((pos) => (first && pos.includes('moves') ? 'hang' : { infos: ['info depth 3 score cp 5 pv e7e5'], bestmove: 'e7e5' })) as unknown as Worker;
      },
    });
    const r = await analyzer.analyzeGame({ moves: ['e2e4'] }, { movetimeMs: 20 });
    expect(workers).toBe(2);
    expect(r.plies.length).toBe(1);
  }, 20_000);

  it('motor que muere dos veces → EngineError(crash); motor que no carga → EngineError(load)', async () => {
    const dying = new Analyzer({ createWorker: () => new FakeEngine(() => 'crash') as unknown as Worker });
    await expect(dying.analyzeGame({ moves: ['e2e4'] })).rejects.toMatchObject({ name: 'EngineError', kind: 'crash' });

    const silent = new Analyzer({ loadTimeoutMs: 30, createWorker: () => ({ postMessage() {}, terminate() {} }) as unknown as Worker });
    await expect(silent.analyzeGame({ moves: [] })).rejects.toMatchObject({ kind: 'load' });

    const broken = new Analyzer({
      createWorker: () => {
        throw new Error('sin wasm');
      },
    });
    await expect(broken.preload()).rejects.toMatchObject({ kind: 'load' });
  });
});

describe('Analyzer: posición', () => {
  it('MultiPV 3 con actualizaciones y stop()', async () => {
    let worker: FakeEngine | null = null;
    const analyzer = new Analyzer({
      rules: fakeRules,
      createWorker: () =>
        (worker = new FakeEngine((_pos, _go, multipv) => ({
          infos: [
            'info depth 8 multipv 1 score cp 40 pv d7d5 e4d5',
            'info depth 8 multipv 2 score cp 20 pv e7e5',
            'info depth 8 multipv 3 score mate -2 pv f7f6 d1h5',
            `info depth 9 multipv 1 score cp 35 lowerbound pv d7d5`,
            'info depth 9 multipv 1 score cp 30 pv c7c5 g1f3',
            ...(multipv > 3 ? ['info depth 9 multipv 4 score cp 0 pv a7a6'] : []),
          ],
          bestmove: 'c7c5',
        }))) as unknown as Worker,
    });
    const updates: { depth: number; n: number; final: boolean }[] = [];
    const watch = analyzer.watchPosition({ moves: ['e2e4'] }, { multiPv: 3, onUpdate: (u) => updates.push({ depth: u.depth, n: u.lines.length, final: u.final }) });
    await sleep(30);
    const last = await watch.stop();
    expect(worker!.commands).toContain('setoption name MultiPV value 3');
    expect(worker!.commands).toContain('go infinite');
    expect(worker!.commands).toContain('stop');
    expect(last?.final).toBe(true);
    expect(last?.depth).toBe(9);
    expect(last?.lines.map((l) => l.pv.uci[0])).toEqual(['c7c5', 'e7e5', 'f7f6']);
    // Negras al turno: cp 30 del que mueve = −30 para blancas; mate −2 del que mueve = mate +2 de blancas.
    expect(last?.lines[0].score).toEqual({ cp: -30, mate: null });
    expect(last?.lines[2].score).toEqual({ cp: 29_998, mate: 2 });
    expect(last?.lines[0].pv.san).toEqual(['C7C5', 'G1F3']);
    expect(updates.length).toBeGreaterThanOrEqual(4);
    expect(updates.at(-1)?.final).toBe(true);
    analyzer.dispose();
  });

  it('posición terminal: avisa y termina sola aunque sea go infinite', async () => {
    const analyzer = new Analyzer({ createWorker: () => new FakeEngine(() => ({ infos: ['info depth 0 score mate 0'], bestmove: '(none)' })) as unknown as Worker });
    const watch = analyzer.watchPosition({ moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'] }, { onUpdate: () => undefined });
    const final = await watch.done;
    expect(final).toMatchObject({ terminal: 'checkmate', lines: [], final: true });
  });

  it('una partida nueva corta el análisis de posición', async () => {
    const analyzer = new Analyzer({ createWorker: () => new FakeEngine(() => ({ infos: ['info depth 3 score cp 1 pv e2e4'], bestmove: 'e2e4' })) as unknown as Worker });
    const watch = analyzer.watchPosition({}, { maxDepth: 30, onUpdate: () => undefined });
    const game = analyzer.analyzeGame({ moves: ['e2e4'] });
    await expect(watch.done).resolves.toMatchObject({ final: true });
    expect((await game).plies.length).toBe(1);
  });
});
