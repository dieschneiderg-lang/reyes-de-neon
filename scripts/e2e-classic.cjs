#!/usr/bin/env node
/**
 * Prueba de integración del modo Clásico (Playwright + Chromium), sobre el build de producción.
 *
 *   npx vite build && npx vite preview --port 4173 --strictPort &
 *   BASE=http://localhost:4173/ node scripts/e2e-classic.cjs        (OUT=tmp-shots)
 *
 * En escritorio (1440×900) y en móvil (390×844 @2x): activa el Clásico desde Ajustes, juega contra el
 * bot nivel 1 (una jugada con clics reales en el canvas, en escritorio otra arrastrando, el resto con
 * el gancho de pruebas), resuelve un ejercicio de práctica, recarga y comprueba que el ajuste sigue.
 * Sin errores de consola. Además deja capturas de las pantallas principales en OUT.
 */
const { chromium } = require('playwright');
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

const state = (page) => page.evaluate(() => window.__rdn && window.__rdn.state());
async function waitState(page, pred, ms, what) {
  const t0 = Date.now();
  for (;;) {
    const s = await state(page);
    if (s && pred(s)) return s;
    if (Date.now() - t0 > ms) throw new Error(`tiempo agotado esperando ${what}: ${JSON.stringify(s)}`);
    await sleep(100);
  }
}
const pstate = (page) => page.evaluate(() => window.__rdnPractice && window.__rdnPractice.state());
async function waitP(page, pred, ms, what) {
  const t0 = Date.now();
  for (;;) {
    const s = await pstate(page);
    if (s && pred(s)) return s;
    if (Date.now() - t0 > ms) throw new Error(`tiempo agotado esperando ${what}: ${JSON.stringify(s)}`);
    await sleep(100);
  }
}

/** Centro de una casilla en coordenadas de página, a partir del canvas clásico (cuadrado centrado). */
async function squarePoint(page, sq, me) {
  const box = await page.locator('canvas[data-board-style="classic"]').first().boundingBox();
  const side = Math.min(box.width, box.height);
  const x0 = box.x + (box.width - side) / 2;
  const y0 = box.y + (box.height - side) / 2;
  const s = side / 8;
  const f = sq.charCodeAt(0) - 97;
  const r = Number(sq[1]) - 1;
  const col = me === 'w' ? f : 7 - f;
  const row = me === 'w' ? 7 - r : r;
  return { x: x0 + (col + 0.5) * s, y: y0 + (row + 0.5) * s };
}

