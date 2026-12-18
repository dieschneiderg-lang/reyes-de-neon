#!/usr/bin/env node
/**
 * Prueba de integración del entrenamiento (Playwright + Chromium) sobre el build de producción, en escritorio
 * (1440×900) y en móvil (390×844).
 *
 *   npx vite build && npx vite preview --port 4173 --strictPort &
 *   node scripts/e2e-training.cjs        (BASE=http://localhost:4173/  OUT=tmp-shots)
 *
 * Necesita Stockfish en Node para jugar los finales (ver la cabecera de scripts/sf-node.mjs).
 *
 *  (a) Práctica: falla un ejercicio, entra en la cola de repaso; se adelanta su vencimiento en localStorage;
 *      «Solo repasos» lo sirve y al resolverlo no cambia el rating.
 *  (b) Finales: el mate de dama ganado DE VERDAD contra Stockfish real (jugadas de un Stockfish auxiliar),
 *      dos veces → «dominado»; un final de tablas jugado mal a propósito → fallo.
 *  (c) Aperturas: repertorio recomendado, una línea completa, un fallo con su corrección, explorador
 *      (1.e4 c6 = Caro-Kann, búsqueda «caro kann», línea propia con aviso de conflicto) y persistencia.
 *  (d) Partida corta contra el bot con repertorio: mensaje de repertorio en el resultado y en el análisis.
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
const PRACTICE_KEY = 'reyes-de-neon:practica';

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
    await sleep(120);
  }
}
const pstate = (page) => page.evaluate(() => window.__rdnPractice && window.__rdnPractice.state());
const estate = (page) => page.evaluate(() => window.__rdnEndgame && window.__rdnEndgame.state());
const ostate = (page) => page.evaluate(() => window.__rdnOpening && window.__rdnOpening.state());
const mstate = (page) => page.evaluate(() => window.__rdn && window.__rdn.state());

async function onboarding(page) {
  await page.goto(BASE + Q);
  await page.click(tid('onb-next'));
  await page.click(tid('onb-next'));
  await page.click(tid('onb-start'));
  await page.waitForSelector(tid('home-training'));
}

async function goHome(page) {
  await page.goto(BASE + Q);
  await page.waitForSelector(tid('home-training'));
}

// ── (a) Práctica: repasos ────────────────────────────────────────────────────
async function practiceReviews(page, L) {
  await page.click(tid('home-practice'));
  await page.waitForSelector(tid('practice-reviews'));
  ok(`${L} tarjeta de repasos sin pendientes`, (await page.getAttribute(tid('practice-reviews'), 'data-due')) === '0');
  ok(`${L} «Solo repasos» deshabilitado con 0`, await page.isDisabled(tid('practice-reviews-start')));
  await page.click(tid('practice-random'));
  const s0 = await poll(() => pstate(page), (s) => s.status === 'turn', 20000, 'turno');
  const r0 = s0.rating;
  await page.click(tid('practice-solution'));
  const s1 = await poll(() => pstate(page), (s) => s.status === 'done', 20000, 'solución');
  const note = await page.textContent(tid('practice-result'));
  ok(`${L} fallado: «Volverá mañana a tus repasos»`, /Volverá mañana a tus repasos/.test(note), s1.result && s1.result.outcome);
  ok(`${L} el fallo no se anuncia como repaso`, s1.review === false);
  const gi = s1.gi;
  const r1 = s1.rating;
  // Vence mañana: lo adelantamos un día en lo guardado.
  const moved = await page.evaluate(
    ({ key, gi }) => {
      const d = JSON.parse(localStorage.getItem(key));
      for (let i = 0; i + 2 < d.rev.length; i += 3) if (d.rev[i] === gi) d.rev[i + 2] -= 1;
      localStorage.setItem(key, JSON.stringify(d));
      return d.rev;
    },
    { key: PRACTICE_KEY, gi },
  );
  ok(`${L} el ejercicio está en la cola`, moved.includes(gi), JSON.stringify(moved.slice(0, 6)));
  await goHome(page);
  await page.click(tid('home-practice'));
  await page.waitForSelector(tid('practice-reviews'));
  const due = await page.getAttribute(tid('practice-reviews'), 'data-due');
  ok(`${L} vence hoy: 1 repaso`, due === '1', due);
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${L}-training-repasos.png` });
  await page.click(tid('practice-reviews-start'));
  const s2 = await poll(() => pstate(page), (s) => s.status === 'turn', 20000, 'repaso');
  ok(`${L} «Solo repasos» sirve el fallado`, s2.gi === gi && s2.review === true, `gi ${s2.gi} vs ${gi}`);
  const sol = await page.evaluate(() => window.__rdnPractice.solution());
  for (;;) {
    const s = await poll(() => pstate(page), (x) => x.status === 'turn' || x.status === 'done', 20000, 'turno');
    if (s.status === 'done') break;
    const r = await page.evaluate((m) => window.__rdnPractice.move(m), sol[s.step]);
    if (r !== 'correct') throw new Error(`jugada ${sol[s.step]} → ${r}`);
    await poll(() => pstate(page), (x) => x.step > s.step || x.status === 'done', 10000, 'jugada');
  }
  const s3 = await pstate(page);
  ok(`${L} acertar el repaso no cambia el rating`, s3.rating === r1 && s3.result.record.rated === false, `${r0}→${r1}→${s3.rating}`);
  const txt = await page.textContent(tid('practice-result'));
  ok(`${L} panel: «Repaso: no cambia tu rating»`, /Repaso: no cambia tu rating/.test(txt) && (await page.$(tid('practice-review-chip'))) !== null);
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${L}-training-repaso-resuelto.png` });
}

// ── (b) Finales ──────────────────────────────────────────────────────────────
async function playEndgame(page, sf, L, mode) {
  for (let guard = 0; guard < 80; guard++) {
    const s = await poll(() => estate(page), (x) => x.engine !== 'loading' && (x.phase === 'player' || x.phase === 'success' || x.phase === 'failed'), 60000, 'turno del final');
    if (s.engine === 'error') throw new Error('Stockfish no cargó en la página');
    if (s.phase !== 'player') return s;
    let uci;
    if (mode === 'best') {
      const r = await sf.analyse(s.fen, { movetime: 400 });
      uci = r.best;
    } else {
      // La peor jugada según el motor (para fallar «de verdad»).
      const r = await sf.analyse(s.fen, { depth: 10, multipv: 30 });
      const lines = r.lines.filter((l) => l.best);
      uci = lines[lines.length - 1].best;
    }
    const res = await page.evaluate((m) => window.__rdnEndgame.move(m), uci);
    if (res !== 'played') throw new Error(`jugada ${uci} → ${res}`);
    await poll(() => estate(page), (x) => x.playerMoves > s.playerMoves, 5000, 'jugada aplicada');
  }
  return estate(page);
}

async function endgames(page, sf, L) {
  await page.click(tid('home-training'));
  await page.waitForSelector(tid('training-root'));
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${L}-training-hub.png` });
  ok(`${L} centro con las tarjetas`, (await page.$(tid('training-practice'))) && (await page.$(tid('training-endgames'))) && (await page.$(tid('training-openings'))) ? true : false);
  await page.click(tid('training-endgames'));
  await page.waitForSelector(tid('endgames-root'));
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${L}-training-finales.png` });
  const items = await page.$$('[data-testid^="endgame-item-"]');
  ok(`${L} lista de finales completa`, items.length === 69, String(items.length));

  for (let round = 1; round <= 2; round++) {
    await page.click(tid('endgame-item-mate-dama-1'));
    await page.waitForSelector(tid('endgame-board'));
    const goal = await page.textContent(tid('endgame-goal'));
    if (round === 1) {
      ok(`${L} objetivo visible`, /Juegan blancas y ganan/.test(goal), goal.slice(0, 40));
      await poll(() => estate(page), (x) => x.engine === 'ready', 30000, 'Stockfish');
      await page.click(tid('endgame-hint'));
      await page.waitForSelector(tid('endgame-hint-text'));
      await sleep(400);
      await page.screenshot({ path: `${OUT}/${L}-training-final.png` });
    }
    const t0 = Date.now();
    const end = await playEndgame(page, sf, L, 'best');
    ok(`${L} mate de dama ganado contra Stockfish (vuelta ${round})`, end.phase === 'success' && end.outcome.reason === 'mate', `${end.outcome && end.outcome.reason} en ${end.playerMoves} jugadas, ${Math.round((Date.now() - t0) / 1000)} s`);
    await page.waitForSelector(tid('endgame-result'));
    if (round === 2) {
      ok(`${L} dominado tras 2 éxitos`, end.stats.mastered === true && (await page.$(tid('endgame-mastered'))) !== null);
      await page.screenshot({ path: `${OUT}/${L}-training-final-dominado.png` });
    }
    await page.click(tid('endgame-exit'));
    await page.waitForSelector(tid('endgames-root'));
  }
  ok(`${L} la lista marca «dominado ✓»`, (await page.getAttribute(tid('endgame-item-mate-dama-1'), 'data-status')) === 'mastered');

  // Un final de tablas jugado mal a propósito.
  await page.click(tid('endgame-item-peon-oposicion-defensa'));
  await page.waitForSelector(tid('endgame-board'));
  const goal = await page.textContent(tid('endgame-goal'));
  ok(`${L} objetivo de tablas`, /hacen tablas/.test(goal), goal.slice(0, 40));
  const end = await playEndgame(page, sf, L, 'worst');
  ok(`${L} defensa mala → fallo`, end.phase === 'failed', `${end.outcome && end.outcome.reason}: ${end.outcome && end.outcome.message}`);
  await page.waitForSelector(tid('endgame-result'));
  ok(`${L} panel de fallo con motivo`, (await page.getAttribute(tid('endgame-result'), 'data-success')) === '0');
  const s = await estate(page);
  ok(`${L} el fallo entra en repasos`, s.stats.attempts === 1 && s.stats.successes === 0);
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${L}-training-final-fallo.png` });
  ok(`${L} «Siguiente final» disponible`, (await page.$(tid('endgame-next'))) !== null);
}

// ── (c) Aperturas ────────────────────────────────────────────────────────────
function wrongMove(fen, expected) {
  const c = new Chess(fen);
  const m = c.moves({ verbose: true }).find((x) => x.lan !== expected && !x.lan.startsWith(expected.slice(0, 4)));
  return m.lan;
}

async function drillLine(page, L, mistake) {
  let made = false;
  for (let guard = 0; guard < 80; guard++) {
    const s = await poll(() => ostate(page), (x) => x.phase === 'turn' || x.phase === 'done' || x.phase === 'correction', 8000, 'turno de la línea');
    if (s.phase === 'done') return { s, made };
    const exp = await page.evaluate(() => window.__rdnOpening.expected());
    if (mistake && !made && s.phase === 'turn') {
      const bad = wrongMove(s.fen, exp);
      const r = await page.evaluate((m) => window.__rdnOpening.move(m), bad);
      const c = await poll(() => ostate(page), (x) => x.phase === 'correction', 3000, 'corrección');
      const fb = await page.textContent(tid('opening-feedback'));
      ok(`${L} jugada fuera del repertorio → corrección`, r === 'wrong' && /Tu repertorio dice/.test(fb), fb);
      ok(`${L} la corrección espera la jugada del repertorio`, (await page.evaluate(() => window.__rdnOpening.expected())) === exp);
      await page.screenshot({ path: `${OUT}/${L}-training-aperturas-correccion.png` });
      made = true;
      void c;
      continue;
    }
    const r = await page.evaluate((m) => window.__rdnOpening.move(m), exp);
    if (r !== 'correct') throw new Error(`jugada esperada ${exp} → ${r}`);
    await poll(() => ostate(page), (x) => x.phase !== s.phase || (x.line && x.line.step > s.line.step), 3000, 'avance');
  }
  throw new Error('la línea no termina');
}

async function openings(page, L) {
  await page.click(tid('home-training'));
  await page.click(tid('training-openings'));
  await page.waitForSelector(tid('openings-root'));
  await page.waitForSelector(tid('openings-use-presets'));
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${L}-training-aperturas-vacio.png` });
  await page.click(tid('openings-use-presets'));
  await page.waitForSelector(tid('opening-start'));
  const st = await ostate(page);
  ok(`${L} repertorio recomendado cargado`, st.lines >= 30, `${st.lines} líneas`);
  await page.click(tid('opening-start'));
  const first = await drillLine(page, L, false);
  ok(`${L} línea completa sin fallos`, first.s.phase === 'done' && first.s.mistakes === 0, first.s.line && first.s.line.name);
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${L}-training-aperturas-entrenar.png` });
  await page.click(tid('opening-next-line'));
  const second = await drillLine(page, L, true);
  ok(`${L} segunda línea completa tras corregir`, second.s.phase === 'done' && second.s.mistakes === 1 && second.made, `fallos ${second.s.mistakes}`);
  const stats = (await ostate(page)).stats;
  ok(`${L} posiciones en la cola tras entrenar`, stats.fresh < stats.positions, JSON.stringify(stats));

  // Explorador.
  await page.click(tid('openings-tab-explore'));
  await poll(() => page.textContent(tid('opening-name')), (t) => !/Cargando/.test(t), 20000, 'base de aperturas');
  await page.evaluate(() => window.__rdnOpening.move('e2e4'));
  await page.evaluate(() => window.__rdnOpening.move('c7c6'));
  const name = await poll(() => page.textContent(tid('opening-name')), (t) => /Caro/.test(t), 3000, 'nombre');
  ok(`${L} 1.e4 c6 = Caro-Kann`, /Caro-Kann/.test(name), name);
  const cont = await page.$('[data-testid^="opening-cont-"]');
  ok(`${L} continuaciones con nombre`, cont !== null);
  await page.click(tid('opening-cont-d2d4'));
  await poll(() => ostate(page), (x) => x.explorer.moves.length === 3, 3000, 'continuación jugada');
  await page.click(tid('opening-back'));
  await poll(() => ostate(page), (x) => x.explorer.moves.length === 2, 3000, 'atrás');
  await page.click(tid('opening-forward'));
  await poll(() => ostate(page), (x) => x.explorer.moves.length === 3, 3000, 'adelante');
  await page.fill(tid('opening-search'), 'caro kann');
  await page.waitForSelector('[data-testid^="opening-result-"]');
  const firstRes = await page.textContent('[data-testid^="opening-result-"]');
  ok(`${L} buscar «caro kann» encuentra la Caro-Kann`, /Caro-Kann/.test(firstRes), firstRes);
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${L}-training-aperturas-explorador.png` });
  await page.fill(tid('opening-search'), '');
  // Línea propia con blancas: 1.d4 choca con 1.e4 del recomendado → aviso; luego se añade igualmente.
  await page.click(tid('opening-reset'));
  for (const m of ['d2d4', 'g8f6', 'c2c4', 'g7g6']) await page.evaluate((x) => window.__rdnOpening.move(x), m);
  const myName = await page.textContent(tid('opening-name'));
  await page.click(tid('opening-add-color-w'));
  await page.click(tid('opening-add-line'));
  const warn = await page.textContent(tid('opening-add-msg'));
  ok(`${L} aviso de conflicto con el repertorio`, /Contradice tu repertorio/.test(warn), warn);
  await page.click(tid('opening-add-force'));
  const added = await page.textContent(tid('opening-add-msg'));
  ok(`${L} línea propia añadida`, /Añadida/.test(added), added);
  const linesBefore = (await ostate(page)).lines;
  await page.click(tid('openings-tab-rep'));
  await page.waitForSelector(tid('rep-list-w'));
  const repText = await page.textContent(tid('rep-list-w'));
  ok(`${L} la línea propia sale en Mi repertorio`, repText.includes(myName.trim()) && repText.includes('1.d4 Nf6 2.c4 g6'), myName);
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${L}-training-aperturas-repertorio.png` });
  // SAN ilegal pegada a mano.
  await page.fill(tid('rep-add-moves'), '1.e4 e5 2.Ke3');
  await page.click(tid('rep-add-submit'));
  const err = await page.textContent(tid('rep-add-error'));
  ok(`${L} SAN ilegal → error claro`, /no es legal/.test(err), err);

  // Persistencia.
  await goHome(page);
  await page.click(tid('home-training'));
  await page.click(tid('training-openings'));
  await page.waitForSelector(tid('openings-root'));
  const after = await poll(() => ostate(page), (x) => x.stats, 5000, 'estado de aperturas');
  ok(`${L} repertorio guardado tras recargar`, after.lines === linesBefore && after.stats && after.stats.fresh < after.stats.positions, `${after.lines} líneas`);
}

// ── (d) Partida con repertorio ───────────────────────────────────────────────
async function gameWithRepertoire(page, L) {
  await goHome(page);
  await page.click(tid('home-play-bot'));
  await page.click(tid('bot-level-1'));
  await page.click(tid('bot-color-w'));
  await page.click(tid('bot-start'));
  await page.waitForSelector(tid('match-root'));
  await poll(() => mstate(page), (s) => s.phase === 'playing', 15000, 'inicio');
  const plan = ['e2e4', 'g1f3', 'f1c4', 'c2c3', 'd2d3', 'e1g1'];
  for (let i = 0; i < 4; i++) {
    const s = await poll(() => mstate(page), (x) => x.phase !== 'playing' || x.turn === x.me, 15000, 'mi turno');
    if (s.phase !== 'playing') break;
    const legal = await page.evaluate(() => window.__rdn.legal());
    const uci = plan.find((m) => legal.includes(m)) || legal[0];
    await page.evaluate((m) => window.__rdn.move(m), uci);
    await poll(() => mstate(page), (x) => x.phase !== 'playing' || x.ply >= s.ply + 2, 15000, 'respuesta del bot');
  }
  const st = await mstate(page);
  if (st.phase === 'playing') {
    await page.click(tid('match-menu'));
    await page.click(tid('match-resign'));
    await page.click(tid('match-resign-confirm'));
  }
  await page.waitForSelector(tid('result-root'), { timeout: 15000 });
  const note = await page.$(tid('result-repertoire'));
  const text = note ? await note.textContent() : '';
  ok(`${L} resultado con mensaje de repertorio`, /repertorio/.test(text), text);
  await sleep(600);
  await page.screenshot({ path: `${OUT}/${L}-training-partida-resultado.png` });
  await page.click(tid('result-analyze'));
  await page.waitForSelector(tid('review-root'));
  const rn = await page.waitForSelector(tid('review-repertoire'), { timeout: 5000 }).catch(() => null);
  ok(`${L} el análisis repite el mensaje de repertorio`, rn !== null && /repertorio/.test(await rn.textContent()));
  const box = await page.$eval(tid('review-board'), (el) => el.getBoundingClientRect().width);
  console.log(`     tablero del análisis: ${Math.round(box)} px`);
  if (L === 'escritorio') ok(`${L} tablero del análisis grande (≥ 840 px)`, box >= 840, `${Math.round(box)} px`);
  await sleep(800);
  await page.screenshot({ path: `${OUT}/${L}-training-analisis.png` });
}

(async () => {
  const sfMod = await import(path.join(__dirname, 'sf-node.mjs'));
  const sf = await sfMod.createPool(1, 32);
  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const [L, opts] of [
      ['escritorio', DESKTOP],
      ['movil', PHONE],
    ]) {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${L} pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`${L} console: ${m.text()}`);
      });
      try {
        await onboarding(page);
        await page.screenshot({ path: `${OUT}/${L}-training-inicio.png` });
        await practiceReviews(page, L);
        await goHome(page);
        await endgames(page, sf, L);
        await goHome(page);
        await openings(page, L);
        await gameWithRepertoire(page, L);
      } catch (err) {
        failed++;
        console.log(`FALLA ${L}: ${err.message}`);
        await page.screenshot({ path: `${OUT}/${L}-training-ERROR.png` }).catch(() => undefined);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    sf.close();
  }
  ok('sin errores de consola', errors.length === 0, errors.slice(0, 5).join(' | '));
  console.log(failed === 0 ? '\nTodo bien.' : `\n${failed} fallo(s).`);
  process.exit(failed === 0 ? 0 : 1);
})();
