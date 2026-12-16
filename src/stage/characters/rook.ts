/**
 * BASTIÓN — la torre. Artillería: cañón de pecho y muy mal genio.
 *
 * Idea: el personaje ES la torre: fuste trapezoidal con hiladas de sillería, remate almenado que hace
 * de cabeza (visor con dos ojos y una ceja de hierro siempre fruncida) y el aro de la base convertido
 * en oruga sobre dos ruedas cortas: rueda pesado. Bracitos rechonchos a los lados y un cañón que
 * sale del pecho y RETROCEDE al disparar.
 *
 * Coordenadas: casilla 100 × 100, pies en (0, 0), Y hacia abajo. Mira a la derecha.
 *   root (0,0) ─┬─ legL / legR   ruedas (pivote en el eje: giran; los radios tienen simetría de 90°)
 *               ├─ armL          bracito de atrás
 *               ├─ body          fuste + oruga (respira)
 *               ├─ head ─┬─ eye    los dos ojos (parpadeo, mirada)
 *               │        └─ brow   ceja de hierro (el humor: fruncida, alzada, caída)
 *               ├─ armR          bracito de delante (sujeta el cañón por debajo)
 *               └─ weapon        cañón (pivote en la culata; x negativa = retroceso)
 */
import type { ClipDef, RigDef } from '../rig/types';
import { capsule, circle, poly, rrect } from '../rig/paths';

const WHEEL_L: readonly [number, number] = [-15, -8];
const WHEEL_R: readonly [number, number] = [15, -8];
const WHEEL_R_SIZE = 8;
/** Radios en cruz de una rueda (simetría de 90°: un giro de 90° deja la misma imagen). */
const spokes = (cx: number, cy: number): string =>
  `M${cx - 6} ${cy}H${cx + 6}M${cx} ${cy - 6}V${cy + 6}`;

const BORE: readonly [number, number] = [43.5, -41];

