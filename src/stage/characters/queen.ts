/**
 * CENTELLA — la dama. Duelista: la más rápida y la más letal, con un LÁTIGO DE PLASMA.
 *
 * Idea: esbelta y erguida, todo lo contrario del rey. La corona de cinco puntas con bolitas es la
 * cabeza de la pieza; el talle de avispa y la falda acampanada con su aro son el fuste y la base.
 * Coleta de plasma que ondea detrás de la corona, mano en la cadera (codo hacia atrás) y el látigo
 * en la otra mano: un arma de verdad, con cuerpo y contorno, partida en tres tramos que se doblan
 * por separado y se ESTIRAN al restallar. En reposo cuelga enroscado en «J» con la chispa en la punta.
 *
 * Coordenadas: casilla 100 × 100, pies en (0, 0), Y hacia abajo. Mira a la derecha.
 *   root (0,0) ─┬─ body                 falda + aro de la base (pivote en el aro)
 *               └─ torso (talle) ─┬─ armL           brazo en jarra (detrás)
 *                                 ├─ crest          coleta de plasma (inercia)
 *                                 ├─ head ─── eye   cabeza con la corona (pivote en el cuello)
 *                                 └─ armR ─── weapon (mango) ─── lash1 ─── lash2 ─── lash3 (punta)
 *
 * El látigo se define por ÁNGULOS: cada tramo guarda su giro respecto al anterior («curva»). En los
 * clips se escribe la curva deseada de cada tramo con `whip()` y la ayuda la traduce a desviaciones
 * respecto al reposo: curva 0 en los tres = látigo recto como una vara.
 */
import type { EasingName } from '../time/easing';
import type { ClipDef, Key, RigDef } from '../rig/types';
import { capsule, circle, ellipse, poly, polyline, rrect } from '../rig/paths';

type P = readonly [number, number];

// ── Geometría del látigo ─────────────────────────────────────────────────────
const HAND: P = [22, -50];
/** Rumbo del mango en reposo (grados en pantalla: 0 = derecha, 90 = abajo). */
const HANDLE_DIR = 62;
const HANDLE_LEN = 11;
/** Tramos: largo, grosor al empezar y al acabar, y curva de reposo respecto al tramo anterior. */
const LASH = [
  { len: 16, r0: 4, r1: 3.3, bend: 22 },
  { len: 15, r0: 3.3, r1: 2.6, bend: -62 },
  { len: 13, r0: 2.6, r1: 2, bend: -58 },
] as const;
const REST_BEND = LASH.map((s) => s.bend);

const rad = (deg: number): number => (deg * Math.PI) / 180;
const step = (p: P, dir: number, len: number): P => [p[0] + Math.cos(rad(dir)) * len, p[1] + Math.sin(rad(dir)) * len];

/** Articulaciones del látigo en reposo: J[0] = mano, J[1] = punta del mango, J[2..4] = final de cada tramo. */
const J: P[] = [HAND, step(HAND, HANDLE_DIR, HANDLE_LEN)];
const DIRS: number[] = [];
{
  let dir = HANDLE_DIR;
  LASH.forEach((s, i) => {
    dir += s.bend;
    DIRS.push(dir);
    J.push(step(J[i + 1], dir, s.len));
  });
}
const TIP = J[4];

/** Tramo ahusado de extremos redondos (cápsula con un radio en cada punta). */
function taper(a: P, b: P, ra: number, rb: number): string {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const f = (v: number): string => String(Math.round(v * 100) / 100);
  return (
    `M${f(a[0] - uy * ra)} ${f(a[1] + ux * ra)}L${f(b[0] - uy * rb)} ${f(b[1] + ux * rb)}` +
    `A${f(rb)} ${f(rb)} 0 0 0 ${f(b[0] + uy * rb)} ${f(b[1] - ux * rb)}` +
    `L${f(a[0] + uy * ra)} ${f(a[1] - ux * ra)}A${f(ra)} ${f(ra)} 0 0 0 ${f(a[0] - uy * ra)} ${f(a[1] + ux * ra)}Z`
  );
}

/** Chispa de cuatro puntas centrada en p. */
function star(p: P, r: number, inner: number): string {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const rr = i % 2 === 0 ? r : inner;
    pts.push([p[0] + Math.cos(a) * rr, p[1] + Math.sin(a) * rr]);
  }
  return poly(pts);
}

// ── Corona ───────────────────────────────────────────────────────────────────
const SPIKES: P[] = [
  [-19, -111],
  [-10, -117],
  [1, -120],
  [12, -117],
  [21, -111],
];

