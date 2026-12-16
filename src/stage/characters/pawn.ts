/**
 * CHISPA — el peón. PERSONAJE DE REFERENCIA: los demás rigs deben imitar su estructura y su nivel.
 *
 * Idea: un recluta pequeño y cabezón. El casco semiesférico ES la «bola» del peón y la túnica
 * acampanada con su aro es la base: la silueta de la pieza se lee antes que el personaje.
 * Visor oscuro con dos ojos de neón, antena con chispa (se balancea sola por inercia), escudo
 * pequeño en un brazo y daga de plasma en el otro.
 *
 * Coordenadas: casilla 100 × 100, pies en (0, 0), Y hacia abajo. Mira a la derecha.
 * Reparto en huesos (pivote → qué mueve):
 *   root (0,0) ─┬─ legL / legR   botas (se encogen en los saltos)
 *               ├─ body          túnica + aro de la base (respira)
 *               ├─ armL          brazo del escudo (pivote en el hombro)
 *               ├─ head ─┬─ eye      los dos ojos (parpadeo, mirada)
 *               │        └─ antenna  antena con chispa (inercia)
 *               └─ armR ─── weapon   daga de plasma (pivote en la mano)
 */
import type { ClipDef, RigDef } from '../rig/types';
import { capsule, circle, ellipse, place, poly, polyline, rrect } from '../rig/paths';

// La daga se dibuja «de pie» en el origen (hoja hacia arriba) y se coloca en la mano inclinada 40°.
const HAND: readonly [number, number] = [27, -25];
const DAGGER_TILT = 40;
const dagger = (pts: ReadonlyArray<readonly [number, number]>): string => poly(place(pts, HAND[0], HAND[1], DAGGER_TILT));
const BLADE_TIP = place([[0, -35]], HAND[0], HAND[1], DAGGER_TILT)[0];
const BLADE_MID = place([[0, -20]], HAND[0], HAND[1], DAGGER_TILT)[0];

