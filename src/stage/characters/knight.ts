/**
 * GALOPE — el caballo. Lancero: mitad corcel mecánico, mitad jinete.
 *
 * Idea: la cabeza de caballo de la pieza (oreja en punta, hocico largo, crin dentada en la nuca)
 * sobre un pecho acorazado con el aro de la base. Del pecho sale un brazo que empuña la lanza de
 * justa voltaica (en reposo, alzada en diagonal; al cargar, se baja en ristre). Bajo el aro asoman
 * dos cascos que galopan, y detrás ondea una cola de energía. Es la única pieza que SALTA: su
 * 'move' es un brinco completo (recoge, se estira, encoge las patas en el aire y aterriza).
 *
 * Coordenadas: casilla 100 × 100, pies en (0, 0), Y hacia abajo. Mira a la derecha.
 *   root (0,0) ─┬─ legL / legR   pata trasera / delantera (pivote en la cadera)
 *               ├─ tail          cola de energía (inercia)
 *               ├─ armL          brazo de atrás (asoma al alzarlo)
 *               ├─ body          pecho acorazado + aro de la base (respira)
 *               ├─ head ─┬─ mane  crin dentada (inercia)
 *               │        ├─ jaw   mandíbula (resopla, relincha)
 *               │        └─ eye   ojo (parpadeo, mirada)
 *               └─ armR ─── weapon   lanza (pivote en la mano)
 */
import type { ClipDef, RigDef } from '../rig/types';
import { capsule, circle, place, poly, rrect } from '../rig/paths';

// La lanza se dibuja «de pie» en el origen (punta hacia arriba) y se coloca en la mano, alzada 25°.
const HAND: readonly [number, number] = [22, -30];
const LANCE_TILT = 25;
const lance = (pts: ReadonlyArray<readonly [number, number]>): string => poly(place(pts, HAND[0], HAND[1], LANCE_TILT));
const LANCE_TIP = place([[0, -64]], HAND[0], HAND[1], LANCE_TILT)[0];
const LANCE_GLOW = place([[0, -55]], HAND[0], HAND[1], LANCE_TILT)[0];