const bones: RigDef['bones'] = [
  // ── Falda acampanada y aro de la base ────────────────────────────────────
  {
    name: 'body',
    pivot: [0, -14],
    z: 1,
    shapes: [
      { d: 'M-8 -50C-11 -38 -22 -26 -27 -15L27 -15C22 -26 11 -38 8 -50Z', fill: 'body', stroke: 'line' },
      // Sombra propia: pliegue largo en el lado de la espalda.
      { d: 'M-8 -50C-11 -38 -22 -26 -27 -15L-11 -15C-8 -27 -4 -40 -1 -50Z', fill: 'bodyDark', rim: false },
      // Aro de la base con ribete de neón.
      { d: rrect(-30, -19, 60, 10, 5), fill: 'bodyDark', stroke: 'accent', lineWidth: 2.2 },
    ],
  },

  // ── Talle: cintura de avispa y hombros estrechos ─────────────────────────
  {
    name: 'torso',
    pivot: [0, -50],
    z: 2,
    shapes: [
      { d: 'M-8 -47C-11 -56 -14 -64 -12 -72Q0 -77 12 -72C14 -64 11 -56 8 -47Z', fill: 'body', stroke: 'line' },
      // Cinturón en uve: el acento que marca el talle.
      { d: poly([[-9, -55], [9, -55], [0, -45]]), fill: 'accent', rim: false },
    ],
  },

  // ── Brazo en jarra (detrás del talle: solo asoma el codo) ────────────────
  {
    name: 'armL',
    parent: 'torso',
    pivot: [-9, -70],
    z: 1.5,
    shapes: [{ d: capsule(-9, -70, -21, -60, 3.8) + capsule(-21, -60, -9, -52, 3.4), fill: 'bodyDark', stroke: 'line', lineWidth: 2 }],
  },

  // ── Coleta de plasma (detrás de la corona) ───────────────────────────────
  {
    name: 'crest',
    parent: 'torso',
    pivot: [-8, -104],
    z: 2.5,
    shapes: [
      {
        d: 'M-3 -107C-15 -113 -29 -106 -31 -92C-33 -82 -29 -72 -22 -66C-25 -75 -24 -85 -19 -91C-15 -96 -9 -99 -3 -99Z',
        fill: 'bodyDark',
        stroke: 'accent',
        lineWidth: 2,
      },
    ],
  },

  // ── Cabeza y corona ──────────────────────────────────────────────────────
  {
    name: 'head',
    parent: 'torso',
    pivot: [0, -74],
    z: 3,
    shapes: [
      // Corona de cinco puntas sobre la frente.
      {
        d: poly([
          [-15, -98],
          SPIKES[0],
          [-9, -105],
          SPIKES[1],
          [-3, -107],
          SPIKES[2],
          [5, -107],
          SPIKES[3],
          [12, -105],
          SPIKES[4],
          [18, -98],
        ]),
        fill: 'metal',
        stroke: 'line',
      },
      { d: SPIKES.map(([x, y]) => circle(x, y, 4.2)).join(''), fill: 'accent', stroke: 'line', lineWidth: 1.5 },
      // Cara: óvalo afilado hacia la barbilla, girada a tres cuartos.
      { d: 'M-12 -90C-13 -101 17 -102 17 -90C17 -81 10 -75 3 -75C-5 -75 -12 -81 -12 -90Z', fill: 'body', stroke: 'line' },
      // Visor estrecho y alargado (mirada de duelista).
      { d: rrect(-1, -93, 20, 9, 4.5), fill: 'visor', stroke: 'line', lineWidth: 1.6, rim: false },
      { d: ellipse(-6, -94, 4.5, 2.4, -30), fill: 'shine', rim: false },
    ],
  },
  {
    name: 'eye',
    parent: 'head',
    pivot: [9.5, -88.5],
    z: 4,
    shapes: [
      // Ojos rasgados: el borde de arriba cae hacia fuera.
      { d: poly([[2, -91.5], [8, -90.5], [7, -86], [2.5, -86.5]]) + poly([[11, -90.5], [17.5, -91.5], [17, -86.5], [12, -86]]), fill: 'accent', rim: false },
    ],
    halos: [{ x: 9.5, y: -88.5, r: 13, alpha: 0.55 }],
  },

  // ── Brazo del látigo: hombrera abullonada + brazo ────────────────────────
  {
    name: 'armR',
    parent: 'torso',
    pivot: [10, -70],
    z: 5,
    shapes: [
      { d: capsule(11, -69, HAND[0] - 1, HAND[1] - 2, 3.6), fill: 'bodyDark', stroke: 'line', lineWidth: 2 },
      { d: ellipse(11, -70, 6.5, 5.2, 20), fill: 'metal', stroke: 'line', lineWidth: 1.8 },
    ],
  },

  // ── El látigo: mango y tres tramos que se doblan por separado ────────────
  {
    name: 'lash1',
    parent: 'weapon',
    pivot: J[1],
    z: 6,
    shapes: [
      { d: taper(J[1], J[2], LASH[0].r0, LASH[0].r1), fill: 'accent' },
      { d: polyline([J[1], J[2]]), stroke: 'white', lineWidth: 1.4 },
    ],
    halos: [{ x: (J[1][0] + J[2][0]) / 2, y: (J[1][1] + J[2][1]) / 2, r: 14, alpha: 0.45 }],
  },
  {
    name: 'lash2',
    parent: 'lash1',
    pivot: J[2],
    z: 6,
    shapes: [
      { d: taper(J[2], J[3], LASH[1].r0, LASH[1].r1), fill: 'accent' },
      { d: polyline([J[2], J[3]]), stroke: 'white', lineWidth: 1.2 },
    ],
  },
  {
    name: 'lash3',
    parent: 'lash2',
    pivot: J[3],
    z: 6,
    shapes: [
      { d: taper(J[3], J[4], LASH[2].r0, LASH[2].r1), fill: 'accent' },
      { d: star(TIP, 7, 2.6), fill: 'accent', stroke: 'line', lineWidth: 1.2 },
      { d: circle(TIP[0], TIP[1], 1.9), fill: 'white', rim: false },
    ],
    halos: [{ x: TIP[0], y: TIP[1], r: 15, alpha: 0.7 }],
  },
  {
    name: 'weapon',
    parent: 'armR',
    pivot: HAND,
    z: 7,
    shapes: [
      { d: capsule(HAND[0], HAND[1], J[1][0], J[1][1], 2.8), fill: 'metal', stroke: 'line', lineWidth: 1.4 },
      // Mano (tapa el arranque del mango).
      { d: circle(HAND[0], HAND[1], 4.8), fill: 'body', stroke: 'line', lineWidth: 1.8 },
    ],
  },
];

