// Genera los iconos de la app (PNG) a partir de un SVG hecho a mano: una corona de neón,
// mitad cian (bando claro) y mitad magenta (bando oscuro).
// Uso: npm run icons
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import sharp from 'sharp';

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/icons');

/** @param {{ rounded: boolean }} opts */
function iconSvg({ rounded }) {
  const radius = rounded ? 112 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1b2350"/>
      <stop offset="0.55" stop-color="#0b0f24"/>
      <stop offset="1" stop-color="#04050d"/>
    </linearGradient>
    <radialGradient id="spot" cx="0.5" cy="0.2" r="0.75">
      <stop offset="0" stop-color="#8b5cff" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#8b5cff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="neon" gradientUnits="userSpaceOnUse" x1="118" y1="0" x2="394" y2="0">
      <stop offset="0" stop-color="#2ee6ff"/>
      <stop offset="0.5" stop-color="#a98bff"/>
      <stop offset="1" stop-color="#ff3dbb"/>
    </linearGradient>
    <linearGradient id="fill" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#2ee6ff" stop-opacity="0.28"/>
      <stop offset="1" stop-color="#ff3dbb" stop-opacity="0.28"/>
    </linearGradient>
    <filter id="blur" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="16"/>
    </filter>
    <clipPath id="clip"><rect width="512" height="512" rx="${radius}"/></clipPath>
  </defs>
  <g clip-path="url(#clip)">
    <rect width="512" height="512" fill="url(#bg)"/>
    <rect width="512" height="512" fill="url(#spot)"/>
    <g stroke="#8296ff" stroke-opacity="0.09" stroke-width="2">
      <path d="M0 128H512M0 256H512M0 384H512M128 0V512M256 0V512M384 0V512"/>
    </g>
    <g id="crown" fill="none" stroke-linejoin="round" stroke-linecap="round">
      <g filter="url(#blur)" opacity="0.9" stroke="url(#neon)" stroke-width="26">
        <path d="M140 322 L118 196 L198 256 L256 152 L314 256 L394 196 L372 322 Z"/>
        <path d="M140 362 H372"/>
      </g>
      <path d="M140 322 L118 196 L198 256 L256 152 L314 256 L394 196 L372 322 Z" fill="url(#fill)" stroke="url(#neon)" stroke-width="16"/>
      <path d="M140 362 H372" stroke="url(#neon)" stroke-width="20"/>
      <path d="M140 322 L118 196 L198 256 L256 152 L314 256 L394 196 L372 322 Z" stroke="#ffffff" stroke-opacity="0.85" stroke-width="4"/>
      <path d="M140 362 H372" stroke="#ffffff" stroke-opacity="0.85" stroke-width="5"/>
    </g>
    <g>
      <circle cx="118" cy="180" r="20" fill="#2ee6ff"/>
      <circle cx="256" cy="134" r="22" fill="#eafcff"/>
      <circle cx="394" cy="180" r="20" fill="#ff3dbb"/>
      <circle cx="118" cy="180" r="8" fill="#ffffff"/>
      <circle cx="256" cy="134" r="9" fill="#ffffff"/>
      <circle cx="394" cy="180" r="8" fill="#ffffff"/>
    </g>
  </g>
</svg>`;
}

await mkdir(outDir, { recursive: true });
const rounded = iconSvg({ rounded: true });
const full = iconSvg({ rounded: false });
await writeFile(path.join(outDir, 'icon.svg'), rounded, 'utf8');

const png = (svg, size, file) => sharp(Buffer.from(svg), { density: 300 }).resize(size, size).png().toFile(path.join(outDir, file));
await Promise.all([
  png(rounded, 192, 'icon-192.png'),
  png(rounded, 512, 'icon-512.png'),
  png(full, 512, 'icon-maskable-512.png'),
  png(full, 180, 'apple-touch-icon.png'),
]);
console.log('Iconos generados en', outDir);
