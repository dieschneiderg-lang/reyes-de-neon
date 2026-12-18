#!/usr/bin/env node
/**
 * Prueba REAL del análisis (src/analysis) con Stockfish 19 lite en Chromium.
 *
 *   npx vite --port 4186 --strictPort &          (las páginas de dev/ no van en el build de producción)
 *   node scripts/check-analysis.cjs              (URL=http://localhost:4186/dev/analysis.html  CPU=4)
 *
 * Comprueba: una partida corta en la que las blancas regalan la dama sale como «error grave» y el motor
 * propone otra jugada legal; una partida de 40 medias jugadas tarda lo razonable (también con la CPU
 * frenada ×CPU para parecerse a un móvil); el modo posición da 3 líneas; cancelar a mitad funciona y el
 * analizador sigue sirviendo; un mate final se detecta; dos analizadores a la vez no se pisan.
 */
const { chromium } = require('playwright');

const URL_ = process.env.URL || 'http://localhost:4186/dev/analysis.html';
const CPU = Number(process.env.CPU || 4);
let failed = 0;
function ok(name, cond, extra = '') {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FALLA'} ${name}${extra ? ' — ' + extra : ''}`);
}

// 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.Qe2 Bc5 5.Qe3?? Bxe3 6.dxe3
const BLUNDER = 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d1e2 f8c5 e2e3 c5e3 d2e3'.split(' ');
// Española cerrada, 40 medias jugadas.
const RUY =
  'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 c3c4 c7c6 c4b5 a6b5 b1c3 c8b7 c1g5 b5b4 c3b1 h7h6 g5h4 c6c5 d4e5 f6e4 h4e7 d8e7 e5d6 e7f6 b1d2 e4d6'.split(
    ' ',
  );

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(URL_);
  await page.waitForFunction(() => !!window.devAnalysis);

  // ── 1. Error grave evidente ──
  const blunder = await page.evaluate(async (moves) => {
    const { analyzer, rules } = window.devAnalysis;
    const t0 = performance.now();
    await analyzer.preload();
    const loadMs = performance.now() - t0;
    const r = await analyzer.analyzeGame({ moves }, { movetimeMs: 300 });
    const p = r.plies[8];
    return {
      loadMs,
      totalMs: r.elapsedMs,
      cls: r.plies.map((x) => `${x.san}:${x.classification}`).join(' '),
      ply: { san: p.san, cls: p.classification, cpLoss: p.cpLoss, winLoss: p.winLoss, best: p.bestMove, bestSan: p.bestSan, pv: p.pv.san.join(' '), before: p.evalBefore, after: p.evalAfter },
      bestLegal: p.bestMove ? rules(p.fenBefore, p.bestMove) !== null : false,
      accuracy: r.accuracy,
      acpl: r.acpl,
    };
  }, BLUNDER);
  console.log(`  carga del motor: ${Math.round(blunder.loadMs)} ms · partida de ${BLUNDER.length} medias jugadas: ${Math.round(blunder.totalMs)} ms`);
  console.log(`  ${blunder.cls}`);
  console.log(`  5.Qe3: ${JSON.stringify(blunder.ply)}`);
  console.log(`  precisión ${JSON.stringify(blunder.accuracy)} · ACPL ${JSON.stringify(blunder.acpl)}`);
  ok('5.Qe3?? es «error grave»', blunder.ply.cls === 'blunder' && blunder.ply.san === 'Qe3');
  ok('el motor propone otra jugada, legal', blunder.bestLegal && blunder.ply.best !== 'e2e3', blunder.ply.bestSan);
  ok('las blancas salen con peor precisión', blunder.accuracy.w < blunder.accuracy.b);

  // ── 2. Tiempo de una partida de 40 medias jugadas (300 ms por posición) ──
  const timing = async (label) =>
    page.evaluate(async (moves) => {
      const { analyzer, rules } = window.devAnalysis;
      // Valida la línea con las reglas y se queda con lo legal.
      let fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
      const legal = [];
      for (const m of moves) {
        const s = rules(fen, m);
        if (!s) break;
        legal.push(m);
        fen = s.fen;
      }
      const r = await analyzer.analyzeGame({ moves: legal });
      return { plies: legal.length, ms: r.elapsedMs, depths: r.plies.map((p) => p.depth), accuracy: r.accuracy, counts: r.counts };
    }, RUY);
  const fast = await timing('normal');
  const avgDepth = (d) => (d.reduce((a, b) => a + b, 0) / d.length).toFixed(1);
  console.log(`  Española (${fast.plies} medias jugadas), CPU normal: ${Math.round(fast.ms)} ms · profundidad media ${avgDepth(fast.depths)} · precisión ${JSON.stringify(fast.accuracy)}`);
  ok('40 medias jugadas en menos de 30 s (CPU normal)', fast.plies === 40 && fast.ms < 30_000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const slow = await timing('lenta');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.log(`  Española, CPU ×${CPU} más lenta: ${Math.round(slow.ms)} ms · profundidad media ${avgDepth(slow.depths)}`);
  ok(`40 medias jugadas en menos de 30 s con CPU ×${CPU} más lenta`, slow.ms < 30_000);

  // ── 3. Modo posición: 3 líneas ──
  const watch = await page.evaluate(async () => {
    const { analyzer } = window.devAnalysis;
    let updates = 0;
    const w = analyzer.watchPosition({ moves: ['e2e4', 'e7e5', 'g1f3'] }, { multiPv: 3, onUpdate: () => updates++ });
    await new Promise((r) => setTimeout(r, 2000));
    const last = await w.stop();
    return { updates, depth: last.depth, lines: last.lines.map((l) => `${l.score.cp}: ${l.pv.san.slice(0, 4).join(' ')}`), final: last.final };
  });
  console.log(`  posición tras 1.e4 e5 2.Nf3 (2 s): prof. ${watch.depth}, ${watch.updates} actualizaciones\n    ${watch.lines.join('\n    ')}`);
  ok('modo posición: 3 líneas, profundidad ≥ 12 en 2 s, final tras stop()', watch.lines.length === 3 && watch.depth >= 12 && watch.final);

  // ── 4. Cancelar a mitad y seguir ──
  const cancel = await page.evaluate(async (moves) => {
    const { analyzer } = window.devAnalysis;
    let seen = 0;
    const p = analyzer.analyzeGame({ moves }, { onProgress: () => seen++ });
    await new Promise((r) => setTimeout(r, 1000));
    analyzer.cancel();
    let name = '';
    try {
      await p;
    } catch (e) {
      name = e.name;
    }
    const t0 = performance.now();
    const again = await analyzer.analyzeGame({ moves: moves.slice(0, 4) }, { movetimeMs: 100 });
    return { name, seen, againPlies: again.plies.length, againMs: performance.now() - t0 };
  }, RUY);
  ok('cancelar a mitad → AbortError, y el siguiente análisis va bien', cancel.name === 'AbortError' && cancel.seen < 20 && cancel.againPlies === 4, JSON.stringify(cancel));

  // ── 5. Mate final y posición terminal ──
  const mate = await page.evaluate(async () => {
    const { analyzer } = window.devAnalysis;
    const r = await analyzer.analyzeGame({ moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'] }, { movetimeMs: 200 });
    const w = analyzer.watchPosition({ moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'] }, { onUpdate: () => undefined });
    const final = await Promise.race([w.done, new Promise((r) => setTimeout(() => r('colgado'), 3000))]);
    return { terminal: r.terminal, cls: r.plies.map((p) => p.classification), last: r.evals[4], watch: final };
  });
  ok('mate del loco: terminal=checkmate, 2.g4 error grave, …Qh4# la mejor', mate.terminal === 'checkmate' && mate.cls[2] === 'blunder' && mate.cls[3] === 'best', JSON.stringify(mate.cls));
  ok('modo posición en un mate: termina solo', mate.watch !== 'colgado' && mate.watch.terminal === 'checkmate', JSON.stringify(mate.watch));

  // ── 6. Dos analizadores a la vez (cada uno con su worker) ──
  const parallel = await page.evaluate(async (moves) => {
    const { Analyzer, rules } = window.devAnalysis;
    const a = new Analyzer({ rules });
    const b = new Analyzer({ rules });
    const [ra, rb] = await Promise.all([a.analyzeGame({ moves }, { movetimeMs: 100 }), b.analyzeGame({ moves }, { movetimeMs: 100 })]);
    a.dispose();
    b.dispose();
    return { a: ra.plies[8].classification, b: rb.plies[8].classification };
  }, BLUNDER);
  ok('dos analizadores en paralelo no se pisan', parallel.a === 'blunder' && parallel.b === 'blunder', JSON.stringify(parallel));

  ok('sin errores en la consola', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failed ? `\n${failed} comprobaciones FALLAN` : '\nTodo OK');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