// ═════════════════════════════════════════════════════════════════════════════
//  Ayuda del látigo: claves de los tres tramos a partir de sus CURVAS (grados respecto al tramo
//  anterior; positivo = se dobla en sentido horario). `null` = curva de reposo. `s` estira el
//  látigo entero (escala del primer tramo, la heredan los otros dos).
// ═════════════════════════════════════════════════════════════════════════════
type Bends = readonly [number | null, number | null, number | null];
interface WhipKey {
  t: number;
  b: Bends;
  ease?: EasingName;
  s?: number;
}

function whip(keys: readonly WhipKey[]): Record<'lash1' | 'lash2' | 'lash3', Key[]> {
  const out = { lash1: [] as Key[], lash2: [] as Key[], lash3: [] as Key[] };
  const names = ['lash1', 'lash2', 'lash3'] as const;
  for (const k of keys) {
    names.forEach((name, i) => {
      const bend = k.b[i] ?? REST_BEND[i];
      const key: Key = { t: k.t, rot: bend - REST_BEND[i] };
      if (k.ease) key.ease = k.ease;
      if (i === 0 && k.s !== undefined) key.s = k.s;
      out[name].push(key);
    });
  }
  return out;
}

// ═════════════════════════════════════════════════════════════════════════════
//  Clips. Valores = DESVIACIONES respecto al reposo; `ease` = curva con la que se LLEGA a la clave.
//  rot positivo = horario en pantalla (inclinarse hacia delante).
// ═════════════════════════════════════════════════════════════════════════════

