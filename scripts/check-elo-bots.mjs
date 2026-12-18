#!/usr/bin/env node
/**
 * Comprobación REAL de los bots de Stockfish con Elo limitado (UCI_LimitStrength + UCI_Elo), con el mismo
 * Stockfish 19 lite de `public/stockfish/` ejecutado en Node.
 *
 *   node scripts/check-elo-bots.mjs                 (≈3 min con 4 núcleos)
 *   PAIRS=1400:2200,1400:full GAMES=12 MOVETIME=200 JOBS=4 node scripts/check-elo-bots.mjs
 *
 * 1. Lee las opciones que anuncia el motor (`uci`) y comprueba que tiene UCI_Elo y su rango.
 * 2. Mini-match entre dos fuerzas (colores alternados, aperturas variadas): cuenta victorias y tablas.
 *    `full` = sin limitar la fuerza.
 * 3. Prueba de táctica simple: en posiciones con una pieza colgando, ¿cuántas veces la captura cada fuerza?
 */
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAIRS = (process.env.PAIRS ?? '1400:2200,1400:full,1800:2200').split(',').map((p) => p.split(':'));
const GAMES = Number(process.env.GAMES ?? 12);
const MOVETIME = Number(process.env.MOVETIME ?? 200);
const JOBS = Number(process.env.JOBS ?? 4);
const MAX_PLIES = 300;

const OPENINGS = [
  ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
  ['e2e4', 'c7c5', 'g1f3', 'd7d6'],
  ['d2d4', 'd7d5', 'c2c4', 'e7e6'],
  ['d2d4', 'g8f6', 'c2c4', 'g7g6'],
  ['e2e4', 'e7e6', 'd2d4', 'd7d5'],
  ['c2c4', 'e7e5', 'b1c3', 'g8f6'],
];

const dir = join(tmpdir(), `rdn-elo-${process.pid}`);
mkdirSync(dir, { recursive: true });
copyFileSync(join(ROOT, 'public/stockfish/stockfish-19-lite-single.js'), join(dir, 'sf.cjs'));
copyFileSync(join(ROOT, 'public/stockfish/stockfish-19-lite-single.wasm'), join(dir, 'sf.wasm'));

/** Un proceso de Stockfish con una cola de preguntas (una a la vez). */
async function engine(elo) {
  const sf = spawn(process.execPath, [join(dir, 'sf.cjs')], { stdio: ['pipe', 'pipe', 'ignore'] });
  let buffer = '';
  let waiter = null;
  const lines = [];
  sf.stdout.on('data', (chunk) => {
    buffer += chunk.toString();
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      lines.push(line);
      if (waiter && waiter.test(line)) {
        const w = waiter;
        waiter = null;
        w.resolve(line);
      }
    }
  });
  const ask = (cmd, pattern) =>
    new Promise((res) => {
      waiter = { test: (l) => pattern.test(l), resolve: res };
      sf.stdin.write(cmd + '\n');
    });
  await ask('uci', /^uciok/);
  const options = lines.filter((l) => l.startsWith('option name'));
  sf.stdin.write('setoption name Hash value 16\n');
  if (elo !== 'full') sf.stdin.write(`setoption name UCI_LimitStrength value true\nsetoption name UCI_Elo value ${elo}\n`);
  await ask('isready', /^readyok/);
  return {
    options,
    async best(moves, fen) {
      const pos = fen ? `position fen ${fen}` : 'position startpos';
      const line = await ask(`${pos}${moves.length ? ' moves ' + moves.join(' ') : ''}\ngo movetime ${MOVETIME}`, /^bestmove /);
      return line.split(/\s+/)[1];
    },
    async newGame() {
      await ask('ucinewgame\nisready', /^readyok/);
    },
    quit() {
      sf.stdin.write('quit\n');
      sf.kill();
    },
  };
}

