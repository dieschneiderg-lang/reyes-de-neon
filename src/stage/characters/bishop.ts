/**
 * VIDENTE — el alfil. Tirador: báculo láser y visor de rayos X.
 *
 * Idea: la mitra en gota con su corte diagonal y la bolita en la punta ES la cabeza; la túnica
 * acampanada es el fuste de la pieza. No toca el suelo: flota sobre un disco de levitación que hace
 * de base del alfil (el disco se queda abajo; todo lo demás sube y baja por encima). Su único ojo,
 * enorme, va dentro de un visor de mira (aro con retícula) que gira y se abre cuando mira a través
 * de las piezas: es el protagonista de las coreografías de rayos X (ancla 'eye').
 *
 * Coordenadas: casilla 100 × 100, pies en (0, 0), Y hacia abajo. Mira a la derecha.
 *   root (0,0) ─┬─ base          disco de levitación (no flota)
 *               └─ float ─┬─ cape     estola que ondea detrás (inercia)
 *                 (0,−14) ├─ armL     manga de atrás
 *                         ├─ body     túnica + cuello (respira)
 *                         ├─ head ─┬─ eye   el ojo (parpadeo, mirada)
 *                         │        └─ lens  visor de mira con retícula
 *                         └─ armR ─── weapon   báculo con cristal (pivote en la mano)
 */
import type { ClipDef, RigDef } from '../rig/types';
import { capsule, circle, ellipse, place, poly, rrect } from '../rig/paths';

// El báculo se dibuja «de pie» en el origen y se coloca en la mano, inclinado 6° hacia delante.
const HAND: readonly [number, number] = [25, -37];
const STAFF_TILT = 6;
const at = (x: number, y: number): [number, number] => place([[x, y]], HAND[0], HAND[1], STAFF_TILT)[0];
const staff = (pts: ReadonlyArray<readonly [number, number]>): string => poly(place(pts, HAND[0], HAND[1], STAFF_TILT));
const ROD_BOTTOM = at(0, 30);
const ROD_TOP = at(0, -44);
const CRYSTAL = at(0, -57);
const CRYSTAL_TIP = at(0, -67);

/** Centro del ojo: de aquí salen los rayos X (ancla 'eye'). */
const EYE: readonly [number, number] = [7, -72];