/** Reposo altivo: contoneo de cadera, cabeza que se ladea y la punta del látigo que se enrosca sola. */
const idle: ClipDef = {
  duration: 2600,
  loop: true,
  tracks: {
    root: [
      { t: 0, rot: -1.2 },
      { t: 0.5, rot: 1.2, ease: 'inOutSine' },
      { t: 1, rot: -1.2, ease: 'inOutSine' },
    ],
    torso: [
      { t: 0, rot: 1.5 },
      { t: 0.5, rot: -1.5, ease: 'inOutSine' },
      { t: 1, rot: 1.5, ease: 'inOutSine' },
    ],
    head: [
      { t: 0, rot: -2 },
      { t: 0.35, rot: 3, ease: 'inOutSine' },
      { t: 1, rot: -2, ease: 'inOutSine' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: -6, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
    ...whip([
      { t: 0, b: [null, null, null] },
      { t: 0.3, b: [26, -54, -76], ease: 'inOutSine' },
      { t: 0.65, b: [18, -70, -44], ease: 'inOutSine' },
      { t: 1, b: [null, null, null], ease: 'inOutSine' },
    ]),
  },
};

/**
 * En guardia: postura de esgrima (se inclina, adelanta el pecho) con el brazo alzado y el látigo
 * serpenteando en el aire, listo para restallar. Bucle.
 */
const ready: ClipDef = {
  duration: 760,
  loop: true,
  tracks: {
    root: [
      { t: 0, y: 0, rot: 5 },
      { t: 0.5, y: -2.5, rot: 6, ease: 'inOutSine' },
      { t: 1, y: 0, rot: 5, ease: 'inOutSine' },
    ],
    torso: [{ t: 0, rot: 4 }],
    head: [{ t: 0, rot: -4, x: 1 }],
    armL: [{ t: 0, rot: -10 }],
    armR: [
      { t: 0, rot: -72 },
      { t: 0.5, rot: -80, ease: 'inOutSine' },
      { t: 1, rot: -72, ease: 'inOutSine' },
    ],
    weapon: [
      { t: 0, rot: -20 },
      { t: 0.5, rot: -8, ease: 'inOutSine' },
      { t: 1, rot: -20, ease: 'inOutSine' },
    ],
    ...whip([
      { t: 0, b: [40, 40, -30] },
      { t: 0.25, b: [10, 50, 40], ease: 'inOutSine' },
      { t: 0.5, b: [-10, 20, 50], ease: 'inOutSine' },
      { t: 0.75, b: [20, -20, 20], ease: 'inOutSine' },
      { t: 1, b: [40, 40, -30], ease: 'inOutSine' },
    ]),
    eye: [{ t: 0, sy: 0.75, sx: 1.08 }],
  },
};

/**
 * Acometida (dash): se lanza muy inclinada, casi rasante, con el brazo atrás y el látigo arrastrado
 * como una estela; la falda vibra. La coreografía repite el ciclo y pone el avance.
 */
const move: ClipDef = {
  duration: 260,
  loop: true,
  breath: 0,
  tracks: {
    root: [
      { t: 0, rot: 14, y: 0, sx: 1.04, sy: 0.97 },
      { t: 0.5, rot: 16, y: -3, sx: 0.98, sy: 1.03, ease: 'inOutSine' },
      { t: 1, rot: 14, y: 0, sx: 1.04, sy: 0.97, ease: 'inOutSine' },
    ],
    body: [
      { t: 0, sx: 1.06, rot: -4 },
      { t: 0.5, sx: 0.96, rot: -7, ease: 'inOutSine' },
      { t: 1, sx: 1.06, rot: -4, ease: 'inOutSine' },
    ],
    torso: [{ t: 0, rot: 4 }],
    head: [{ t: 0, rot: -6, x: 1 }],
    armL: [{ t: 0, rot: 18 }],
    armR: [
      { t: 0, rot: 34 },
      { t: 0.5, rot: 40, ease: 'inOutSine' },
      { t: 1, rot: 34, ease: 'inOutSine' },
    ],
    weapon: [{ t: 0, rot: 30 }],
    ...whip([
      { t: 0, b: [12, -8, -14] },
      { t: 0.5, b: [2, 8, 10], ease: 'inOutSine' },
      { t: 1, b: [12, -8, -14], ease: 'inOutSine' },
    ]),
    eye: [{ t: 0, sy: 0.8 }],
  },
  events: [{ t: 0.5, name: 'step' }],
};

/**
 * Latigazo. ANTICIPACIÓN (0–0.32): gira el talle hacia atrás y alza el brazo por encima de la corona;
 * el látigo queda colgando a la espalda. LANZAMIENTO (0.32–0.5): el brazo baja como un rayo y los
 * tramos llegan con retraso, uno detrás de otro. IMPACTO (0.5): el látigo se estira recto, se alarga y
 * la punta restalla hacia abajo. RECUPERACIÓN (0.6–1): el látigo vuelve enroscándose y ella se recompone.
 */
const attack: ClipDef = {
  duration: 440,
  breath: 0,
  look: 0.2,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0 },
      { t: 0.32, x: -6, rot: -9, ease: 'outCubic' },
      { t: 0.5, x: 9, rot: 13, ease: 'inCubic' },
      { t: 0.62, x: 7, rot: 9, ease: 'outQuad' },
      { t: 1, x: 0, rot: 0, ease: 'inOutCubic' },
    ],
    body: [
      { t: 0, sx: 1 },
      { t: 0.5, sx: 1.08, ease: 'inCubic' },
      { t: 1, sx: 1, ease: 'inOutCubic' },
    ],
    torso: [
      { t: 0, rot: 0 },
      { t: 0.32, rot: -10, ease: 'outCubic' },
      { t: 0.5, rot: 10, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    head: [
      { t: 0, rot: 0 },
      { t: 0.32, rot: -6, ease: 'outCubic' },
      { t: 0.5, rot: 6, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.32, rot: 20, ease: 'outCubic' },
      { t: 0.5, rot: -14, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.32, rot: -160, ease: 'outCubic' },
      { t: 0.44, rot: -95, ease: 'inQuad' },
      { t: 0.5, rot: -32, ease: 'outQuad' },
      { t: 0.62, rot: -24, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'outBack' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.32, rot: -30, ease: 'outCubic' },
      { t: 0.5, rot: -6, ease: 'inQuad' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    ...whip([
      { t: 0, b: [null, null, null] },
      // Cuelga a la espalda.
      { t: 0.32, b: [-60, -40, -30], ease: 'outCubic' },
      // Llega con retraso: se dobla hacia atrás mientras el brazo baja.
      { t: 0.44, b: [45, 40, 30], ease: 'inQuad' },
      // Restallido: recto, estirado, la punta cae hacia la víctima.
      { t: 0.5, b: [-4, 6, 24], s: 1.08, ease: 'outQuad' },
      { t: 0.58, b: [-8, 16, 60], s: 1.02, ease: 'outQuad' },
      // Vuelve enroscándose.
      { t: 0.78, b: [40, -80, -70], s: 1, ease: 'inOutQuad' },
      { t: 1, b: [null, null, null], ease: 'outBack' },
    ]),
    eye: [
      { t: 0, sy: 1 },
      { t: 0.32, sy: 0.5, ease: 'outCubic' },
      { t: 0.5, sy: 1.2, ease: 'inCubic' },
      { t: 1, sy: 1, ease: 'outQuad' },
    ],
  },
  events: [
    { t: 0.33, name: 'swing' },
    { t: 0.5, name: 'hit' },
  ],
};

/**
 * Canaliza: alza el látigo sobre la corona y lo hace girar en el aire (un lazo de plasma que va y
 * viene). La otra mano, en la cadera; mirada clavada al frente. Bucle.
 */
const cast: ClipDef = {
  duration: 900,
  loop: true,
  look: 0.3,
  tracks: {
    root: [
      { t: 0, y: 0, rot: -2 },
      { t: 0.5, y: -2, rot: -3, ease: 'inOutSine' },
      { t: 1, y: 0, rot: -2, ease: 'inOutSine' },
    ],
    torso: [{ t: 0, rot: -3 }],
    head: [{ t: 0, rot: -5 }],
    armR: [
      { t: 0, rot: -110 },
      { t: 0.5, rot: -118, ease: 'inOutSine' },
      { t: 1, rot: -110, ease: 'inOutSine' },
    ],
    weapon: [
      { t: 0, rot: -60 },
      { t: 0.25, rot: -30, ease: 'inOutSine' },
      { t: 0.5, rot: -60, ease: 'inOutSine' },
      { t: 0.75, rot: -90, ease: 'inOutSine' },
      { t: 1, rot: -60, ease: 'inOutSine' },
    ],
    ...whip([
      { t: 0, b: [40, 50, 50] },
      { t: 0.25, b: [50, 40, 30], ease: 'inOutSine' },
      { t: 0.5, b: [40, 50, 50], ease: 'inOutSine' },
      { t: 0.75, b: [30, 60, 60], ease: 'inOutSine' },
      { t: 1, b: [40, 50, 50], ease: 'inOutSine' },
    ]),
    eye: [{ t: 0, sy: 0.7, sx: 1.1 }],
  },
};

/** Encaja un golpe: el talle se dobla hacia atrás, la corona se le ladea y el látigo da un respingo. */
const hit: ClipDef = {
  duration: 300,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0 },
      { t: 0.16, x: -8, rot: -10, ease: 'outCubic' },
      { t: 0.55, x: -2, rot: 2, ease: 'inOutQuad' },
      { t: 1, x: 0, rot: 0, ease: 'inOutQuad' },
    ],
    torso: [
      { t: 0, rot: 0 },
      { t: 0.16, rot: -12, ease: 'outCubic' },
      { t: 0.55, rot: 3, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, rot: 0 },
      { t: 0.16, rot: -16, ease: 'outCubic' },
      { t: 0.55, rot: 6, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.16, rot: 40, ease: 'outCubic' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.16, rot: -40, ease: 'outCubic' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    ...whip([
      { t: 0, b: [null, null, null] },
      { t: 0.2, b: [60, -20, -20], ease: 'outCubic' },
      { t: 0.55, b: [0, -80, -70], ease: 'inOutQuad' },
      { t: 1, b: [null, null, null], ease: 'inOutQuad' },
    ]),
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.1, sy: 0.2, sx: 1.3, ease: 'outCubic' },
      { t: 0.6, sy: 0.2, sx: 1.3 },
      { t: 1, sy: 1, sx: 1, ease: 'outQuad' },
    ],
  },
};

