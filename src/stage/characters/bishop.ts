/**
 * VIDENTE — el alfil. RIG PROVISIONAL (fase 1): mitra en forma de gota con su corte diagonal y la
 * bolita en la punta, un único ojo grande y un báculo láser. Clips genéricos de `generic.ts`.
 *
 *   root ─┬─ body          túnica + cuello + aro de la base
 *         ├─ weapon        báculo (pivote en la mano)
 *         └─ head ─── eye  mitra (pivote en el cuello); el ojo es hijo de la cabeza
 */
import { CHARACTERS } from '../../shared/characters';
import type { RigDef } from '../rig/types';
import { capsule, circle, ellipse, poly, rrect } from '../rig/paths';
import { genericClips } from './generic';

const bones: RigDef['bones'] = [
  {
    name: 'body',
    pivot: [0, -12],
    z: 1,
    shapes: [
      { d: 'M-13 -50C-17 -34 -24 -20 -27 -12L27 -12C24 -20 17 -34 13 -50Z', fill: 'body', stroke: 'line' },
      { d: 'M-13 -50C-17 -34 -24 -20 -27 -12L-11 -12C-10 -26 -6 -40 -3 -50Z', fill: 'bodyDark', rim: false },
      { d: rrect(-31, -18, 62, 11, 5), fill: 'bodyDark', stroke: 'line' },
      { d: rrect(-17, -55, 34, 8, 4), fill: 'metal', stroke: 'line', lineWidth: 2 },
    ],
  },
  {
    name: 'weapon',
    pivot: [25, -34],
    z: 0.5,
    shapes: [
      { d: capsule(25, -6, 25, -76, 3), fill: 'metal', stroke: 'line', lineWidth: 1.8 },
      { d: poly([[25, -90], [32, -80], [25, -70], [18, -80]]), fill: 'accent', stroke: 'line', lineWidth: 1.6 },
      { d: circle(24, -36, 5.5), fill: 'body', stroke: 'line', lineWidth: 2 },
    ],
    halos: [{ x: 25, y: -80, r: 17, alpha: 0.7 }],
  },
  {
    name: 'head',
    pivot: [0, -54],
    z: 2,
    shapes: [
      // Mitra: gota apuntada.
      { d: 'M0 -110C-8 -104 -25 -89 -25 -73C-25 -60 -14 -54 0 -54C14 -54 25 -60 25 -73C25 -89 8 -104 0 -110Z', fill: 'body', stroke: 'line' },
      { d: 'M-25 -73C-25 -60 -14 -54 0 -54C-10 -58 -16 -66 -16 -78C-16 -90 -8 -100 0 -110C-8 -104 -25 -89 -25 -73Z', fill: 'bodyDark', rim: false },
      // El corte diagonal del alfil.
      { d: poly([[-3, -101], [21, -84], [18, -79], [-5, -96]]), fill: 'visor', rim: false },
      // Bolita de la punta.
      { d: circle(0, -113, 5.5), fill: 'metal', stroke: 'line', lineWidth: 2 },
    ],
  },
  {
    name: 'eye',
    parent: 'head',
    pivot: [8, -70],
    z: 3,
    shapes: [
      { d: ellipse(8, -70, 12, 9), fill: 'visor', stroke: 'line', lineWidth: 1.8, rim: false },
      { d: circle(10, -70, 5.5), fill: 'accent', rim: false },
      { d: circle(8, -72.5, 1.8), fill: 'white', rim: false },
    ],
    halos: [{ x: 10, y: -70, r: 17, alpha: 0.65 }],
  },
];

export const BISHOP_RIG: RigDef = {
  id: 'vidente',
  piece: 'b',
  height: 118,
  bones,
  proc: {
    breath: { period: 3000, bones: { body: { sy: 0.03 }, head: { y: -1.6, rot: 1 }, weapon: { y: -1.2, phase: 0.15 } } },
    blink: { bones: ['eye'] },
    look: { eye: { x: 3, y: 1.8 }, head: { x: 1, rot: 3 } },
  },
  anchors: {
    weapon: { bone: 'weapon', x: 25, y: -82 },
    center: { bone: 'body', x: 0, y: -34 },
    top: { bone: 'head', x: 0, y: -118 },
  },
  clips: genericClips({ attack: CHARACTERS.b.attack, travel: CHARACTERS.b.travel, bones: bones.map((b) => b.name) }),
};