const bones: RigDef['bones'] = [
  // ── Ruedas ───────────────────────────────────────────────────────────────
  {
    name: 'legL',
    pivot: [WHEEL_L[0], WHEEL_L[1]],
    z: 0,
    shapes: [
      { d: circle(WHEEL_L[0], WHEEL_L[1], WHEEL_R_SIZE), fill: 'visor', stroke: 'metal', lineWidth: 2 },
      { d: spokes(WHEEL_L[0], WHEEL_L[1]), stroke: 'metal', lineWidth: 2.4 },
    ],
  },
  {
    name: 'legR',
    pivot: [WHEEL_R[0], WHEEL_R[1]],
    z: 0,
    shapes: [
      { d: circle(WHEEL_R[0], WHEEL_R[1], WHEEL_R_SIZE), fill: 'visor', stroke: 'metal', lineWidth: 2 },
      { d: spokes(WHEEL_R[0], WHEEL_R[1]), stroke: 'metal', lineWidth: 2.4 },
    ],
  },

  // ── Bracito de atrás ─────────────────────────────────────────────────────
  {
    name: 'armL',
    pivot: [-20, -60],
    z: 0.5,
    shapes: [{ d: capsule(-20, -59, -28, -38, 6), fill: 'bodyDark', stroke: 'line', lineWidth: 2 }],
  },

  // ── Fuste de la torre y oruga ────────────────────────────────────────────
  {
    name: 'body',
    pivot: [0, -16],
    z: 1,
    shapes: [
      { d: 'M-26 -16L-22 -70L22 -70L26 -16Z', fill: 'body', stroke: 'line' },
      { d: 'M-26 -16L-22 -70L-10 -70L-12 -16Z', fill: 'bodyDark', rim: false },
      // Hiladas de sillería.
      { d: 'M-24 -50H24M-23 -60H-6M-25 -33H-8M-16 -60V-50M-17 -50V-33', stroke: 'line', lineWidth: 2 },
      // Montura del cañón.
      { d: circle(12, -41, 9.5), fill: 'metal', stroke: 'line', lineWidth: 2, rim: false },
      // Oruga: el aro de la base.
      { d: rrect(-31, -23, 62, 12, 6), fill: 'bodyDark', stroke: 'line' },
    ],
  },

  // ── Remate almenado: la cabeza ───────────────────────────────────────────
  {
    name: 'head',
    pivot: [0, -68],
    z: 2,
    shapes: [
      {
        d: poly([[-24, -66], [24, -66], [29, -80], [29, -106], [17, -106], [17, -97], [7, -97], [7, -106], [-7, -106], [-7, -97], [-17, -97], [-17, -106], [-29, -106], [-29, -80]]),
        fill: 'body',
        stroke: 'line',
      },
      { d: poly([[-24, -66], [-14, -66], [-19, -80], [-19, -106], [-29, -106], [-29, -80]]), fill: 'bodyDark', rim: false },
      { d: rrect(-8, -89, 36, 15, 7.5), fill: 'visor', stroke: 'line', lineWidth: 1.8, rim: false },
    ],
  },
  {
    name: 'eye',
    parent: 'head',
    pivot: [10, -81],
    z: 3,
    shapes: [
      { d: rrect(-1.5, -86, 8, 10, 3.5) + rrect(12.5, -86, 8, 10, 3.5), fill: 'accent', rim: false },
      { d: circle(1, -83.5, 1.4) + circle(15, -83.5, 1.4), fill: 'white', rim: false },
    ],
    halos: [{ x: 9.5, y: -81, r: 18, alpha: 0.6 }],
  },
  {
    name: 'brow',
    parent: 'head',
    pivot: [10, -89],
    z: 3.4,
    shapes: [{ d: poly([[-10, -95], [29, -91], [29, -86], [-10, -90]]), fill: 'metal', stroke: 'line', lineWidth: 1.8, rim: false }],
  },

  // ── Bracito de delante (sujeta el cañón por debajo) ──────────────────────
  {
    name: 'armR',
    pivot: [20, -60],
    z: 3.5,
    shapes: [{ d: capsule(20, -59, 29, -38, 6), fill: 'bodyDark', stroke: 'line', lineWidth: 2 }],
  },

  // ── Cañón de pecho ───────────────────────────────────────────────────────
  {
    name: 'weapon',
    pivot: [12, -41],
    z: 4,
    shapes: [
      // Caña con un zuncho y boca oscura: que no se confunda con un brazo.
      { d: rrect(6, -49, 34, 16, 5), fill: 'metal', stroke: 'line' },
      { d: 'M24 -49V-33', stroke: 'line', lineWidth: 2.2 },
      { d: rrect(36, -53, 12, 24, 4), fill: 'visor', stroke: 'line', lineWidth: 2 },
      { d: circle(BORE[0], BORE[1], 4.6), fill: 'accent', rim: false },
    ],
    halos: [{ x: BORE[0], y: BORE[1], r: 15, alpha: 0.65 }],
  },
];

// ═════════════════════════════════════════════════════════════════════════════
//  Clips. Valores = DESVIACIONES respecto al reposo; `ease` = curva con la que se LLEGA a la clave.
//  Ruedas: rot positivo = rueda hacia delante. Como los radios se repiten cada 90°, un giro continuo
//  se hace de 0 a 90 y vuelta instantánea a 0 (ease 'hold'): no se nota el salto y el bucle cierra.
//  Ceja: rot positivo baja la punta de delante (ceño); negativo la alza (susto, alegría, pena).
//  Cañón: weapon x negativa = retroceso; rot negativo = apunta más alto.
// ═════════════════════════════════════════════════════════════════════════════

/** Reposo: resopla pesado, se mece sobre las ruedas, frunce el ceño de vez en cuando y el cañón cabecea. */
const idle: ClipDef = {
  duration: 3400,
  loop: true,
  tracks: {
    root: [
      { t: 0, rot: -0.8 },
      { t: 0.5, rot: 0.8, ease: 'inOutSine' },
      { t: 1, rot: -0.8, ease: 'inOutSine' },
    ],
    head: [
      { t: 0, y: 0 },
      { t: 0.5, y: 0.8, ease: 'inOutSine' },
      { t: 1, y: 0, ease: 'inOutSine' },
    ],
    brow: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.35, rot: 0, y: 0 },
      { t: 0.5, rot: 5, y: 1, ease: 'inOutSine' },
      { t: 0.7, rot: 5, y: 1 },
      { t: 0.85, rot: 0, y: 0, ease: 'inOutSine' },
      { t: 1, rot: 0, y: 0 },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: -3, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: 4, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: -3, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
  },
};