const bones: RigDef['bones'] = [
  // ── Botas ────────────────────────────────────────────────────────────────
  { name: 'legL', pivot: [-10, -9], z: 0, shapes: [{ d: rrect(-18, -9.5, 15, 9.5, 4.5), fill: 'visor' }] },
  { name: 'legR', pivot: [10, -9], z: 0, shapes: [{ d: rrect(3, -9.5, 17, 9.5, 4.5), fill: 'visor' }] },

  // ── Túnica: la «falda» y el aro de la base del peón ──────────────────────
  {
    name: 'body',
    pivot: [0, -10],
    z: 1,
    shapes: [
      { d: 'M-11 -40C-13 -30 -22 -20 -24 -10L24 -10C22 -20 13 -30 11 -40Z', fill: 'body', stroke: 'line' },
      // Sombra propia en el lado de la espalda.
      { d: 'M-11 -40C-13 -30 -22 -20 -24 -10L-9 -10C-9 -22 -6 -32 -4 -40Z', fill: 'bodyDark', rim: false },
      // Aro de la base.
      { d: rrect(-27, -15, 54, 9, 4.5), fill: 'bodyDark', stroke: 'line' },
      // Núcleo de energía en el pecho.
      { d: circle(4, -24, 3.6), fill: 'accent', rim: false },
    ],
  },

  // ── Antena con chispa (detrás del casco) ─────────────────────────────────
  {
    name: 'antenna',
    parent: 'head',
    pivot: [-8, -79],
    z: 1.5,
    shapes: [
      { d: polyline([[-8, -78], [-11, -88], [-15, -95]]), stroke: 'rim', lineWidth: 3.2 },
      { d: circle(-15.5, -96.5, 5), fill: 'accent', stroke: 'line', lineWidth: 1.6 },
      { d: circle(-16.8, -98, 1.7), fill: 'white', rim: false },
    ],
    halos: [{ x: -15.5, y: -96.5, r: 15, alpha: 0.75 }],
  },

  // ── Casco: la bola del peón ──────────────────────────────────────────────
  {
    name: 'head',
    pivot: [0, -36],
    z: 2,
    shapes: [
      { d: 'M-26 -54C-26 -92 26 -92 26 -54C26 -39 15 -31 0 -31C-15 -31 -26 -39 -26 -54Z', fill: 'body' },
      // Media luna de sombra en la parte baja y trasera.
      { d: 'M-26 -54C-26 -39 -15 -31 0 -31C15 -31 26 -39 26 -54C22 -43 11 -38 0 -38C-13 -38 -22 -45 -26 -54Z', fill: 'bodyDark', rim: false },
      // Visor: desplazado hacia delante (tres cuartos).
      { d: rrect(-11, -63, 35.5, 17, 8.5), fill: 'visor', stroke: 'line', lineWidth: 2, rim: false },
      // Brillo del casco.
      { d: ellipse(-10, -73, 9, 4.2, -32), fill: 'shine', rim: false },
      { d: circle(-19, -64, 2), fill: 'shine', rim: false },
    ],
  },

  // ── Ojos ─────────────────────────────────────────────────────────────────
  {
    name: 'eye',
    parent: 'head',
    pivot: [10, -54.5],
    z: 3,
    shapes: [
      { d: rrect(0.5, -60.5, 7.5, 12, 3.7), fill: 'accent', rim: false },
      { d: rrect(12.5, -60.5, 7.5, 12, 3.7), fill: 'accent', rim: false },
      { d: circle(2.6, -57.6, 1.5), fill: 'white', rim: false },
      { d: circle(14.6, -57.6, 1.5), fill: 'white', rim: false },
    ],
    halos: [{ x: 10, y: -54.5, r: 19, alpha: 0.6 }],
  },

  // ── Brazo izquierdo: el escudo ───────────────────────────────────────────
  {
    name: 'armL',
    pivot: [-14, -34],
    z: 4,
    shapes: [
      { d: 'M-34 -37L-10 -37L-10 -23C-10 -15 -16 -10 -22 -7C-28 -10 -34 -15 -34 -23Z', fill: 'metal', stroke: 'line' },
      { d: poly([[-29, -31], [-22, -24], [-15, -31], [-15, -25], [-22, -17], [-29, -25]]), fill: 'accent', rim: false },
    ],
  },

  // ── Brazo derecho y daga ─────────────────────────────────────────────────
  {
    name: 'armR',
    pivot: [14, -34],
    z: 5,
    shapes: [{ d: capsule(15, -33, HAND[0] - 2, HAND[1] - 1, 4.2), fill: 'bodyDark', stroke: 'line', lineWidth: 2 }],
  },
  {
    name: 'weapon',
    parent: 'armR',
    pivot: [HAND[0], HAND[1]],
    z: 6,
    shapes: [
      // Hoja de plasma y su núcleo.
      { d: dagger([[-4.2, -8], [4.2, -8], [4.2, -26], [0, -35], [-4.2, -26]]), fill: 'accent', stroke: 'line', lineWidth: 1.4 },
      { d: dagger([[-1.2, -9], [1.2, -9], [1.2, -26], [0, -30], [-1.2, -26]]), fill: 'white', rim: false },
      // Guarda y empuñadura.
      { d: dagger([[-7, -8.5], [7, -8.5], [7, -4.5], [-7, -4.5]]), fill: 'visor' },
      // Mano (tapa la empuñadura).
      { d: circle(HAND[0], HAND[1], 6), fill: 'body', stroke: 'line', lineWidth: 2 },
    ],
    halos: [{ x: BLADE_MID[0], y: BLADE_MID[1], r: 19, alpha: 0.6 }],
  },
];

// ═════════════════════════════════════════════════════════════════════════════
//  Clips. Recuerda: los valores son DESVIACIONES respecto al reposo y `ease` es la curva con la
//  que se LLEGA a esa clave. rot positivo = horario en pantalla (inclinarse hacia delante).
// ═════════════════════════════════════════════════════════════════════════════