const bones: RigDef['bones'] = [
  // ── Patas: trasera (L) y delantera (R). Casco ancho hacia delante. ────────
  {
    name: 'legL',
    pivot: [-13, -15],
    z: 0,
    shapes: [{ d: poly([[-17, -16], [-9, -16], [-8, -7], [-6, -5], [-6, 0], [-21, 0], [-21, -4], [-17, -7]]), fill: 'visor' }],
  },
  {
    name: 'legR',
    pivot: [13, -15],
    z: 0,
    shapes: [{ d: poly([[9, -16], [17, -16], [17, -7], [21, -5], [21, 0], [6, 0], [6, -4], [9, -7]]), fill: 'visor' }],
  },

  // ── Cola de energía (detrás de todo) ─────────────────────────────────────
  {
    name: 'tail',
    pivot: [-22, -29],
    z: 0.2,
    shapes: [
      { d: 'M-20 -33C-33 -39 -46 -33 -48 -18C-42 -24 -36 -24 -32 -20C-37 -13 -35 -6 -30 -3C-30 -13 -26 -21 -17 -25Z', fill: 'bodyDark', stroke: 'line' },
      { d: 'M-22 -31C-34 -33 -42 -27 -44 -20', stroke: 'accent', lineWidth: 2.4 },
    ],
  },

  // ── Brazo de atrás: casi oculto; se ve cuando lo alza (celebrar, asustarse) ─
  {
    name: 'armL',
    pivot: [-6, -38],
    z: 0.6,
    shapes: [{ d: capsule(-6, -38, -13, -24, 4.4), fill: 'bodyDark', stroke: 'line', lineWidth: 2 }],
  },

  // ── Pecho acorazado y aro de la base ─────────────────────────────────────
  {
    name: 'body',
    pivot: [0, -14],
    z: 1,
    shapes: [
      { d: 'M-20 -41C-24 -31 -26 -23 -27 -14L27 -14C25 -24 22 -33 19 -41Z', fill: 'body', stroke: 'line' },
      { d: 'M-20 -41C-24 -31 -26 -23 -27 -14L-12 -14C-11 -24 -9 -33 -7 -41Z', fill: 'bodyDark', rim: false },
      // Peto metálico en el lado de delante.
      { d: 'M3 -41C14 -39 22 -31 24 -19L8 -19C8 -27 6 -35 3 -41Z', fill: 'metal', stroke: 'line', lineWidth: 1.8, rim: false },
      { d: circle(13, -28, 3.6), fill: 'accent', rim: false },
      { d: rrect(-30, -19, 60, 11, 5.5), fill: 'bodyDark', stroke: 'line' },
    ],
  },

  // ── Crin dentada (detrás de la cabeza; asoma por la nuca) ────────────────
  {
    name: 'mane',
    parent: 'head',
    pivot: [-20, -72],
    z: 1.8,
    shapes: [
      {
        d: poly([[-13, -104], [-26, -101], [-21, -94], [-33, -88], [-27, -80], [-36, -72], [-29, -65], [-36, -56], [-29, -50], [-33, -41], [-21, -37], [-14, -60], [-11, -92]]),
        fill: 'bodyDark',
        stroke: 'line',
        lineWidth: 1.8,
      },
    ],
  },

  // ── Mandíbula (bajo el hocico; se abre al resoplar y relinchar) ──────────
  {
    name: 'jaw',
    parent: 'head',
    pivot: [16, -55],
    z: 1.9,
    shapes: [{ d: 'M15 -58L33 -56C37 -55 37 -50 33 -48L19 -49C16 -50 14 -54 15 -58Z', fill: 'body', stroke: 'line', lineWidth: 2 }],
  },

  // ── Cabeza de caballo: LA silueta de la pieza ───────────────────────────
  {
    name: 'head',
    pivot: [-2, -38],
    z: 2,
    shapes: [
      {
        d: 'M-22 -32C-28 -54 -30 -80 -17 -98L-13 -114L-3 -101C9 -101 20 -91 28 -79L39 -63C41 -57 37 -53 31 -53L15 -55C12 -46 15 -38 18 -32Z',
        fill: 'body',
        stroke: 'line',
      },
      // Sombra a lo largo de la nuca.
      { d: 'M-22 -32C-28 -54 -30 -80 -17 -98L-11 -95C-19 -80 -18 -55 -11 -32Z', fill: 'bodyDark', rim: false },
      // Testera: la placa de metal de la frente y el hocico.
      { d: 'M-4 -99C8 -98 19 -90 27 -78L34 -68L27 -65C20 -76 10 -88 -6 -93Z', fill: 'metal', stroke: 'line', lineWidth: 1.6, rim: false },
      // Filo de neón a lo largo del cuello.
      { d: 'M-15 -96C-23 -79 -23 -56 -18 -37', stroke: 'accent', lineWidth: 2.6 },
    ],
  },

  // ── Ojo ──────────────────────────────────────────────────────────────────
  {
    name: 'eye',
    parent: 'head',
    pivot: [12, -82.5],
    z: 3,
    shapes: [
      { d: rrect(4, -89, 16, 13, 6.5), fill: 'visor', rim: false },
      { d: rrect(9, -87, 8.5, 9, 4), fill: 'accent', rim: false },
      { d: circle(11, -85, 1.6), fill: 'white', rim: false },
    ],
    halos: [{ x: 13, y: -82.5, r: 16, alpha: 0.6 }],
  },

  // ── Brazo de delante y lanza de justa ────────────────────────────────────
  {
    name: 'armR',
    pivot: [8, -39],
    z: 4,
    shapes: [{ d: capsule(8, -38, HAND[0] - 1, HAND[1] - 1, 4.6), fill: 'bodyDark', stroke: 'line', lineWidth: 2 }],
  },
  {
    name: 'weapon',
    parent: 'armR',
    pivot: [HAND[0], HAND[1]],
    z: 5,
    shapes: [
      // Asta: cono largo con regatón bajo la mano.
      { d: lance([[-2.6, 16], [2.6, 16], [2.6, -8], [4.6, -12], [1.3, -50], [-1.3, -50], [-4.6, -12], [-2.6, -8]]), fill: 'metal', stroke: 'line', lineWidth: 1.6 },
      // Arandela (el cono que protege la mano).
      { d: lance([[-8, -4], [8, -4], [4, -13], [-4, -13]]), fill: 'bodyDark', stroke: 'line', lineWidth: 1.6 },
      // Punta voltaica.
      { d: lance([[-3.2, -47], [3.2, -47], [0, -64]]), fill: 'accent', stroke: 'line', lineWidth: 1.2 },
      // Mano.
      { d: circle(HAND[0], HAND[1], 5.6), fill: 'body', stroke: 'line', lineWidth: 2 },
    ],
    halos: [{ x: LANCE_GLOW[0], y: LANCE_GLOW[1], r: 16, alpha: 0.65 }],
  },
];

// ═════════════════════════════════════════════════════════════════════════════
//  Clips. Valores = DESVIACIONES respecto al reposo; `ease` = curva con la que se LLEGA a la clave.
//  rot positivo = horario en pantalla. Patas: rot negativo adelanta el casco, positivo lo echa atrás.
//  La lanza está alzada 25°: weapon rot ≈ 60 la deja en ristre (horizontal).
// ═════════════════════════════════════════════════════════════════════════════