const bones: RigDef['bones'] = [
  // ── Disco de levitación: la base de la pieza ─────────────────────────────
  {
    name: 'base',
    pivot: [0, -6],
    z: 0,
    shapes: [
      { d: rrect(-28, -11, 56, 9, 4.5), fill: 'bodyDark', stroke: 'line' },
      { d: 'M-19 -6.5L19 -6.5', stroke: 'accent', lineWidth: 2.6 },
    ],
    halos: [{ x: 0, y: -4, r: 24, alpha: 0.45 }],
  },
  // Hueso sin formas: todo lo que levita cuelga de aquí.
  { name: 'float', pivot: [0, -14], z: 0.1 },

  // ── Estola (detrás) ──────────────────────────────────────────────────────
  {
    name: 'cape',
    parent: 'float',
    pivot: [-7, -53],
    z: 0.3,
    shapes: [{ d: 'M-5 -56C-16 -52 -24 -40 -30 -23L-24 -25L-26 -17C-18 -25 -12 -37 -3 -46Z', fill: 'bodyDark', stroke: 'line' }],
  },
  // ── Manga de atrás ───────────────────────────────────────────────────────
  {
    name: 'armL',
    parent: 'float',
    pivot: [-9, -48],
    z: 0.6,
    shapes: [{ d: capsule(-9, -48, -16, -31, 5), fill: 'bodyDark', stroke: 'line', lineWidth: 2 }],
  },

  // ── Túnica: el fuste del alfil ───────────────────────────────────────────
  {
    name: 'body',
    parent: 'float',
    pivot: [0, -20],
    z: 1,
    shapes: [
      { d: 'M-12 -52C-15 -39 -21 -28 -25 -20L25 -20C21 -28 15 -39 12 -52Z', fill: 'body', stroke: 'line' },
      { d: 'M-12 -52C-15 -39 -21 -28 -25 -20L-10 -20C-9 -31 -6 -42 -3 -52Z', fill: 'bodyDark', rim: false },
      // Banda de neón de la túnica.
      { d: 'M5 -50C7 -40 10 -30 13 -21', stroke: 'accent', lineWidth: 2.8 },
      // Cuello.
      { d: rrect(-17, -58, 34, 8, 4), fill: 'metal', stroke: 'line', lineWidth: 2 },
    ],
  },

  // ── Mitra: la cabeza de la pieza ─────────────────────────────────────────
  {
    name: 'head',
    parent: 'float',
    pivot: [0, -56],
    z: 2,
    shapes: [
      { d: 'M0 -110C-8 -104 -25 -89 -25 -73C-25 -60 -14 -55 0 -55C14 -55 25 -60 25 -73C25 -89 8 -104 0 -110Z', fill: 'body', stroke: 'line' },
      { d: 'M-25 -73C-25 -60 -14 -55 0 -55C-10 -59 -16 -66 -16 -78C-16 -90 -8 -100 0 -110C-8 -104 -25 -89 -25 -73Z', fill: 'bodyDark', rim: false },
      // El corte diagonal del alfil.
      { d: poly([[-4, -102], [20, -87], [17, -82], [-6, -97]]), fill: 'visor', rim: false },
      // Bolita de la punta.
      { d: circle(0, -113, 5.5), fill: 'metal', stroke: 'line', lineWidth: 2 },
    ],
  },

  // ── El ojo ───────────────────────────────────────────────────────────────
  {
    name: 'eye',
    parent: 'head',
    pivot: [EYE[0], EYE[1]],
    z: 3,
    shapes: [
      { d: ellipse(EYE[0], EYE[1], 12, 9.5), fill: 'visor', rim: false },
      { d: circle(EYE[0] + 2, EYE[1], 7), fill: 'accent', rim: false },
      { d: circle(EYE[0], EYE[1] - 2.5, 2), fill: 'white', rim: false },
    ],
    halos: [{ x: EYE[0] + 2, y: EYE[1], r: 21, alpha: 0.8 }],
  },
  // ── Visor de mira: aro + retícula (simetría de 90°: puede girar sin fin) ─
  {
    name: 'lens',
    parent: 'head',
    pivot: [EYE[0], EYE[1]],
    z: 3.5,
    shapes: [
      { d: ellipse(EYE[0], EYE[1], 14, 11.5), stroke: 'accent', lineWidth: 2.2, alpha: 0.75 },
      {
        d: `M${EYE[0]} ${EYE[1] - 15}V${EYE[1] - 10}M${EYE[0]} ${EYE[1] + 10}V${EYE[1] + 15}M${EYE[0] - 18} ${EYE[1]}H${EYE[0] - 13}M${EYE[0] + 13} ${EYE[1]}H${EYE[0] + 18}`,
        stroke: 'accent',
        lineWidth: 2,
      },
    ],
  },

  // ── Brazo de delante y báculo ────────────────────────────────────────────
  {
    name: 'armR',
    parent: 'float',
    pivot: [10, -48],
    z: 4,
    shapes: [{ d: capsule(10, -48, HAND[0] - 1, HAND[1] - 1, 5), fill: 'bodyDark', stroke: 'line', lineWidth: 2 }],
  },
  {
    name: 'weapon',
    parent: 'armR',
    pivot: [HAND[0], HAND[1]],
    z: 5,
    shapes: [
      { d: capsule(ROD_BOTTOM[0], ROD_BOTTOM[1], ROD_TOP[0], ROD_TOP[1], 2.6), fill: 'metal', stroke: 'line', lineWidth: 1.6 },
      // Horquilla que sostiene el cristal.
      { d: staff([[-9, -42], [-7, -58], [-3.5, -48], [3.5, -48], [7, -58], [9, -42], [0, -38]]), fill: 'metal', stroke: 'line', lineWidth: 1.6 },
      // Cristal emisor.
      { d: staff([[0, -67], [5.5, -57], [0, -47], [-5.5, -57]]), fill: 'accent', stroke: 'line', lineWidth: 1.4 },
      // Mano.
      { d: circle(HAND[0], HAND[1], 5.4), fill: 'body', stroke: 'line', lineWidth: 2 },
    ],
    halos: [{ x: CRYSTAL[0], y: CRYSTAL[1], r: 18, alpha: 0.7 }],
  },
];

