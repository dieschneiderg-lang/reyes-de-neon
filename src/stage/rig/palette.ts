/**
 * Resuelve las claves de color de un rig (PaletteKey) a colores concretos para un bando y un tema.
 * Las claves derivadas son las que hacen que el bando claro tenga contorno de tinta y el oscuro,
 * contorno de neón, sin que el rig tenga que saber de qué bando es.
 */
import type { Color } from '../../shared/types';
import type { SidePalette } from '../../shared/themes';
import { mix, WHITE } from '../util/color';
import type { PaletteKey } from './types';

/** Orden fijo: el render guarda índices en vez de nombres. */
export const PALETTE_KEYS: readonly PaletteKey[] = [
  'body',
  'bodyDark',
  'metal',
  'accent',
  'glow',
  'eye',
  'outline',
  'rim',
  'line',
  'shine',
  'visor',
  'white',
];

const INDEX = new Map<PaletteKey, number>(PALETTE_KEYS.map((k, i) => [k, i]));

export function paletteIndex(key: PaletteKey): number {
  return INDEX.get(key) ?? 0;
}

/** Paleta resuelta: colores CSS en el orden de PALETTE_KEYS. */
export type ResolvedPalette = readonly string[];

const cache = new WeakMap<SidePalette, Partial<Record<Color, ResolvedPalette>>>();

export function resolvePalette(side: SidePalette, color: Color): ResolvedPalette {
  let entry = cache.get(side);
  if (!entry) {
    entry = {};
    cache.set(side, entry);
  }
  const hit = entry[color];
  if (hit) return hit;
  const light = color === 'w';
  const derived: Record<PaletteKey, string> = {
    ...side,
    // Contorno de silueta: tinta en el claro, neón en el oscuro.
    rim: light ? side.outline : side.accent,
    // Líneas interiores: tinta suavizada en el claro; neón apagado en el oscuro.
    line: light ? mix(side.outline, side.bodyDark, 0.25) : mix(side.accent, side.bodyDark, 0.45),
    // Brillo especular.
    shine: light ? mix(side.body, WHITE, 0.85) : mix(side.metal, side.accent, 0.42),
    // «Pantalla» oscura tras los ojos de neón.
    visor: light ? mix(side.outline, side.accent, 0.1) : side.outline,
    white: WHITE,
  };
  const resolved = PALETTE_KEYS.map((k) => derived[k]);
  entry[color] = resolved;
  return resolved;
}