/** Reposo: cabeceo lento de caballo, cola que se mece, un mordisqueo y la lanza que oscila. */
const idle: ClipDef = {
  duration: 2800,
  loop: true,
  tracks: {
    root: [
      { t: 0, rot: -0.6 },
      { t: 0.5, rot: 0.6, ease: 'inOutSine' },
      { t: 1, rot: -0.6, ease: 'inOutSine' },
    ],
    head: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: -2.5, ease: 'inOutSine' },
      { t: 0.65, rot: 1.8, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
    jaw: [
      { t: 0, rot: 0 },
      { t: 0.62, rot: 0 },
      { t: 0.72, rot: 7, ease: 'inOutSine' },
      { t: 0.84, rot: 0, ease: 'inOutSine' },
      { t: 1, rot: 0 },
    ],
    tail: [
      { t: 0, rot: -4 },
      { t: 0.5, rot: 7, ease: 'inOutSine' },
      { t: 1, rot: -4, ease: 'inOutSine' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: -3, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: 3, ease: 'inOutSine' },
      { t: 0.75, rot: -2, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
  },
};

/** En guardia: cabriola en el sitio, alternando cascos; cabeza alta, resopla y baja la lanza a media altura. */
const ready: ClipDef = {
  duration: 720,
  loop: true,
  tracks: {
    root: [
      { t: 0, y: 0, sy: 0.97, sx: 1.02 },
      { t: 0.25, y: -2.5, sy: 1.01, sx: 0.99, ease: 'outQuad' },
      { t: 0.5, y: 0, sy: 0.97, sx: 1.02, ease: 'inQuad' },
      { t: 0.75, y: -2.5, sy: 1.01, sx: 0.99, ease: 'outQuad' },
      { t: 1, y: 0, sy: 0.97, sx: 1.02, ease: 'inQuad' },
    ],
    body: [{ t: 0, rot: -4 }],
    head: [
      { t: 0, rot: -6, x: -1 },
      { t: 0.25, rot: -8, x: -1, ease: 'outQuad' },
      { t: 0.5, rot: -5, x: -1, ease: 'inOutSine' },
      { t: 1, rot: -6, x: -1, ease: 'inOutSine' },
    ],
    jaw: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: 9, ease: 'outQuad' },
      { t: 0.45, rot: 0, ease: 'inOutSine' },
      { t: 1, rot: 0 },
    ],
    legR: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.25, rot: -38, y: -5, ease: 'outQuad' },
      { t: 0.5, rot: 0, y: 0, ease: 'inQuad' },
      { t: 1, rot: 0, y: 0 },
    ],
    legL: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.5, rot: 0, y: 0 },
      { t: 0.75, rot: 18, y: -3, ease: 'outQuad' },
      { t: 1, rot: 0, y: 0, ease: 'inQuad' },
    ],
    armR: [{ t: 0, rot: 8, x: 2 }],
    weapon: [
      { t: 0, rot: 28 },
      { t: 0.5, rot: 34, ease: 'inOutSine' },
      { t: 1, rot: 28, ease: 'inOutSine' },
    ],
    tail: [
      { t: 0, rot: -10 },
      { t: 0.5, rot: -17, ease: 'inOutSine' },
      { t: 1, rot: -10, ease: 'inOutSine' },
    ],
    eye: [{ t: 0, sy: 0.8, sx: 1.06 }],
  },
};

/**
 * Brinco (la coreografía pone el arco del salto y el avance): recoge (0), se impulsa estirado
 * con el morro arriba (0.18), encoge las patas en el aire para pasar por encima de todos (0.5),
 * tiende los cascos delanteros hacia el suelo (0.82) y aterriza aplastándose (0.92).
 */
const move: ClipDef = {
  duration: 260,
  loop: true,
  breath: 0,
  look: 0.3,
  tracks: {
    root: [
      { t: 0, sy: 0.9, sx: 1.07, rot: -5 },
      { t: 0.18, sy: 1.12, sx: 0.92, rot: -14, ease: 'outQuad' },
      { t: 0.5, sy: 1.03, sx: 0.98, rot: 6, ease: 'inOutSine' },
      { t: 0.82, sy: 1.06, sx: 0.96, rot: 13, ease: 'inQuad' },
      { t: 0.92, sy: 0.86, sx: 1.1, rot: 2, ease: 'outQuad' },
      { t: 1, sy: 0.9, sx: 1.07, rot: -5 },
    ],
    legR: [
      { t: 0, rot: -8, y: 0 },
      { t: 0.18, rot: -48, y: -5, ease: 'outQuad' },
      { t: 0.5, rot: -58, y: -7, ease: 'inOutSine' },
      { t: 0.82, rot: -26, y: -1, ease: 'inQuad' },
      { t: 0.92, rot: 4, y: 0, ease: 'outQuad' },
      { t: 1, rot: -8, y: 0 },
    ],
    legL: [
      { t: 0, rot: -16, y: 0 },
      { t: 0.18, rot: 48, y: 0, ease: 'outQuad' },
      { t: 0.5, rot: 34, y: -5, ease: 'inOutSine' },
      { t: 0.82, rot: 12, y: -2, ease: 'inQuad' },
      { t: 0.92, rot: -10, y: 0, ease: 'outQuad' },
      { t: 1, rot: -16, y: 0 },
    ],
    head: [
      { t: 0, rot: 4, x: 0 },
      { t: 0.18, rot: -8, x: 2, ease: 'outQuad' },
      { t: 0.5, rot: 5, x: 2, ease: 'inOutSine' },
      { t: 0.82, rot: 10, x: 3, ease: 'inQuad' },
      { t: 1, rot: 4, x: 0 },
    ],
    jaw: [{ t: 0, rot: 5 }],
    armR: [{ t: 0, rot: 10, x: 2 }],
    weapon: [
      { t: 0, rot: 48 },
      { t: 0.5, rot: 42, ease: 'inOutSine' },
      { t: 1, rot: 48, ease: 'inOutSine' },
    ],
    tail: [
      { t: 0, rot: -18 },
      { t: 0.5, rot: -30, ease: 'inOutSine' },
      { t: 1, rot: -18, ease: 'inOutSine' },
    ],
    eye: [{ t: 0, sy: 0.85, sx: 1.05 }],
  },
  events: [{ t: 0.9, name: 'step' }],
};

