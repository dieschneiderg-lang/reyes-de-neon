#!/usr/bin/env node
/**
 * Prueba de integración de la Práctica (Playwright + Chromium), sobre el build de producción.
 *
 *   npx vite build && npx vite preview --port 4181 --strictPort &
 *   node scripts/e2e-practice.cjs        (BASE=http://localhost:4181/  OUT=tmp-shots)
 *
 * Cubre: primer uso → inicio → práctica → al azar → resolver uno (sube el rating) → siguiente →
 * fallar otro a propósito y ver la solución (baja) → elegir un tema → recargar y ver que el progreso sigue.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:4181/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'tmp-shots');
const Q = '?e2e=1';
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };

fs.mkdirSync(OUT, { recursive: true });
let failed = 0;
const errors = [];
function ok(name, cond, extra = '') {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FALLA'} ${name}${extra ? ' — ' + extra : ''}`);
}
const tid = (id) => `[data-testid="${id}"]`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pstate = (page) => page.evaluate(() => window.__rdnPractice && window.__rdnPractice.state());
async function waitP(page, pred, ms = 20000, what = 'estado') {
  const t0 = Date.now();
  for (;;) {
    const s = await pstate(page);
    if (s && pred(s)) return s;
    if (Date.now() - t0 > ms) throw new Error(`tiempo agotado esperando ${what}: ${JSON.stringify(s)}`);
    await sleep(100);
  }
}

/** Resuelve el ejercicio actual jugando la solución. */
async function solve(page) {
  const sol = await page.evaluate(() => window.__rdnPractice.solution());
  for (;;) {
    const s = await waitP(page, (x) => x.status === 'turn' || x.status === 'done', 20000, 'turno');
    if (s.status === 'done') return s;
    const r = await page.evaluate((m) => window.__rdnPractice.move(m), sol[s.step]);
    if (r !== 'correct') throw new Error(`jugada ${sol[s.step]} → ${r}`);
    await waitP(page, (x) => x.step > s.step || x.status === 'done', 10000, 'jugada aplicada');
  }
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(PHONE);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  try {
    await page.goto(BASE + Q);
    await page.click(tid('onb-next'));
    await page.click(tid('onb-next'));
    await page.click(tid('onb-start'));
    await page.waitForSelector(tid('home-practice'));
    await sleep(500);
    await page.screenshot({ path: `${OUT}/practice-0-inicio.png` });
    ok('entrada de práctica visible en el inicio', true);

    await page.click(tid('home-practice'));
    await page.waitForSelector(tid('practice-random'));
    await page.waitForFunction(() => /26\.786/.test(document.querySelector('[data-testid="practice-total"]')?.textContent || ''), null, { timeout: 15000 });
    const r0 = Number((await page.textContent(tid('practice-rating'))).trim());
    ok('pantalla de práctica con rating inicial 1000', r0 === 1000, String(r0));
    await sleep(400);
    await page.screenshot({ path: `${OUT}/practice-1-principal.png` });
    await page.screenshot({ path: `${OUT}/practice-1b-principal-entera.png`, fullPage: true });

    // ── Al azar: resolver ──
    await page.click(tid('practice-random'));
    await page.waitForSelector(tid('practice-board'));
    const s1 = await waitP(page, (x) => x.status === 'turn', 20000, 'primer ejercicio');
    ok('ejercicio al azar cargado', !!s1.puzzleId, `${s1.puzzleId} (${s1.puzzleRating}), juegas con ${s1.me}`);
    const side = (await page.textContent(tid('practice-side'))).trim();
    ok('indicador de bando', side === (s1.me === 'w' ? 'Juegan blancas' : 'Juegan negras'), side);
    await sleep(900);
    await page.screenshot({ path: `${OUT}/practice-2-ejercicio.png` });

    // Pista visual en un ejercicio NO puntuado todavía no: la probamos en el que fallamos luego.
    const done1 = await solve(page);
    await page.waitForSelector(tid('practice-result'));
    const outcome1 = await page.getAttribute(tid('practice-result'), 'data-outcome');
    const delta1 = (await page.textContent(tid('practice-delta'))).trim();
    ok('resuelto a la primera', outcome1 === 'clean', outcome1);
    ok('el rating sube', /^\+\d+$/.test(delta1) && done1.rating > 1000, `${delta1} → ${done1.rating}`);
    const shownRating = Number((await page.textContent(tid('practice-rating'))).trim());
    ok('la barra muestra el rating nuevo', shownRating === done1.rating, String(shownRating));
    await sleep(1200);
    await page.screenshot({ path: `${OUT}/practice-3-resuelto.png` });

    // ── Siguiente: fallar a propósito ──
    await page.click(tid('practice-next'));
    const s2 = await waitP(page, (x) => x.status === 'turn' && x.puzzleId !== s1.puzzleId, 20000, 'segundo ejercicio');
    ok('siguiente ejercicio', s2.puzzleId !== s1.puzzleId, s2.puzzleId);
    const sol2 = await page.evaluate(() => window.__rdnPractice.solution());
    const legal = await page.evaluate(() => window.__rdnPractice.legal());
    let wrongResult = null;
    for (const m of legal) {
      if (m === sol2[s2.step]) continue;
      wrongResult = await page.evaluate((x) => window.__rdnPractice.move(x), m);
      if (wrongResult === 'wrong') break;
    }
    ok('una jugada equivocada se rechaza', wrongResult === 'wrong', wrongResult);
    const fb = (await page.textContent(tid('practice-feedback'))).trim();
    ok('aviso «Inténtalo de nuevo»', /inténtalo de nuevo/i.test(fb), fb);
    const s2b = await pstate(page);
    ok('la pieza vuelve: la posición no cambia', s2b.fen === s2.fen && s2b.status === 'turn');
    await page.click(tid('practice-hint'));
    await page.waitForSelector('.practice-hint--from', { timeout: 3000 });
    ok('la pista marca la casilla de origen', true);
    await sleep(500);
    await page.screenshot({ path: `${OUT}/practice-4-pista.png` });
    await page.click(tid('practice-solution'));
    await page.waitForSelector(tid('practice-result'), { timeout: 20000 });
    const outcome2 = await page.getAttribute(tid('practice-result'), 'data-outcome');
    const delta2 = (await page.textContent(tid('practice-delta'))).trim();
    const after2 = await pstate(page);
    ok('ver la solución termina el ejercicio', outcome2 === 'revealed', outcome2);
    ok('fallar baja el rating', /^−\d+$/.test(delta2) && after2.rating < done1.rating, `${delta2} → ${after2.rating}`);
    await sleep(800);
    await page.screenshot({ path: `${OUT}/practice-5-fallado.png` });

    // ── Elegir un tema ──
    await page.goBack();
    await page.waitForSelector(tid('practice-theme-fork'), { timeout: 8000 });
    ok('«atrás» vuelve a la pantalla de práctica', true);
    await page.click(tid('practice-theme-fork'));
    const s3 = await waitP(page, (x) => x.status === 'turn', 20000, 'ejercicio de tenedor');
    ok('tema elegido: el ejercicio es de ese tema', s3.themes.includes('fork'), s3.themes.join(' '));
    const title = (await page.textContent('.topbar__title')).trim();
    ok('título con el tema', /tenedor/i.test(title), title);
    const done3 = await solve(page);
    await page.waitForSelector(tid('practice-result'));
    ok('ejercicio de tema resuelto', done3.status === 'done');
    const finalRating = done3.rating;

    // ── Recargar: el progreso persiste ──
    await page.reload();
    await page.waitForSelector(tid('home-practice'), { timeout: 10000 });
    await page.click(tid('home-practice'));
    await page.waitForSelector(tid('practice-rating'));
    await page.waitForFunction(() => /26\.786/.test(document.querySelector('[data-testid="practice-total"]')?.textContent || ''), null, { timeout: 15000 });
    const r1 = Number((await page.textContent(tid('practice-rating'))).trim());
    const total = (await page.textContent(tid('practice-total'))).replace(/\s+/g, ' ');
    ok('tras recargar, el rating sigue', r1 === finalRating, `${r1} (esperado ${finalRating})`);
    ok('tras recargar, cuenta 3 ejercicios jugados', /jugados\s*3 \/ 26\.786/.test(total), total.slice(0, 60));
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('reyes-de-neon:practica') || '{}'));
    ok('progreso guardado con versión', stored.v === 1 && stored.games === 3, JSON.stringify({ v: stored.v, games: stored.games, today: stored.today }));
    await page.screenshot({ path: `${OUT}/practice-6-tras-recargar.png` });
  } catch (err) {
    ok('flujo completo', false, err.message);
    await page.screenshot({ path: `${OUT}/practice-error.png` }).catch(() => undefined);
  }
  ok('sin errores de consola', errors.length === 0, errors.slice(0, 5).join(' | '));
  await browser.close();
  console.log(failed ? `\n${failed} fallo(s)` : '\nTodo bien');
  process.exit(failed ? 1 : 0);
})();
