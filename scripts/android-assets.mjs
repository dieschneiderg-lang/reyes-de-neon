// Genera iconos y pantallas de arranque del proyecto Android a partir de public/icons.
// Uso: node scripts/android-assets.mjs
import sharp from 'sharp';
import { readdirSync } from 'node:fs';

const RES = 'android/app/src/main/res';
const BG = '#070916';
const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const circle = (s) => Buffer.from(`<svg width="${s}" height="${s}"><circle cx="${s / 2}" cy="${s / 2}" r="${s / 2}"/></svg>`);

for (const [d, k] of Object.entries(DENS)) {
  const s = Math.round(48 * k);
  const f = Math.round(108 * k);
  await sharp('public/icons/icon-512.png').resize(s, s).toFile(`${RES}/mipmap-${d}/ic_launcher.png`);
  await sharp('public/icons/icon-maskable-512.png').resize(s, s)
    .composite([{ input: circle(s), blend: 'dest-in' }]).png().toFile(`${RES}/mipmap-${d}/ic_launcher_round.png`);
  // Primer plano adaptable: el icono «maskable» a sangre (la corona cabe en la zona segura de Android).
  const inner = Math.round(f * 1);
  const fg = await sharp('public/icons/icon-maskable-512.png').resize(inner, inner).toBuffer();
  await sharp({ create: { width: f, height: f, channels: 4, background: BG } })
    .composite([{ input: fg, gravity: 'centre' }]).png().toFile(`${RES}/mipmap-${d}/ic_launcher_foreground.png`);
}
for (const dir of readdirSync(RES).filter((n) => n.startsWith('drawable'))) {
  const file = `${RES}/${dir}/splash.png`;
  let meta;
  try { meta = await sharp(file).metadata(); } catch { continue; }
  const side = Math.round(Math.min(meta.width, meta.height) * 0.34);
  const icon = await sharp('public/icons/icon-512.png').resize(side, side).toBuffer();
  const out = await sharp({ create: { width: meta.width, height: meta.height, channels: 4, background: BG } })
    .composite([{ input: icon, gravity: 'centre' }]).png().toBuffer();
  await sharp(out).toFile(file);
}
console.log('Iconos y arranque generados.');