/** En guardia: se agacha, acelera en el sitio (vibra y las ruedas dan tirones), puños arriba y cañón alzado. */
const ready: ClipDef = {
  duration: 560,
  loop: true,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0, sy: 0.95, sx: 1.03 },
      { t: 0.25, x: 1.5, rot: 2, ease: 'outQuad' },
      { t: 0.5, x: 0, rot: 0, ease: 'inQuad' },
      { t: 0.75, x: 1.5, rot: 2, ease: 'outQuad' },
      { t: 1, x: 0, rot: 0, sy: 0.95, sx: 1.03, ease: 'inQuad' },
    ],
    legL: [
      { t: 0, rot: 0 },
      { t: 0.25, rot: 30, ease: 'outQuad' },
      { t: 0.5, rot: 0, ease: 'inQuad' },
      { t: 0.75, rot: 30, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'inQuad' },
    ],
    legR: [
      { t: 0, rot: 0 },
      { t: 0.25, rot: 30, ease: 'outQuad' },
      { t: 0.5, rot: 0, ease: 'inQuad' },
      { t: 0.75, rot: 30, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'inQuad' },
    ],
    head: [{ t: 0, y: 2 }],
    brow: [{ t: 0, rot: 9, y: 2 }],
    eye: [{ t: 0, sy: 0.7 }],
    weapon: [
      { t: 0, rot: -8, x: 2 },
      { t: 0.5, rot: -10, x: 2, ease: 'inOutSine' },
      { t: 1, rot: -8, x: 2, ease: 'inOutSine' },
    ],
    armL: [{ t: 0, rot: -22 }],
    armR: [{ t: 0, rot: -10 }],
  },
};

/** Rodar (la coreografía pone el avance): ruedas a toda marcha, inclinado hacia delante, traqueteo y bracitos atrás. */
const move: ClipDef = {
  duration: 180,
  loop: true,
  breath: 0,
  tracks: {
    legL: [
      { t: 0, rot: 0 },
      { t: 0.99, rot: 89.1 },
      { t: 1, rot: 0, ease: 'hold' },
    ],
    legR: [
      { t: 0, rot: 0 },
      { t: 0.99, rot: 89.1 },
      { t: 1, rot: 0, ease: 'hold' },
    ],
    root: [
      { t: 0, y: 0, rot: 5 },
      { t: 0.5, y: -1.3, rot: 5.6, ease: 'inOutSine' },
      { t: 1, y: 0, rot: 5, ease: 'inOutSine' },
    ],
    head: [
      { t: 0, rot: -3, x: -1, y: 0 },
      { t: 0.5, rot: -3, x: -1, y: 1, ease: 'inOutSine' },
      { t: 1, rot: -3, x: -1, y: 0, ease: 'inOutSine' },
    ],
    brow: [{ t: 0, rot: 7, y: 1 }],
    armL: [
      { t: 0, rot: 22 },
      { t: 0.5, rot: 30, ease: 'inOutSine' },
      { t: 1, rot: 22, ease: 'inOutSine' },
    ],
    armR: [
      { t: 0, rot: 14 },
      { t: 0.5, rot: 8, ease: 'inOutSine' },
      { t: 1, rot: 14, ease: 'inOutSine' },
    ],
  },
};

/**
 * Cañonazo. ANTICIPACIÓN (0–0.44): se afianza agachándose, apunta y el cañón asoma cargado.
 * DISPARO (0.46): sale el tiro y el cañón RETROCEDE de golpe; todo él patina hacia atrás con las
 * ruedas girando al revés y la almena da un respingo. RECUPERACIÓN: el cañón vuelve a salir despacio.
 */