async function press(page, p, touch) {
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

async function run(browser, label, opts) {
  console.log(`\n— ${label} —`);
  const touch = !!opts.hasTouch;
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  const shot = (name) => page.screenshot({ path: `${OUT}/classic-${label}-${name}.png` });

  await page.goto(BASE + Q);
  await page.click(tid('onb-next'));
  await page.click(tid('onb-next'));
  await page.click(tid('onb-start'));
  await page.waitForSelector(tid('home-play-bot'));
  await sleep(500);
  await shot('0-inicio');

  // ── Arena por defecto: captura de partida para comparar ──
  await page.click(tid('home-play-bot'));
  await page.click(tid('bot-level-1'));
  await page.click(tid('bot-start'));
  await page.waitForSelector(tid('match-root'));
  await waitState(page, (s) => s.phase === 'playing', 12000, 'inicio de partida (arena)');
  const arenaStyle = await page.getAttribute(tid('match-root'), 'data-board-style');
  ok(`${label}: arena por defecto`, arenaStyle === 'arena', arenaStyle);
  await sleep(900);
  await shot('1-partida-arena');
  await page.click(tid('match-menu'));
  await page.click(tid('match-resign'));
  await page.click(tid('match-resign-confirm'));
  await page.waitForSelector(tid('result-root'), { timeout: 15000 });
  await page.click(tid('result-home'));
  await page.waitForSelector(tid('home-play-bot'));

  // ── Activar el Clásico en Ajustes ──
  await page.click(tid('nav-settings'));
  await page.waitForSelector(tid('set-board-style'));
  await page.click(tid('set-board-style'));
  const st = await page.getAttribute(tid('set-board-style'), 'data-style');
  ok(`${label}: Ajustes → Clásico`, st === 'classic', st);
  await sleep(300);
  await shot('2-ajustes');
  await page.goBack();
  await page.waitForSelector(tid('home-play-bot'));

  // ── Partida contra el bot nivel 1 ──
  await page.click(tid('home-play-bot'));
  await page.click(tid('bot-level-1'));
  await page.click(tid('bot-start'));
  await page.waitForSelector(tid('match-root'));
  const s0 = await waitState(page, (s) => s.phase === 'playing', 12000, 'inicio de partida');
  ok(`${label}: la partida arranca en clásico`, (await page.getAttribute(tid('match-root'), 'data-board-style')) === 'classic');
  ok(`${label}: canvas clásico visible`, await page.locator('canvas[data-board-style="classic"]').first().isVisible());
  const me = s0.me;

  // Jugada con clics reales (tocar origen y destino).
  let s = await waitState(page, (x) => x.phase !== 'playing' || x.turn === x.me, 15000, 'mi turno');
  let legal = await page.evaluate(() => window.__rdn.legal());
  let uci = ['e2e4', 'd2d4', 'e7e5', 'd7d5', 'g8f6'].find((m) => legal.includes(m)) || legal[0];
  await press(page, await squarePoint(page, uci.slice(0, 2), me), touch);
  await sleep(150);
  await press(page, await squarePoint(page, uci.slice(2, 4), me), touch);
  let after = await waitState(page, (x) => x.ply > s.ply, 5000, 'jugada por clics');
  ok(`${label}: jugada ${uci} tocando casillas del canvas`, after.ply > s.ply);

  // En escritorio, otra arrastrando la pieza.
  if (!touch) {
    s = await waitState(page, (x) => x.phase !== 'playing' || x.turn === x.me, 15000, 'mi turno');
    legal = await page.evaluate(() => window.__rdn.legal());
    uci = ['g1f3', 'b1c3', 'b8c6', 'g8f6', 'd7d6'].find((m) => legal.includes(m)) || legal[0];
    const a = await squarePoint(page, uci.slice(0, 2), me);
    const b = await squarePoint(page, uci.slice(2, 4), me);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 });
    await page.mouse.move(b.x, b.y, { steps: 5 });
    await page.mouse.up();
    after = await waitState(page, (x) => x.ply > s.ply, 5000, 'jugada arrastrando');
    ok(`${label}: jugada ${uci} arrastrando la pieza`, after.ply > s.ply);
  }

  // El resto con el gancho.
  let replies = 0;
  for (let i = 0; i < 5; i++) {
    s = await waitState(page, (x) => x.phase !== 'playing' || x.turn === x.me, 15000, 'mi turno');
    if (s.phase !== 'playing') break;
    legal = await page.evaluate(() => window.__rdn.legal());
    uci = legal[Math.floor(legal.length / 2)];
    if (!(await page.evaluate((m) => window.__rdn.move(m), uci))) break;
    after = await waitState(page, (x) => x.phase !== 'playing' || x.ply >= s.ply + 2, 15000, 'respuesta del bot');
    if (after.ply >= s.ply + 2) replies++;
  }
  ok(`${label}: el bot responde en clásico`, replies >= 3, `${replies}`);
  const count = Number(await page.getAttribute(tid('move-list'), 'data-count'));
  const ply = (await state(page)).ply;
  ok(`${label}: la lista de jugadas lleva todas`, count === ply, `${count}/${ply}`);
  if (touch) ok(`${label}: línea de jugadas en móvil`, await page.locator(tid('move-strip')).isVisible());
  else ok(`${label}: panel de jugadas en escritorio`, await page.locator(tid('move-list')).isVisible());
  await sleep(400);
  await shot('3-partida-clasico');

  // Medidas: el tablero es cuadrado.
  const box = await page.locator('canvas[data-board-style="classic"]').first().boundingBox();
  if (!touch) ok(`${label}: tablero grande y cuadrado`, Math.abs(box.width - box.height) < 2 && box.height > 800, `${Math.round(box.width)}×${Math.round(box.height)}`);
  else ok(`${label}: tablero cuadrado a lo ancho`, Math.abs(box.width - box.height) < 2 && box.width >= 380, `${Math.round(box.width)}×${Math.round(box.height)}`);

  const t0 = Date.now();
  await page.click(tid('match-menu'));
  await page.click(tid('match-resign'));
  await page.click(tid('match-resign-confirm'));
  await page.waitForSelector(tid('result-root'), { timeout: 15000 });
  ok(`${label}: el resultado llega rápido (sin cinemática)`, Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
  await page.click(tid('result-home'));
  await page.waitForSelector(tid('home-practice'));

  // ── Práctica ──
  await page.click(tid('home-practice'));
  await page.waitForSelector(tid('practice-random'));
  await sleep(400);
  await shot('4-practica-temas');
  await page.click(tid('practice-random'));
  await page.waitForSelector(tid('practice-board'));
  ok(`${label}: práctica en clásico`, (await page.getAttribute(tid('practice-board'), 'data-board-style')) === 'classic');
  ok(`${label}: acceso rápido Arena/Clásico en práctica`, (await page.getAttribute(tid('practice-style-toggle'), 'data-style')) === 'classic');
  const sol = await page.evaluate(() => window.__rdnPractice.solution());
  for (;;) {
    const ps = await waitP(page, (x) => x.status === 'turn' || x.status === 'done', 20000, 'turno de práctica');
    if (ps.status === 'done') break;
    const r = await page.evaluate((m) => window.__rdnPractice.move(m), sol[ps.step]);
    if (r !== 'correct') throw new Error(`jugada ${sol[ps.step]} → ${r}`);
    await waitP(page, (x) => x.step > ps.step || x.status === 'done', 10000, 'jugada aplicada');
  }
  await page.waitForSelector(tid('practice-result'));
  ok(`${label}: ejercicio resuelto`, (await page.getAttribute(tid('practice-result'), 'data-outcome')) === 'clean');
  await sleep(400);
  await shot('5-practica-clasico');
  if (!touch) {
    // Espacio = siguiente.
    await page.mouse.click(5, 5);
    await page.keyboard.press(' ');
    await waitP(page, (x) => x.status === 'turn' || x.status === 'opening', 15000, 'siguiente con Espacio');
    ok(`${label}: Espacio pasa al siguiente ejercicio`, true);
    await waitP(page, (x) => x.status === 'turn', 15000, 'turno');
    await page.keyboard.press('h');
    await page.waitForSelector('.practice-hint', { timeout: 3000 });
    ok(`${label}: H muestra la pista`, true);
    await sleep(300);
    await shot('6-practica-pista');
  }

  // ── Persistencia tras recargar ──
  await page.reload();
  // Al recargar se vuelve al inicio (la navegación no se guarda): se entra otra vez a practicar.
  await page.waitForSelector(`${tid('practice-board')}, ${tid('home-practice')}`, { timeout: 15000 });
  if (await page.locator(tid('home-practice')).isVisible()) {
    await page.click(tid('home-practice'));
    await page.click(tid('practice-random'));
    await page.waitForSelector(tid('practice-board'), { timeout: 15000 });
  }
  ok(`${label}: tras recargar sigue en clásico`, (await page.getAttribute(tid('practice-board'), 'data-board-style')) === 'classic');
  // Y el acceso rápido vuelve a Arena.
  await page.click(tid('practice-style-toggle'));
  await sleep(300);
  ok(`${label}: el acceso rápido cambia a Arena en caliente`, (await page.getAttribute(tid('practice-board'), 'data-board-style')) === 'arena');
  await page.click(tid('practice-style-toggle'));
  await sleep(300);

  const real = errors.filter((e) => !/favicon|ERR_INTERNET_DISCONNECTED|net::/.test(e));
  ok(`${label}: sin errores de consola`, real.length === 0, real.slice(0, 3).join(' | '));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await run(browser, 'escritorio', DESKTOP);
    await run(browser, 'movil', PHONE);
  } catch (err) {
    failed++;
    console.log('FALLA excepción:', err && err.message);
  } finally {
    await browser.close();
  }
  console.log(failed ? `\n${failed} fallo(s)` : '\nTodo OK');
  process.exit(failed ? 1 : 0);
})();