/** Reposo: casi todo lo hace la respiración procedural; el clip solo añade un vaivén de cabeza y daga. */
const idle: ClipDef = {
  duration: 2400,
  loop: true,
  tracks: {
    head: [
      { t: 0, rot: -1.5 },
      { t: 0.5, rot: 1.5, ease: 'inOutSine' },
      { t: 1, rot: -1.5, ease: 'inOutSine' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: -5, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.25, rot: 4, ease: 'inOutSine' },
      { t: 0.75, rot: -4, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
  },
};

/** En guardia: flexiona, adelanta el escudo, apunta la daga al frente y bota sobre las puntas. */
const ready: ClipDef = {
  duration: 620,
  loop: true,
  tracks: {
    root: [
      { t: 0, y: 0, sy: 0.95, sx: 1.03 },
      { t: 0.25, y: -3.5, sy: 1.02, sx: 0.99, ease: 'outQuad' },
      { t: 0.5, y: 0, sy: 0.95, sx: 1.03, ease: 'inQuad' },
      { t: 0.75, y: -3.5, sy: 1.02, sx: 0.99, ease: 'outQuad' },
      { t: 1, y: 0, sy: 0.95, sx: 1.03, ease: 'inQuad' },
    ],
    body: [{ t: 0, rot: 6, y: 1 }],
    head: [{ t: 0, rot: 5, x: 2.5, y: 1 }],
    armL: [
      { t: 0, x: 7, y: -4, rot: -8 },
      { t: 0.5, x: 8, y: -5, rot: -10, ease: 'inOutSine' },
      { t: 1, x: 7, y: -4, rot: -8, ease: 'inOutSine' },
    ],
    armR: [{ t: 0, x: -5, y: 1, rot: 4 }],
    weapon: [
      { t: 0, rot: 46 },
      { t: 0.5, rot: 54, ease: 'inOutSine' },
      { t: 1, rot: 46, ease: 'inOutSine' },
    ],
    eye: [{ t: 0, sy: 0.7, sx: 1.08 }],
    antenna: [{ t: 0, rot: -14 }],
  },
};

/** Un saltito (la coreografía repite el ciclo y pone el avance). Anticipa, estira en el aire y aplasta al caer. */
const move: ClipDef = {
  duration: 220,
  loop: true,
  breath: 0,
  tracks: {
    root: [
      { t: 0, y: 0, sy: 0.88, sx: 1.1, rot: 0 },
      { t: 0.14, y: 0, sy: 0.84, sx: 1.12, rot: 2, ease: 'outQuad' },
      { t: 0.48, y: -17, sy: 1.1, sx: 0.93, rot: 7, ease: 'outQuad' },
      { t: 0.82, y: 0, sy: 1.05, sx: 0.96, rot: 4, ease: 'inQuad' },
      { t: 0.92, y: 0, sy: 0.84, sx: 1.12, rot: 0, ease: 'outQuad' },
      { t: 1, y: 0, sy: 0.88, sx: 1.1, rot: 0 },
    ],
    legL: [
      { t: 0, y: 0, rot: 0 },
      { t: 0.48, y: -4, rot: 16, ease: 'outQuad' },
      { t: 0.85, y: 0, rot: 0, ease: 'inQuad' },
    ],
    legR: [
      { t: 0, y: 0, rot: 0 },
      { t: 0.48, y: -3, rot: -14, ease: 'outQuad' },
      { t: 0.85, y: 0, rot: 0, ease: 'inQuad' },
    ],
    head: [
      { t: 0, y: 2, rot: 0 },
      { t: 0.48, y: -2.5, rot: 5, ease: 'outQuad' },
      { t: 0.92, y: 3.5, rot: -3, ease: 'inQuad' },
      { t: 1, y: 2, rot: 0 },
    ],
    armL: [
      { t: 0, rot: 4, y: 1 },
      { t: 0.5, rot: 22, y: -4, ease: 'outQuad' },
      { t: 0.92, rot: -4, y: 2, ease: 'inQuad' },
      { t: 1, rot: 4, y: 1 },
    ],
    armR: [
      { t: 0, rot: 6, y: 1 },
      { t: 0.5, rot: -24, y: -4, ease: 'outQuad' },
      { t: 0.92, rot: 10, y: 2, ease: 'inQuad' },
      { t: 1, rot: 6, y: 1 },
    ],
  },
  events: [{ t: 0.84, name: 'step' }],
};

/**
 * Estocada. ANTICIPACIÓN (0–0.3): se recoge hacia atrás y carga la daga. IMPACTO (0.3–0.46): embestida
 * acelerada, hoja al frente y estirada. RECUPERACIÓN (0.6–1): vuelve pasándose un poco.
 */
const attack: ClipDef = {
  duration: 300,
  breath: 0,
  look: 0.2,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
      { t: 0.3, x: -8, rot: -13, sx: 1.06, sy: 0.92, ease: 'outCubic' },
      { t: 0.46, x: 19, rot: 15, sx: 1.14, sy: 0.9, ease: 'inCubic' },
      { t: 0.6, x: 16, rot: 9, sx: 1.03, sy: 0.98, ease: 'outQuad' },
      { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'inOutCubic' },
    ],
    body: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: -6, ease: 'outCubic' },
      { t: 0.46, rot: 8, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    head: [
      { t: 0, rot: 0, x: 0 },
      { t: 0.3, rot: -9, x: -2, ease: 'outCubic' },
      { t: 0.46, rot: 11, x: 4, ease: 'inCubic' },
      { t: 0.62, rot: 5, x: 2, ease: 'outQuad' },
      { t: 1, rot: 0, x: 0, ease: 'inOutCubic' },
    ],
    armR: [
      { t: 0, x: 0, y: 0, rot: 0 },
      { t: 0.3, x: -13, y: 2, rot: -8, ease: 'outCubic' },
      { t: 0.46, x: 13, y: -1, rot: 6, ease: 'inCubic' },
      { t: 0.62, x: 10, y: 0, rot: 4, ease: 'outQuad' },
      { t: 1, x: 0, y: 0, rot: 0, ease: 'outBack' },
    ],
    weapon: [
      { t: 0, rot: 0, s: 1 },
      { t: 0.3, rot: 62, s: 0.95, ease: 'outCubic' },
      { t: 0.46, rot: 50, s: 1.45, ease: 'inCubic' },
      { t: 0.62, rot: 50, s: 1.1, ease: 'outQuad' },
      { t: 1, rot: 0, s: 1, ease: 'outBack' },
    ],
    armL: [
      { t: 0, x: 0, y: 0, rot: 0 },
      { t: 0.3, x: 5, y: -4, rot: -8, ease: 'outCubic' },
      { t: 0.46, x: -7, y: 1, rot: 16, ease: 'inCubic' },
      { t: 1, x: 0, y: 0, rot: 0, ease: 'inOutCubic' },
    ],
    legL: [
      { t: 0.3, x: 0, rot: 0 },
      { t: 0.46, x: -6, rot: 12, ease: 'inCubic' },
      { t: 1, x: 0, rot: 0, ease: 'inOutCubic' },
    ],
    legR: [
      { t: 0.3, x: 0, rot: 0 },
      { t: 0.46, x: 5, rot: -8, ease: 'inCubic' },
      { t: 1, x: 0, rot: 0, ease: 'inOutCubic' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.3, sy: 0.55, sx: 1.1, ease: 'outCubic' },
      { t: 0.46, sy: 1.25, sx: 1.15, ease: 'inCubic' },
      { t: 1, sy: 1, sx: 1, ease: 'outQuad' },
    ],
  },
  events: [
    { t: 0.31, name: 'swing' },
    { t: 0.46, name: 'hit' },
  ],
};

