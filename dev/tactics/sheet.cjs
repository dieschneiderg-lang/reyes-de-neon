/**
 * Hojas de contactos de coreografías tácticas (solo desarrollo): por cada id, UNA imagen con N
 * fotogramas pequeños repartidos por toda la duración de su jugada + coreografía (más la cola de
 * efectos que sigan vivos, hasta 1,5 s), tomados con el reloj de depuración de la arena (deterministas
 * en tiempo, cartel incluido; las partículas pueden variar). Los avisos de consola salen en rojo.
 *
 * Uso (con el servidor de Vite levantado, p. ej. `npx vite --port 5201 --strictPort`):
 *   node dev/tactics/sheet.cjs <puerto> <carpeta-salida> <id> [<id> …] [opciones]
 *   node dev/tactics/sheet.cjs 5201 /tmp/vis-kit/sheets tenedor mate-pasillo combo:opera
 *   node dev/tactics/sheet.cjs 5201 /tmp/vis-kit/sheets all            ← las 50 (y los combos)
 * Opciones:
 *   --frames=5        fotogramas por hoja (4–6 recomendado)
 *   --width=200       ancho de cada fotograma en px
 *   --theme=neon      tema;  --orient=w|b;  --reduced  (movimiento reducido)
 *   --layer=default   solo las coreografías genéricas (para comparar con las propias)
 *   --from=0.25       empieza en esa fracción de la duración (por defecto 0: se ve la salida)
 * Salida: <carpeta>/<id>.png (los ':' de combo:… se cambian por '_'). En cada fotograma, arriba,
 * el instante en ms; en la cabecera, la jugada, las tácticas detectadas, la duración total, los
 * carteles, las etiquetas y los sonidos pedidos; si se incumple la política (≤ 1 cartel, ≤ 1 sonido de
 * táctica, ≤ 2 etiquetas) sale un aviso «POLÍTICA» en rojo. Mírala con un visor de imágenes (o la herramienta Read).
 *
 * Requiere Playwright (instalado globalmente: se resuelve con require('playwright')) y sharp
 * (node_modules del proyecto).
 */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const sharp = require(path.join(__dirname, '../../node_modules/sharp'));

const args = process.argv.slice(2);
const opts = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => {
  const [k, v] = a.slice(2).split('=');
  return [k, v ?? '1'];
}));
const [port, outDir, ...rawIds] = args.filter((a) => !a.startsWith('--'));
if (!port || !outDir || rawIds.length === 0) {
  console.error('Uso: node dev/tactics/sheet.cjs <puerto> <carpeta-salida> <id|all> [<id> …] [--frames=5 --width=200 --theme=neon --orient=w --reduced --layer=default --from=0]');
  process.exit(1);
}
const FRAMES = Math.max(2, Math.min(8, Number(opts.frames ?? 5)));
const WIDTH = Number(opts.width ?? 200);
const FROM = Math.max(0, Math.min(0.9, Number(opts.from ?? 0)));

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const text = (w, h, lines, size, color, bg) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${bg}"/>` +
      lines.map((l, i) => `<text x="6" y="${size + 3 + i * (size + 4)}" font-family="sans-serif" font-size="${size}" fill="${color}">${esc(l)}</text>`).join('') +
      '</svg>',
  );

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 460 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'warning' || m.type() === 'error') errors.push(m.text());
  });
  const qs = new URLSearchParams({ capture: '1', paused: '1' });
  if (opts.theme) qs.set('theme', opts.theme);
  if (opts.orient) qs.set('orient', opts.orient);
  if (opts.reduced) qs.set('reduced', '1');
  if (opts.layer) qs.set('layer', opts.layer);
  await page.goto(`http://localhost:${port}/dev/tactics.html?${qs}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30_000 });
  const keys = await page.evaluate(() => window.__tactics.keys);
  const ids = rawIds.includes('all') ? keys : rawIds;
  const arena = await page.$('#arena');

  for (const id of ids) {
    if (!keys.includes(id)) {
      console.error(`✗ ${id}: no hay caso con ese id`);
      continue;
    }
    errors.length = 0;
    const info = await page.evaluate((k) => window.__tactics.info(k), id);
    const total = await page.evaluate((k) => {
      window.__tactics.pause(true);
      return window.__tactics.measure(k);
    }, id);
    // Instantes repartidos por la duración (el primero un poco después del inicio, el último cerca del final).
    const times = [];
    for (let i = 0; i < FRAMES; i++) times.push(Math.round(total * (FROM + ((1 - FROM) * (i + 0.5)) / FRAMES)));
    await page.evaluate((k) => window.__tactics.start(k), id);
    let now = 0;
    const tiles = [];
    for (const t of times) {
      await page.evaluate((ms) => window.__tactics.step(ms), t - now);
      now = t;
      // Dos fotogramas del navegador para que el DOM (cartel) y el canvas estén pintados.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const shot = await arena.screenshot();
      const img = await sharp(shot).resize({ width: WIDTH }).png().toBuffer();
      const meta = await sharp(img).metadata();
      const cap = await sharp(text(WIDTH, 16, [`${t} ms`], 12, '#d8e0ff', '#10142c')).png().toBuffer();
      tiles.push(await sharp({ create: { width: WIDTH, height: meta.height + 16, channels: 4, background: '#10142c' } })
        .composite([{ input: cap, top: 0, left: 0 }, { input: img, top: 16, left: 0 }])
        .png()
        .toBuffer());
    }
    const extra = await page.evaluate(() => ({ banners: [...window.__tactics.banners], sounds: [...window.__tactics.sounds], labels: [...window.__tactics.labels] }));
    // Política por jugada: ≤ 1 cartel, ≤ 1 sonido de táctica, ≤ 2 etiquetas.
    const tacticSounds = extra.sounds.filter((s) => s.startsWith('tactic-'));
    const policy = [];
    if (extra.banners.length > 1) policy.push(`${extra.banners.length} carteles`);
    if (tacticSounds.length > 1) policy.push(`${tacticSounds.length} sonidos de táctica`);
    if (extra.labels.length > 2) policy.push(`${extra.labels.length} etiquetas`);
    if (policy.length) errors.push(`POLÍTICA: ${policy.join(', ')}`);
    const tileH = (await sharp(tiles[0]).metadata()).height;
    const W = WIDTH * FRAMES + 4 * (FRAMES - 1);
    const headerLines = [
      `${id} — ${info.san} — ${info.ids.join(', ') || 'nada detectado'} — ${total} ms`,
      `carteles: ${extra.banners.join(' | ') || '—'}   etiquetas: ${extra.labels.join(' | ') || '—'}`,
      `sonidos: ${extra.sounds.join(', ') || '—'}`,
    ];
    if (errors.length) headerLines.push(`AVISOS: ${errors.slice(0, 2).join(' / ').slice(0, 160)}`);
    const headH = headerLines.length * 17 + 6;
    const header = await sharp(text(W, headH, headerLines, 13, errors.length ? '#ff8899' : '#ffffff', '#04050d')).png().toBuffer();
    const sheet = sharp({ create: { width: W, height: headH + tileH, channels: 4, background: '#04050d' } }).composite([
      { input: header, top: 0, left: 0 },
      ...tiles.map((tile, i) => ({ input: tile, top: headH, left: i * (WIDTH + 4) })),
    ]);
    const file = path.join(outDir, `${id.replace(/[:/]/g, '_')}.png`);
    await sheet.png().toFile(file);
    console.log(`${errors.length ? '!' : '✓'} ${id} (${total} ms) → ${file}${errors.length ? `  avisos: ${errors.join(' / ')}` : ''}`);
  }
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
