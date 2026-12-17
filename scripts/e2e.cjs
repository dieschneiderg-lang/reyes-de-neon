#!/usr/bin/env node
/**
 * Prueba de integración de la app completa (Playwright + Chromium), sobre el build de producción.
 *
 *   npm run build && npx vite preview --port 4173 --strictPort &
 *   node scripts/peer-server.mjs --quiet &
 *   node scripts/e2e.cjs            (BASE=http://localhost:4173/  OUT=/tmp/e2e  PROXY=  SKIP_ONLINE=)
 *
 * Cubre: primer uso → inicio → partida contra el bot (jugadas, rendición, resultado, trofeos) y
 * partida online entre dos navegadores por enlace de sala (jugadas, mate, revancha, emote).
 */
const { chromium } = require('playwright');
const fs = require('fs');

const BASE = process.env.BASE || 'http://localhost:4173/';
const OUT = process.env.OUT || '/tmp/e2e';
const Q = '?e2e=1&peerHost=localhost&peerPort=9184&peerPath=/&peerSecure=0';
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

async function newPlayer(browser, label, url) {
  const ctx = await browser.newContext(PHONE);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${label}] console: ${m.text()}`);
  });
  await page.goto(url);
  return { ctx, page, label };
}

async function onboarding(page) {
  await page.click(tid('onb-next'));
  await page.click(tid('onb-next'));
  await page.click(tid('onb-start'));
}

const state = (page) => page.evaluate(() => window.__rdn && window.__rdn.state());
async function waitState(page, pred, ms = 15000, what = 'estado') {
  const t0 = Date.now();
  for (;;) {
    const s = await state(page);
    if (s && pred(s)) return s;
    if (Date.now() - t0 > ms) throw new Error(`tiempo agotado esperando ${what}: ${JSON.stringify(s)}`);
    await sleep(100);
  }
}

async function botGame(browser) {
  console.log('\n— Partida contra el bot —');
  const { ctx, page } = await newPlayer(browser, 'bot', BASE + Q);
  await onboarding(page);
  await page.waitForSelector(tid('home-play-bot'));
  await sleep(600);
  await page.screenshot({ path: `${OUT}/1-inicio.png` });
  ok('inicio visible tras el primer uso', true);

  await page.click(tid('home-play-bot'));
  await page.click(tid('bot-level-1'));
  await page.click(tid('bot-start'));
  await page.waitForSelector(tid('match-root'));
  const s0 = await waitState(page, (s) => s.phase === 'playing', 12000, 'inicio de partida');
  ok('la partida arranca', true, `juegas con ${s0.me}`);

  let botReplies = 0;
  for (let i = 0; i < 8; i++) {
    const s = await waitState(page, (x) => x.phase !== 'playing' || x.turn === x.me, 15000, 'mi turno');
    if (s.phase !== 'playing') break;
    const legal = await page.evaluate(() => window.__rdn.legal());
    const prefer = ['e2e4', 'd2d4', 'g1f3', 'b1c3', 'f1c4', 'e7e5', 'd7d5', 'g8f6', 'b8c6'];
    const uci = prefer.find((m) => legal.includes(m)) || legal[Math.floor(legal.length / 2)];
    const played = await page.evaluate((m) => window.__rdn.move(m), uci);
    if (!played) {
      ok(`jugada ${uci}`, false);
      break;
    }
    const after = await waitState(page, (x) => x.phase !== 'playing' || x.ply >= s.ply + 2, 15000, 'respuesta del bot');
    if (after.ply >= s.ply + 2) botReplies++;
  }
  ok('el bot responde a las jugadas', botReplies >= 5, `${botReplies} respuestas`);
  await sleep(700);
  await page.screenshot({ path: `${OUT}/2-partida-bot.png` });

  // Un toque real en el tablero no debe romper nada.
  const box = await page.locator(`${tid('match-root')} canvas`).first().boundingBox();
  if (box) await page.touchscreen.tap(box.x + box.width * 0.56, box.y + box.height * 0.8);

  const before = await state(page);
  if (before.phase === 'playing') {
    await page.click(tid('match-menu'));
    await page.click(tid('match-resign'));
    await page.click(tid('match-resign-confirm'));
  }
  await page.waitForSelector(tid('result-root'), { timeout: 15000 });
  const title = (await page.textContent(tid('result-title'))).trim();
  ok('resultado tras rendirse', /derrota/i.test(title), title);
  await sleep(1200);
  await page.screenshot({ path: `${OUT}/3-resultado-bot.png` });
  await page.click(tid('result-home'));
  await page.waitForSelector(tid('home-play-bot'));
  ok('vuelta al inicio', true);

  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'sin soporte';
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? 'registrado' : 'no registrado';
  });
  ok('service worker (app instalable y sin conexión)', sw === 'registrado', sw);

  // Pantallas secundarias: que abran sin errores.
  for (const [nav, sel] of [
    ['nav-squad', 'squad-card-k'],
    ['nav-book', 'book-progress'],
    ['nav-profile', 'profile-trophies'],
    ['nav-settings', 'set-sfx'],
  ]) {
    await page.click(tid(nav));
    await page.waitForSelector(tid(sel), { timeout: 8000 });
    await sleep(500);
    await page.screenshot({ path: `${OUT}/4-${nav}.png` });
    await page.goBack();
    await page.waitForSelector(tid('home-play-bot'), { timeout: 8000 });
  }
  ok('escuadrón, libro, perfil y ajustes abren y «atrás» vuelve al inicio', true);
  await ctx.close();
}

async function onlineGame(browser) {
  console.log('\n— Partida online entre dos navegadores —');
  const A = await newPlayer(browser, 'anfitrión', BASE + Q);
  await onboarding(A.page);
  await A.page.click(tid('home-challenge'));
  await A.page.waitForFunction((sel) => (document.querySelector(sel)?.textContent || '').trim().length === 5, tid('lobby-code'), { timeout: 20000 });
  const code = (await A.page.textContent(tid('lobby-code'))).trim();
  ok('sala creada', /^[A-Z2-9]{5}$/.test(code), code);
  await A.page.screenshot({ path: `${OUT}/5-sala.png` });

  const B = await newPlayer(browser, 'invitado', `${BASE}${Q}#sala=${code}`);
  await onboarding(B.page);
  await Promise.all([A.page.waitForSelector(tid('match-root'), { timeout: 25000 }), B.page.waitForSelector(tid('match-root'), { timeout: 25000 })]);
  ok('los dos entran a la partida por el enlace', true);
  const sa = await waitState(A.page, (s) => s.phase === 'playing', 15000, 'inicio online A');
  const sb = await waitState(B.page, (s) => s.phase === 'playing', 15000, 'inicio online B');
  ok('colores opuestos', sa.me !== sb.me, `anfitrión ${sa.me}, invitado ${sb.me}`);
  const W = sa.me === 'w' ? A : B;
  const K = sa.me === 'w' ? B : A;

  // Mate del pastor: 1.e4 e5 2.Dh5 Cc6 3.Ac4 Cf6 4.Dxf7#
  const line = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'];
  for (let i = 0; i < line.length; i++) {
    const mover = i % 2 === 0 ? W : K;
    const other = i % 2 === 0 ? K : W;
    await waitState(mover.page, (s) => s.ply === i, 10000, `ply ${i} en quien mueve`);
    const played = await mover.page.evaluate((m) => window.__rdn.move(m), line[i]);
    if (!played) {
      ok(`jugada online ${line[i]}`, false);
      return;
    }
    await waitState(other.page, (s) => s.ply === i + 1, 10000, `llegada de ${line[i]} al rival`);
    if (i === 2) {
      await W.page.click(tid('emote-open'));
      await W.page.click(tid('emote-risa'));
      await K.page.waitForSelector(tid('bubble-opp'), { timeout: 5000 });
      ok('el emote llega al rival', true);
    }
    if (i === 4) {
      await sleep(500);
      await K.page.screenshot({ path: `${OUT}/6-online-negras.png` });
    }
  }
  ok('las 7 jugadas llegan a los dos lados', true);
  await Promise.all([W.page.waitForSelector(tid('result-root'), { timeout: 15000 }), K.page.waitForSelector(tid('result-root'), { timeout: 15000 })]);
  const tw = (await W.page.textContent(tid('result-title'))).trim();
  const tk = (await K.page.textContent(tid('result-title'))).trim();
  ok('mate: gana blancas y pierde negras', /victoria/i.test(tw) && /derrota/i.test(tk), `blancas «${tw}», negras «${tk}»`);
  // Elo: el ganador sube, el perdedor baja (y se ve en la pantalla de resultado).
  const dw = (await W.page.textContent(tid('result-elo-delta'))).trim();
  const dk = (await K.page.textContent(tid('result-elo-delta'))).trim();
  ok('Elo: el ganador sube y el perdedor baja', /^\+\d+$/.test(dw) && /^−\d+$/.test(dk), `ganador ${dw}, perdedor ${dk}`);
  const eloW = parseInt((await W.page.textContent(tid('result-elo'))).replace(/\D+/g, ''), 10);
  const eloK = parseInt((await K.page.textContent(tid('result-elo'))).replace(/\D+/g, ''), 10);
  ok('Elo nuevo coherente (1500 ± delta)', eloW === 1500 + parseInt(dw.slice(1), 10) && eloK === 1500 - parseInt(dk.slice(1), 10), `${eloW} / ${eloK}`);
  await sleep(1500);
  await W.page.screenshot({ path: `${OUT}/7-online-victoria.png` });
  await K.page.screenshot({ path: `${OUT}/8-online-derrota.png` });

  // Revancha: la pide uno y la acepta el otro.
  await W.page.click(tid('result-rematch'));
  await sleep(600);
  await K.page.click(tid('result-rematch'));
  const rw = await waitState(W.page, (s) => s.phase === 'playing' && s.ply === 0, 20000, 'revancha');
  const rk = await waitState(K.page, (s) => s.phase === 'playing' && s.ply === 0, 20000, 'revancha');
  ok('revancha con colores cambiados', rw.me === 'b' && rk.me === 'w', `antes blancas ahora ${rw.me}; antes negras ahora ${rk.me}`);
  // La revancha no cuenta dos veces la partida anterior y cada uno ve el Elo NUEVO del otro.
  const savedElo = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('reyes-de-neon:perfil') || '{}').elo);
  const ew = await savedElo(W.page);
  const ek = await savedElo(K.page);
  ok('revancha: una sola partida con Elo en cada lado', ew?.games === 1 && ek?.games === 1, `ganador ${ew?.games}, perdedor ${ek?.games}`);
  ok('revancha: rating guardado = el de la pantalla', Math.round(ew?.rating) === eloW && Math.round(ek?.rating) === eloK);
  const oppW = (await W.page.textContent(tid('elo-opp'))) || '';
  const oppK = (await K.page.textContent(tid('elo-opp'))) || '';
  ok('revancha: el HUD muestra el Elo nuevo del rival', oppW.includes(String(eloK)) && oppK.includes(String(eloW)), `«${oppW}» / «${oppK}»`);

  // El invitado cierra el navegador a media partida: el otro no se queda colgado.
  await B.ctx.close();
  const reconnecting = await A.page.waitForSelector(tid('reconnecting'), { timeout: 20000 }).then(() => true, () => false);
  ok('al caerse el rival aparece «Reconectando…»', reconnecting);
  await A.page.screenshot({ path: `${OUT}/9-reconectando.png` });
  await A.ctx.close();
}

(async () => {
  // PROXY=http://host:puerto para salir por un proxy; SKIP_ONLINE=1 para probar solo contra el bot
  // (p. ej. contra la web publicada desde una red que no deja pasar WebSockets).
  const browser = await chromium.launch(process.env.PROXY ? { proxy: { server: process.env.PROXY } } : {});
  try {
    await botGame(browser);
    if (!process.env.SKIP_ONLINE) await onlineGame(browser);
  } catch (e) {
    failed++;
    console.log('EXCEPCIÓN:', e.message);
  }
  await browser.close();
  const real = errors.filter((e) => !/favicon|net::ERR_|WebSocket|peerjs|ICE|Lost connection/i.test(e));
  ok('sin errores de página ni de consola', real.length === 0, real.slice(0, 6).join(' | '));
  if (errors.length !== real.length) console.log(`(avisos de red ignorados: ${errors.length - real.length})`);
  console.log(failed ? `\n${failed} comprobaciones FALLARON` : '\nTODO OK');
  process.exit(failed ? 1 : 0);
})();
