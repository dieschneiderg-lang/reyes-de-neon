/**
 * CENTELLA — la dama. RIG PROVISIONAL (fase 1): corona de cinco puntas con bolitas, cara con
 * visor, vestido acampanado y látigo de plasma. Clips genéricos de `generic.ts`.
 *
 *   root ─┬─ body          vestido + aro de la base
 *         ├─ head ─── eye  cabeza con la corona (pivote en el cuello)
 *         └─ weapon        látigo (pivote en la mano)
 */
import { CHARACTERS } from '../../shared/characters';
import type { RigDef } from '../rig/types';
import { capsule, circle, ellipse, poly, rrect } from '../rig/paths';
import { genericClips } from './generic';

const SPIKES: ReadonlyArray<readonly [number, number]> = [
  [-25, -106],
  [-12, -112],
  [0, -116],
  [12, -112],
  [25, -106],
];

const bones: RigDef['bones'] = [
  {
    name: 'body',
    pivot: [0, -12],
    z: 1,
    shapes: [
      { d: 'M-10 -52C-13 -38 -25 -24 -29 -12L29 -12C25 -24 13 -38 10 -52Z', fill: 'body', stroke: 'line' },
      { d: 'M-10 -52C-13 -38 -25 -24 -29 -12L-12 -12C-9 -26 -5 -40 -2 -52Z', fill: 'bodyDark', rim: false },
      { d: 'M-17 -32L17 -32', stroke: 'accent', lineWidth: 2.6 },
      { d: rrect(-31, -18, 62, 11, 5), fill: 'bodyDark', stroke: 'line' },
    ],
  },
  {
    name: 'head',
    pivot: [0, -52],
    z: 2,
    shapes: [
      // Corona de puntas.
      {
        d: poly([
          [-21, -82],
          SPIKES[0],
          [-12, -92],
          SPIKES[1],
          [-5, -94],
          SPIKES[2],
          [5, -94],
          SPIKES[3],
          [12, -92],
          SPIKES[4],
          [21, -82],
        ]),
        fill: 'metal',
        stroke: 'line',
      },
      ...SPIKES.map(([x, y]) => ({ d: circle(x, y, 4.6), fill: 'accent' as const, stroke: 'line' as const, lineWidth: 1.6 })),
      // Cara.
      { d: ellipse(0, -68, 21, 18), fill: 'body', stroke: 'line' },
      { d: rrect(-22, -86, 44, 8, 3.5), fill: 'bodyDark', stroke: 'line', lineWidth: 2 },
      { d: rrect(-4, -75, 25, 12, 6), fill: 'visor', stroke: 'line', lineWidth: 1.8, rim: false },
    ],
  },
  {
    name: 'eye',
    parent: 'head',
    pivot: [8.5, -69],
    z: 3,
    shapes: [
      { d: rrect(1, -73, 6, 8, 3), fill: 'accent', rim: false },
      { d: rrect(11, -73, 6, 8, 3), fill: 'accent', rim: false },
    ],
    halos: [{ x: 8.5, y: -69, r: 15, alpha: 0.6 }],
  },
  {
    name: 'weapon',
    pivot: [24, -36],
    z: 4,
    shapes: [
      { d: 'M27 -40C44 -46 52 -26 42 -12C38 -6 44 -2 50 -4', stroke: 'accent', lineWidth: 3.6 },
      { d: 'M27 -40C44 -46 52 -26 42 -12C38 -6 44 -2 50 -4', stroke: 'white', lineWidth: 1.2 },
      { d: capsule(19, -32, 28, -40, 3.4), fill: 'metal', stroke: 'line', lineWidth: 1.6 },
      { d: circle(21, -34, 5.5), fill: 'body', stroke: 'line', lineWidth: 2 },
    ],
    halos: [{ x: 44, y: -24, r: 16, alpha: 0.55 }],
  },
];

export const QUEEN_RIG: RigDef = {
  id: 'centella',
  piece: 'q',
  height: 121,
  bones,
  proc: {
    breath: { period: 2400, bones: { body: { sy: 0.03 }, head: { y: -1.3 }, weapon: { rot: 2, phase: 0.1 } } },
    blink: { bones: ['eye'] },
    look: { eye: { x: 2.6, y: 1.5 }, head: { x: 1, rot: 3 } },
  },
  anchors: {
    weapon: { bone: 'weapon', x: 50, y: -4 },
    center: { bone: 'body', x: 0, y: -34 },
    top: { bone: 'head', x: 0, y: -120 },
  },
  clips: genericClips({ attack: CHARACTERS.q.attack, travel: CHARACTERS.q.travel, bones: bones.map((b) => b.name) }),
};