const attack: ClipDef = {
  duration: 560,
  breath: 0,
  look: 0.2,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
      { t: 0.3, x: 0, rot: -3, sx: 1.06, sy: 0.9, ease: 'outCubic' },
      { t: 0.46, x: 2, rot: 2, sx: 1.05, sy: 0.92, ease: 'inOutSine' },
      { t: 0.54, x: -9, rot: -7, sx: 0.98, sy: 1.03, ease: 'outCubic' },
      { t: 0.7, x: -6, rot: 1, sx: 1.02, sy: 0.97, ease: 'inOutQuad' },
      { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'inOutCubic' },
    ],
    legL: [
      { t: 0.46, rot: 0 },
      { t: 0.7, rot: -90, ease: 'outCubic' },
      { t: 0.701, rot: 0, ease: 'hold' },
    ],
    legR: [
      { t: 0.46, rot: 0 },
      { t: 0.7, rot: -90, ease: 'outCubic' },
      { t: 0.701, rot: 0, ease: 'hold' },
    ],
    weapon: [
      { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
      { t: 0.3, x: -3, rot: -6, sx: 1, sy: 1, ease: 'outCubic' },
      { t: 0.44, x: 3, rot: -6, sx: 1.05, sy: 0.96, ease: 'inOutSine' },
      { t: 0.46, x: 4, rot: -6, sx: 1.08, sy: 0.92 },
      { t: 0.52, x: -13, rot: -10, sx: 0.9, sy: 1.1, ease: 'outCubic' },
      { t: 0.72, x: -11, rot: -4, sx: 1, sy: 1, ease: 'inOutQuad' },
      { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'outBack' },
    ],
    head: [
      { t: 0, y: 0, rot: 0 },
      { t: 0.3, y: 3, rot: 0, ease: 'outCubic' },
      { t: 0.54, y: -5, rot: -6, ease: 'outCubic' },
      { t: 0.7, y: 1, rot: 2, ease: 'inQuad' },
      { t: 1, y: 0, rot: 0, ease: 'inOutQuad' },
    ],
    brow: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.3, rot: 10, y: 2, ease: 'outCubic' },
      { t: 0.46, rot: 13, y: 2 },
      { t: 0.62, rot: 4, y: 0, ease: 'outQuad' },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.3, sy: 0.5, sx: 1.05, ease: 'outCubic' },
      { t: 0.46, sy: 0.3, sx: 1.1 },
      { t: 0.7, sy: 0.8, sx: 1, ease: 'outQuad' },
      { t: 1, sy: 1, sx: 1, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: -15, ease: 'outCubic' },
      { t: 0.54, rot: 30, ease: 'outCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    armR: [
      { t: 0, rot: 0, x: 0 },
      { t: 0.3, rot: 10, x: 2, ease: 'outCubic' },
      { t: 0.54, rot: -25, x: -2, ease: 'outCubic' },
      { t: 1, rot: 0, x: 0, ease: 'inOutCubic' },
    ],
  },
  events: [
    { t: 0.46, name: 'fire' },
    { t: 0.46, name: 'hit' },
    { t: 0.58, name: 'step' },
  ],
};

/** Apunta: entorna un ojo bajo la ceja, el cañón se alza y late cargando; retumba por dentro. Bucle. */
const cast: ClipDef = {
  duration: 1000,
  loop: true,
  look: 0.3,
  tracks: {
    root: [
      { t: 0, x: 0, sy: 0.96, sx: 1.02 },
      { t: 0.25, x: 0.6 },
      { t: 0.5, x: 0 },
      { t: 0.75, x: 0.6 },
      { t: 1, x: 0 },
    ],
    weapon: [
      { t: 0, rot: -10, sx: 1, sy: 1 },
      { t: 0.5, rot: -12, sx: 1.07, sy: 0.95, ease: 'inOutSine' },
      { t: 1, rot: -10, sx: 1, sy: 1, ease: 'inOutSine' },
    ],
    head: [
      { t: 0, rot: 3, x: 1 },
      { t: 0.5, rot: 4, x: 1, ease: 'inOutSine' },
      { t: 1, rot: 3, x: 1, ease: 'inOutSine' },
    ],
    brow: [{ t: 0, rot: 11, y: 2 }],
    eye: [{ t: 0, sy: 0.55, sx: 1.1 }],
    armR: [{ t: 0, rot: -15 }],
    armL: [{ t: 0, rot: -10 }],
  },
};