/** Canaliza: alza la daga hacia el cielo y la hace latir. Bucle. */
const cast: ClipDef = {
  duration: 900,
  loop: true,
  look: 0.3,
  tracks: {
    root: [
      { t: 0, y: 0 },
      { t: 0.5, y: -2.5, ease: 'inOutSine' },
      { t: 1, y: 0, ease: 'inOutSine' },
    ],
    body: [{ t: 0, rot: -4 }],
    head: [{ t: 0, rot: -8, x: -1 }],
    armR: [
      { t: 0, rot: -40, x: -3, y: -9 },
      { t: 0.5, rot: -44, x: -3, y: -11, ease: 'inOutSine' },
      { t: 1, rot: -40, x: -3, y: -9, ease: 'inOutSine' },
    ],
    weapon: [
      { t: 0, s: 1 },
      { t: 0.5, s: 1.3, ease: 'outQuad' },
      { t: 1, s: 1, ease: 'inQuad' },
    ],
    armL: [{ t: 0, x: 3, y: 2, rot: 6 }],
    eye: [{ t: 0, sy: 0.8 }],
    antenna: [
      { t: 0, rot: -7 },
      { t: 0.25, rot: 7 },
      { t: 0.5, rot: -7 },
      { t: 0.75, rot: 7 },
      { t: 1, rot: -7 },
    ],
  },
};