// ═════════════════════════════════════════════════════════════════════════════
//  Clips. Valores = DESVIACIONES respecto al reposo; `ease` = curva con la que se LLEGA a la clave.
//  'float' lleva la levitación (y negativa = más alto); 'base' es el disco que se queda en el suelo.
//  El báculo apunta al frente con weapon rot ≈ 70.
// ═════════════════════════════════════════════════════════════════════════════

/** Reposo: sube y baja despacio sobre el disco (que se estrecha al subir), la estola ondea y la mira gira un poco. */
const idle: ClipDef = {
  duration: 3200,
  loop: true,
  tracks: {
    float: [
      { t: 0, y: 0 },
      { t: 0.5, y: -3.5, ease: 'inOutSine' },
      { t: 1, y: 0, ease: 'inOutSine' },
    ],
    base: [
      { t: 0, sx: 1 },
      { t: 0.5, sx: 0.93, ease: 'inOutSine' },
      { t: 1, sx: 1, ease: 'inOutSine' },
    ],
    cape: [
      { t: 0, rot: -2 },
      { t: 0.55, rot: 4, ease: 'inOutSine' },
      { t: 1, rot: -2, ease: 'inOutSine' },
    ],
    head: [
      { t: 0, rot: -1.5 },
      { t: 0.35, rot: 2, ease: 'inOutSine' },
      { t: 0.8, rot: -2, ease: 'inOutSine' },
      { t: 1, rot: -1.5, ease: 'inOutSine' },
    ],
    lens: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: 14, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: -3, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: 3, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: 5, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
  },
};

/** En guardia: se eleva más, inclina el báculo hacia delante, alza la palma y aprieta la mira sobre el ojo. */
const ready: ClipDef = {
  duration: 1000,
  loop: true,
  tracks: {
    float: [
      { t: 0, y: -6, rot: 4 },
      { t: 0.5, y: -8.5, rot: 4, ease: 'inOutSine' },
      { t: 1, y: -6, rot: 4, ease: 'inOutSine' },
    ],
    base: [{ t: 0, sx: 0.9 }],
    head: [{ t: 0, rot: 4, x: 1 }],
    armR: [{ t: 0, rot: -10, x: 2, y: -2 }],
    weapon: [
      { t: 0, rot: 28 },
      { t: 0.5, rot: 34, ease: 'inOutSine' },
      { t: 1, rot: 28, ease: 'inOutSine' },
    ],
    armL: [{ t: 0, rot: -28, x: 2 }],
    cape: [{ t: 0, rot: -6 }],
    eye: [{ t: 0, sy: 0.75, sx: 1.08 }],
    lens: [
      { t: 0, s: 1.1, rot: 0 },
      { t: 0.5, s: 1.1, rot: 22, ease: 'inOutSine' },
      { t: 1, s: 1.1, rot: 0, ease: 'inOutSine' },
    ],
  },
};

/** Planeo (la coreografía pone el avance y la flotación): se inclina hacia donde va, estola y báculo atrás. */
const move: ClipDef = {
  duration: 420,
  loop: true,
  breath: 0,
  tracks: {
    float: [
      { t: 0, y: -4, rot: 12 },
      { t: 0.5, y: -6, rot: 13, ease: 'inOutSine' },
      { t: 1, y: -4, rot: 12, ease: 'inOutSine' },
    ],
    base: [{ t: 0, sx: 1.12, sy: 0.85 }],
    head: [{ t: 0, rot: 5, x: 2 }],
    cape: [
      { t: 0, rot: -18 },
      { t: 0.5, rot: -25, ease: 'inOutSine' },
      { t: 1, rot: -18, ease: 'inOutSine' },
    ],
    armR: [{ t: 0, rot: 26 }],
    weapon: [{ t: 0, rot: -34 }],
    armL: [{ t: 0, rot: 30 }],
    eye: [{ t: 0, x: 1.5, sy: 0.85 }],
  },
};

/**
 * Disparo. ANTICIPACIÓN (0–0.42): se echa atrás, la mira baja y gira, alza el báculo por encima de
 * la cabeza y el ojo se entorna. IMPACTO (0.5): el báculo cae al frente y el cristal dispara.
 * RECUPERACIÓN: el retroceso lo empuja y vuelve flotando.
 */
