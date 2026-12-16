const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:5181/dev/engine.html');
  await page.waitForFunction(() => !!window.devEngine);
  const res = await page.evaluate(async () => {
    const { bot } = window.devEngine;
    const out = {};
    // 1) Worker real: window.Worker existe y las respuestas llegan.
    out.hasWorker = typeof Worker !== 'undefined';
    const t0 = performance.now();
    const r = await bot.think({ moves: ['e2e4', 'e7e5', 'g1f3'], level: 4, clockMs: 60000, incMs: 0 });
    out.first = { uci: r.uci, depth: r.depth, nodes: r.nodes, searchMs: r.searchMs, elapsedMs: r.elapsedMs, wall: performance.now() - t0 };
    // 2) Mate en 1 a través del worker.
    const m = await bot.think({ moves: [], startFen: '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', level: 3, clockMs: 60000, incMs: 0 });
    out.mate = { uci: m.uci, mateIn: m.mateIn };
    // 3) cancel() rechaza con AbortError y rápido; después sigue funcionando.
    const p = bot.think({ moves: [], level: 4, clockMs: 180000, incMs: 0 });
    const tc = performance.now();
    setTimeout(() => bot.cancel(), 100);
    try { await p; out.cancel = 'NO-RECHAZO'; } catch (e) { out.cancel = e.name; out.cancelMs = performance.now() - tc; }
    const t1 = performance.now();
    const r2 = await bot.think({ moves: ['d2d4'], level: 2, clockMs: 60000, incMs: 0 });
    out.after = { uci: r2.uci, wall: performance.now() - t1 };
    // 4) Posición sin jugadas: rechaza con Error normal.
    try { await bot.think({ moves: [], startFen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', level: 1, clockMs: 60000, incMs: 0 }); out.noMoves = 'NO-RECHAZO'; }
    catch (e) { out.noMoves = e.name; }
    return out;
  });
  console.log(JSON.stringify(res, null, 1));
  const ok = res.hasWorker && res.first.uci && res.mate.uci === 'a1a8' && res.mate.mateIn === 1 &&
    res.cancel === 'AbortError' && res.cancelMs < 400 && res.after.uci && res.noMoves === 'Error' && errors.length === 0;
  if (errors.length) console.log('ERRORES', errors);
  await browser.close();
  console.log(ok ? 'PLAYWRIGHT OK' : 'PLAYWRIGHT FALLO');
  process.exit(ok ? 0 : 1);
})();
