/**
 * Caja real de un rig en reposo (unidades del rig, origen en los pies), medida UNA vez pintándolo
 * en un canvas auxiliar y buscando los píxeles con algo de opacidad. La usa la caché de sprites de
 * la Stage para no estampar píxeles vacíos (en móvil, mezclar píxeles transparentes cuesta igual).
 */
import { BOARD_THEMES } from '../../shared/themes';
import { glowAtlas } from '../fx/glow';
import type { CompiledRig } from './compile';
import { resolvePalette } from './palette';
import { Puppet } from './puppet';
import { drawPuppet } from './render';

export interface RigBounds {
  /** Distancia del origen a cada borde, en unidades (todas positivas). */
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Margen para lo que el reposo mueve: respiración, mirada, vaivén de cabeza y arma. */
const MARGIN = 7;
const cache = new WeakMap<CompiledRig, RigBounds>();
const FALLBACK: RigBounds = { left: 72, right: 72, top: 150, bottom: 16 };

export function rigBounds(rig: CompiledRig): RigBounds {
  const hit = cache.get(rig);
  if (hit) return hit;
  const W = 200;
  const H = 200;
  const OX = 100;
  const OY = 170;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return FALLBACK;
  const puppet = new Puppet(rig, 1);
  puppet.freezeAt('idle', 0);
  // Se mide en los dos bandos y mirando a los dos lados: la caja vale para todos.
  for (const color of ['w', 'b'] as const) {
    const pal = resolvePalette(BOARD_THEMES.neon.sides[color], color);
    drawPuppet(ctx, puppet, pal, glowAtlas, 1, 0, 0, 1, OX, OY);
    drawPuppet(ctx, puppet, pal, glowAtlas, -1, 0, 0, 1, OX, OY);
  }
  const data = ctx.getImageData(0, 0, W, H).data;
  let x0 = W;
  let x1 = -1;
  let y0 = H;
  let y1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > 1) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const b: RigBounds =
    x1 < 0
      ? FALLBACK
      : { left: OX - x0 + MARGIN, right: x1 + 1 - OX + MARGIN, top: OY - y0 + MARGIN, bottom: y1 + 1 - OY + MARGIN };
  cache.set(rig, b);
  return b;
}