/** Encaja un golpe: latigazo hacia atrás y vuelta con rebote. */
const hit: ClipDef = {
  duration: 300,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
      { t: 0.16, x: -10, rot: -15, sx: 0.88, sy: 1.12, ease: 'outCubic' },
      { t: 0.48, x: -4, rot: -4, sx: 1.07, sy: 0.94, ease: 'inOutQuad' },
      { t: 0.74, x: 1, rot: 3, sx: 0.98, sy: 1.02, ease: 'inOutQuad' },
      { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, rot: 0, x: 0, y: 0 },
      { t: 0.16, rot: -17, x: -3, y: -2, ease: 'outCubic' },
      { t: 0.5, rot: 8, x: 1, y: 1, ease: 'inOutQuad' },
      { t: 1, rot: 0, x: 0, y: 0, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.16, rot: 34, y: -6, ease: 'outCubic' },
      { t: 0.55, rot: -8, y: 1, ease: 'inOutQuad' },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    armR: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.16, rot: -36, y: -5, ease: 'outCubic' },
      { t: 0.55, rot: 10, y: 1, ease: 'inOutQuad' },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.1, sy: 0.22, sx: 1.3, ease: 'outCubic' },
      { t: 0.62, sy: 0.22, sx: 1.3 },
      { t: 1, sy: 1, sx: 1, ease: 'outQuad' },
    ],
  },
};

/**
 * Muerte: los ojos parpadean y se apagan, el cuerpo se hincha y revienta («pop») y el casco sale
 * despedido hacia atrás girando, cae, rebota y se desvanece.
 */
const die: ClipDef = {
  duration: 520,
  hold: true,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, y: 0, sx: 1, sy: 1 },
      { t: 0.14, y: -4, sx: 0.9, sy: 1.14, ease: 'outCubic' },
      { t: 0.3, y: 0, sx: 1, sy: 1 },
    ],
    body: [
      { t: 0, s: 1 },
      { t: 0.14, s: 1.22, ease: 'outCubic' },
      { t: 0.26, s: 0, ease: 'inCubic' },
    ],
    armL: [
      { t: 0, s: 1, x: 0, rot: 0 },
      { t: 0.14, s: 1.15, x: -6, rot: 20, ease: 'outCubic' },
      { t: 0.28, s: 0, x: -16, rot: 80, ease: 'inQuad' },
    ],
    armR: [
      { t: 0, s: 1, x: 0, rot: 0 },
      { t: 0.14, s: 1.15, x: 6, rot: -20, ease: 'outCubic' },
      { t: 0.28, s: 0, x: 16, rot: -80, ease: 'inQuad' },
    ],
    legL: [
      { t: 0.12, s: 1 },
      { t: 0.26, s: 0, ease: 'inCubic' },
    ],
    legR: [
      { t: 0.12, s: 1 },
      { t: 0.26, s: 0, ease: 'inCubic' },
    ],
    head: [
      { t: 0, x: 0, y: 0, rot: 0, alpha: 1 },
      { t: 0.14, x: 0, y: -5, rot: -6, ease: 'outCubic' },
      { t: 0.42, x: -16, y: -30, rot: -110, ease: 'outQuad' },
      { t: 0.7, x: -30, y: 14, rot: -250, ease: 'inQuad' },
      { t: 0.82, x: -36, y: 4, rot: -300, ease: 'outQuad' },
      { t: 0.92, x: -40, y: 14, rot: -340, alpha: 1, ease: 'inQuad' },
      { t: 1, x: -41, y: 14, rot: -350, alpha: 0 },
    ],
    eye: [
      { t: 0, alpha: 1 },
      { t: 0.05, alpha: 0.15 },
      { t: 0.09, alpha: 1 },
      { t: 0.13, alpha: 0.1 },
      { t: 0.17, alpha: 0.7 },
      { t: 0.22, alpha: 0 },
    ],
    antenna: [
      { t: 0.14, rot: 0 },
      { t: 0.42, rot: 40, ease: 'outQuad' },
      { t: 0.7, rot: -30, ease: 'inQuad' },
      { t: 0.82, rot: 25 },
      { t: 1, rot: 0 },
    ],
  },
  events: [
    { t: 0.15, name: 'pop' },
    { t: 0.7, name: 'step' },
    { t: 1, name: 'gone' },
  ],
};