async function playGame(white, black, opening) {
  const chess = new Chess();
  const moves = [];
  for (const uci of opening) {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    moves.push(uci);
  }
  await white.newGame();
  await black.newGame();
  while (!chess.isGameOver() && moves.length < MAX_PLIES) {
    const side = chess.turn() === 'w' ? white : black;
    const uci = await side.best(moves);
    if (!chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined })) throw new Error(`ilegal ${uci}`);
    moves.push(uci);
  }
  if (chess.isCheckmate()) return { winner: chess.turn() === 'w' ? 'b' : 'w', plies: moves.length };
  return { winner: null, plies: moves.length };
}

async function match(a, b) {
  const slots = await Promise.all(Array.from({ length: Math.min(JOBS, GAMES) }, async () => ({ a: await engine(a), b: await engine(b) })));
  const jobs = Array.from({ length: GAMES }, (_, i) => i);
  const score = { a: 0, b: 0, draws: 0, plies: 0 };
  await Promise.all(
    slots.map(async (slot) => {
      while (jobs.length) {
        const i = jobs.shift();
        const aWhite = i % 2 === 0;
        const r = await playGame(aWhite ? slot.a : slot.b, aWhite ? slot.b : slot.a, OPENINGS[Math.floor(i / 2) % OPENINGS.length]);
        score.plies += r.plies;
        if (r.winner === null) score.draws++;
        else if ((r.winner === 'w') === aWhite) score.a++;
        else score.b++;
      }
    }),
  );
  for (const s of slots) {
    s.a.quit();
    s.b.quit();
  }
  return score;
}

/** Posiciones con una pieza gorda colgando (el que mueve la puede capturar gratis). */
const HANGING = [
  { fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 4 4', good: ['f6h5'] }, // dama en h5
  { fen: 'rnbqkb1r/pppp1ppp/5n2/4p3/3PP3/8/PPP2PPP/RNBQKBNR b KQkq d3 0 3', good: ['f6e4', 'e5d4'] },
  { fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq d3 0 3', good: ['e5d4', 'c6d4'] },
  { fen: '4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1', good: ['d2d5'] }, // dama colgando
  { fen: '4k3/8/2n5/8/8/8/8/2R1K3 w - - 0 1', good: ['c1c6'] }, // caballo colgando
  { fen: 'r3k2r/ppp2ppp/2n5/3q4/8/2N5/PPP2PPP/R2QK2R w KQkq - 0 1', good: ['c3d5', 'd1d5'] }, // dama colgando
  { fen: '6k1/5ppp/8/8/8/8/1q3PPP/1R4K1 w - - 0 1', good: ['b1b2'] }, // dama por torre
];

async function hangingTest(elo, tries = 4) {
  const e = await engine(elo);
  let hits = 0;
  let total = 0;
  for (const p of HANGING) {
    for (let i = 0; i < tries; i++) {
      await e.newGame();
      const uci = await e.best([], p.fen);
      total++;
      if (p.good.includes(uci)) hits++;
    }
  }
  e.quit();
  return { hits, total };
}

const t0 = Date.now();
const probe = await engine('full');
const eloOpt = probe.options.find((o) => o.startsWith('option name UCI_Elo'));
const limitOpt = probe.options.find((o) => o.startsWith('option name UCI_LimitStrength'));
probe.quit();
console.log(`UCI_LimitStrength: ${limitOpt ?? 'NO'}`);
console.log(`UCI_Elo:           ${eloOpt ?? 'NO'}`);

for (const elo of ['1400', '1800', '2200', 'full']) {
  const r = await hangingTest(elo);
  console.log(`Pieza colgando, Elo ${elo.padEnd(4)}: la captura ${r.hits}/${r.total}`);
}

for (const [a, b] of PAIRS) {
  const s = await match(a, b);
  const pts = s.a + s.draws / 2;
  console.log(
    `Match ${a} vs ${b} (${GAMES} partidas, ${MOVETIME} ms/jugada): ${a} gana ${s.a}, ${b} gana ${s.b}, tablas ${s.draws} → ${a} ${pts}/${GAMES} · media ${Math.round(s.plies / GAMES)} medias jugadas`,
  );
}
console.log(`Total: ${Math.round((Date.now() - t0) / 1000)} s`);
