/**
 * MONARCA — el rey. RIG PROVISIONAL (fase 1): el más alto y ancho; yelmo con corona y la CRUZ
 * encima, capa y mandoble real clavado al suelo. Clips genéricos de `generic.ts`.
 *
 *   root ─┬─ cape          capa (detrás)
 *         ├─ body          torso + aro de la base
 *         ├─ head ─── eye  yelmo con corona y cruz (pivote en el cuello)
 *         └─ weapon        mandoble (pivote en la empuñadura)
 */
import { CHARACTERS } from '../../shared/characters';
import type { RigDef } from '../rig/types';
import { circle, poly, rrect } from '../rig/paths';
import { genericClips } from './generic';

const bones: RigDef['bones'] = [
  {
    name: 'cape',
    pivot: [-14, -52],
    z: 0,
    shapes: [{ d: 'M-12 -54C-28 -46 -37 -26 -36 -9L-16 -12Z', fill: 'bodyDark', stroke: 'line' }],
  },
  {
    name: 'body',
    pivot: [0, -12],
    z: 1,
    shapes: [
      { d: 'M-17 -54C-26 -42 -30 -26 -31 -12L31 -12C30 -26 26 -42 17 -54Z', fill: 'body', stroke: 'line' },
      { d: 'M-17 -54C-26 -42 -30 -26 -31 -12L-14 -12C-13 -28 -10 -42 -5 -54Z', fill: 'bodyDark', rim: false },
      { d: poly([[0, -46], [6, -38], [0, -30], [-6, -38]]), fill: 'accent', rim: false },
      { d: rrect(-33, -18, 66, 11, 5), fill: 'bodyDark', stroke: 'line' },
    ],
  },
  {
    name: 'head',
    pivot: [0, -54],
    z: 2,
    shapes: [
      // La cruz.
      { d: rrect(-4.5, -126, 9, 28, 2), fill: 'metal', stroke: 'line', lineWidth: 2 },
      { d: rrect(-12, -118, 24, 9, 2), fill: 'metal', stroke: 'line', lineWidth: 2 },
      // Corona.
      { d: poly([[-21, -86], [-23, -101], [-12, -94], [0, -103], [12, -94], [23, -101], [21, -86]]), fill: 'metal', stroke: 'line' },
      // Yelmo.
      { d: 'M-23 -70C-23 -92 23 -92 23 -70C23 -58 14 -52 0 -52C-14 -52 -23 -58 -23 -70Z', fill: 'body', stroke: 'line' },
      { d: rrect(-24, -90, 48, 8, 3.5), fill: 'bodyDark', stroke: 'line', lineWidth: 2 },
      { d: rrect(-5, -77, 27, 12, 6), fill: 'visor', stroke: 'line', lineWidth: 1.8, rim: false },
    ],
  },
  {
    name: 'eye',
    parent: 'head',
    pivot: [8.5, -71],
    z: 3,
    shapes: [
      { d: rrect(1, -75, 6.5, 8, 3), fill: 'accent', rim: false },
      { d: rrect(11.5, -75, 6.5, 8, 3), fill: 'accent', rim: false },
    ],
    halos: [{ x: 9, y: -71, r: 15, alpha: 0.6 }],
  },
  {
    name: 'weapon',
    pivot: [33, -50],
    z: 4,
    shapes: [
      { d: poly([[29.5, -46], [36.5, -46], [36.5, -10], [33, -4], [29.5, -10]]), fill: 'metal', stroke: 'line', lineWidth: 2 },
      { d: 'M33 -42L33 -12', stroke: 'accent', lineWidth: 2 },
      { d: rrect(24, -50, 18, 6, 2.5), fill: 'bodyDark', stroke: 'line', lineWidth: 2 },
      { d: rrect(30.5, -60, 5, 10, 2), fill: 'bodyDark' },
      { d: circle(33, -62, 4.2), fill: 'accent', stroke: 'line', lineWidth: 1.6 },
    ],
    halos: [{ x: 33, y: -62, r: 13, alpha: 0.6 }],
  },
];

export const KING_RIG: RigDef = {
  id: 'monarca',
  piece: 'k',
  height: 126,
  bones,
  proc: {
    breath: { period: 3200, bones: { body: { sy: 0.025, sx: 0.01 }, head: { y: -1.4 }, cape: { rot: 2, phase: 0.2 } } },
    blink: { bones: ['eye'] },
    look: { eye: { x: 2.6, y: 1.5 }, head: { x: 0.8, rot: 2 } },
    sway: { cape: { amount: 5, lift: 2, max: 25 } },
  },
  anchors: {
    weapon: { bone: 'weapon', x: 33, y: -6 },
    center: { bone: 'body', x: 0, y: -36 },
    top: { bone: 'head', x: 0, y: -126 },
  },
  clips: genericClips({ attack: CHARACTERS.k.attack, travel: CHARACTERS.k.travel, bones: bones.map((b) => b.name), heft: 1.2 }),
};