/**
 * Carga en ristre. ANTICIPACIÓN (0–0.3): se encabrita, manotea y alza la lanza. Los cascos caen
 * (0.42) mientras la lanza baja a horizontal. IMPACTO (0.5): embestida estirada, lanza al frente.
 * RECUPERACIÓN (0.62–1): retrocede y vuelve a alzar la lanza pasándose un poco.
 */
const attack: ClipDef = {
  duration: 480,
  breath: 0,
  look: 0.2,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
      { t: 0.3, x: -6, rot: -18, sx: 0.96, sy: 1.06, ease: 'outCubic' },
      { t: 0.42, x: 4, rot: 4, sx: 1.1, sy: 0.9, ease: 'inQuad' },
      { t: 0.5, x: 22, rot: 10, sx: 1.12, sy: 0.93, ease: 'inCubic' },
      { t: 0.62, x: 18, rot: 6, sx: 1.02, sy: 0.99, ease: 'outQuad' },
      { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'inOutCubic' },
    ],
    body: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: -4, ease: 'outCubic' },
      { t: 0.5, rot: 6, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    legR: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.18, rot: -60, y: -8, ease: 'outCubic' },
      { t: 0.27, rot: -35, y: -5, ease: 'inOutSine' },
      { t: 0.34, rot: -62, y: -8, ease: 'inOutSine' },
      { t: 0.42, rot: 0, y: 0, ease: 'inQuad' },
      { t: 0.5, rot: -12, y: -2, ease: 'outQuad' },
      { t: 1, rot: 0, y: 0, ease: 'inOutCubic' },
    ],
    legL: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: -10, ease: 'outCubic' },
      { t: 0.42, rot: 14, ease: 'inQuad' },
      { t: 0.5, rot: 36, ease: 'inCubic' },
      { t: 0.7, rot: 10, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    head: [
      { t: 0, rot: 0, x: 0 },
      { t: 0.3, rot: -15, x: -2, ease: 'outCubic' },
      { t: 0.42, rot: 6, x: 1, ease: 'inQuad' },
      { t: 0.5, rot: 12, x: 4, ease: 'inCubic' },
      { t: 0.65, rot: 6, x: 2, ease: 'outQuad' },
      { t: 1, rot: 0, x: 0, ease: 'inOutCubic' },
    ],
    jaw: [
      { t: 0, rot: 0 },
      { t: 0.25, rot: 16, ease: 'outCubic' },
      { t: 0.42, rot: 0, ease: 'inQuad' },
      { t: 0.5, rot: 6 },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    armR: [
      { t: 0, rot: 0, x: 0, y: 0 },
      { t: 0.3, rot: -22, x: -4, y: -3, ease: 'outCubic' },
      { t: 0.42, rot: 8, x: 3, y: 0, ease: 'inQuad' },
      { t: 0.5, rot: 14, x: 10, y: 1, ease: 'inCubic' },
      { t: 0.62, rot: 10, x: 7, y: 0, ease: 'outQuad' },
      { t: 1, rot: 0, x: 0, y: 0, ease: 'outBack' },
    ],
    weapon: [
      { t: 0, rot: 0, s: 1 },
      { t: 0.3, rot: -16, s: 1, ease: 'outCubic' },
      { t: 0.42, rot: 58, s: 1.05, ease: 'inQuad' },
      { t: 0.5, rot: 62, s: 1.32, ease: 'inCubic' },
      { t: 0.62, rot: 60, s: 1.08, ease: 'outQuad' },
      { t: 1, rot: 0, s: 1, ease: 'outBack' },
    ],
    tail: [
      { t: 0, rot: 0 },
      { t: 0.3, rot: 22, ease: 'outCubic' },
      { t: 0.5, rot: -26, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.3, sy: 0.5, sx: 1.12, ease: 'outCubic' },
      { t: 0.5, sy: 1.25, sx: 1.15, ease: 'inCubic' },
      { t: 1, sy: 1, sx: 1, ease: 'outQuad' },
    ],
  },
  events: [
    { t: 0.42, name: 'step' },
    { t: 0.43, name: 'swing' },
    { t: 0.5, name: 'hit' },
  ],
};