/** Celebra: se agacha, salta con daga y escudo en alto y remata con un saltito. */
const cheer: ClipDef = {
  duration: 760,
  breath: 0,
  tracks: {
    root: [
      { t: 0, y: 0, sx: 1, sy: 1 },
      { t: 0.12, y: 0, sx: 1.14, sy: 0.82, ease: 'outQuad' },
      { t: 0.38, y: -27, sx: 0.92, sy: 1.12, ease: 'outQuad' },
      { t: 0.6, y: 0, sx: 0.96, sy: 1.05, ease: 'inQuad' },
      { t: 0.68, y: 0, sx: 1.13, sy: 0.83, ease: 'outQuad' },
      { t: 0.84, y: -9, sx: 0.98, sy: 1.04, ease: 'outQuad' },
      { t: 0.95, y: 0, sx: 1.05, sy: 0.93, ease: 'inQuad' },
      { t: 1, y: 0, sx: 1, sy: 1 },
    ],
    armR: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.12, rot: 12, y: 2, ease: 'outQuad' },
      { t: 0.38, rot: -50, y: -9, ease: 'outBack' },
      { t: 0.68, rot: -18, y: 0, ease: 'inQuad' },
      { t: 0.84, rot: -44, y: -6, ease: 'outQuad' },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    weapon: [
      { t: 0.12, s: 1 },
      { t: 0.38, s: 1.3, ease: 'outBack' },
      { t: 0.68, s: 1 },
      { t: 0.84, s: 1.2 },
      { t: 1, s: 1 },
    ],
    armL: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.12, rot: -8, y: 2, ease: 'outQuad' },
      { t: 0.38, rot: 105, y: -5, ease: 'outBack' },
      { t: 0.68, rot: 40, y: 0, ease: 'inQuad' },
      { t: 0.84, rot: 95, y: -4, ease: 'outQuad' },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, y: 0, rot: 0 },
      { t: 0.12, y: 3.5, rot: 3, ease: 'outQuad' },
      { t: 0.38, y: -3, rot: -9, ease: 'outQuad' },
      { t: 0.68, y: 3.5, rot: 2, ease: 'inQuad' },
      { t: 0.84, y: -1, rot: -6, ease: 'outQuad' },
      { t: 1, y: 0, rot: 0 },
    ],
    legL: [
      { t: 0.12, rot: 0, y: 0 },
      { t: 0.38, rot: 22, y: -4, ease: 'outQuad' },
      { t: 0.6, rot: 0, y: 0, ease: 'inQuad' },
    ],
    legR: [
      { t: 0.12, rot: 0, y: 0 },
      { t: 0.38, rot: -22, y: -4, ease: 'outQuad' },
      { t: 0.6, rot: 0, y: 0, ease: 'inQuad' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.38, sy: 1.25, sx: 1.12, ease: 'outQuad' },
      { t: 0.68, sy: 0.6, sx: 1.1 },
      { t: 0.84, sy: 1.2, sx: 1.1 },
      { t: 1, sy: 1, sx: 1 },
    ],
  },
  events: [
    { t: 0.62, name: 'step' },
    { t: 0.95, name: 'step' },
  ],
};