/**
 * Muerte de duelista: un último giro sobre sí misma (pirueta: se voltea dos veces), la corona salta
 * por los aires, el látigo se suelta y cae lacio, y ella se desploma en una reverencia que se apaga.
 */
const die: ClipDef = {
  duration: 560,
  hold: true,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, sx: 1, sy: 1, y: 0, alpha: 1 },
      { t: 0.12, sx: -1, sy: 1.08, y: -6, ease: 'inOutQuad' },
      { t: 0.24, sx: 1, sy: 1.08, y: -6, ease: 'inOutQuad' },
      { t: 0.36, sx: -1, sy: 1, y: 0, ease: 'inOutQuad' },
      { t: 0.5, sx: 1, sy: 0.92, y: 0, ease: 'inOutQuad' },
      { t: 0.8, sx: 1.1, sy: 0.55, alpha: 1, ease: 'inQuad' },
      { t: 1, sx: 1.15, sy: 0.4, alpha: 0, ease: 'outQuad' },
    ],
    torso: [
      { t: 0.4, rot: 0 },
      { t: 0.8, rot: 40, ease: 'inQuad' },
    ],
    head: [
      { t: 0.4, rot: 0, y: 0 },
      { t: 0.8, rot: 30, y: 4, ease: 'inQuad' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: 60, ease: 'outQuad' },
      { t: 0.8, rot: 100, ease: 'inQuad' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: -110, ease: 'outQuad' },
      { t: 0.5, rot: -40, ease: 'inQuad' },
      { t: 0.8, rot: 30, ease: 'inQuad' },
    ],
    weapon: [
      { t: 0.4, alpha: 1, y: 0 },
      { t: 0.85, alpha: 0.5, y: 8, ease: 'inQuad' },
    ],
    ...whip([
      { t: 0, b: [null, null, null] },
      { t: 0.2, b: [80, 60, 40], ease: 'outQuad' },
      { t: 0.5, b: [-20, -60, -40], ease: 'inOutQuad' },
      { t: 0.8, b: [10, -20, 0], ease: 'outQuad' },
    ]),
    crest: [
      { t: 0, rot: 0 },
      { t: 0.24, rot: 30, ease: 'outQuad' },
      { t: 0.8, rot: -40, ease: 'inQuad' },
    ],
    eye: [
      { t: 0, alpha: 1 },
      { t: 0.06, alpha: 0.2 },
      { t: 0.1, alpha: 1 },
      { t: 0.16, alpha: 0.1 },
      { t: 0.3, alpha: 0 },
    ],
  },
  events: [
    { t: 0.12, name: 'swing' },
    { t: 0.5, name: 'pop' },
    { t: 1, name: 'gone' },
  ],
};