/** Apunta: lanza en ristre fija hacia el objetivo, latiendo de energía; mira a lo largo del asta y escarba. Bucle. */
const cast: ClipDef = {
  duration: 1000,
  loop: true,
  look: 0.3,
  tracks: {
    root: [{ t: 0, sy: 0.97, sx: 1.02 }],
    body: [{ t: 0, rot: -3 }],
    head: [
      { t: 0, rot: 4, x: 2 },
      { t: 0.5, rot: 6, x: 2, ease: 'inOutSine' },
      { t: 1, rot: 4, x: 2, ease: 'inOutSine' },
    ],
    armR: [{ t: 0, rot: 6, x: 3 }],
    weapon: [
      { t: 0, rot: 60, s: 1 },
      { t: 0.5, rot: 62, s: 1.12, ease: 'outQuad' },
      { t: 1, rot: 60, s: 1, ease: 'inQuad' },
    ],
    legR: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.15, rot: -28, y: -4, ease: 'outQuad' },
      { t: 0.32, rot: 6, y: 0, ease: 'inQuad' },
      { t: 0.45, rot: 0, y: 0 },
      { t: 1, rot: 0, y: 0 },
    ],
    tail: [
      { t: 0, rot: -8 },
      { t: 0.5, rot: 8, ease: 'inOutSine' },
      { t: 1, rot: -8, ease: 'inOutSine' },
    ],
    eye: [{ t: 0, sy: 0.6, sx: 1.12 }],
  },
};

/** Encaja un golpe: respingo hacia atrás con la cabeza echada arriba y la boca abierta; se rehace con rebote. */
const hit: ClipDef = {
  duration: 320,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0, sx: 1, sy: 1 },
      { t: 0.15, x: -9, rot: -12, sx: 0.9, sy: 1.1, ease: 'outCubic' },
      { t: 0.5, x: -3, rot: 3, sx: 1.05, sy: 0.95, ease: 'inOutQuad' },
      { t: 0.75, x: 1, rot: -1, sx: 0.99, sy: 1.01, ease: 'inOutQuad' },
      { t: 1, x: 0, rot: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, rot: 0, x: 0, y: 0 },
      { t: 0.15, rot: -22, x: -3, y: -3, ease: 'outCubic' },
      { t: 0.5, rot: 6, x: 1, y: 1, ease: 'inOutQuad' },
      { t: 1, rot: 0, x: 0, y: 0, ease: 'inOutQuad' },
    ],
    jaw: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: 16, ease: 'outCubic' },
      { t: 0.6, rot: 0, ease: 'inOutQuad' },
    ],
    legR: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.15, rot: -32, y: -4, ease: 'outCubic' },
      { t: 0.5, rot: 0, y: 0, ease: 'inQuad' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: -24, ease: 'outCubic' },
      { t: 0.55, rot: 6, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: -12, ease: 'outCubic' },
      { t: 0.6, rot: 4, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    tail: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: 25, ease: 'outCubic' },
      { t: 0.6, rot: -8, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.1, sy: 0.2, sx: 1.3, ease: 'outCubic' },
      { t: 0.6, sy: 0.22, sx: 1.3 },
      { t: 1, sy: 1, sx: 1, ease: 'outQuad' },
    ],
  },
};

/**
 * Muerte: se encabrita relinchando, el ojo se apaga a parpadeos, suelta la lanza, que sale volteando,
 * y se desploma de bruces hacia delante con las patas dobladas; un último rebote y se desvanece.
 */
const die: ClipDef = {
  duration: 680,
  hold: true,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0, sy: 1, sx: 1, alpha: 1 },
      { t: 0.2, x: -4, rot: -22, sy: 1.05, sx: 0.97, ease: 'outCubic' },
      { t: 0.34, x: -4, rot: -25, sy: 1.04, sx: 0.98, ease: 'inOutSine' },
      { t: 0.6, x: 14, rot: 66, sy: 0.88, sx: 1.06, ease: 'inQuad' },
      { t: 0.68, x: 15, rot: 58, sy: 0.92, sx: 1.03, ease: 'outQuad' },
      { t: 0.78, x: 16, rot: 70, sy: 0.86, sx: 1.06, ease: 'inQuad' },
      { t: 0.9, alpha: 1 },
      { t: 1, x: 16, rot: 72, sy: 0.8, sx: 1.08, alpha: 0, ease: 'inQuad' },
    ],
    head: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: -24, ease: 'outCubic' },
      { t: 0.34, rot: -20 },
      { t: 0.6, rot: 18, ease: 'inQuad' },
      { t: 0.7, rot: 12, ease: 'outQuad' },
      { t: 0.8, rot: 20, ease: 'inQuad' },
    ],
    jaw: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: 18, ease: 'outCubic' },
      { t: 0.45, rot: 14 },
      { t: 0.6, rot: 6, ease: 'inQuad' },
    ],
    eye: [
      { t: 0, alpha: 1 },
      { t: 0.06, alpha: 0.15 },
      { t: 0.11, alpha: 1 },
      { t: 0.17, alpha: 0.1 },
      { t: 0.23, alpha: 0.7 },
      { t: 0.3, alpha: 0 },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: -40, ease: 'outCubic' },
      { t: 0.6, rot: 30, ease: 'inQuad' },
    ],
    weapon: [
      { t: 0, rot: 0, x: 0, y: 0 },
      { t: 0.2, rot: -20, x: 0, y: 0, ease: 'outCubic' },
      { t: 0.48, rot: 70, x: -6, y: -26, ease: 'outQuad' },
      { t: 0.72, rot: 160, x: -14, y: 10, ease: 'inQuad' },
      { t: 0.82, rot: 150, x: -16, y: 4, ease: 'outQuad' },
      { t: 0.92, rot: 158, x: -17, y: 10, ease: 'inQuad' },
    ],
    legR: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.2, rot: -55, y: -6, ease: 'outCubic' },
      { t: 0.34, rot: -35, y: -4 },
      { t: 0.6, rot: 50, y: -4, ease: 'inQuad' },
    ],
    legL: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: 10, ease: 'outCubic' },
      { t: 0.6, rot: 45, ease: 'inQuad' },
    ],
    tail: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: 30, ease: 'outCubic' },
      { t: 0.6, rot: -30, ease: 'inQuad' },
      { t: 0.8, rot: -18 },
    ],
    mane: [
      { t: 0.34, rot: 0 },
      { t: 0.6, rot: 14, ease: 'inQuad' },
      { t: 0.7, rot: -6 },
      { t: 0.8, rot: 6 },
    ],
  },
  events: [
    { t: 0.2, name: 'pop' },
    { t: 0.6, name: 'step' },
    { t: 0.78, name: 'step' },
    { t: 1, name: 'gone' },
  ],
};