/** Asustado: encogido tras el escudo, temblando, ojos como platos y antena gacha. Bucle. */
const scared: ClipDef = {
  duration: 420,
  loop: true,
  breath: 0.4,
  tracks: {
    root: [
      { t: 0, x: -1.3, rot: -5, sy: 0.92, sx: 1.05 },
      { t: 0.125, x: 1.3 },
      { t: 0.25, x: -1.3 },
      { t: 0.375, x: 1.3 },
      { t: 0.5, x: -1.3 },
      { t: 0.625, x: 1.3 },
      { t: 0.75, x: -1.3 },
      { t: 0.875, x: 1.3 },
      { t: 1, x: -1.3 },
    ],
    body: [{ t: 0, y: 1.5 }],
    head: [
      { t: 0, y: 4.5, rot: -6, x: -2 },
      { t: 0.5, y: 4.5, rot: -4, x: -2 },
      { t: 1, y: 4.5, rot: -6, x: -2 },
    ],
    armL: [{ t: 0, x: 14, y: -13, rot: -4 }],
    armR: [{ t: 0, x: -9, y: 5, rot: 18 }],
    weapon: [
      { t: 0, rot: 26 },
      { t: 0.5, rot: 36 },
      { t: 1, rot: 26 },
    ],
    eye: [
      { t: 0, sy: 1.3, sx: 1.2, x: 1.5, y: -1 },
      { t: 0.5, sy: 1.3, sx: 1.2, x: -1, y: -1 },
      { t: 1, sy: 1.3, sx: 1.2, x: 1.5, y: -1 },
    ],
    antenna: [
      { t: 0, rot: -34 },
      { t: 0.25, rot: -26 },
      { t: 0.5, rot: -34 },
      { t: 0.75, rot: -26 },
      { t: 1, rot: -34 },
    ],
  },
};

/** Inmovilizado: forcejea contra algo que no lo suelta. Tira, se estira… y lo devuelven de un tirón. Bucle. */
const pinned: ClipDef = {
  duration: 820,
  loop: true,
  breath: 0.3,
  look: 0.3,
  tracks: {
    root: [
      { t: 0, rot: -5, sy: 1, sx: 1, y: 0 },
      { t: 0.2, rot: 6, sy: 1.07, sx: 0.96, y: -2, ease: 'outQuad' },
      { t: 0.3, rot: 4, sy: 0.95, sx: 1.03, y: 0, ease: 'outBack' },
      { t: 0.5, rot: -7, sy: 1.07, sx: 0.96, y: -2, ease: 'outQuad' },
      { t: 0.6, rot: -5, sy: 0.95, sx: 1.03, y: 0, ease: 'outBack' },
      { t: 0.82, rot: 3, sy: 1.03, sx: 0.98, y: -1, ease: 'outQuad' },
      { t: 1, rot: -5, sy: 1, sx: 1, y: 0, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, rot: 7 },
      { t: 0.2, rot: -9, ease: 'outQuad' },
      { t: 0.3, rot: -6 },
      { t: 0.5, rot: 10, ease: 'outQuad' },
      { t: 0.6, rot: 8 },
      { t: 0.82, rot: -5, ease: 'outQuad' },
      { t: 1, rot: 7, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0, x: 6, rot: -10 },
      { t: 0.25, x: 4, rot: -4 },
      { t: 0.55, x: 7, rot: -12 },
      { t: 1, x: 6, rot: -10 },
    ],
    armR: [
      { t: 0, x: -8, y: 3, rot: 20 },
      { t: 0.25, x: -6, y: 2, rot: 12 },
      { t: 0.55, x: -9, y: 3, rot: 24 },
      { t: 1, x: -8, y: 3, rot: 20 },
    ],
    weapon: [
      { t: 0, rot: 55 },
      { t: 0.25, rot: 40 },
      { t: 0.55, rot: 62 },
      { t: 1, rot: 55 },
    ],
    eye: [
      { t: 0, sy: 0.42, sx: 1.15 },
      { t: 0.3, sy: 0.3, sx: 1.2 },
      { t: 0.6, sy: 0.3, sx: 1.2 },
      { t: 0.82, sy: 0.55, sx: 1.12 },
      { t: 1, sy: 0.42, sx: 1.15 },
    ],
  },
};