/** Encaja un golpe: apenas se mueve (pesa demasiado), pero la almena salta y la ceja se le dispara. */
const hit: ClipDef = {
  duration: 380,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
      { t: 0.14, x: -5, rot: -6, sx: 0.95, sy: 1.04, ease: 'outCubic' },
      { t: 0.4, x: -1, rot: 2, sx: 1.04, sy: 0.95, ease: 'inOutQuad' },
      { t: 0.7, x: 0, rot: -1, sx: 1, sy: 1, ease: 'inOutQuad' },
      { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, y: 0, rot: 0 },
      { t: 0.14, y: -6, rot: -8, ease: 'outCubic' },
      { t: 0.3, y: 2, rot: 3, ease: 'inQuad' },
      { t: 0.45, y: -1.5, rot: 0, ease: 'outQuad' },
      { t: 0.6, y: 0, rot: 0, ease: 'inQuad' },
    ],
    brow: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.14, rot: -18, y: -3, ease: 'outCubic' },
      { t: 0.6, rot: -10, y: -2 },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, s: 1 },
      { t: 0.1, s: 1.25, ease: 'outCubic' },
      { t: 0.6, s: 1.15 },
      { t: 1, s: 1, ease: 'inOutQuad' },
    ],
    weapon: [
      { t: 0, rot: 0, x: 0 },
      { t: 0.14, rot: 10, x: -3, ease: 'outCubic' },
      { t: 0.5, rot: -3, x: 0, ease: 'inOutQuad' },
      { t: 1, rot: 0, x: 0, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.14, rot: 25, ease: 'outCubic' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.14, rot: -25, ease: 'outCubic' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
  },
};

/**
 * Muerte: tiembla entero, la almena salta por los aires («pop») y cae rodando detrás; el fuste se
 * desmorona sobre la oruga, el cañón se descuelga y las ruedas se escapan cada una por su lado.
 */
const die: ClipDef = {
  duration: 720,
  hold: true,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, alpha: 1 },
      { t: 0.05, x: 2 },
      { t: 0.1, x: -2 },
      { t: 0.15, x: 2 },
      { t: 0.2, x: -2 },
      { t: 0.25, x: 0 },
      { t: 0.88, alpha: 1 },
      { t: 1, alpha: 0 },
    ],
    eye: [
      { t: 0, alpha: 1 },
      { t: 0.06, alpha: 0.2 },
      { t: 0.12, alpha: 1 },
      { t: 0.2, alpha: 0.1 },
      { t: 0.26, alpha: 0.8 },
      { t: 0.36, alpha: 0 },
    ],
    brow: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: -20, ease: 'outCubic' },
    ],
    head: [
      { t: 0, x: 0, y: 0, rot: 0 },
      { t: 0.25, x: 0, y: 2, rot: 0 },
      { t: 0.42, x: -6, y: -34, rot: -40, ease: 'outQuad' },
      { t: 0.68, x: -14, y: 52, rot: -100, ease: 'inQuad' },
      { t: 0.78, x: -17, y: 44, rot: -95, ease: 'outQuad' },
      { t: 0.86, x: -19, y: 52, rot: -100, ease: 'inQuad' },
    ],
    body: [
      { t: 0.3, sx: 1, sy: 1 },
      { t: 0.5, sx: 1.04, sy: 0.7, ease: 'inQuad' },
      { t: 0.8, sx: 1.12, sy: 0.35, ease: 'inOutQuad' },
      { t: 1, sx: 1.14, sy: 0.3 },
    ],
    weapon: [
      { t: 0.3, x: 0, y: 0, rot: 0 },
      { t: 0.5, x: -2, y: 10, rot: 40, ease: 'inQuad' },
      { t: 0.8, x: -4, y: 26, rot: 70, ease: 'outQuad' },
    ],
    armL: [
      { t: 0.3, y: 0, rot: 0 },
      { t: 0.8, y: 26, rot: 60, ease: 'inQuad' },
    ],
    armR: [
      { t: 0.3, y: 0, rot: 0 },
      { t: 0.8, y: 26, rot: -60, ease: 'inQuad' },
    ],
    legL: [
      { t: 0.4, x: 0, rot: 0 },
      { t: 0.9, x: -18, rot: -150, ease: 'outQuad' },
    ],
    legR: [
      { t: 0.4, x: 0, rot: 0 },
      { t: 0.9, x: 18, rot: 150, ease: 'outQuad' },
    ],
  },
  events: [
    { t: 0.42, name: 'pop' },
    { t: 0.68, name: 'step' },
    { t: 0.86, name: 'step' },
    { t: 1, name: 'gone' },
  ],
};