/** Celebra: se encabrita sobre las patas traseras manoteando, relincha y hace girar la lanza en lo alto. */
const cheer: ClipDef = {
  duration: 900,
  breath: 0,
  tracks: {
    root: [
      { t: 0, y: 0, rot: 0, sx: 1, sy: 1 },
      { t: 0.12, y: 0, rot: 2, sx: 1.08, sy: 0.86, ease: 'outQuad' },
      { t: 0.32, y: -10, rot: -27, sx: 0.95, sy: 1.08, ease: 'outBack' },
      { t: 0.56, y: -8, rot: -23, sx: 0.96, sy: 1.06, ease: 'inOutSine' },
      { t: 0.72, y: 0, rot: 4, sx: 1.1, sy: 0.88, ease: 'inQuad' },
      { t: 0.82, y: -4, rot: 0, sx: 0.98, sy: 1.03, ease: 'outQuad' },
      { t: 0.92, y: 0, rot: 0, sx: 1.03, sy: 0.97, ease: 'inQuad' },
      { t: 1, y: 0, rot: 0, sx: 1, sy: 1 },
    ],
    legR: [
      { t: 0.12, rot: 0, y: 0 },
      { t: 0.32, rot: -70, y: -8, ease: 'outQuad' },
      { t: 0.42, rot: -30, y: -5, ease: 'inOutSine' },
      { t: 0.5, rot: -75, y: -8, ease: 'inOutSine' },
      { t: 0.6, rot: -35, y: -5, ease: 'inOutSine' },
      { t: 0.72, rot: 0, y: 0, ease: 'inQuad' },
    ],
    legL: [
      { t: 0.12, rot: 0 },
      { t: 0.32, rot: -18, ease: 'outQuad' },
      { t: 0.72, rot: 0, ease: 'inQuad' },
    ],
    armR: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.12, rot: 10, y: 2, ease: 'outQuad' },
      { t: 0.32, rot: -62, y: -8, ease: 'outBack' },
      { t: 0.6, rot: -55, y: -7 },
      { t: 0.74, rot: -10, y: 0, ease: 'inQuad' },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    // Un giro completo de la lanza; al terminar la vuelta salta de 340° a −20° (misma orientación).
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.32, rot: -20, ease: 'outBack' },
      { t: 0.62, rot: 340, ease: 'inOutSine' },
      { t: 0.621, rot: -20, ease: 'hold' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0.12, rot: 0 },
      { t: 0.32, rot: -70, ease: 'outBack' },
      { t: 0.6, rot: -60 },
      { t: 0.74, rot: 0, ease: 'inQuad' },
    ],
    head: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.12, rot: 4, y: 2, ease: 'outQuad' },
      { t: 0.32, rot: -18, y: -1, ease: 'outQuad' },
      { t: 0.6, rot: -12, y: 0 },
      { t: 0.72, rot: 6, y: 2, ease: 'inQuad' },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    jaw: [
      { t: 0.2, rot: 0 },
      { t: 0.32, rot: 18, ease: 'outQuad' },
      { t: 0.44, rot: 9 },
      { t: 0.52, rot: 18 },
      { t: 0.7, rot: 0, ease: 'inQuad' },
    ],
    tail: [
      { t: 0.12, rot: 0 },
      { t: 0.32, rot: 32, ease: 'outQuad' },
      { t: 0.72, rot: -12, ease: 'inQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.32, sy: 0.45, sx: 1.12, ease: 'outQuad' },
      { t: 0.66, sy: 0.45, sx: 1.12 },
      { t: 0.8, sy: 1.15, sx: 1.05, ease: 'outQuad' },
      { t: 1, sy: 1, sx: 1 },
    ],
  },
  events: [
    { t: 0.36, name: 'swing' },
    { t: 0.72, name: 'land' },
    { t: 0.92, name: 'step' },
  ],
};

