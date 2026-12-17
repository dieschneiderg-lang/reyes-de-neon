#!/usr/bin/env node
/**
 * Calibración del Elo nominal de los bots 1–4 (motor propio) contra Stockfish con fuerza limitada.
 *
 *   node scripts/calibrate-bots.mjs                  (≈20 min con 4 núcleos)
 *   BUDGET_MIN=10 JOBS=4 node scripts/calibrate-bots.mjs
 *   PAIR=3,4 GAMES=24 node scripts/calibrate-bots.mjs    (duelo directo entre dos niveles)
 *
 * Cómo funciona:
 *  - Cada nivel juega contra Stockfish 19 lite (el mismo .js/.wasm de `public/stockfish/`) con
 *    `UCI_LimitStrength true` y varios `UCI_Elo` (el mínimo que admite es 1320), colores
 *    alternados y aperturas variadas (cada apertura se juega con los dos colores).
 *  - El bot usa `searchPosition` con su configuración real y su gestión de tiempo real
 *    (`planTime` con reloj simulado de Turbo 2+1: se descuenta el tiempo de búsqueda de verdad).
 *  - Stockfish piensa con `movetime` fijo (200 ms). Con fuerza limitada, Stockfish elige su jugada
 *    «débil» al llegar a una profundidad pequeña (1 + nivel interno, ≈8 a 2000 de Elo, ≈13 a 2400)
 *    que con 200 ms se alcanza de sobra, así que el tiempo corto apenas le resta fuerza.
 *  - Estimación por máxima verosimilitud (modelo logístico de Elo, tablas = medio punto) con error
 *    típico por la información de Fisher. Las anclas se eligen en escalera: cada ronda, el Stockfish
 *    más cercano a la estimación del momento (con una tabla virtual contra el ancla inicial como
 *    regularización, para que un 100 % o un 0 % no lleve la estimación al infinito). Si un nivel queda por debajo de 1320 (lo puntúa casi todo
 *    a cero) se le enfrenta al nivel inmediatamente superior y se resta la diferencia estimada.
 *
 * Ojo: el nivel 4 no tiene tope de nodos, solo de tiempo, así que en un ordenador rápido es algo más
 * fuerte que en un móvil. Los niveles 1–3 sí tienen tope de nodos y dependen menos de la máquina.
 * La tabla resultante se copia a mano en `src/meta/elo.ts` (BOT_ELO), redondeada a 50.
 */