/** Celebra: salto pesado con los puños en alto y una salva al aire con el cañón (que retrocede). */
const cheer: ClipDef = {
  duration: 950,
  breath: 0,
  tracks: {
    root: [
      { t: 0, y: 0, sx: 1, sy: 1 },
      { t: 0.12, y: 0, sx: 1.06, sy: 0.88, ease: 'outQuad' },
      { t: 0.3, y: -10, sx: 0.96, sy: 1.06, ease: 'outQuad' },
      { t: 0.48, y: 0, sx: 1.1, sy: 0.86, ease: 'inQuad' },
      { t: 0.58, y: 0, sx: 0.98, sy: 1.03, ease: 'outQuad' },
      { t: 0.7, y: -5, sx: 1, sy: 1, ease: 'outQuad' },
      { t: 0.8, y: 0, sx: 1.04, sy: 0.94, ease: 'inQuad' },
      { t: 1, y: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    weapon: [
      { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
      { t: 0.12, x: 0, rot: 4, sx: 1, sy: 1, ease: 'outQuad' },
      { t: 0.3, x: 0, rot: -55, sx: 1, sy: 1, ease: 'outBack' },
      { t: 0.52, x: 0, rot: -60, sx: 1.05, sy: 0.95 },
      { t: 0.56, x: -10, rot: -64, sx: 0.9, sy: 1.1, ease: 'outCubic' },
      { t: 0.8, x: 0, rot: -50, sx: 1, sy: 1, ease: 'inOutQuad' },
      { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: 120, ease: 'outBack' },
      { t: 0.5, rot: 100, ease: 'inOutSine' },
      { t: 0.7, rot: 125, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: -100, ease: 'outBack' },
      { t: 0.5, rot: -80, ease: 'inOutSine' },
      { t: 0.7, rot: -105, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0.3, y: 0 },
      { t: 0.48, y: 4, ease: 'inQuad' },
      { t: 0.6, y: -2, ease: 'outQuad' },
      { t: 0.8, y: 0, ease: 'inOutQuad' },
    ],
    brow: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.3, rot: -14, y: -3, ease: 'outQuad' },
      { t: 0.8, rot: -10, y: -2 },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.3, sy: 0.45, sx: 1.15, ease: 'outQuad' },
      { t: 0.8, sy: 0.5, sx: 1.12 },
      { t: 1, sy: 1, sx: 1, ease: 'inOutQuad' },
    ],
    legL: [
      { t: 0.48, rot: 0 },
      { t: 0.6, rot: 30, ease: 'outQuad' },
      { t: 0.8, rot: 0, ease: 'inOutQuad' },
    ],
    legR: [
      { t: 0.48, rot: 0 },
      { t: 0.6, rot: 30, ease: 'outQuad' },
      { t: 0.8, rot: 0, ease: 'inOutQuad' },
    ],
  },
  events: [
    { t: 0.48, name: 'land' },
    { t: 0.52, name: 'fire' },
    { t: 0.8, name: 'step' },
  ],
};

