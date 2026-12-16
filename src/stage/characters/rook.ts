/**
 * BASTIÓN — la torre. RIG PROVISIONAL (fase 1): silueta de torre con almenas, visor y cañón de
 * pecho, con los clips genéricos de `generic.ts`. Se sustituirá por uno a medida como Chispa (pawn.ts).
 *
 *   root ─┬─ legL / legR   pies cortos
 *         ├─ body          fuste de la torre + aro de la base
 *         ├─ head ─── eye  remate almenado con el visor
 *         └─ weapon        cañón de pecho (pivote en la culata)
 */
import { CHARACTERS } from '../../shared/characters';
import type { RigDef } from '../rig/types';
import { circle, rrect } from '../rig/paths';
import { genericClips } from './generic';

const bones: RigDef['bones'] = [
  { name: 'legL', pivot: [-13, -8], z: 0, shapes: [{ d: rrect(-24, -9, 18, 9, 4.5), fill: 'visor' }] },
  { name: 'legR', pivot: [13, -8], z: 0, shapes: [{ d: rrect(6, -9, 19, 9, 4.5), fill: 'visor' }] },
  {
    name: 'body',
    pivot: [0, -12],
    z: 1,
    shapes: [
      { d: 'M-27 -12L-23 -70L23 -70L27 -12Z', fill: 'body', stroke: 'line' },
      { d: 'M-27 -12L-23 -70L-11 -70L-13 -12Z', fill: 'bodyDark', rim: false },
      { d: 'M-24 -42L24 -42', stroke: 'line', lineWidth: 2.4 },
      { d: rrect(-31, -18, 62, 11, 5), fill: 'bodyDark', stroke: 'line' },
    ],
  },
  {
    name: 'head',
    pivot: [0, -70],
    z: 2,
    shapes: [
      { d: rrect(-29, -86, 58, 19, 4), fill: 'body', stroke: 'line' },
      { d: rrect(-29, -105, 15, 22, 2.5), fill: 'body', stroke: 'line' },
      { d: rrect(-7.5, -105, 15, 22, 2.5), fill: 'body', stroke: 'line' },
      { d: rrect(14, -105, 15, 22, 2.5), fill: 'body', stroke: 'line' },
      { d: rrect(-29, -105, 7, 22, 2.5), fill: 'bodyDark', rim: false },
      { d: rrect(-6, -83, 32, 13, 6.5), fill: 'visor', stroke: 'line', lineWidth: 1.8, rim: false },
    ],
  },
  {
    name: 'eye',
    parent: 'head',
    pivot: [10, -76.5],
    z: 3,
    shapes: [
      { d: rrect(-0.5, -81, 7, 9, 3.5), fill: 'accent', rim: false },
      { d: rrect(12, -81, 7, 9, 3.5), fill: 'accent', rim: false },
    ],
    halos: [{ x: 9, y: -76.5, r: 17, alpha: 0.6 }],
  },
  {
    name: 'weapon',
    pivot: [12, -42],
    z: 4,
    shapes: [
      { d: rrect(8, -50, 32, 15, 6), fill: 'metal', stroke: 'line' },
      { d: rrect(36, -53, 9, 21, 3.5), fill: 'bodyDark', stroke: 'line', lineWidth: 2 },
      { d: circle(40.5, -42.5, 3.6), fill: 'accent', rim: false },
    ],
    halos: [{ x: 41, y: -42.5, r: 15, alpha: 0.65 }],
  },
];

export const ROOK_RIG: RigDef = {
  id: 'bastion',
  piece: 'r',
  height: 106,
  bones,
  proc: {
    breath: { period: 2900, bones: { body: { sy: 0.025 }, head: { y: -1.4 }, weapon: { y: -0.8, phase: 0.1 } } },
    blink: { bones: ['eye'] },
    look: { eye: { x: 3, y: 1.6 }, head: { x: 0.8, rot: 1.5 } },
  },
  anchors: {
    weapon: { bone: 'weapon', x: 45, y: -42.5 },
    center: { bone: 'body', x: 0, y: -42 },
    top: { bone: 'head', x: 0, y: -106 },
  },
  clips: genericClips({ attack: CHARACTERS.r.attack, travel: CHARACTERS.r.travel, bones: bones.map((b) => b.name), heft: 1.15 }),
};
