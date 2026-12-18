#!/usr/bin/env node
/**
 * Prueba REAL del análisis de partida (Stockfish en WASM) y de los ritmos largos con un bot intermedio.
 *
 *   npx vite build && npx vite preview --port 4173 --strictPort &
 *   node scripts/e2e-review.cjs        (BASE=http://localhost:4173/  OUT=tmp-shots)
 *
 * En escritorio (1440×900) y en móvil (390×844): juega contra el bot regalando la dama, se rinde, pulsa
 * «Analizar partida», espera al análisis de Stockfish y comprueba: error grave marcado, precisión de los
 * dos bandos, flechas del teclado, «Siguiente error», «Reintentar» con la jugada del motor y «Explorar»
 * con evaluación en vivo; después, la misma partida desde el historial del perfil. Además, una partida
 * 15+10 contra el nivel 7 (Stockfish a 1600): respuesta legal y el reloj suma el incremento.
 */
const { chromium } = require('playwright');
const { Chess } = require('chess.js');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:4173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'tmp-shots');
const Q = '?e2e=1';
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };

fs.mkdirSync(OUT, { recursive: true });
let failed = 0;
function ok(name, cond, extra = '') {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FALLA'} ${name}${extra ? ' — ' + extra : ''}`);
}
const tid = (id) => `[data-testid="${id}"]`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function poll(fn, pred, ms, what) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v && pred(v)) return v;
    if (Date.now() - t0 > ms) throw new Error(`tiempo agotado esperando ${what}: ${JSON.stringify(v)}`);
    await sleep(150);
  }
}
const matchState = (page) => page.evaluate(() => window.__rdn && window.__rdn.state());
const reviewState = (page) => page.evaluate(() => window.__rdnReview && window.__rdnReview.state());
/** Estado del análisis cuando cumple `pred` (la pantalla tarda un fotograma en repintar), o el último. */
async function settled(page, pred, ms = 2000) {
  const t0 = Date.now();
  for (;;) {
    const s = await reviewState(page);
    if ((s && pred(s)) || Date.now() - t0 > ms) return s;
    await sleep(60);
  }
}

async function onboarding(page) {
  await page.goto(BASE + Q);
  await page.click(tid('onb-next'));
  await page.click(tid('onb-next'));
  await page.click(tid('onb-start'));
  await page.waitForSelector(tid('home-play-bot'));
}

/** Una jugada de dama que la deja en prise (la captura una pieza que no es la dama rival). */
function hangQueen(fen) {
  const c = new Chess(fen);
  for (const m of c.moves({ verbose: true })) {
    if (m.piece !== 'q' || m.captured) continue;
    const d = new Chess(fen);
    d.move(m);
    if (d.isCheck()) continue;
    if (d.moves({ verbose: true }).some((r) => r.to === m.to && r.captured === 'q' && r.piece !== 'q')) return m.lan;
  }
  return null;
}

/** Partida corta contra el bot (nivel 1, blancas): saca la dama, la regala y se rinde. */
async function playAndBlunder(page, label) {
  await page.click(tid('home-play-bot'));
  await page.click(tid('bot-level-1'));
  await page.click(tid('bot-color-w'));
  await page.click(tid('bot-start'));
  await page.waitForSelector(tid('match-root'));
  await poll(() => matchState(page), (s) => s.phase === 'playing', 15000, 'inicio');
  const plan = ['e2e4', 'd1f3', 'd1h5', 'f1c4', 'b1c3', 'g1e2', 'd2d3'];
  let hung = null;
  for (let i = 0; i < 8 && !hung; i++) {
    const s = await poll(() => matchState(page), (x) => x.phase !== 'playing' || x.turn === x.me, 15000, 'mi turno');
    if (s.phase !== 'playing') break;
    const legal = await page.evaluate(() => window.__rdn.legal());
    let uci = i >= 2 ? hangQueen(s.fen) : null;
    if (uci) hung = uci;
    else uci = plan.find((m) => legal.includes(m)) || legal[0];
    await page.evaluate((m) => window.__rdn.move(m), uci);
    await poll(() => matchState(page), (x) => x.phase !== 'playing' || x.ply >= s.ply + 2, 15000, 'respuesta del bot');
  }
  ok(`${label}: dama regalada`, !!hung, hung || 'no hubo ocasión');
  const st = await matchState(page);
  if (st.phase === 'playing') {
    await page.click(tid('match-menu'));
    await page.click(tid('match-resign'));
    await page.click(tid('match-resign-confirm'));
  }
  await page.waitForSelector(tid('result-root'), { timeout: 15000 });
  return st.ply;
}