/** Celebra: pirueta completa (se voltea dos veces) con un saltito y un restallido triunfal en lo alto. */
const cheer: ClipDef = {
  duration: 820,
  breath: 0,
  tracks: {
    root: [
      { t: 0, y: 0, sx: 1, sy: 1 },
      { t: 0.1, y: 0, sx: 1.08, sy: 0.9, ease: 'outQuad' },
      { t: 0.25, y: -14, sx: -1, sy: 1.08, ease: 'outQuad' },
      { t: 0.4, y: -16, sx: 1, sy: 1.06, ease: 'inOutQuad' },
      { t: 0.55, y: 0, sx: 1.08, sy: 0.9, ease: 'inQuad' },
      { t: 0.7, y: 0, sx: 1, sy: 1, ease: 'outQuad' },
      { t: 1, y: 0, sx: 1, sy: 1 },
    ],
    torso: [
      { t: 0.5, rot: 0 },
      { t: 0.62, rot: -8, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0.5, rot: 0 },
      { t: 0.62, rot: -10, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.25, rot: 40, ease: 'outQuad' },
      { t: 0.55, rot: 0, ease: 'inQuad' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.25, rot: -125, ease: 'outBack' },
      { t: 0.62, rot: -135, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.25, rot: -40, ease: 'outQuad' },
      { t: 0.62, rot: -60 },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    ...whip([
      { t: 0, b: [null, null, null] },
      { t: 0.25, b: [60, 50, 40], ease: 'outQuad' },
      { t: 0.5, b: [-50, -40, -30], ease: 'inOutQuad' },
      // Restallido hacia el cielo.
      { t: 0.62, b: [0, 0, 20], s: 1.12, ease: 'outQuad' },
      { t: 0.72, b: [10, -20, -40], s: 1, ease: 'outQuad' },
      { t: 1, b: [null, null, null], ease: 'inOutQuad' },
    ]),
    eye: [
      { t: 0, sy: 1 },
      { t: 0.55, sy: 0.4, ease: 'outQuad' },
      { t: 0.8, sy: 0.4 },
      { t: 1, sy: 1 },
    ],
  },
  events: [
    { t: 0.1, name: 'swing' },
    { t: 0.55, name: 'land' },
    { t: 0.62, name: 'pop' },
  ],
};

/** Asustada: retrocede encogida con el brazo libre delante de la cara; el látigo tiembla pegado a la falda. Bucle. */
const scared: ClipDef = {
  duration: 440,
  loop: true,
  breath: 0.4,
  tracks: {
    root: [
      { t: 0, x: -3, rot: -6, sy: 0.94 },
      { t: 0.125, x: -1.6 },
      { t: 0.25, x: -3 },
      { t: 0.375, x: -1.6 },
      { t: 0.5, x: -3 },
      { t: 0.625, x: -1.6 },
      { t: 0.75, x: -3 },
      { t: 0.875, x: -1.6 },
      { t: 1, x: -3 },
    ],
    torso: [{ t: 0, rot: -8, y: 2 }],
    head: [
      { t: 0, rot: -10, y: 2 },
      { t: 0.5, rot: -7, y: 2 },
      { t: 1, rot: -10, y: 2 },
    ],
    armL: [{ t: 0, rot: 30 }],
    // El brazo del látigo, alzado delante de la cara como un escudo; el látigo cuelga temblando.
    armR: [
      { t: 0, rot: -100 },
      { t: 0.5, rot: -96 },
      { t: 1, rot: -100 },
    ],
    weapon: [
      { t: 0, rot: 100 },
      { t: 0.5, rot: 94 },
      { t: 1, rot: 100 },
    ],
    ...whip([
      { t: 0, b: [28, -4, -10] },
      { t: 0.5, b: [32, 4, -2] },
      { t: 1, b: [28, -4, -10] },
    ]),
    crest: [{ t: 0, rot: -18 }],
    eye: [
      { t: 0, sy: 1.35, sx: 1.15, x: 1.5 },
      { t: 0.5, sy: 1.35, sx: 1.15, x: -1 },
      { t: 1, sy: 1.35, sx: 1.15, x: 1.5 },
    ],
  },
};

/**
 * Inmovilizada: la punta del látigo se le ha quedado enganchada delante. Tira con todo el cuerpo hacia
 * atrás, el látigo se tensa recto… y de un tirón la devuelven. Bucle.
 */
const pinned: ClipDef = {
  duration: 860,
  loop: true,
  breath: 0.3,
  look: 0.3,
  tracks: {
    root: [
      { t: 0, x: 0, rot: -6 },
      { t: 0.3, x: -5, rot: -13, ease: 'outQuad' },
      { t: 0.42, x: 3, rot: 4, ease: 'inCubic' },
      { t: 0.55, x: 0, rot: -6, ease: 'outBack' },
      { t: 0.8, x: -4, rot: -11, ease: 'outQuad' },
      { t: 1, x: 0, rot: -6, ease: 'inOutQuad' },
    ],
    torso: [
      { t: 0, rot: -6 },
      { t: 0.3, rot: -12, ease: 'outQuad' },
      { t: 0.42, rot: 6, ease: 'inCubic' },
      { t: 1, rot: -6, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, rot: 6 },
      { t: 0.3, rot: 10, ease: 'outQuad' },
      { t: 0.42, rot: -6, ease: 'inCubic' },
      { t: 1, rot: 6, ease: 'inOutQuad' },
    ],
    armL: [{ t: 0, rot: 30 }],
    armR: [
      { t: 0, rot: -42 },
      { t: 0.3, rot: -30, ease: 'outQuad' },
      { t: 0.42, rot: -55, ease: 'inCubic' },
      { t: 1, rot: -42, ease: 'inOutQuad' },
    ],
    weapon: [{ t: 0, rot: -20 }],
    // Tensado: casi recto, y se comba cuando la devuelven.
    ...whip([
      { t: 0, b: [4, 4, 6], s: 1.05 },
      { t: 0.3, b: [0, 2, 2], s: 1.12, ease: 'outQuad' },
      { t: 0.42, b: [20, -30, 30], s: 1, ease: 'inCubic' },
      { t: 0.55, b: [4, 4, 6], s: 1.05, ease: 'outBack' },
      { t: 0.8, b: [1, 2, 3], s: 1.1, ease: 'outQuad' },
      { t: 1, b: [4, 4, 6], s: 1.05, ease: 'inOutQuad' },
    ]),
    eye: [
      { t: 0, sy: 0.45, sx: 1.15 },
      { t: 0.3, sy: 0.3, sx: 1.2 },
      { t: 0.42, sy: 1.2, sx: 1.1 },
      { t: 0.6, sy: 0.45, sx: 1.15 },
      { t: 1, sy: 0.45, sx: 1.15 },
    ],
  },
  events: [{ t: 0.42, name: 'step' }],
};

/** Derrota: hombros caídos, corona torcida, el látigo arrastrado por el suelo y un suspiro lento. Bucle. */
const sad: ClipDef = {
  duration: 2800,
  loop: true,
  breath: 0.5,
  look: 0.15,
  tracks: {
    root: [
      { t: 0, sy: 0.96 },
      { t: 0.45, sy: 0.98, ease: 'inOutSine' },
      { t: 0.62, sy: 0.94, ease: 'inOutSine' },
      { t: 1, sy: 0.96, ease: 'inOutSine' },
    ],
    torso: [{ t: 0, rot: 8, y: 2 }],
    head: [
      { t: 0, rot: 18, y: 3 },
      { t: 0.45, rot: 14, y: 2, ease: 'inOutSine' },
      { t: 0.62, rot: 21, y: 4, ease: 'inOutSine' },
      { t: 1, rot: 18, y: 3, ease: 'inOutSine' },
    ],
    armL: [{ t: 0, rot: -30 }],
    armR: [{ t: 0, rot: 18 }],
    weapon: [{ t: 0, rot: 26 }],
    // El látigo, tirado por el suelo delante de ella.
    ...whip([
      { t: 0, b: [-5, -30, -60] },
      { t: 0.5, b: [-7, -28, -56], ease: 'inOutSine' },
      { t: 1, b: [-5, -30, -60], ease: 'inOutSine' },
    ]),
    crest: [
      { t: 0, rot: -30 },
      { t: 0.5, rot: -34, ease: 'inOutSine' },
      { t: 1, rot: -30, ease: 'inOutSine' },
    ],
    eye: [{ t: 0, sy: 0.4, y: 2 }],
  },
};

/**
 * Aparición: cae del cielo como un rayo (fina y estirada), se planta de golpe, se recompone y
 * remata con un latigazo al aire.
 */
const spawn: ClipDef = {
  duration: 560,
  breath: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, y: -70, sx: 0.15, sy: 1.6, alpha: 0 },
      { t: 0.08, alpha: 1 },
      { t: 0.26, y: 0, sx: 0.35, sy: 1.5, ease: 'inQuad' },
      { t: 0.38, y: 0, sx: 1.22, sy: 0.78, ease: 'outQuad' },
      { t: 0.56, y: -4, sx: 0.95, sy: 1.06, ease: 'outQuad' },
      { t: 0.72, y: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
      { t: 1, y: 0, sx: 1, sy: 1 },
    ],
    armR: [
      { t: 0.38, rot: 0 },
      { t: 0.6, rot: -120, ease: 'outQuad' },
      { t: 0.78, rot: -50, ease: 'inQuad' },
      { t: 1, rot: 0, ease: 'outBack' },
    ],
    ...whip([
      { t: 0.38, b: [null, null, null] },
      { t: 0.6, b: [-50, -40, -30], ease: 'outQuad' },
      { t: 0.78, b: [0, 0, 30], s: 1.1, ease: 'inQuad' },
      { t: 1, b: [null, null, null], ease: 'outBack' },
    ]),
    eye: [
      { t: 0, sy: 0.1 },
      { t: 0.4, sy: 0.1 },
      { t: 0.56, sy: 1.3, ease: 'outBack' },
      { t: 0.75, sy: 1, ease: 'inOutQuad' },
    ],
  },
  events: [
    { t: 0, name: 'pop' },
    { t: 0.27, name: 'land' },
    { t: 0.6, name: 'swing' },
  ],
};

