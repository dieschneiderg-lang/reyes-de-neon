/**
 * Medición offline de TODOS los sonidos y estados de música, en Chromium.
 *   npx vite --port 5186 --strictPort &      (en otra terminal)
 *   node dev/audio/measure.cjs [--raw] [--url=http://localhost:5186]
 * Con --json=ruta guarda los números en bruto. Sale con código 1 si algo incumple los criterios.
 */
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const raw = args.includes('--raw');
const jsonOut = (args.find((a) => a.startsWith('--json=')) || '').slice(7);
const url = (args.find((a) => a.startsWith('--url=')) || '--url=http://localhost:5186').slice(6);

// Duración máxima efectiva (s) por familia de ids.
function maxDuration(id) {
  if (id.startsWith('ui-') || ['select', 'deselect', 'illegal', 'premove-set', 'premove-fire', 'countdown-tick', 'tick-low'].includes(id)) return 0.15;
  if (['victory', 'defeat'].includes(id)) return 2.6;
  if (id === 'die-k' || id === 'checkmate' || id === 'league-up' || id === 'unlock' || id === 'draw' || id === 'tactic-epic') return 2.6;
  if (id.startsWith('emote-')) return 1.6;
  if (['match-found', 'countdown-go', 'trophy-gain', 'trophy-loss', 'frenzy-start', 'flag', 'stalemate', 'promote', 'opponent-joined', 'opponent-left', 'reconnected', 'draw-offer', 'double-check', 'check'].includes(id)) return 1.5;
  return 0.8; // jugada y arena: no deben tapar la partida
}
// Familias con carácter grave / agudo para comprobar el centroide.
const LOW = { 'atk-r': 1800, 'die-r': 1800, 'move-r': 1500, 'impact-heavy': 2200, 'checkmate': 2600, 'die-k': 2200, 'atk-k': 2400 };
const HIGH = { 'atk-p': [1500], 'atk-b': [1500], sparkle: [2500], 'ui-tap': [800] };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${url}/dev/audio/measure.html`);
  await page.waitForFunction('window.measureReady === true', null, { timeout: 60000 });
  const t0 = Date.now();
  const res = await page.evaluate((dyn) => window.measureAll(dyn), !raw);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  await browser.close();
  if (jsonOut) require('fs').writeFileSync(jsonOut, JSON.stringify(res, null, 1));

  const fails = [];
  const pad = (s, n) => String(s).padEnd(n);
  const num = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : String(x));
  console.log(`# SFX (${raw ? 'crudo, sin compresor' : 'cadena completa'}), ${res.sfx.length} sonidos, medido en ${secs} s`);
  console.log(pad('id', 16) + pad('dur s', 7) + pad('inicio', 8) + pad('rms dB', 8) + pad('pico', 7) + pad('centroide Hz', 13) + 'avisos');
  for (const s of res.sfx) {
    const w = [];
    if (s.nan > 0) w.push('NaN');
    if (!(s.rmsDb > -50)) w.push('silencio');
    if (s.peak > 0.999) w.push('clipping');
    if (s.effective - s.onset > maxDuration(s.id)) w.push(`largo(>${maxDuration(s.id)})`);
    if (s.onset > 0.06) w.push('arranque tardío');
    if (LOW[s.id] && s.centroid > LOW[s.id]) w.push('no suena grave');
    if (HIGH[s.id] && s.centroid < HIGH[s.id][0]) w.push('no suena agudo');
    if (w.length) fails.push(`${s.id}: ${w.join(', ')}`);
    console.log(pad(s.id, 16) + pad(num(s.effective - s.onset), 7) + pad(num(s.onset), 8) + pad(num(s.rmsDb, 1), 8) + pad(num(s.peak), 7) + pad(Math.round(s.centroid), 13) + w.join(' '));
  }
  console.log(`\n# Pares con correlación > 0,9: ${res.similar.length}`);
  for (const p of res.similar) {
    console.log(`  ${p.a} ~ ${p.b}  r=${num(p.r)}`);
    fails.push(`idénticos: ${p.a} ~ ${p.b}`);
  }
  console.log('\n# Música');
  console.log(pad('estado', 9) + pad('bpm', 5) + pad('compases', 9) + pad('dur s', 7) + pad('rms dB', 8) + pad('pico', 7) + pad('centroide', 10) + pad('ataques/s', 10) + pad('modulación', 11) + 'rms compás min..max dB');
  for (const m of res.music) {
    const w = [];
    if (m.nan > 0) w.push('NaN');
    if (!(m.rmsDb > -40)) w.push('silencio');
    if (m.peak > 0.999) w.push('clipping');
    if (m.onsetsPerSecond < (m.bpm / 60) * 0.6) w.push('sin ritmo');
    if (m.modulation < 0.15) w.push('plano');
    if (w.length) fails.push(`música ${m.mood}: ${w.join(', ')}`);
    console.log(pad(m.mood, 9) + pad(m.bpm, 5) + pad(m.bars, 9) + pad(num(m.seconds, 1), 7) + pad(num(m.rmsDb, 1), 8) + pad(num(m.peak), 7) + pad(Math.round(m.centroid), 10) + pad(num(m.onsetsPerSecond, 1), 10) + pad(num(m.modulation), 11) + `${num(m.barRmsDb[0], 1)}..${num(m.barRmsDb[1], 1)} ${w.join(' ')}`);
  }
  if (errors.length) fails.push(...errors.map((e) => 'consola: ' + e));
  console.log(fails.length ? `\nFALLOS (${fails.length}):\n  ` + fails.join('\n  ') : '\nTODO CORRECTO');
  process.exit(fails.length ? 1 : 0);
})();