import { fork, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir, availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF = fileURLToPath(import.meta.url);

/** Ritmo simulado para el bot: Turbo (2 min + 1 s). */
const CLOCK_MS = 120_000;
const INC_MS = 1_000;
const SF_MOVETIME_MS = Number(process.env.SF_MOVETIME ?? 200);
/** A partir de aquí la partida se da por tablas (casi nunca hace falta). */
const MAX_PLIES = 300;

/** Aperturas cortas y variadas (UCI). Cada una se juega con los dos colores. */
const OPENINGS = [
  ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
  ['e2e4', 'c7c5', 'g1f3', 'd7d6'],
  ['d2d4', 'd7d5', 'c2c4', 'e7e6'],
  ['d2d4', 'g8f6', 'c2c4', 'g7g6'],
  ['e2e4', 'e7e6', 'd2d4', 'd7d5'],
  ['e2e4', 'c7c6', 'd2d4', 'd7d5'],
  ['c2c4', 'e7e5', 'b1c3', 'g8f6'],
  ['g1f3', 'd7d5', 'g2g3', 'g8f6'],
  ['e2e4', 'd7d5', 'e4d5', 'd8d5'],
  ['d2d4', 'g8f6', 'c1g5', 'e7e6'],
  ['e2e4', 'e7e5', 'f1c4', 'g8f6'],
  ['d2d4', 'f7f5', 'g2g3', 'g8f6'],
];

// ─────────────────────────────────────────────────────────────────────────────
// Trabajador: juega las partidas que le manden
// ─────────────────────────────────────────────────────────────────────────────

async function worker() {
  const { runnerImport } = await import('vite');
  const { module: think } = await runnerImport(join(ROOT, 'src/engine/think.ts'), { root: ROOT, logLevel: 'silent' });
  const { Chess } = await import('chess.js');

  // Stockfish lee su .wasm al lado del .js; se copia como .cjs porque el package.json es "type": "module".
  const dir = join(tmpdir(), `rdn-sf-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(ROOT, 'public/stockfish/stockfish-19-lite-single.js'), join(dir, 'sf.cjs'));
  copyFileSync(join(ROOT, 'public/stockfish/stockfish-19-lite-single.wasm'), join(dir, 'sf.wasm'));
  const sf = spawn(process.execPath, [join(dir, 'sf.cjs')], { stdio: ['pipe', 'pipe', 'ignore'] });
  let buffer = '';
  let waiter = null;
  sf.stdout.on('data', (chunk) => {
    buffer += chunk.toString();
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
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
  sf.stdin.write('setoption name Hash value 16\nsetoption name UCI_LimitStrength value true\n');
  await ask('isready', /^readyok/);

  async function playGame(job) {
    const chess = new Chess();
    const moves = [];
    for (const uci of job.opening) {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      moves.push(uci);
    }
    // Lados: 'w' y 'b' → { kind: 'bot', level } o { kind: 'sf', elo }
    const sides = { w: job.white, b: job.black };
    const clock = { w: CLOCK_MS, b: CLOCK_MS };
    for (const side of ['w', 'b']) {
      if (sides[side].kind === 'sf') {
        sf.stdin.write('ucinewgame\n');
        sf.stdin.write(`setoption name UCI_Elo value ${sides[side].elo}\n`);
        await ask('isready', /^readyok/);
      }
    }
    let reason = 'max-plies';
    while (moves.length < MAX_PLIES) {
      if (chess.isGameOver()) break;
      const turn = chess.turn();
      const player = sides[turn];
      let uci;
      if (player.kind === 'sf') {
        const line = await ask(`position startpos moves ${moves.join(' ')}\ngo movetime ${SF_MOVETIME_MS}`, /^bestmove /);
        uci = line.split(/\s+/)[1];
      } else {
        const t0 = performance.now();
        const res = think.searchPosition({
          moves,
          level: player.level,
          clockMs: clock[turn],
          incMs: INC_MS,
          oppClockMs: clock[turn === 'w' ? 'b' : 'w'],
        });
        clock[turn] -= performance.now() - t0;
        if (clock[turn] <= 0) {
          reason = 'flag';
          return { winner: turn === 'w' ? 'b' : 'w', reason, plies: moves.length };
        }
        clock[turn] += INC_MS;
        uci = res.uci;
      }
      const ok = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
      if (!ok) throw new Error(`jugada ilegal ${uci}`);
      moves.push(uci);
    }
    if (chess.isCheckmate()) return { winner: chess.turn() === 'w' ? 'b' : 'w', reason: 'mate', plies: moves.length };
    if (chess.isGameOver()) reason = chess.isStalemate() ? 'stalemate' : chess.isThreefoldRepetition() ? 'threefold' : 'draw';
    return { winner: null, reason, plies: moves.length };
  }

  process.on('message', async (job) => {
    if (job === 'quit') {
      sf.kill();
      process.exit(0);
    }
    const t0 = Date.now();
    const result = await playGame(job);
    process.send({ id: job.id, ...result, ms: Date.now() - t0 });
  });
  process.send({ ready: true });
}

// ─────────────────────────────────────────────────────────────────────────────
// Coordinador
// ─────────────────────────────────────────────────────────────────────────────

const LN10_400 = Math.LN10 / 400;
const expected = (r, ra) => 1 / (1 + 10 ** ((ra - r) / 400));

/** Máxima verosimilitud de un rating frente a rivales de rating conocido. games: [{ opp, score }]. */
function mle(games) {
  let best = null;
  for (let r = -2000; r <= 3600; r += 1) {
    let ll = 0;
    for (const g of games) {
      const e = Math.min(1 - 1e-12, Math.max(1e-12, expected(r, g.opp)));
      ll += g.score * Math.log(e) + (1 - g.score) * Math.log(1 - e);
    }
    if (!best || ll > best.ll) best = { r, ll };
  }
  let info = 0;
  for (const g of games) {
    const e = expected(best.r, g.opp);
    info += LN10_400 * LN10_400 * e * (1 - e);
  }
  return { rating: best.r, se: info > 0 ? 1 / Math.sqrt(info) : Infinity };
}

async function main() {
  const jobs = Number(process.env.JOBS ?? Math.max(1, Math.min(4, availableParallelism())));
  const budgetMs = Number(process.env.BUDGET_MIN ?? 20) * 60_000;
  const perAnchor = Number(process.env.GAMES ?? 12);
  const started = Date.now();
  const log = (...a) => console.log(`[${((Date.now() - started) / 60000).toFixed(1)} min]`, ...a);

  const workers = [];
  for (let i = 0; i < jobs; i++) {
    const child = fork(SELF, ['--worker'], { cwd: ROOT });
    await new Promise((res) => child.once('message', res));
    workers.push(child);
  }
  log(`${jobs} trabajadores listos`);

  let nextId = 1;
  /** Ejecuta una tanda de partidas repartidas entre los trabajadores (respeta el presupuesto). */
  async function runBatch(specs) {
    const queue = specs.map((s) => ({ ...s, id: nextId++ }));
    const results = [];
    await Promise.all(
      workers.map(async (w) => {
        while (queue.length > 0) {
          if (Date.now() - started > budgetMs) return;
          const job = queue.shift();
          const res = await new Promise((done) => {
            const onMsg = (m) => {
              if (m.id === job.id) {
                w.off('message', onMsg);
                done(m);
              }
            };
            w.on('message', onMsg);
            w.send(job);
          });
          results.push({ job, res });
        }
      }),
    );
    return results;
  }

  /** n partidas del nivel `level` contra `opp` (alternando colores y aperturas). */
  function match(level, opp, n, offset = 0) {
    const specs = [];
    for (let i = 0; i < n; i++) {
      const opening = OPENINGS[Math.floor((i + offset) / 2) % OPENINGS.length];
      const subjectWhite = (i + offset) % 2 === 0;
      const bot = { kind: 'bot', level };
      specs.push({ level, opp, opening, white: subjectWhite ? bot : opp, black: subjectWhite ? opp : bot });
    }
    return specs;
  }

  const scoreOf = ({ job, res }) => {
    const subjectColor = job.white.kind === 'bot' && job.white.level === job.level ? 'w' : 'b';
    return res.winner === null ? 0.5 : res.winner === subjectColor ? 1 : 0;
  };

  const vsSf = { 1: [], 2: [], 3: [], 4: [] };
  const record = (results) => {
    for (const r of results) {
      if (r.job.opp.kind === 'sf') vsSf[r.job.level].push({ opp: r.job.opp.elo, score: scoreOf(r), res: r.res });
    }
  };

  // Modo duelo directo entre dos niveles: PAIR=3,4 (para ordenar niveles que Stockfish no separa).
  const pairOnly = typeof process.env.PAIR === 'string' && /^[1-4],[1-4]$/.test(process.env.PAIR);
  if (pairOnly) {
    const [a, b] = process.env.PAIR.split(',').map(Number);
    const results = await runBatch(match(a, { kind: 'bot', level: b }, Number(process.env.GAMES ?? 24)));
    const score = results.reduce((t, r) => t + scoreOf(r), 0);
    const diff = mle([...results.map((r) => ({ opp: 0, score: scoreOf(r) })), { opp: 0, score: 0.5 }]);
    log(`duelo nivel ${a} vs nivel ${b}: ${score}/${results.length} → diferencia ${diff.rating} ± ${Math.round(diff.se)} (positiva = el nivel ${a} es más fuerte)`);
    for (const w of workers) w.send('quit');
    return;
  }

  // Fases 1–3: escalera adaptativa. Cada ronda, cada nivel juega contra el Stockfish más cercano a
  // su estimación actual (máxima verosimilitud con una tabla «virtual» contra el ancla inicial,
  // para que un 100 % o un 0 % no mande la estimación al infinito).
  const firstAnchor = { 1: 1320, 2: 1320, 3: 1700, 4: 2100 };
  const regularized = (level) => mle([...vsSf[level], { opp: firstAnchor[level], score: 0.5 }]);
  const floorReached = (level) => {
    const games = vsSf[level];
    const pct = games.reduce((s, g) => s + g.score, 0) / Math.max(1, games.length);
    return games.length >= perAnchor && pct < 0.15 && games.every((g) => g.opp === 1320);
  };
  const rounds = Number(process.env.ROUNDS ?? 3);
  for (let round = 1; round <= rounds; round++) {
    const specs = [];
    for (const level of [4, 3, 2, 1]) {
      if (floorReached(level)) continue; // por debajo de 1320: se resuelve contra el nivel superior
      const anchor = round === 1 ? firstAnchor[level] : Math.max(1320, Math.min(3150, Math.round(regularized(level).rating / 50) * 50));
      specs.push(...match(level, { kind: 'sf', elo: anchor }, perAnchor, round - 1));
    }
    if (specs.length === 0) break;
    record(await runBatch(specs));
    for (const level of [1, 2, 3, 4]) log(`ronda ${round} nivel ${level}:`, summarize(vsSf[level]), `→ ${regularized(level).rating}`);
  }

  const estimates = {};
  for (const level of [4, 3, 2, 1]) {
    const games = vsSf[level];
    const pct = games.reduce((s, g) => s + g.score, 0) / Math.max(1, games.length);
    estimates[level] = { ...regularized(level), games: games.length, pct, method: 'Stockfish' };
    log(`nivel ${level}:`, summarize(games), `→ ${estimates[level].rating} ± ${Math.round(estimates[level].se)}`);
  }

  // Fase 3: niveles por debajo del suelo de Stockfish → contra el nivel inmediatamente superior.
  for (const level of [3, 2, 1]) {
    const e = estimates[level];
    if (!floorReached(level) && e.rating >= 1250) continue;
    const upper = estimates[level + 1];
    const n = 2 * perAnchor;
    const results = await runBatch(match(level, { kind: 'bot', level: level + 1 }, n));
    const games = results.map((r) => ({ opp: upper.rating, score: scoreOf(r) }));
    if (games.length === 0) continue;
    // Misma regularización (media tabla virtual) para que un 0 % no dé una diferencia infinita.
    const vs = mle([...games, { opp: upper.rating, score: 0.5 }]);
    const se = Math.sqrt(vs.se ** 2 + upper.se ** 2);
    estimates[level] = { rating: vs.rating, se, games: games.length, pct: games.reduce((s, g) => s + g.score, 0) / games.length, method: `vs nivel ${level + 1}` };
    log(`nivel ${level} vs nivel ${level + 1}:`, summarize(games), `→ ${vs.rating} ± ${Math.round(se)}`);
  }

  console.log('\n── Resultado ─────────────────────────────────────────────');
  for (const level of [1, 2, 3, 4]) {
    const e = estimates[level];
    console.log(
      `nivel ${level}: ${e.rating} (redondeado ${Math.round(e.rating / 50) * 50}) ± ${Math.round(e.se)} · ${e.games} partidas · ${(e.pct * 100).toFixed(0)} % · método: ${e.method}`,
    );
    if (e.method === 'Stockfish') {
      const byAnchor = new Map();
      for (const g of vsSf[level]) {
        const a = byAnchor.get(g.opp) ?? { n: 0, s: 0 };
        a.n++;
        a.s += g.score;
        byAnchor.set(g.opp, a);
      }
      for (const [opp, a] of byAnchor) console.log(`    vs SF ${opp}: ${a.s}/${a.n}`);
    }
  }
  log('fin');
  for (const w of workers) w.send('quit');
}

function summarize(games) {
  const s = games.reduce((t, g) => t + g.score, 0);
  return `${s}/${games.length}`;
}

if (process.argv.includes('--worker')) await worker();
else await main();