async function checkReview(page, label, shot) {
  await page.waitForSelector(tid('review-root'), { timeout: 10000 });
  const prog = await page.$(tid('review-progress'));
  ok(`${label}: barra de progreso del análisis`, !!prog);
  const t0 = Date.now();
  const done = await poll(() => reviewState(page), (s) => s.status !== 'running', 180000, 'fin del análisis');
  ok(`${label}: Stockfish termina el análisis`, done.status === 'done', `${done.status} en ${Math.round((Date.now() - t0) / 1000)} s, ${done.plies} medias jugadas`);
  const blunders = done.classes.map((c, i) => (c === 'blunder' && i % 2 === 0 ? i + 1 : 0)).filter(Boolean);
  ok(`${label}: al menos un error grave tuyo`, blunders.length > 0, `clases: ${done.classes.join(',')}`);
  const accW = (await page.textContent(tid('review-accuracy-w'))).trim();
  const accB = (await page.textContent(tid('review-accuracy-b'))).trim();
  ok(`${label}: precisión de los dos bandos`, /\d+ %/.test(accW) && /\d+ %/.test(accB), `blancas ${accW} · negras ${accB}`);
  const marked = await page.getAttribute(tid(`review-move-${blunders[0]}`), 'data-class');
  ok(`${label}: la jugada sale marcada como error grave`, marked === 'blunder', `${blunders[0]}: ${marked}`);
  const sym = (await page.textContent(tid(`review-move-${blunders[0]}`))).trim();
  ok(`${label}: con su «??»`, /\?\?$/.test(sym), sym);

  // Teclado.
  await page.keyboard.press('Home');
  let s = await settled(page, (x) => x.cursor === 0);
  const atStart = s.cursor === 0;
  await page.keyboard.press('ArrowRight');
  s = await settled(page, (x) => x.cursor === 1);
  await page.keyboard.press('ArrowRight');
  s = await settled(page, (x) => x.cursor === 2);
  const twoIn = s.cursor === 2;
  await page.keyboard.press('ArrowLeft');
  s = await settled(page, (x) => x.cursor === 1);
  ok(`${label}: flechas del teclado`, atStart && twoIn && s.cursor === 1, `cursor ${s.cursor}`);
  await page.click(tid('review-move-3'));
  s = await settled(page, (x) => x.cursor === 3);
  ok(`${label}: clic en una jugada de la lista`, s.cursor === 3);

  // Siguiente error.
  await page.keyboard.press('Home');
  await settled(page, (x) => x.cursor === 0);
  await page.click(tid('review-next-mistake'));
  const firstMine = done.classes.findIndex((c, i) => i % 2 === 0 && (c === 'inaccuracy' || c === 'mistake' || c === 'blunder')) + 1;
  s = await settled(page, (x) => x.cursor === firstMine);
  ok(`${label}: «Siguiente error» salta a tu primer fallo`, s.cursor === firstMine, `cursor ${s.cursor}, esperado ${firstMine}`);
  await page.click(tid(`review-move-${blunders[0]}`));
  await settled(page, (x) => x.cursor === blunders[0]);
  await sleep(400);
  const evalText = await page.getAttribute(tid('review-eval'), 'data-score');
  ok(`${label}: barra de evaluación con valor`, !!evalText && evalText !== '—', evalText);
  await page.screenshot({ path: `${OUT}/${shot}-1-revision.png` });

  // Reintentar con la jugada del motor.
  s = await settled(page, (x) => x.cursor === blunders[0] && !!x.best);
  if (await page.$(tid('review-retry'))) {
    await page.click(tid('review-retry'));
    await page.evaluate((m) => window.__rdnReview.move(m), s.best);
    const r = await poll(() => reviewState(page), (x) => x.retry === 'ok' || x.retry === 'fail', 15000, 'veredicto del reintento');
    ok(`${label}: «Reintentar» acepta la jugada del motor`, r.retry === 'ok', `${s.best} → ${r.retry}`);
    await page.screenshot({ path: `${OUT}/${shot}-2-reintentar.png` });
    await page.click(tid('review-retry-back'));
  } else ok(`${label}: botón «Reintentar» en tu error grave`, false);

  // Explorar con evaluación en vivo.
  await page.click(tid('review-explore'));
  const live = await poll(() => reviewState(page), (x) => x.mode === 'explore' && x.liveLines >= 2 && x.liveDepth >= 8, 20000, 'evaluación en vivo');
  ok(`${label}: Explorar con evaluación en vivo (MultiPV)`, true, `${live.liveLines} líneas, prof. ${live.liveDepth}`);
  // Una jugada libre (de cualquier bando) y la evaluación vuelve a llegar para la posición nueva.
  const free = new Chess(live.fen).moves({ verbose: true })[0].lan;
  await page.evaluate((m) => window.__rdnReview.move(m), free);
  const moved = await poll(() => reviewState(page), (x) => x.exploreMoves === 1 && x.liveLines >= 1 && x.fen !== live.fen, 20000, 'evaluación tras mover');
  ok(`${label}: en Explorar se mueve libremente y se reevalúa`, moved.exploreMoves === 1, `${free}, ${moved.liveLines} líneas`);
  await page.screenshot({ path: `${OUT}/${shot}-3-explorar.png` });
  await page.click(tid('review-explore-back'));
  s = await settled(page, (x) => x.mode === 'game');
  ok(`${label}: vuelta a la partida`, s.mode === 'game');
}