/** Asustado: mete la almena dentro del fuste como una tortuga, ceja alzada, un bracito delante del visor; tiembla. Bucle. */
const scared: ClipDef = {
  duration: 440,
  loop: true,
  breath: 0.4,
  tracks: {
    root: [
      { t: 0, x: -1, rot: -3, sy: 0.96, sx: 1.02 },
      { t: 0.125, x: 1 },
      { t: 0.25, x: -1 },
      { t: 0.375, x: 1 },
      { t: 0.5, x: -1 },
      { t: 0.625, x: 1 },
      { t: 0.75, x: -1 },
      { t: 0.875, x: 1 },
      { t: 1, x: -1 },
    ],
    head: [
      { t: 0, y: 9, rot: -4 },
      { t: 0.5, y: 8, rot: -4 },
      { t: 1, y: 9, rot: -4 },
    ],
    brow: [{ t: 0, rot: -20, y: -4 }],
    eye: [
      { t: 0, s: 1.25, x: 1.5 },
      { t: 0.5, s: 1.25, x: -1 },
      { t: 1, s: 1.25, x: 1.5 },
    ],
    armR: [{ t: 0, rot: -120, y: 4 }],
    armL: [{ t: 0, rot: 30 }],
    weapon: [
      { t: 0, rot: 25 },
      { t: 0.5, rot: 22 },
      { t: 1, rot: 25 },
    ],
    legL: [{ t: 0, rot: -10 }],
    legR: [{ t: 0, rot: -10 }],
  },
};

/** Inmovilizado: empuja con todo, las ruedas patinan sin avanzar, y el tirón lo devuelve atrás; ceja furiosa. Bucle. */
const pinned: ClipDef = {
  duration: 760,
  loop: true,
  breath: 0.3,
  look: 0.3,
  tracks: {
    legL: [
      { t: 0, rot: 0 },
      { t: 0.495, rot: 89 },
      { t: 0.5, rot: 0, ease: 'hold' },
      { t: 0.995, rot: 89 },
      { t: 1, rot: 0, ease: 'hold' },
    ],
    legR: [
      { t: 0, rot: 0 },
      { t: 0.495, rot: 89 },
      { t: 0.5, rot: 0, ease: 'hold' },
      { t: 0.995, rot: 89 },
      { t: 1, rot: 0, ease: 'hold' },
    ],
    root: [
      { t: 0, rot: 6, x: 2 },
      { t: 0.25, rot: 9, x: 3, ease: 'inOutSine' },
      { t: 0.35, rot: 3, x: -1, ease: 'outBack' },
      { t: 0.65, rot: 8, x: 3, ease: 'inOutSine' },
      { t: 0.75, rot: 4, x: 0, ease: 'outBack' },
      { t: 1, rot: 6, x: 2, ease: 'inOutSine' },
    ],
    head: [
      { t: 0, rot: -3 },
      { t: 0.35, rot: 2 },
      { t: 0.75, rot: 1 },
      { t: 1, rot: -3 },
    ],
    brow: [
      { t: 0, rot: 12, y: 2 },
      { t: 0.25, rot: 16, y: 2 },
      { t: 0.5, rot: 12, y: 2 },
      { t: 0.75, rot: 16, y: 2 },
      { t: 1, rot: 12, y: 2 },
    ],
    eye: [{ t: 0, sy: 0.45 }],
    armL: [
      { t: 0, rot: 25 },
      { t: 0.5, rot: 35 },
      { t: 1, rot: 25 },
    ],
    armR: [
      { t: 0, rot: -20 },
      { t: 0.5, rot: -30 },
      { t: 1, rot: -20 },
    ],
    weapon: [
      { t: 0, rot: -4 },
      { t: 0.5, rot: 2 },
      { t: 1, rot: -4 },
    ],
  },
};

/** Derrota: hundido, almena caída, ceja de pena, el cañón apuntando al suelo y un suspiro de piedra. Bucle. */
const sad: ClipDef = {
  duration: 3200,
  loop: true,
  breath: 0.5,
  look: 0.15,
  tracks: {
    root: [
      { t: 0, sy: 0.95, sx: 1.03 },
      { t: 0.45, sy: 0.97, sx: 1.02, ease: 'inOutSine' },
      { t: 0.62, sy: 0.93, sx: 1.04, ease: 'inOutSine' },
      { t: 1, sy: 0.95, sx: 1.03, ease: 'inOutSine' },
    ],
    head: [
      { t: 0, rot: 10, x: 2, y: 4 },
      { t: 0.5, rot: 13, x: 2, y: 4, ease: 'inOutSine' },
      { t: 1, rot: 10, x: 2, y: 4, ease: 'inOutSine' },
    ],
    brow: [{ t: 0, rot: -14, y: 1 }],
    eye: [{ t: 0, sy: 0.45, y: 2 }],
    weapon: [
      { t: 0, rot: 35 },
      { t: 0.5, rot: 38, ease: 'inOutSine' },
      { t: 1, rot: 35, ease: 'inOutSine' },
    ],
    armL: [{ t: 0, rot: -8, y: 4 }],
    armR: [{ t: 0, rot: 10, y: 4 }],
  },
};