/** Derrota: hombros caídos, cabeza gacha, daga colgando, antena lacia y un suspiro lento. Bucle. */
const sad: ClipDef = {
  duration: 2600,
  loop: true,
  breath: 0.5,
  look: 0.15,
  tracks: {
    root: [
      { t: 0, sy: 0.95, sx: 1.03 },
      { t: 0.45, sy: 0.98, sx: 1.01, ease: 'inOutSine' },
      { t: 0.62, sy: 0.93, sx: 1.04, ease: 'inOutSine' },
      { t: 1, sy: 0.95, sx: 1.03, ease: 'inOutSine' },
    ],
    body: [{ t: 0, rot: 5, y: 1 }],
    head: [
      { t: 0, rot: 16, y: 5, x: 3 },
      { t: 0.45, rot: 12, y: 4, x: 3, ease: 'inOutSine' },
      { t: 0.62, rot: 19, y: 6, x: 3, ease: 'inOutSine' },
      { t: 1, rot: 16, y: 5, x: 3, ease: 'inOutSine' },
    ],
    armL: [{ t: 0, y: 7, rot: -10 }],
    armR: [{ t: 0, y: 6, x: -3, rot: 28 }],
    weapon: [{ t: 0, rot: 72 }],
    eye: [{ t: 0, sy: 0.42, y: 2.5 }],
    antenna: [
      { t: 0, rot: -68 },
      { t: 0.5, rot: -74, ease: 'inOutSine' },
      { t: 1, rot: -68, ease: 'inOutSine' },
    ],
  },
};

/** Aparición: cae desde arriba hecho una bolita, se aplasta al aterrizar y rebota abriendo los ojos. */
const spawn: ClipDef = {
  duration: 460,
  breath: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, y: -62, s: 0.25, alpha: 0 },
      { t: 0.12, alpha: 1 },
      { t: 0.36, y: 0, sx: 0.9, sy: 1.16, ease: 'inQuad' },
      { t: 0.5, y: 0, sx: 1.26, sy: 0.72, ease: 'outQuad' },
      { t: 0.72, y: -6, sx: 0.94, sy: 1.1, ease: 'outQuad' },
      { t: 0.88, y: 0, sx: 1.03, sy: 0.96, ease: 'inQuad' },
      { t: 1, y: 0, sx: 1, sy: 1, ease: 'outQuad' },
    ],
    head: [
      { t: 0.36, y: 0 },
      { t: 0.5, y: 6, ease: 'outQuad' },
      { t: 0.72, y: -3, ease: 'outQuad' },
      { t: 1, y: 0, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0.36, rot: 0 },
      { t: 0.5, rot: 30, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'outBack' },
    ],
    armR: [
      { t: 0.36, rot: 0 },
      { t: 0.5, rot: -34, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'outBack' },
    ],
    eye: [
      { t: 0, sy: 0.1 },
      { t: 0.55, sy: 0.1 },
      { t: 0.72, sy: 1.3, ease: 'outBack' },
      { t: 1, sy: 1, ease: 'inOutQuad' },
    ],
  },
  events: [
    { t: 0, name: 'pop' },
    { t: 0.37, name: 'land' },
  ],
};

export const PAWN_RIG: RigDef = {
  id: 'chispa',
  piece: 'p',
  height: 100,
  bones,
  proc: {
    breath: {
      period: 2300,
      bones: {
        body: { sy: 0.035, sx: -0.012 },
        head: { y: -1.2 },
        armL: { y: -0.8, rot: 1.2, phase: 0.08 },
        armR: { y: -0.9, rot: -1.6, phase: 0.08 },
      },
    },
    blink: { bones: ['eye'], every: [1800, 4800] },
    look: {
      eye: { x: 3.2, y: 1.7 },
      head: { x: 1.2, rot: 3 },
    },
    sway: {
      antenna: { amount: 6, lift: 3, stiffness: 150, damping: 7, max: 46 },
    },
  },
  anchors: {
    weapon: { bone: 'weapon', x: BLADE_TIP[0], y: BLADE_TIP[1] },
    center: { bone: 'body', x: 0, y: -30 },
    top: { bone: 'head', x: 0, y: -84 },
  },
  clips: { idle, ready, move, attack, cast, hit, die, cheer, scared, pinned, sad, spawn },
};