export const QUEEN_RIG: RigDef = {
  id: 'centella',
  piece: 'q',
  height: 121,
  bones,
  proc: {
    breath: {
      period: 2400,
      bones: {
        torso: { y: -0.8, rot: -0.6 },
        body: { sx: 0.015 },
        head: { y: -0.5 },
        armR: { rot: -1.5, phase: 0.08 },
        armL: { rot: 1.2, phase: 0.08 },
        lash1: { rot: 2.5, phase: 0.15 },
        lash2: { rot: 4, phase: 0.3 },
        lash3: { rot: 6, phase: 0.45 },
        crest: { rot: 3, phase: 0.2 },
      },
    },
    blink: { bones: ['eye'], every: [2200, 5200] },
    look: { eye: { x: 2.4, y: 1.4 }, head: { x: 0.8, rot: 3 } },
    sway: {
      crest: { amount: -7, lift: -3, stiffness: 140, damping: 7, max: 35 },
      lash1: { amount: -5, lift: 2, stiffness: 120, damping: 6, max: 30 },
      lash2: { amount: -4, lift: 2, stiffness: 150, damping: 6, max: 30 },
      lash3: { amount: -4, lift: 2, stiffness: 180, damping: 6, max: 30 },
    },
  },
  anchors: {
    weapon: { bone: 'lash3', x: TIP[0], y: TIP[1] },
    center: { bone: 'torso', x: 1, y: -56 },
    top: { bone: 'head', x: 1, y: -122 },
  },
  clips: { idle, ready, move, attack, cast, hit, die, cheer, scared, pinned, sad, spawn },
};

/** Para pruebas: posición de la punta del látigo en reposo y rumbos de los tramos. */
export const QUEEN_WHIP = { hand: HAND, joints: J as readonly P[], dirs: DIRS as readonly number[] };