/** Aparición: cae a plomo desde arriba, aplasta el suelo, la almena rebota y, al recomponerse, frunce el ceño. */
const spawn: ClipDef = {
  duration: 520,
  breath: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, y: -80, sx: 0.9, sy: 1.15, alpha: 0 },
      { t: 0.1, alpha: 1 },
      { t: 0.38, y: 0, sx: 0.9, sy: 1.15, ease: 'inQuad' },
      { t: 0.48, y: 0, sx: 1.3, sy: 0.7, ease: 'outQuad' },
      { t: 0.64, y: 0, sx: 0.95, sy: 1.06, ease: 'outQuad' },
      { t: 0.8, y: 0, sx: 1.03, sy: 0.97, ease: 'inOutQuad' },
      { t: 1, y: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0.38, y: 0 },
      { t: 0.48, y: 8, ease: 'outQuad' },
      { t: 0.58, y: -6, ease: 'outQuad' },
      { t: 0.7, y: 2, ease: 'inQuad' },
      { t: 0.82, y: 0, ease: 'outQuad' },
    ],
    legL: [
      { t: 0.38, y: 0 },
      { t: 0.48, y: -3, ease: 'outQuad' },
      { t: 0.64, y: 0, ease: 'inQuad' },
    ],
    legR: [
      { t: 0.38, y: 0 },
      { t: 0.48, y: -3, ease: 'outQuad' },
      { t: 0.64, y: 0, ease: 'inQuad' },
    ],
    weapon: [
      { t: 0.38, rot: 0 },
      { t: 0.48, rot: 15, ease: 'outQuad' },
      { t: 0.7, rot: -6, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'outBack' },
    ],
    armL: [
      { t: 0.38, rot: 0 },
      { t: 0.48, rot: 25, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'outBack' },
    ],
    armR: [
      { t: 0.38, rot: 0 },
      { t: 0.48, rot: -25, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'outBack' },
    ],
    brow: [
      { t: 0, rot: -20, y: -3 },
      { t: 0.55, rot: -20, y: -3 },
      { t: 0.72, rot: 10, y: 2, ease: 'outBack' },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 0.2 },
      { t: 0.55, sy: 0.2 },
      { t: 0.7, sy: 1.2, ease: 'outBack' },
      { t: 1, sy: 1, ease: 'inOutQuad' },
    ],
  },
  events: [
    { t: 0, name: 'pop' },
    { t: 0.38, name: 'land' },
    { t: 0.48, name: 'step' },
  ],
};

export const ROOK_RIG: RigDef = {
  id: 'bastion',
  piece: 'r',
  height: 108,
  bones,
  proc: {
    breath: {
      period: 2900,
      bones: {
        body: { sy: 0.025, sx: -0.008 },
        head: { y: -1.3 },
        armL: { y: -0.8, rot: 1.5, phase: 0.1 },
        armR: { y: -0.8, rot: -1.5, phase: 0.1 },
        weapon: { y: -0.6, phase: 0.1 },
      },
    },
    blink: { bones: ['eye'], every: [2200, 5600] },
    look: {
      eye: { x: 3, y: 1.6 },
      head: { x: 0.8, rot: 1.5 },
    },
  },
  anchors: {
    weapon: { bone: 'weapon', x: BORE[0] + 4, y: BORE[1] },
    center: { bone: 'body', x: 0, y: -42 },
    top: { bone: 'head', x: 0, y: -108 },
  },
  clips: { idle, ready, move, attack, cast, hit, die, cheer, scared, pinned, sad, spawn },
};