/** Asustado: reculando, cabeza echada atrás, un casco en alto, cola recogida y la lanza en vertical como barrera. Bucle. */
const scared: ClipDef = {
  duration: 480,
  loop: true,
  breath: 0.4,
  tracks: {
    root: [
      { t: 0, x: -4.2, rot: -6, sy: 0.95, sx: 1.03 },
      { t: 0.125, x: -1.8 },
      { t: 0.25, x: -4.2 },
      { t: 0.375, x: -1.8 },
      { t: 0.5, x: -4.2 },
      { t: 0.625, x: -1.8 },
      { t: 0.75, x: -4.2 },
      { t: 0.875, x: -1.8 },
      { t: 1, x: -4.2 },
    ],
    head: [
      { t: 0, rot: -12, x: -4, y: 2 },
      { t: 0.5, rot: -9, x: -4, y: 2 },
      { t: 1, rot: -12, x: -4, y: 2 },
    ],
    jaw: [{ t: 0, rot: 6 }],
    mane: [{ t: 0, rot: -6 }],
    legR: [{ t: 0, rot: -22, y: -3 }],
    armR: [{ t: 0, rot: -10, x: -3 }],
    weapon: [
      { t: 0, rot: -22 },
      { t: 0.5, rot: -17 },
      { t: 1, rot: -22 },
    ],
    armL: [{ t: 0, rot: -40 }],
    tail: [{ t: 0, rot: -24 }],
    eye: [
      { t: 0, sy: 1.25, sx: 1.2, x: -1.5 },
      { t: 0.5, sy: 1.25, sx: 1.2, x: 1.5 },
      { t: 1, sy: 1.25, sx: 1.2, x: -1.5 },
    ],
  },
};

/** Inmovilizado: intenta encabritarse y lo devuelven al suelo de un tirón; sacude la cabeza y cocea. Bucle. */
const pinned: ClipDef = {
  duration: 860,
  loop: true,
  breath: 0.3,
  look: 0.3,
  tracks: {
    root: [
      { t: 0, rot: 4, x: 0, y: 0, sy: 1, sx: 1 },
      { t: 0.2, rot: -12, x: -1, y: -2, sy: 1.06, sx: 0.96, ease: 'outQuad' },
      { t: 0.3, rot: -5, x: 0, y: 0, sy: 0.95, sx: 1.03, ease: 'outBack' },
      { t: 0.5, rot: 10, x: 3, y: 0, sy: 1.02, sx: 0.99, ease: 'outQuad' },
      { t: 0.6, rot: 5, x: 1, y: 0, sy: 0.96, sx: 1.03, ease: 'outBack' },
      { t: 0.82, rot: -3, x: 0, y: 0, sy: 1, sx: 1, ease: 'inOutQuad' },
      { t: 1, rot: 4, x: 0, y: 0, sy: 1, sx: 1, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, rot: 10 },
      { t: 0.2, rot: -18, ease: 'outQuad' },
      { t: 0.3, rot: -10 },
      { t: 0.5, rot: 16, ease: 'outQuad' },
      { t: 0.6, rot: 12 },
      { t: 0.82, rot: -6, ease: 'outQuad' },
      { t: 1, rot: 10, ease: 'inOutQuad' },
    ],
    jaw: [
      { t: 0, rot: 8 },
      { t: 0.2, rot: 16 },
      { t: 0.5, rot: 4 },
      { t: 1, rot: 8 },
    ],
    legR: [
      { t: 0, rot: -10, y: 0 },
      { t: 0.2, rot: -45, y: -5, ease: 'outQuad' },
      { t: 0.3, rot: -5, y: 0, ease: 'inQuad' },
      { t: 0.5, rot: -30, y: -3, ease: 'outQuad' },
      { t: 0.6, rot: 0, y: 0, ease: 'inQuad' },
      { t: 1, rot: -10, y: 0 },
    ],
    legL: [
      { t: 0, rot: 10 },
      { t: 0.5, rot: 26, ease: 'inOutQuad' },
      { t: 1, rot: 10, ease: 'inOutQuad' },
    ],
    armR: [{ t: 0, rot: 14 }],
    weapon: [
      { t: 0, rot: 50 },
      { t: 0.25, rot: 34 },
      { t: 0.55, rot: 56 },
      { t: 1, rot: 50 },
    ],
    tail: [
      { t: 0, rot: -10 },
      { t: 0.25, rot: 20 },
      { t: 0.55, rot: -16 },
      { t: 1, rot: -10 },
    ],
    eye: [
      { t: 0, sy: 0.42, sx: 1.15 },
      { t: 0.3, sy: 0.3, sx: 1.2 },
      { t: 0.6, sy: 0.3, sx: 1.2 },
      { t: 1, sy: 0.42, sx: 1.15 },
    ],
  },
};