async function desktopOrPhone(browser, device, label, shot) {
  console.log(`\n— Análisis (${label}) —`);
  const ctx = await browser.newContext(device);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  try {
    await onboarding(page);
    await sleep(500);
    await page.screenshot({ path: `${OUT}/${shot}-0-ritmos.png` });
    await page.click(tid('home-play-bot'));
    await page.waitForSelector(tid('bot-level-10'));
    await sleep(500);
    await page.screenshot({ path: `${OUT}/${shot}-0-bots.png` });
    const order = await page.$$eval('[data-testid^="bot-level-"][role="radio"]', (els) => els.map((e) => e.getAttribute('data-testid')));
    ok(`${label}: 10 bots ordenados por Elo`, order.join(',') === 'bot-level-1,bot-level-6,bot-level-2,bot-level-7,bot-level-8,bot-level-9,bot-level-10,bot-level-3,bot-level-4,bot-level-5', order.join(','));
    await page.keyboard.press('Escape');
    await sleep(300);

    await playAndBlunder(page, label);
    await sleep(900);
    await page.click(tid('result-analyze'));
    await checkReview(page, label, shot);

    // Desde el historial del perfil: la misma partida, con sus jugadas guardadas.
    await page.goBack();
    await page.waitForSelector(tid('home-play-bot'));
    await page.click(tid('nav-profile'));
    await page.waitForSelector(tid('history-analyze-0'), { timeout: 8000 });
    await page.click(tid('history-analyze-0'));
    await page.waitForSelector(tid('review-root'));
    const again = await poll(() => reviewState(page), (s) => s.status !== 'running', 180000, 'análisis desde el historial');
    ok(`${label}: análisis desde el historial del perfil`, again.status === 'done' && again.plies > 0, `${again.plies} medias jugadas`);
  } catch (err) {
    ok(`${label}: flujo completo`, false, String(err && err.stack ? err.stack : err));
    await page.screenshot({ path: `${OUT}/${shot}-error.png` }).catch(() => {});
  }
  const real = errors.filter((e) => !/favicon/.test(e));
  ok(`${label}: sin errores de consola`, real.length === 0, real.slice(0, 5).join(' | '));
  await ctx.close();
}

