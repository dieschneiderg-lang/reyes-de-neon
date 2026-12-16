/**
 * GALOPE — el caballo. RIG PROVISIONAL (fase 1): la cabeza de caballo de la pieza (crin oscura,
 * orejas, hocico) sobre un pedestal, con una lanza voltaica. Clips genéricos de `generic.ts`.
 *
 *   root ─┬─ legL / legR   cascos
 *         ├─ body          pecho + aro de la base
 *         ├─ weapon        lanza (pivote en el pecho)
 *         └─ head ─── eye  cabeza de caballo (pivote en la base del cuello)
 */
import { CHARACTERS } from '../../shared/characters';
import type { RigDef } from '../rig/types';
import { circle, poly, rrect } from '../rig/paths';
import { genericClips } from './generic';

const bones: RigDef['bones'] = [
  { name: 'legL', pivot: [-12, -8], z: 0, shapes: [{ d: rrect(-23, -9, 17, 9, 4.5), fill: 'visor' }] },
  { name: 'legR', pivot: [12, -8], z: 0, shapes: [{ d: rrect(6, -9, 18, 9, 4.5), fill: 'visor' }] },
  {
    name: 'body',
    pivot: [0, -12],
    z: 1,
    shapes: [
      { d: 'M-21 -38C-24 -28 -27 -20 -28 -12L28 -12C26 -22 22 -30 20 -38Z', fill: 'body', stroke: 'line' },
      { d: rrect(-31, -18, 62, 11, 5), fill: 'bodyDark', stroke: 'line' },
    ],
  },
  {
    name: 'head',
    pivot: [-2, -36],
    z: 2,
    shapes: [
      // Perfil de la cabeza de caballo, mirando a la derecha.
      {
        d: 'M-22 -32C-28 -54 -30 -80 -17 -98L-13 -114L-3 -101C9 -101 20 -91 28 -79L39 -63C41 -57 37 -53 31 -53L15 -55C12 -46 15 -38 18 -32Z',
        fill: 'body',
        stroke: 'line',
      },
      // Crin: franja oscura a lo largo de la nuca, con mechones.
      {
        d: 'M-22 -32C-28 -54 -30 -80 -17 -98L-9 -93L-14 -86L-8 -80L-14 -72L-8 -64L-13 -55L-7 -47L-11 -32Z',
        fill: 'bodyDark',
        stroke: 'line',
        lineWidth: 1.8,
        rim: false,
      },
      // Filo de neón en la crin.
      { d: 'M-17 -96C-26 -78 -25 -54 -20 -36', stroke: 'accent', lineWidth: 2.6 },
      // Ollar.
      { d: circle(32, -62, 2.4), fill: 'line', rim: false },
    ],
  },
  {
    name: 'eye',
    parent: 'head',
    pivot: [12, -82],
    z: 3,
    shapes: [
      { d: rrect(5, -89, 15, 13, 6.5), fill: 'visor', rim: false },
      { d: rrect(9, -87, 8, 9, 4), fill: 'accent', rim: false },
      { d: circle(10.8, -85, 1.5), fill: 'white', rim: false },
    ],
    halos: [{ x: 13, y: -82.5, r: 16, alpha: 0.6 }],
  },
  {
    name: 'weapon',
    parent: 'body',
    pivot: [8, -30],
    z: 4,
    shapes: [
      { d: poly([[4, -27], [50, -40], [52, -36], [6, -21]]), fill: 'metal', stroke: 'line', lineWidth: 1.8 },
      { d: poly([[44, -42], [56, -40], [46, -33]]), fill: 'accent', stroke: 'line', lineWidth: 1.4 },
      { d: circle(6, -24, 6), fill: 'bodyDark', stroke: 'line', lineWidth: 2 },
    ],
    halos: [{ x: 51, y: -38, r: 14, alpha: 0.6 }],
  },
];

export const KNIGHT_RIG: RigDef = {
  id: 'galope',
  piece: 'n',
  height: 114,
  bones,
  proc: {
    breath: { period: 2500, bones: { body: { sy: 0.03 }, head: { rot: -1.6, y: -1 }, weapon: { rot: -1, phase: 0.1 } } },
    blink: { bones: ['eye'] },
    look: { eye: { x: 2, y: 1.4 }, head: { x: 1, rot: 4 } },
  },
  anchors: {
    weapon: { bone: 'weapon', x: 56, y: -40 },
    center: { bone: 'body', x: 0, y: -40 },
    top: { bone: 'head', x: -10, y: -114 },
  },
  clips: genericClips({ attack: CHARACTERS.n.attack, travel: CHARACTERS.n.travel, bones: bones.map((b) => b.name) }),
};