const attack: ClipDef = {
  duration: 500,
  breath: 0,
  look: 0.2,
  blink: false,
  tracks: {
    float: [
      { t: 0, x: 0, y: 0, rot: 0 },
      { t: 0.3, x: -5, y: -6, rot: -8, ease: 'outCubic' },
      { t: 0.42, x: -6, y: -7, rot: -10, ease: 'inOutSine' },
      { t: 0.5, x: 3, y: -6, rot: 8, ease: 'inCubic' },
      { t: 0.6, x: -4, y: -5, rot: -4, ease: 'outQuad' },
      { t: 1, x: 0, y: 0, rot: 0, ease: 'inOutCubic' },
    ],
    base: [
      { t: 0.46, sx: 1, sy: 1 },
      { t: 0.52, sx: 1.22, sy: 0.8, ease: 'outQuad' },
      { t: 0.75, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    armR: [
      { t: 0, rot: 0, x: 0 },
      { t: 0.3, rot: -50, x: 0, ease: 'outCubic' },
      { t: 0.42, rot: -56, x: 0, ease: 'inOutSine' },
      { t: 0.5, rot: 20, x: 6, ease: 'inCubic' },
      { t: 0.62, rot: 14, x: 4, ease: 'outQuad' },
      { t: 1, rot: 0, x: 0, ease: 'outBack' },
    ],
    weapon: [
      { t: 0, rot: 0, s: 1 },
      { t: 0.3, rot: -20, s: 1, ease: 'outCubic' },
      { t: 0.42, rot: -26, s: 1.06, ease: 'inOutSine' },
      { t: 0.5, rot: 70, s: 1.06, ease: 'inCubic' },
      { t: 0.62, rot: 64, s: 1, ease: 'outQuad' },
      { t: 1, rot: 0, s: 1, ease: 'outBack' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: -42, ease: 'outCubic' },
      { t: 0.5, rot: -18, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    head: [
      { t: 0, rot: 0, x: 0 },
      { t: 0.3, rot: -8, x: -1, ease: 'outCubic' },
      { t: 0.5, rot: 8, x: 2, ease: 'inCubic' },
      { t: 1, rot: 0, x: 0, ease: 'inOutCubic' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.3, sy: 0.5, sx: 1.15, ease: 'outCubic' },
      { t: 0.47, sy: 0.38, sx: 1.18 },
      { t: 0.52, sy: 1.3, sx: 1.2, ease: 'outQuad' },
      { t: 1, sy: 1, sx: 1, ease: 'outQuad' },
    ],
    lens: [
      { t: 0, rot: 0, s: 1 },
      { t: 0.3, rot: 45, s: 1.25, ease: 'outCubic' },
      { t: 0.5, rot: 90, s: 1.3, ease: 'inOutSine' },
      { t: 1, rot: 0, s: 1, ease: 'inOutCubic' },
    ],
    cape: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: 8, ease: 'outCubic' },
      { t: 0.5, rot: -20, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
  },
  events: [
    { t: 0.44, name: 'swing' },
    { t: 0.5, name: 'fire' },
    { t: 0.5, name: 'hit' },
  ],
};

/**
 * Rayos X: se eleva, la mira se agranda y gira sin parar delante del ojo, que late y barre de lado
 * a lado; la palma de atrás en alto y el báculo firme. Bucle (la retícula tiene simetría de 90°).
 */
const cast: ClipDef = {
  duration: 1200,
  loop: true,
  look: 0.3,
  tracks: {
    float: [
      { t: 0, y: -7 },
      { t: 0.5, y: -9.5, ease: 'inOutSine' },
      { t: 1, y: -7, ease: 'inOutSine' },
    ],
    base: [{ t: 0, sx: 0.9 }],
    head: [
      { t: 0, rot: -3, x: 1 },
      { t: 0.5, rot: 3, x: 1, ease: 'inOutSine' },
      { t: 1, rot: -3, x: 1, ease: 'inOutSine' },
    ],
    eye: [
      { t: 0, s: 1.15, x: -1 },
      { t: 0.5, s: 1.32, x: 2, ease: 'inOutSine' },
      { t: 1, s: 1.15, x: -1, ease: 'inOutSine' },
    ],
    lens: [
      { t: 0, s: 1.3, rot: 0 },
      { t: 0.999, s: 1.3, rot: 90 },
      { t: 1, s: 1.3, rot: 0, ease: 'hold' },
    ],
    armR: [{ t: 0, rot: -15 }],
    weapon: [
      { t: 0, rot: 18, s: 1 },
      { t: 0.5, rot: 18, s: 1.07, ease: 'inOutSine' },
      { t: 1, rot: 18, s: 1, ease: 'inOutSine' },
    ],
    armL: [{ t: 0, rot: -70, x: 2, y: -4 }],
    cape: [
      { t: 0, rot: -4 },
      { t: 0.5, rot: 4, ease: 'inOutSine' },
      { t: 1, rot: -4, ease: 'inOutSine' },
    ],
  },
};

/** Encaja un golpe: sale despedido hacia atrás en el aire, la mira se le tuerce y la estola salta. */
const hit: ClipDef = {
  duration: 340,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    float: [
      { t: 0, x: 0, y: 0, rot: 0, sx: 1, sy: 1 },
      { t: 0.15, x: -10, y: -2, rot: -16, sx: 0.9, sy: 1.08, ease: 'outCubic' },
      { t: 0.5, x: -3, y: 0, rot: 4, sx: 1.04, sy: 0.97, ease: 'inOutQuad' },
      { t: 0.78, x: 1, y: 0, rot: -2, sx: 1, sy: 1, ease: 'inOutQuad' },
      { t: 1, x: 0, y: 0, rot: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    base: [
      { t: 0, x: 0, sx: 1 },
      { t: 0.15, x: 3, sx: 1.1, ease: 'outCubic' },
      { t: 0.5, x: 0, sx: 1, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, rot: 0, x: 0 },
      { t: 0.15, rot: -18, x: -2, ease: 'outCubic' },
      { t: 0.5, rot: 6, x: 0, ease: 'inOutQuad' },
      { t: 1, rot: 0, x: 0, ease: 'inOutQuad' },
    ],
    lens: [
      { t: 0, rot: 0, x: 0, y: 0 },
      { t: 0.15, rot: -30, x: -2, y: -2, ease: 'outCubic' },
      { t: 0.6, rot: 8, x: 0, y: 0, ease: 'inOutQuad' },
      { t: 1, rot: 0, x: 0, y: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.1, sy: 0.2, sx: 1.3, ease: 'outCubic' },
      { t: 0.6, sy: 0.25, sx: 1.25 },
      { t: 1, sy: 1, sx: 1, ease: 'outQuad' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: -30, ease: 'outCubic' },
      { t: 0.55, rot: 8, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: -15, ease: 'outCubic' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: 40, ease: 'outCubic' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    cape: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: 20, ease: 'outCubic' },
      { t: 0.6, rot: -8, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
  },
};

/**
 * Muerte: el ojo falla a parpadeos, el disco se apaga de golpe y cae a plomo sin levitación; la mira
 * se le suelta, la mitra se ladea y el cuerpo se deshace hacia arriba en una columna fina.
 */
const die: ClipDef = {
  duration: 700,
  hold: true,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    eye: [
      { t: 0, alpha: 1 },
      { t: 0.05, alpha: 0.1 },
      { t: 0.1, alpha: 1 },
      { t: 0.16, alpha: 0.2 },
      { t: 0.21, alpha: 0.9 },
      { t: 0.3, alpha: 0 },
    ],
    base: [
      { t: 0, sx: 1, sy: 1, alpha: 1 },
      { t: 0.2, sx: 1.05, sy: 1, alpha: 1 },
      { t: 0.4, sx: 1.5, sy: 0.3, alpha: 0, ease: 'outQuad' },
    ],
    float: [
      { t: 0, x: 0, y: 0, rot: 0, sx: 1, sy: 1, alpha: 1 },
      { t: 0.15, x: 0, y: -8, rot: -6, sx: 0.96, sy: 1.04, ease: 'outCubic' },
      { t: 0.4, x: 0, y: 9, rot: 4, sx: 1.1, sy: 0.88, ease: 'inQuad' },
      { t: 0.48, x: 0, y: 7, rot: 2, sx: 1.02, sy: 0.97, ease: 'outQuad' },
      { t: 0.68, x: 0, y: 5, rot: 0, sx: 0.88, sy: 1.06, alpha: 1, ease: 'inOutSine' },
      { t: 1, x: 0, y: -12, rot: 0, sx: 0.12, sy: 1.6, alpha: 0, ease: 'inCubic' },
    ],
    lens: [
      { t: 0, rot: 0, x: 0, y: 0, alpha: 1 },
      { t: 0.12, rot: -20, x: 0, y: 0, ease: 'outCubic' },
      { t: 0.42, rot: -130, x: -12, y: 22, alpha: 1, ease: 'inQuad' },
      { t: 0.55, rot: -150, x: -14, y: 24, alpha: 0 },
    ],
    head: [
      { t: 0.4, rot: 0, x: 0, y: 0 },
      { t: 0.48, rot: 9, x: 0, y: 1, ease: 'outQuad' },
      { t: 0.75, rot: -40, x: -8, y: -4, ease: 'inOutSine' },
      { t: 1, rot: -60, x: -12, y: -8, ease: 'inQuad' },
    ],
    // Suelta el báculo, que se vence hacia atrás y cae al suelo.
    armR: [
      { t: 0.15, rot: 0 },
      { t: 0.5, rot: 24, ease: 'inQuad' },
    ],
    weapon: [
      { t: 0.15, rot: 0, x: 0, y: 0 },
      { t: 0.3, rot: -12, x: 0, y: 2, ease: 'outQuad' },
      { t: 0.62, rot: -95, x: -10, y: 26, ease: 'inQuad' },
      { t: 0.72, rot: -86, x: -11, y: 22, ease: 'outQuad' },
      { t: 0.82, rot: -92, x: -12, y: 26, ease: 'inQuad' },
    ],
    armL: [
      { t: 0.15, rot: 0 },
      { t: 0.5, rot: -22, ease: 'outQuad' },
    ],
    cape: [
      { t: 0.15, rot: 0 },
      { t: 0.42, rot: 22, ease: 'inQuad' },
      { t: 0.7, rot: -10, ease: 'inOutSine' },
    ],
  },
  events: [
    { t: 0.4, name: 'step' },
    { t: 0.85, name: 'pop' },
    { t: 1, name: 'gone' },
  ],
};

/** Celebra: se agacha, sube de un impulso girando sobre sí mismo con los brazos en alto y el cristal encendido. */
const cheer: ClipDef = {
  duration: 920,
  breath: 0,
  tracks: {
    root: [
      { t: 0, sx: 1 },
      { t: 0.22, sx: 1 },
      { t: 0.4, sx: -1, ease: 'inOutSine' },
      { t: 0.58, sx: 1, ease: 'inOutSine' },
      { t: 1, sx: 1 },
    ],
    float: [
      { t: 0, y: 0, sx: 1, sy: 1 },
      { t: 0.15, y: 3, sx: 1.06, sy: 0.92, ease: 'outQuad' },
      { t: 0.4, y: -18, sx: 0.97, sy: 1.04, ease: 'outBack' },
      { t: 0.75, y: -14, sx: 1, sy: 1, ease: 'inOutSine' },
      { t: 1, y: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    base: [
      { t: 0.15, s: 1 },
      { t: 0.4, s: 1.15, ease: 'outQuad' },
      { t: 1, s: 1, ease: 'inOutQuad' },
    ],
    armR: [
      { t: 0.15, rot: 0, y: 0 },
      { t: 0.4, rot: -70, y: -6, ease: 'outBack' },
      { t: 0.75, rot: -60, y: -5 },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    weapon: [
      { t: 0.15, rot: 0, s: 1 },
      { t: 0.4, rot: -10, s: 1.15, ease: 'outBack' },
      { t: 0.6, rot: -6, s: 1.25, ease: 'inOutSine' },
      { t: 0.75, rot: -8, s: 1.1 },
      { t: 1, rot: 0, s: 1, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0.15, rot: 0 },
      { t: 0.4, rot: -110, ease: 'outBack' },
      { t: 0.75, rot: -90 },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, rot: 0 },
      { t: 0.4, rot: -10, ease: 'outQuad' },
      { t: 0.75, rot: -6 },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.4, sy: 0.45, sx: 1.1, ease: 'outQuad' },
      { t: 0.78, sy: 0.45, sx: 1.1 },
      { t: 1, sy: 1, sx: 1, ease: 'outQuad' },
    ],
    lens: [
      { t: 0.15, rot: 0 },
      { t: 0.6, rot: 90, ease: 'inOutSine' },
      { t: 0.601, rot: 0, ease: 'hold' },
    ],
    cape: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: 6, ease: 'outQuad' },
      { t: 0.4, rot: -20, ease: 'outQuad' },
      { t: 0.75, rot: -12 },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
  },
  events: [{ t: 0.22, name: 'swing' }],
};

/** Asustado: baja hasta casi rozar el disco, se esconde tras el báculo en vertical y el ojo salta de lado a lado. Bucle. */
const scared: ClipDef = {
  duration: 520,
  loop: true,
  breath: 0.4,
  tracks: {
    float: [
      { t: 0, x: -3.8, y: 4, rot: -8, sy: 0.94, sx: 1.03 },
      { t: 0.125, x: -2.2 },
      { t: 0.25, x: -3.8 },
      { t: 0.375, x: -2.2 },
      { t: 0.5, x: -3.8 },
      { t: 0.625, x: -2.2 },
      { t: 0.75, x: -3.8 },
      { t: 0.875, x: -2.2 },
      { t: 1, x: -3.8 },
    ],
    base: [{ t: 0, sx: 0.92 }],
    head: [{ t: 0, rot: -8, x: -2, y: 2 }],
    armR: [{ t: 0, rot: -20, x: -4 }],
    weapon: [
      { t: 0, rot: -6 },
      { t: 0.5, rot: -2 },
      { t: 1, rot: -6 },
    ],
    armL: [{ t: 0, rot: -60, x: 4 }],
    eye: [
      { t: 0, s: 1.3, x: 2 },
      { t: 0.45, s: 1.3, x: 2 },
      { t: 0.5, s: 1.3, x: -1.5 },
      { t: 0.95, s: 1.3, x: -1.5 },
      { t: 1, s: 1.3, x: 2 },
    ],
    lens: [{ t: 0, rot: -10 }],
    cape: [{ t: 0, rot: 12 }],
  },
};

/** Inmovilizado: intenta elevarse y algo lo devuelve contra el disco de un tirón; el báculo tiembla. Bucle. */
const pinned: ClipDef = {
  duration: 900,
  loop: true,
  breath: 0.3,
  look: 0.3,
  tracks: {
    float: [
      { t: 0, y: 4, rot: 0, sy: 1, sx: 1 },
      { t: 0.25, y: -8, rot: -4, sy: 1.06, sx: 0.97, ease: 'outQuad' },
      { t: 0.35, y: 5, rot: 2, sy: 0.92, sx: 1.05, ease: 'outBack' },
      { t: 0.6, y: -5, rot: 5, sy: 1.04, sx: 0.98, ease: 'outQuad' },
      { t: 0.7, y: 5, rot: 0, sy: 0.93, sx: 1.04, ease: 'outBack' },
      { t: 1, y: 4, rot: 0, sy: 1, sx: 1, ease: 'inOutQuad' },
    ],
    base: [
      { t: 0, sx: 1 },
      { t: 0.35, sx: 1.12 },
      { t: 0.5, sx: 0.96 },
      { t: 0.7, sx: 1.12 },
      { t: 1, sx: 1 },
    ],
    head: [
      { t: 0, rot: 0 },
      { t: 0.25, rot: -10, ease: 'outQuad' },
      { t: 0.35, rot: 6 },
      { t: 0.6, rot: -6, ease: 'outQuad' },
      { t: 0.7, rot: 8 },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    armR: [{ t: 0, rot: 10 }],
    weapon: [
      { t: 0, rot: 20 },
      { t: 0.25, rot: 5 },
      { t: 0.55, rot: 26 },
      { t: 1, rot: 20 },
    ],
    armL: [
      { t: 0, rot: -30 },
      { t: 0.5, rot: -50 },
      { t: 1, rot: -30 },
    ],
    eye: [{ t: 0, sy: 0.45, sx: 1.15 }],
    lens: [
      { t: 0, rot: -8 },
      { t: 0.5, rot: 8 },
      { t: 1, rot: -8 },
    ],
    cape: [
      { t: 0, rot: 10 },
      { t: 0.5, rot: -10 },
      { t: 1, rot: 10 },
    ],
  },
};

/** Derrota: se posa casi sobre el disco, mitra inclinada, ojo entornado mirando al suelo y el báculo caído hacia atrás. Bucle. */
const sad: ClipDef = {
  duration: 3000,
  loop: true,
  breath: 0.5,
  look: 0.15,
  tracks: {
    float: [
      { t: 0, y: 5, rot: 4, sy: 0.97 },
      { t: 0.6, y: 6, rot: 4, sy: 0.95, ease: 'inOutSine' },
      { t: 1, y: 5, rot: 4, sy: 0.97, ease: 'inOutSine' },
    ],
    base: [{ t: 0, sx: 1.04, sy: 0.92 }],
    head: [
      { t: 0, rot: 18, x: 3, y: 3 },
      { t: 0.5, rot: 14, x: 3, y: 3, ease: 'inOutSine' },
      { t: 0.65, rot: 20, x: 3, y: 3, ease: 'inOutSine' },
      { t: 1, rot: 18, x: 3, y: 3, ease: 'inOutSine' },
    ],
    eye: [{ t: 0, sy: 0.4, y: 3, x: -1 }],
    lens: [{ t: 0, rot: 20 }],
    armR: [{ t: 0, rot: 15, y: 3 }],
    weapon: [{ t: 0, rot: -20 }],
    armL: [{ t: 0, rot: 10, y: 3 }],
    cape: [{ t: 0, rot: 6 }],
  },
};

/** Aparición: se enciende el disco, el cuerpo brota de él estirándose como una llama y por último se abre el ojo. */
const spawn: ClipDef = {
  duration: 560,
  breath: 0,
  blink: false,
  tracks: {
    base: [
      { t: 0, s: 0, alpha: 0 },
      { t: 0.2, s: 1.2, alpha: 1, ease: 'outBack' },
      { t: 0.32, s: 1, alpha: 1, ease: 'inOutQuad' },
    ],
    float: [
      { t: 0, y: 0, sx: 0.1, sy: 0, alpha: 0 },
      { t: 0.2, y: 0, sx: 0.1, sy: 0, alpha: 0 },
      { t: 0.22, alpha: 1 },
      { t: 0.5, y: -10, sx: 0.5, sy: 1.3, ease: 'outCubic' },
      { t: 0.68, y: 0, sx: 1.08, sy: 0.92, ease: 'inQuad' },
      { t: 0.84, y: -2, sx: 0.98, sy: 1.03, ease: 'outQuad' },
      { t: 1, y: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    weapon: [
      { t: 0.4, rot: -40 },
      { t: 0.8, rot: 0, ease: 'outBack' },
    ],
    eye: [
      { t: 0, sy: 0.1 },
      { t: 0.6, sy: 0.1 },
      { t: 0.78, sy: 1.3, ease: 'outBack' },
      { t: 1, sy: 1, ease: 'inOutQuad' },
    ],
    lens: [
      { t: 0.6, rot: -90, s: 0.5 },
      { t: 0.86, rot: 0, s: 1, ease: 'outBack' },
    ],
  },
  events: [
    { t: 0, name: 'pop' },
    { t: 0.2, name: 'pop' },
    { t: 0.68, name: 'land' },
  ],
};

export const BISHOP_RIG: RigDef = {
  id: 'vidente',
  piece: 'b',
  height: 118,
  bones,
  proc: {
    breath: {
      period: 3000,
      bones: {
        body: { sy: 0.03, sx: -0.01 },
        head: { y: -1.4, rot: 1 },
        armR: { y: -1, phase: 0.12 },
        armL: { y: -0.8, phase: 0.12 },
      },
    },
    blink: { bones: ['eye'], every: [2400, 6000] },
    look: {
      eye: { x: 3.2, y: 1.8 },
      head: { x: 1, rot: 3 },
    },
    sway: {
      cape: { amount: 7, lift: 4, stiffness: 120, damping: 7, max: 30 },
    },
  },
  anchors: {
    weapon: { bone: 'weapon', x: CRYSTAL_TIP[0], y: CRYSTAL_TIP[1] },
    center: { bone: 'body', x: 0, y: -36 },
    top: { bone: 'head', x: 0, y: -118 },
    // Extra: el centro del ojo, de donde nacen los rayos X de las coreografías.
    eye: { bone: 'eye', x: EYE[0] + 2, y: EYE[1] },
  },
  clips: { idle, ready, move, attack, cast, hit, die, cheer, scared, pinned, sad, spawn },
};