async function longGame(browser) {
  console.log('\n— 15+10 contra el nivel 7 (Stockfish a 1600) —');
  const ctx = await browser.newContext(PHONE);
  const page = await ctx.newPage();
  const errors = [];
  const toasts = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  try {
    await onboarding(page);
    await page.click(tid('tc-rapida15'));
    await page.click(tid('home-play-bot'));
    await page.click(tid('bot-level-7'));
    await page.click(tid('bot-color-w'));
    await page.click(tid('bot-start'));
    await page.waitForSelector(tid('match-root'));
    const s0 = await poll(() => matchState(page), (s) => s.phase === 'playing', 15000, 'inicio');
    ok('15+10: relojes a 15 minutos', s0.clocks.w <= 900000 && s0.clocks.w > 890000 && s0.clocks.b === 900000, JSON.stringify(s0.clocks));
    const clockText = (await page.textContent(tid('clock-b'))).trim();
    ok('15+10: el reloj se ve como 15:00', clockText === '15:00', clockText);
    let legalReplies = 0;
    let incOk = false;
    const t0 = Date.now();
    for (const uci of ['e2e4', 'g1f3', 'f1c4']) {
      const s = await poll(() => matchState(page), (x) => x.phase !== 'playing' || x.turn === x.me, 30000, 'mi turno');
      if (s.phase !== 'playing') break;
      const legal = await page.evaluate(() => window.__rdn.legal());
      const move = legal.includes(uci) ? uci : legal[0];
      await page.evaluate((m) => window.__rdn.move(m), move);
      const mid = await matchState(page);
      // Tras mover, tu reloj suma 10 s: queda por encima de lo que tenías antes de mover.
      if (mid.clocks.w > s.clocks.w + 5000) incOk = true;
      const after = await poll(() => matchState(page), (x) => x.phase !== 'playing' || x.ply >= s.ply + 2, 30000, 'respuesta de Stockfish');
      const found = new Chess(mid.fen).moves({ verbose: true }).find((m) => {
        const c = new Chess(mid.fen);
        c.move(m);
        return c.fen().split(' ')[0] === after.fen.split(' ')[0];
      });
      if (found) legalReplies++;
      const texts = await page.$$eval('.toast', (els) => els.map((e) => e.textContent || ''));
      for (const t of texts) if (!toasts.includes(t)) toasts.push(t);
    }
    ok('15+10: Stockfish limitado responde con jugadas legales', legalReplies === 3, `${legalReplies}/3 en ${Math.round((Date.now() - t0) / 1000)} s`);
    ok('15+10: el reloj suma el incremento', incOk);
    ok('15+10: sin plan B', !toasts.some((t) => /no pudo cargar/i.test(t)), toasts.join(' | '));
    await page.screenshot({ path: `${OUT}/review-15mas10-nivel7.png` });
    await page.click(tid('match-menu'));
    await page.click(tid('match-resign'));
    await page.click(tid('match-resign-confirm'));
    await page.waitForSelector(tid('result-root'), { timeout: 15000 });
  } catch (err) {
    ok('15+10: flujo completo', false, String(err && err.stack ? err.stack : err));
    await page.screenshot({ path: `${OUT}/review-15mas10-error.png` }).catch(() => {});
  }
  const real = errors.filter((e) => !/favicon/.test(e));
  ok('15+10: sin errores de consola', real.length === 0, real.slice(0, 5).join(' | '));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  await desktopOrPhone(browser, DESKTOP, 'escritorio', 'review-escritorio');
  await desktopOrPhone(browser, PHONE, 'móvil', 'review-movil');
  await longGame(browser);
  await browser.close();
  console.log(failed ? `\n${failed} FALLOS` : '\nTodo OK');
  process.exit(failed ? 1 : 0);
})();
