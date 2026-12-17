#!/usr/bin/env node
/**
 * Prueba REAL del nivel 5 (Stockfish en WASM) en Chromium, sobre el build de producción.
 *
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   node scripts/e2e-stockfish.cjs            (BASE=http://localhost:4173/  OUT=/tmp/e2e-stockfish)
 *
 * Comprueba: el .js y el .wasm de Stockfish NO se piden al abrir la app, SÍ al empezar una partida
 * de nivel 5; Stockfish contesta varias jugadas legales; no salta el aviso de plan B; y el .wasm
 * queda en la caché del service worker para jugar sin conexión. Después, con Stockfish bloqueado,
 * que la partida sigue con el motor propio (nivel 4) y sale el aviso.
 */
const { chromium } = require('playwright');
const { Chess } = require('chess.js');
const fs = require('fs');

const BASE = process.env.BASE || 'http://localhost:4173/';
const OUT = process.env.OUT || '/tmp/e2e-stockfish';
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };

fs.mkdirSync(OUT, { recursive: true });
let failed = 0;
function ok(name, cond, extra = '') {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FALLA'} ${name}${extra ? ' — ' + extra : ''}`);
}
const tid = (id) => `[data-testid="${id}"]`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(PHONE);
  const page = await ctx.newPage();
  const errors = [];
  const sfRequests = [];
  const logs = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
    if (/stockfish/i.test(m.text())) logs.push(m.text());
  });
  // Peticiones de la página y de sus workers.
  ctx.on('request', (r) => {
    if (r.url().includes('/stockfish/')) sfRequests.push(r.url());
  });
  const toasts = [];

  const state = () => page.evaluate(() => window.__rdn && window.__rdn.state());
  async function waitState(pred, ms, what) {
    const t0 = Date.now();
    for (;;) {
      const s = await state();
      if (s && pred(s)) return s;
      if (Date.now() - t0 > ms) throw new Error(`tiempo agotado esperando ${what}: ${JSON.stringify(s)}`);
      await sleep(100);
    }
  }

  try {
    await page.goto(BASE + '?e2e=1');
    await page.click(tid('onb-next'));
    await page.click(tid('onb-next'));
    await page.click(tid('onb-start'));
    await page.waitForSelector(tid('home-play-bot'));
    await sleep(800);
    ok('Stockfish no se descarga al abrir la app', sfRequests.length === 0, `${sfRequests.length} peticiones`);

    await page.click(tid('home-play-bot'));
    await page.waitForSelector(tid('bot-level-5'));
    const note = await page.textContent(tid('bot-level-5'));
    ok('el nivel 5 aparece y avisa de la descarga', /Oráculo/.test(note) && /2 MB/.test(note), note.replace(/\s+/g, ' ').trim());
    await page.click(tid('bot-level-5'));
    await page.click(tid('bot-color-w'));
    await page.screenshot({ path: `${OUT}/1-panel-bot.png` });
    await page.click(tid('bot-start'));
    await page.waitForSelector(tid('match-root'));

    // Recoge los toasts que vayan saliendo.
    const toastTimer = setInterval(async () => {
      try {
        const texts = await page.$$eval('[class*="toast"]', (els) => els.map((e) => e.textContent || ''));
        for (const t of texts) if (t && !toasts.includes(t)) toasts.push(t);
      } catch {
        /* la página puede estar navegando */
      }
    }, 200);

    const s0 = await waitState((s) => s.phase === 'playing', 15000, 'inicio de partida');
    ok('la partida de nivel 5 arranca', true, `juegas con ${s0.me}`);

    const prefer = ['e2e4', 'g1f3', 'f1c4', 'b1c3', 'd2d3', 'e1g1', 'c2c3', 'h2h3'];
    let replies = 0;
    let legalReplies = 0;
    let lastReplyMs = 0;
    const botMoves = [];
    for (let i = 0; i < 6; i++) {
      const s = await waitState((x) => x.phase !== 'playing' || x.turn === x.me, 20000, 'mi turno');
      if (s.phase !== 'playing') break;
      const legal = await page.evaluate(() => window.__rdn.legal());
      const uci = prefer.find((m) => legal.includes(m)) || legal[0];
      if (!(await page.evaluate((m) => window.__rdn.move(m), uci))) {
        ok(`jugada ${uci}`, false);
        break;
      }
      const t0 = Date.now();
      // Posición justo antes de que conteste el bot (le toca a él).
      const mid = await state();
      const after = await waitState((x) => x.phase !== 'playing' || x.ply >= s.ply + 2, 20000, 'respuesta de Stockfish');
      if (after.ply >= s.ply + 2) {
        replies++;
        lastReplyMs = Date.now() - t0;
        // Se reconstruye la jugada del bot con chess.js: debe ser una de las legales de la posición previa.
        if (mid.ply === s.ply + 1) {
          const board = (f) => f.split(' ')[0];
          const found = new Chess(mid.fen).moves({ verbose: true }).find((m) => {
            const c = new Chess(mid.fen);
            c.move(m);
            return board(c.fen()) === board(after.fen);
          });
          if (found) {
            legalReplies++;
            botMoves.push(found.lan);
          }
        }
      }
    }
    clearInterval(toastTimer);
    ok('Stockfish responde con jugadas legales', replies >= 5 && legalReplies === replies, `${replies} respuestas, ${legalReplies} verificadas (${botMoves.join(' ')}); última en ${lastReplyMs} ms`);

    const wasm = sfRequests.filter((u) => u.endsWith('.wasm'));
    const js = sfRequests.filter((u) => u.endsWith('.js'));
    ok('se pidió el .js de Stockfish por red', js.length >= 1, js[0] || '');
    ok('se pidió el .wasm de Stockfish por red', wasm.length >= 1, wasm[0] || '');
    const fallbackToast = toasts.some((t) => /no pudo cargar/i.test(t));
    ok('no hizo falta el plan B', !fallbackToast && !logs.some((l) => /motor propio/.test(l)), [...toasts, ...logs].join(' | '));
    await page.screenshot({ path: `${OUT}/2-partida-stockfish.png` });

    // Caché del service worker (para jugar sin conexión después).
    await sleep(1500);
    const cached = await page.evaluate(async () => {
      if (!('caches' in self)) return 'sin caches';
      const names = await caches.keys();
      const out = [];
      for (const n of names) {
        const c = await caches.open(n);
        for (const k of await c.keys()) if (k.url.includes('/stockfish/')) out.push(`${n}: ${k.url.split('/').pop()}`);
      }
      return out.join(', ');
    });
    const controlled = await page.evaluate(() => !!navigator.serviceWorker && !!navigator.serviceWorker.controller);
    if (controlled) ok('el .wasm queda en la caché del service worker', /\.wasm/.test(cached), cached || '(vacía)');
    else console.log(`AVISO la página aún no la controla el service worker (primer arranque): caché = ${cached || '(vacía)'}`);

    // Rendirse y volver.
    const st = await state();
    if (st.phase === 'playing') {
      await page.click(tid('match-menu'));
      await page.click(tid('match-resign'));
      await page.click(tid('match-resign-confirm'));
    }
    await page.waitForSelector(tid('result-root'), { timeout: 15000 });
    ok('la partida termina bien', true);
  } catch (err) {
    ok('flujo completo', false, String(err && err.stack ? err.stack : err));
    await page.screenshot({ path: `${OUT}/error.png` }).catch(() => {});
  }

  const realErrors = errors.filter((e) => !/favicon/.test(e));
  ok('sin errores en la consola', realErrors.length === 0, realErrors.slice(0, 5).join(' | '));
  await ctx.close();

  // ── Plan B: Stockfish bloqueado (como sin red) → juega el Rey y se avisa ──
  console.log('\n— Plan B: Stockfish inaccesible —');
  const ctx2 = await browser.newContext({ ...PHONE, serviceWorkers: 'block' });
  await ctx2.route('**/stockfish/**', (route) => route.abort());
  const p2 = await ctx2.newPage();
  try {
    await p2.goto(BASE + '?e2e=1');
    await p2.click(tid('onb-next'));
    await p2.click(tid('onb-next'));
    await p2.click(tid('onb-start'));
    await p2.click(tid('home-play-bot'));
    await p2.click(tid('bot-level-5'));
    await p2.click(tid('bot-color-b'));
    await p2.click(tid('bot-start'));
    await p2.waitForSelector(tid('match-root'));
    const toast = await p2.waitForSelector('.toast', { timeout: 12000 });
    const text = (await toast.textContent()) || '';
    ok('aviso discreto del plan B', /no pudo cargar/i.test(text), text.trim());
    const t0 = Date.now();
    for (;;) {
      const st = await p2.evaluate(() => window.__rdn && window.__rdn.state());
      if (st && st.ply >= 1) {
        ok('el bot (Rey de plan B) juega igualmente', true, `primera jugada a los ${Date.now() - t0} ms de ver el aviso`);
        break;
      }
      if (Date.now() - t0 > 15000) {
        ok('el bot (Rey de plan B) juega igualmente', false, JSON.stringify(st));
        break;
      }
      await sleep(100);
    }
  } catch (err) {
    ok('flujo del plan B', false, String(err && err.stack ? err.stack : err));
  }
  await browser.close();
  console.log(failed ? `\n${failed} comprobaciones fallidas` : '\nTodo OK');
  process.exit(failed ? 1 : 0);
})();