/** Derrota: cabeza gacha, crin caída, cola lacia y apoyado en la lanza como en una muleta; suspiro lento. Bucle. */
const sad: ClipDef = {
  duration: 2800,
  loop: true,
  breath: 0.5,
  look: 0.15,
  tracks: {
    root: [
      { t: 0, sy: 0.96, sx: 1.02 },
      { t: 0.45, sy: 0.98, sx: 1.01, ease: 'inOutSine' },
      { t: 0.62, sy: 0.94, sx: 1.03, ease: 'inOutSine' },
      { t: 1, sy: 0.96, sx: 1.02, ease: 'inOutSine' },
    ],
    body: [{ t: 0, rot: 4, y: 1 }],
    head: [
      { t: 0, rot: 24, x: 2, y: 6 },
      { t: 0.45, rot: 20, x: 2, y: 5, ease: 'inOutSine' },
      { t: 0.62, rot: 27, x: 2, y: 7, ease: 'inOutSine' },
      { t: 1, rot: 24, x: 2, y: 6, ease: 'inOutSine' },
    ],
    jaw: [{ t: 0, rot: 4 }],
    mane: [{ t: 0, rot: 8 }],
    armR: [{ t: 0, rot: 8, y: 4 }],
    weapon: [{ t: 0, rot: -31, y: 8 }],
    legR: [{ t: 0, rot: 6 }],
    tail: [
      { t: 0, rot: -22 },
      { t: 0.5, rot: -25, ease: 'inOutSine' },
      { t: 1, rot: -22, ease: 'inOutSine' },
    ],
    eye: [{ t: 0, sy: 0.4, y: 2.5 }],
  },
};

/** Aparición: entra de un salto en arco desde arriba, clava los cascos, se encabrita un instante y relincha. */
const spawn: ClipDef = {
  duration: 540,
  breath: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: -42, y: -48, rot: -24, sx: 0.5, sy: 0.5, alpha: 0 },
      { t: 0.1, alpha: 1 },
      { t: 0.2, x: -24, y: -66, rot: -14, sx: 0.85, sy: 0.85, ease: 'outQuad' },
      { t: 0.42, x: 0, y: 0, rot: 12, sx: 0.92, sy: 1.1, ease: 'inQuad' },
      { t: 0.52, x: 0, y: 0, rot: 4, sx: 1.18, sy: 0.8, ease: 'outQuad' },
      { t: 0.7, x: 0, y: -3, rot: -12, sx: 0.97, sy: 1.05, ease: 'outQuad' },
      { t: 0.86, x: 0, y: 0, rot: 2, sx: 1.02, sy: 0.97, ease: 'inQuad' },
      { t: 1, x: 0, y: 0, rot: 0, sx: 1, sy: 1, ease: 'outQuad' },
    ],
    legR: [
      { t: 0, rot: -52, y: -6 },
      { t: 0.36, rot: -22, y: -2 },
      { t: 0.44, rot: 0, y: 0 },
      { t: 0.7, rot: -42, y: -5, ease: 'outQuad' },
      { t: 0.86, rot: 0, y: 0, ease: 'inQuad' },
    ],
    legL: [
      { t: 0, rot: 40, y: -4 },
      { t: 0.42, rot: 0, y: 0, ease: 'inQuad' },
    ],
    head: [
      { t: 0.42, rot: 8, y: 0 },
      { t: 0.52, rot: 14, y: 3, ease: 'outQuad' },
      { t: 0.7, rot: -14, y: -1, ease: 'outQuad' },
      { t: 1, rot: 0, y: 0, ease: 'inOutQuad' },
    ],
    jaw: [
      { t: 0.56, rot: 0 },
      { t: 0.7, rot: 16, ease: 'outQuad' },
      { t: 0.9, rot: 0, ease: 'inQuad' },
    ],
    weapon: [
      { t: 0, rot: 50 },
      { t: 0.42, rot: 50 },
      { t: 0.7, rot: -8, ease: 'outBack' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 0.1 },
      { t: 0.45, sy: 0.1 },
      { t: 0.62, sy: 1.2, ease: 'outBack' },
      { t: 1, sy: 1, ease: 'inOutQuad' },
    ],
  },
  events: [
    { t: 0, name: 'pop' },
    { t: 0.42, name: 'land' },
    { t: 0.86, name: 'step' },
  ],
};

export const KNIGHT_RIG: RigDef = {
  id: 'galope',
  piece: 'n',
  height: 114,
  bones,
  proc: {
    breath: {
      period: 2500,
      bones: {
        body: { sy: 0.03, sx: -0.01 },
        head: { y: -1.1, rot: -1.2, phase: 0.05 },
        armR: { y: -0.8, rot: -1, phase: 0.1 },
        tail: { rot: 3, phase: 0.25 },
      },
    },
    blink: { bones: ['eye'], every: [2000, 5200] },
    look: {
      eye: { x: 2.2, y: 1.4 },
      head: { x: 1, rot: 4 },
    },
    sway: {
      mane: { amount: 3, lift: 3, stiffness: 160, damping: 8, max: 10 },
      tail: { amount: 9, lift: 5, stiffness: 120, damping: 7, max: 34 },
    },
  },
  anchors: {
    weapon: { bone: 'weapon', x: LANCE_TIP[0], y: LANCE_TIP[1] },
    center: { bone: 'body', x: 0, y: -32 },
    top: { bone: 'head', x: -10, y: -114 },
  },
  clips: { idle, ready, move, attack, cast, hit, die, cheer, scared, pinned, sad, spawn },
};
