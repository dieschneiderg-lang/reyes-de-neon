/**
 * Stockfish en Node para los scripts de validación (no se usa en la app).
 *
 * Usa el paquete npm `stockfish` (19.0.2) DESEMPAQUETADO fuera del repo (no es dependencia del proyecto):
 *   mkdir -p /tmp/sf && cd /tmp/sf && npm pack stockfish@19.0.2 && tar xzf stockfish-19.0.2.tgz
 * Ruta por defecto: /tmp/sf/package/bin/stockfish-19-single.js (red grande, evaluaciones fiables).
 * Otra ruta: variable de entorno SF_PATH.
 *
 *   const pool = await createPool(4);
 *   const r = await pool.analyse(fen, { depth: 24 });   // { cp, mate, best, pv, depth } desde el bando que mueve
 *   pool.close();
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

export const SF_PATH = process.env.SF_PATH ?? '/tmp/sf/package/bin/stockfish-19-single.js';

class Engine {
  constructor(path) {
    this.proc = spawn(process.execPath, [path], { stdio: ['pipe', 'pipe', 'ignore'] });
    this.buf = '';
    this.waiters = [];
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        for (const w of [...this.waiters]) w(line);
      }
    });
  }
  send(cmd) {
    this.proc.stdin.write(cmd + '\n');
  }
  waitFor(pred, onLine) {
    return new Promise((resolve) => {
      const w = (line) => {
        onLine?.(line);
        if (pred(line)) {
          this.waiters = this.waiters.filter((x) => x !== w);
          resolve(line);
        }
      };
      this.waiters.push(w);
    });
  }
  async init(hashMb) {
    this.send('uci');
    await this.waitFor((l) => l === 'uciok');
    this.send(`setoption name Hash value ${hashMb}`);
    this.send('isready');
    await this.waitFor((l) => l === 'readyok');
  }
  async analyse(fen, { depth = 20, movetime, multipv = 1, moves = [] } = {}) {
    this.send('ucinewgame');
    this.send(`setoption name MultiPV value ${multipv}`);
    this.send('isready');
    await this.waitFor((l) => l === 'readyok');
    this.send(`position fen ${fen}${moves.length ? ' moves ' + moves.join(' ') : ''}`);
    const lines = new Map();
    let last = null;
    const done = this.waitFor(
      (l) => l.startsWith('bestmove'),
      (l) => {
        if (!l.startsWith('info') || !l.includes(' score ')) return;
        if (l.includes('lowerbound') || l.includes('upperbound')) return;
        const d = Number(/ depth (\d+)/.exec(l)?.[1]);
        const k = Number(/ multipv (\d+)/.exec(l)?.[1] ?? 1);
        const cp = /score cp (-?\d+)/.exec(l);
        const mate = /score mate (-?\d+)/.exec(l);
        const pv = (/ pv (.+)$/.exec(l)?.[1] ?? '').split(' ').filter(Boolean);
        const r = { depth: d, cp: cp ? Number(cp[1]) : null, mate: mate ? Number(mate[1]) : null, pv, best: pv[0] ?? null };
        lines.set(k, r);
        if (k === 1) last = r;
      },
    );
    this.send(movetime ? `go movetime ${movetime}` : `go depth ${depth}`);
    const bm = await done;
    const best = bm.split(' ')[1];
    const main = last ?? { depth: 0, cp: null, mate: null, pv: [], best };
    if (!main.best) main.best = best === '(none)' ? null : best;
    return { ...main, lines: [...lines.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]) };
  }
  close() {
    try {
      this.send('quit');
    } catch {}
    setTimeout(() => this.proc.kill(), 200);
  }
}

/** Puntuación única para comparar: mate → ±(100000 - distancia). Desde el bando que mueve. */
export function scoreOf(r) {
  if (r.mate !== null && r.mate !== undefined) return r.mate > 0 ? 100000 - r.mate : -100000 - r.mate;
  return r.cp ?? 0;
}

export async function createPool(n = 4, hashMb = 64) {
  if (!existsSync(SF_PATH)) {
    throw new Error(`No encuentro Stockfish en ${SF_PATH}. Ver la cabecera de scripts/sf-node.mjs.`);
  }
  const engines = await Promise.all(
    Array.from({ length: n }, async () => {
      const e = new Engine(SF_PATH);
      await e.init(hashMb);
      return e;
    }),
  );
  const free = [...engines];
  const queue = [];
  const acquire = () =>
    new Promise((res) => {
      if (free.length) res(free.pop());
      else queue.push(res);
    });
  const release = (e) => {
    const q = queue.shift();
    if (q) q(e);
    else free.push(e);
  };
  return {
    async analyse(fen, opts) {
      const e = await acquire();
      try {
        return await e.analyse(fen, opts);
      } finally {
        release(e);
      }
    },
    close() {
      for (const e of engines) e.close();
    },
  };
}
