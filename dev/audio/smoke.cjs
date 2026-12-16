/**
 * Prueba de humo de la mesa de sonidos en Chromium real (AudioContext de verdad):
 * pulsa cada botón, cambia de música a toda prisa, suspende/reanuda, lanza 2000 sonidos
 * y comprueba que no hay errores de consola y que no queda nada vivo.
 *   npx vite --port 5186 --strictPort &   y luego   node dev/audio/smoke.cjs [--shot=ruta.png]
 */
const { chromium } = require('playwright');

const arg = (name, fallback) => {
  const found = process.argv.find((a) => a.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
};
const url = arg('url', 'http://localhost:5186');
const shot = arg('shot', '');

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.type() + ': ' + m.text()));
  await page.goto(`${url}/dev/audio.html`);
  const report = [];
  const check = (name, ok, extra = '') => {
    report.push(`${ok ? 'OK   ' : 'FALLA'} ${name} ${extra}`);
    if (!ok) errors.push('comprobación: ' + name + ' ' + extra);
  };

  // Antes del gesto: nada desbloqueado, y play no debe lanzar.
  check('antes del gesto, unlocked=false', (await page.evaluate(() => window.__audio.unlocked)) === false);
  await page.evaluate(() => window.__audio.play('victory'));
  await page.click('#unlock');
  await page.waitForFunction(() => window.__audio.unlocked);
  const state = await page.evaluate(() => window.__audio.diagnostics().state);
  check('contexto en marcha tras el gesto', state === 'running', `(${state})`);

  // Botones: tamaño táctil y clic en cada uno.
  const buttons = await page.$$('[data-sfx]');
  const total = await page.evaluate(async () => (await import('/src/shared/sfx.ts')).SFX_IDS.length);
  check('hay un botón por SfxId', buttons.length === total, `(${buttons.length} de ${total})`);
  let small = 0;
  for (const b of buttons) {
    const box = await b.boundingBox();
    if (!box || box.height < 44 || box.width < 44) small++;
  }
  check('todos los botones miden al menos 44 px', small === 0, `(${small} pequeños)`);
  let maxVoices = 0;
  for (const b of buttons) {
    await b.click();
    maxVoices = Math.max(maxVoices, await page.evaluate(() => window.__audio.diagnostics().voices));
  }
  check('voces <= 14 tras pulsar todo', maxVoices <= 14, `(max ${maxVoices})`);
  check('sin desbordamiento horizontal a 390 px', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  // Música: cambios rápidos.
  for (let i = 0; i < 3; i++) for (const m of ['menu', 'match', 'frenzy', 'victory', 'defeat', 'off', 'match']) await page.click(`[data-mood=${m}]`);
  await page.fill('#intensity', '100');
  await page.waitForTimeout(1500);
  let d = await page.evaluate(() => window.__audio.diagnostics());
  check('tras cambios rapidos: <= 2 barajas', d.musicDecks <= 2, `(${d.musicDecks})`);
  await page.click('[data-mood=off]');
  await page.waitForTimeout(1200);
  d = await page.evaluate(() => window.__audio.diagnostics());
  check('musica off: 0 barajas y sin temporizador', d.musicDecks === 0 && !d.musicTimerRunning, JSON.stringify(d));

  // Suspender / reanudar.
  await page.click('[data-mood=match]');
  await page.click('#suspend');
  await page.waitForTimeout(300);
  d = await page.evaluate(() => window.__audio.diagnostics());
  check('suspendido: contexto suspendido y sin temporizador', d.state === 'suspended' && !d.musicTimerRunning, JSON.stringify(d));
  await page.click('#suspend');
  await page.waitForTimeout(500);
  d = await page.evaluate(() => window.__audio.diagnostics());
  check('reanudado: contexto en marcha y temporizador activo', d.state === 'running' && d.musicTimerRunning, JSON.stringify(d));
  await page.click('[data-mood=off]');

  // Silencio + ráfaga.
  await page.click('#mute');
  await page.click('#burst');
  await page.waitForTimeout(100);
  d = await page.evaluate(() => window.__audio.diagnostics());
  check('silenciado: ninguna voz', d.voices === 0, JSON.stringify(d));
  await page.click('#mute');

  // 2000 sonidos en tiempo real.
  const leak = await page.evaluate(async () => {
    const { SFX_IDS } = await import('/src/shared/sfx.ts');
    const a = window.__audio;
    let max = 0;
    for (let i = 0; i < 2000; i++) {
      a.play(SFX_IDS[i % SFX_IDS.length], { intensity: (i % 10) / 10, pan: ((i % 5) - 2) / 2 });
      max = Math.max(max, a.diagnostics().voices);
      if (i % 10 === 0) await new Promise((r) => setTimeout(r, 4));
    }
    await new Promise((r) => setTimeout(r, 6000));
    return { max, after: a.diagnostics().voices };
  });
  check('2000 sonidos: voces max <= 14', leak.max <= 14, `(max ${leak.max})`);
  check('2000 sonidos: 0 voces vivas al terminar', leak.after === 0, `(${leak.after})`);

  await page.evaluate(() => window.__audio.dispose());
  d = await page.evaluate(() => window.__audio.diagnostics());
  check('dispose: nada vivo', d.voices === 0 && d.musicDecks === 0 && !d.musicTimerRunning, JSON.stringify(d));
  if (shot) await page.screenshot({ path: shot });
  await browser.close();
  console.log(report.join('\n'));
  console.log(errors.length ? `\nERRORES (${errors.length}):\n  ` + errors.join('\n  ') : '\nSIN ERRORES DE CONSOLA');
  process.exit(errors.length ? 1 : 0);
})();
