/**
 * MONARCA — el rey. Soberano: grande, solemne y de paso corto. Empuña un MANDOBLE REAL.
 *
 * Idea: todo lo contrario de la dama. Ancho de hombros (hombreras de metal), barril de pecho con
 * cinturón, túnica recta hasta un aro de base muy ancho y una capa pesada que cae hasta el suelo.
 * Yelmo con barba de metal en punta, corona de tres puntas y la CRUZ encima: es lo que antes se lee
 * en el tablero. En reposo apoya las dos manos en el pomo del mandoble, clavado de punta delante de él.
 * Todo en él es lento: anticipa mucho, pega una vez y pesa al caer. Su muerte es el final de la
 * partida: se le doblan las rodillas, se hunde sobre la espada y la corona rueda por el suelo.
 *
 * Coordenadas: casilla 100 × 100, pies en (0, 0), Y hacia abajo. Mira a la derecha.
 *   root (0,0) ─┬─ cape           capa (detrás; inercia)
 *               ├─ legL / legR    botas bajo la túnica
 *               ├─ armL           hombrera y brazo de atrás
 *               ├─ body           túnica + cinturón + aro de la base (respira)
 *               ├─ head ─┬─ eye   ojos tras la ranura del yelmo
 *               │        └─ crown corona con la cruz (se puede caer)
 *               └─ armR ─── weapon  brazo de delante y mandoble (pivote en la empuñadura). La mano de
 *                                   atrás va en el propio mandoble, siempre sobre el puño.
 */
import { easing } from '../time/easing';
import type { ClipDef, Key, RigDef } from '../rig/types';
import { capsule, circle, ellipse, poly, rrect } from '../rig/paths';

type P = readonly [number, number];

const SHOULDER_R: P = [20, -72];
const GRIP: P = [34, -54];
const NECK: P = [0, -78];
const CROWN_BASE: P = [0, -101];
const BLADE_TIP: P = [34, -3];

const bones: RigDef['bones'] = [
  // ── Capa: cae hasta el suelo por detrás, con ribete de neón ──────────────
  {
    name: 'cape',
    pivot: [-6, -78],
    z: 0,
    shapes: [{ d: 'M-22 -80C-34 -66 -39 -38 -38 -10L-10 -10L2 -80Z', fill: 'bodyDark', stroke: 'accent', lineWidth: 2.2 }],
  },

  // ── Botas (asoman bajo la túnica) ────────────────────────────────────────
  { name: 'legL', pivot: [-12, -8], z: 0.5, shapes: [{ d: rrect(-22, -10, 17, 10, 4.5), fill: 'visor' }] },
  { name: 'legR', pivot: [13, -8], z: 0.5, shapes: [{ d: rrect(5, -10, 19, 10, 4.5), fill: 'visor' }] },

  // ── Brazo de atrás: hombrera y brazo que cuelga ──────────────────────────
  {
    name: 'armL',
    pivot: [-22, -74],
    z: 1,
    shapes: [
      { d: capsule(-27, -68, -29, -48, 5), fill: 'bodyDark', stroke: 'line', lineWidth: 2 },
      { d: ellipse(-24, -72, 11, 9, -10), fill: 'metal', stroke: 'line' },
    ],
  },

  // ── Túnica: barril de pecho, cinturón y el aro ancho de la base ──────────
  {
    name: 'body',
    pivot: [0, -14],
    z: 2,
    shapes: [
      {
        d: 'M-24 -78C-30 -64 -27 -50 -23 -42C-27 -32 -31 -22 -32 -16L32 -16C31 -22 27 -32 23 -42C27 -50 30 -64 24 -78Z',
        fill: 'body',
        stroke: 'line',
      },
      // Sombra propia en el lado de la espalda.
      { d: 'M-24 -78C-30 -64 -27 -50 -23 -42C-27 -32 -31 -22 -32 -16L-15 -16C-14 -30 -12 -50 -10 -78Z', fill: 'bodyDark', rim: false },
      { d: rrect(-24, -46, 48, 7, 3), fill: 'metal', stroke: 'line', lineWidth: 2 },
      // Emblema del pecho.
      { d: poly([[5, -64], [10, -57.5], [5, -51], [0, -57.5]]), fill: 'accent', rim: false },
      { d: rrect(-35, -21, 70, 12, 6), fill: 'bodyDark', stroke: 'line' },
    ],
    halos: [{ x: 5, y: -57.5, r: 12, alpha: 0.45 }],
  },

  // ── Yelmo con barba de metal ─────────────────────────────────────────────
  {
    name: 'head',
    pivot: NECK,
    z: 8,
    shapes: [
      { d: 'M-18 -88C-18 -106 18 -106 18 -88L18 -82C18 -77 12 -75 0 -75C-12 -75 -18 -77 -18 -82Z', fill: 'body', stroke: 'line' },
      // Ranura del visor: estrecha y severa.
      { d: rrect(-2, -94, 22, 8.5, 4), fill: 'visor', stroke: 'line', lineWidth: 1.6, rim: false },
      // Barba en punta (en el lado de delante, tres cuartos).
      { d: 'M-6 -84L21 -84C21 -74 16 -66 8 -61C3 -66 -4 -74 -6 -84Z', fill: 'metal', stroke: 'line' },
    ],
  },
  {
    name: 'eye',
    parent: 'head',
    pivot: [9.5, -89.5],
    z: 9,
    shapes: [{ d: rrect(1.5, -92, 7, 5, 2) + rrect(11.5, -92, 7, 5, 2), fill: 'accent', rim: false }],
    halos: [{ x: 9.5, y: -89.5, r: 13, alpha: 0.55 }],
  },

  // ── Corona de tres puntas con la cruz ────────────────────────────────────
  {
    name: 'crown',
    parent: 'head',
    pivot: CROWN_BASE,
    z: 8.5,
    shapes: [
      { d: rrect(-3.5, -131, 7, 20, 2) + rrect(-9.5, -126, 19, 6.5, 2), fill: 'metal', stroke: 'line', lineWidth: 2 },
      { d: poly([[-19, -98], [-21, -114], [-11, -106], [0, -117], [11, -106], [21, -114], [19, -98]]), fill: 'metal', stroke: 'line' },
      { d: circle(0, -104, 3.4), fill: 'accent', rim: false },
    ],
  },

  // ── Brazo de delante y mandoble ──────────────────────────────────────────
  {
    name: 'armR',
    pivot: SHOULDER_R,
    z: 7,
    shapes: [
      { d: capsule(21, -70, 32, -57, 5.5) + circle(GRIP[0], GRIP[1], 7), fill: 'body', stroke: 'line', lineWidth: 2 },
      { d: ellipse(23, -71, 9.5, 8, 20), fill: 'metal', stroke: 'line' },
    ],
  },
  {
    name: 'weapon',
    parent: 'armR',
    pivot: GRIP,
    z: 6,
    shapes: [
      { d: poly([[29.5, -46], [38.5, -46], [38.5, -13], [BLADE_TIP[0], BLADE_TIP[1]], [29.5, -13]]), fill: 'metal', stroke: 'line', lineWidth: 2 },
      { d: 'M34 -42L34 -15', stroke: 'accent', lineWidth: 2.6 },
      { d: rrect(21, -50, 26, 6.5, 3), fill: 'bodyDark', stroke: 'line', lineWidth: 2 },
      { d: rrect(31.5, -70, 5, 18, 2), fill: 'bodyDark' },
      // Mano de atrás, sobre el puño.
      { d: circle(34, -63, 6.5), fill: 'body', stroke: 'line', lineWidth: 2 },
      // Pomo con gema.
      { d: circle(34, -71.5, 4.6), fill: 'accent', stroke: 'line', lineWidth: 1.6 },
    ],
    halos: [{ x: 34, y: -71.5, r: 13, alpha: 0.6 }],
  },
];

// ═════════════════════════════════════════════════════════════════════════════
//  Ayuda para soltar un hueso de su padre: dada la trayectoria que debe seguir EN EL RIG (pivote y
//  giro absolutos), calcula las claves locales que la producen aunque el padre se mueva. Se usa
//  para que la corona caiga y ruede por el suelo mientras la cabeza se hunde.
// ═════════════════════════════════════════════════════════════════════════════
type Channel = 'x' | 'y' | 'rot';

/** Valor de un canal en t, con la misma regla que los clips: se llega a cada clave con su `ease`. */
function sample(keys: readonly Key[], ch: Channel, t: number): number {
  let prev: Key | undefined;
  for (const k of keys) {
    const v = k[ch];
    if (v === undefined) continue;
    if (k.t >= t) {
      if (!prev) return v;
      const p = prev[ch] as number;
      const u = (t - prev.t) / (k.t - prev.t || 1);
      return p + (v - p) * easing(k.ease)(u);
    }
    prev = k;
  }
  return prev ? (prev[ch] as number) : 0;
}

interface WorldKey {
  t: number;
  x: number;
  y: number;
  rot: number;
  ease?: Key['ease'];
}

function rotate(x: number, y: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
}

/**
 * Claves locales de la corona (hija de head, hija de root) para que su pivote recorra `path` (pivote
 * absoluto y giro absoluto), muestreando cada `dt` entre el primer y el último instante de `path`.
 * Ni root ni head deben escalar en ese tramo.
 */
function crownFollow(root: readonly Key[], head: readonly Key[], path: readonly WorldKey[], dt: number): Key[] {
  const out: Key[] = [];
  const t0 = path[0].t;
  const t1 = path[path.length - 1].t;
  const n = Math.max(1, Math.round((t1 - t0) / dt));
  const wx = path.map((k) => ({ t: k.t, x: k.x, ease: k.ease }));
  const wy = path.map((k) => ({ t: k.t, y: k.y, ease: k.ease }));
  const wr = path.map((k) => ({ t: k.t, rot: k.rot, ease: k.ease }));
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    const rr = sample(root, 'rot', t);
    // Cabeza en el rig: pivote = root(rest + desvío) y giro acumulado.
    const [hx, hy] = rotate(NECK[0] + sample(head, 'x', t), NECK[1] + sample(head, 'y', t), rr);
    const headX = hx + sample(root, 'x', t);
    const headY = hy + sample(root, 'y', t);
    const headRot = rr + sample(head, 'rot', t);
    // Del rig al espacio de la cabeza, y se le resta la posición de reposo de la corona.
    const [lx, ly] = rotate(sample(wx, 'x', t) - headX, sample(wy, 'y', t) - headY, -headRot);
    out.push({
      t: Math.round(t * 1000) / 1000,
      x: lx - (CROWN_BASE[0] - NECK[0]),
      y: ly - (CROWN_BASE[1] - NECK[1]),
      rot: sample(wr, 'rot', t) - headRot,
    });
  }
  return out;
}

// ═════════════════════════════════════════════════════════════════════════════
//  Clips. Valores = DESVIACIONES respecto al reposo; `ease` = curva con la que se LLEGA a la clave.
//  rot positivo = horario en pantalla (inclinarse hacia delante). Mandoble en reposo: de punta,
//  hacia abajo. weapon + armR = −90 lo pone horizontal hacia delante; −180, de punta hacia arriba.
// ═════════════════════════════════════════════════════════════════════════════

/** Reposo: apoyado en el mandoble, respira hondo y despacio; la capa ondea y la cabeza asiente apenas. */
const idle: ClipDef = {
  duration: 3600,
  loop: true,
  tracks: {
    root: [
      { t: 0, rot: -0.6 },
      { t: 0.5, rot: 0.6, ease: 'inOutSine' },
      { t: 1, rot: -0.6, ease: 'inOutSine' },
    ],
    head: [
      { t: 0, rot: 0, y: 0 },
      { t: 0.4, rot: 2.5, y: 0.6, ease: 'inOutSine' },
      { t: 1, rot: 0, y: 0, ease: 'inOutSine' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.5, rot: -2.5, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
    cape: [
      { t: 0, rot: 0 },
      { t: 0.55, rot: 2.5, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutSine' },
    ],
  },
};

/** En guardia: arranca el mandoble del suelo y lo cruza delante en diagonal, punta arriba. Sin prisa. */
const ready: ClipDef = {
  duration: 1500,
  loop: true,
  tracks: {
    root: [
      { t: 0, rot: -2, y: 0 },
      { t: 0.5, rot: -1, y: 1, ease: 'inOutSine' },
      { t: 1, rot: -2, y: 0, ease: 'inOutSine' },
    ],
    body: [{ t: 0, rot: -2 }],
    head: [{ t: 0, rot: 3, x: 1 }],
    armL: [{ t: 0, rot: -12 }],
    armR: [
      { t: 0, rot: -30 },
      { t: 0.5, rot: -34, ease: 'inOutSine' },
      { t: 1, rot: -30, ease: 'inOutSine' },
    ],
    weapon: [
      { t: 0, rot: -110 },
      { t: 0.5, rot: -106, ease: 'inOutSine' },
      { t: 1, rot: -110, ease: 'inOutSine' },
    ],
    eye: [{ t: 0, sy: 0.7 }],
  },
};

/**
 * Paso solemne: dos zancadas cortas por ciclo, el cuerpo cae con peso en cada pisada y se mece a los
 * lados; el mandoble va levantado del suelo, de punta. La coreografía pone el avance.
 */
const move: ClipDef = {
  duration: 720,
  loop: true,
  breath: 0.3,
  tracks: {
    root: [
      { t: 0, y: 0, rot: 1.5, sy: 0.97 },
      { t: 0.25, y: -3, rot: 0, sy: 1.01, ease: 'outQuad' },
      { t: 0.5, y: 0, rot: -1.5, sy: 0.97, ease: 'inQuad' },
      { t: 0.75, y: -3, rot: 0, sy: 1.01, ease: 'outQuad' },
      { t: 1, y: 0, rot: 1.5, sy: 0.97, ease: 'inQuad' },
    ],
    legL: [
      { t: 0, x: -4, y: 0 },
      { t: 0.25, x: 0, y: -3, ease: 'outQuad' },
      { t: 0.5, x: 4, y: 0, ease: 'inQuad' },
      { t: 1, x: -4, y: 0, ease: 'inOutSine' },
    ],
    legR: [
      { t: 0, x: 4, y: 0 },
      { t: 0.5, x: -4, y: 0, ease: 'inOutSine' },
      { t: 0.75, x: 0, y: -3, ease: 'outQuad' },
      { t: 1, x: 4, y: 0, ease: 'inQuad' },
    ],
    body: [{ t: 0, rot: 3 }],
    head: [
      { t: 0, y: 1.5 },
      { t: 0.25, y: -0.5, ease: 'outQuad' },
      { t: 0.5, y: 1.5, ease: 'inQuad' },
      { t: 0.75, y: -0.5, ease: 'outQuad' },
      { t: 1, y: 1.5, ease: 'inQuad' },
    ],
    armR: [{ t: 0, rot: -10 }],
    weapon: [
      { t: 0, rot: -14 },
      { t: 0.5, rot: -10, ease: 'inOutSine' },
      { t: 1, rot: -14, ease: 'inOutSine' },
    ],
    armL: [
      { t: 0, rot: 6 },
      { t: 0.5, rot: -6, ease: 'inOutSine' },
      { t: 1, rot: 6, ease: 'inOutSine' },
    ],
  },
  events: [
    { t: 0.02, name: 'step' },
    { t: 0.52, name: 'step' },
  ],
};

/**
 * Tajo de mandoble. ANTICIPACIÓN larga (0–0.29): clava los pies, alza el mandoble por encima de la
 * corona y se echa atrás; un instante de suspense arriba (0.29–0.33). GOLPE (0.33–0.4): lo deja caer
 * con todo su peso hasta el suelo, delante. RECUPERACIÓN (0.4–1), larga y pesada: el golpe tiene que
 * llegar pronto (las capturas duran ≤ 650 ms en total) y la solemnidad se queda en la vuelta: lo saca despacio y vuelve a apoyarse.
 */
const attack: ClipDef = {
  duration: 520,
  breath: 0,
  look: 0.2,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0, sy: 1 },
      { t: 0.1, x: 0, rot: -1, sy: 0.96, ease: 'outQuad' },
      { t: 0.29, x: -4, rot: -7, sy: 1.04, ease: 'inOutCubic' },
      { t: 0.33, x: -5, rot: -8, sy: 1.05, ease: 'outQuad' },
      { t: 0.4, x: 10, rot: 12, sy: 0.9, ease: 'inCubic' },
      { t: 0.52, x: 9, rot: 10, sy: 0.97, ease: 'outQuad' },
      { t: 1, x: 0, rot: 0, sy: 1, ease: 'inOutCubic' },
    ],
    body: [
      { t: 0, rot: 0 },
      { t: 0.29, rot: -4, ease: 'inOutCubic' },
      { t: 0.4, rot: 6, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    head: [
      { t: 0, rot: 0 },
      { t: 0.29, rot: -8, ease: 'inOutCubic' },
      { t: 0.4, rot: 8, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    crown: [
      { t: 0.33, rot: 0 },
      { t: 0.45, rot: 6, ease: 'outQuad' },
      { t: 0.72, rot: -3, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    cape: [
      { t: 0, rot: 0 },
      { t: 0.29, rot: 6, ease: 'inOutCubic' },
      { t: 0.42, rot: -10, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.29, rot: -40, ease: 'inOutCubic' },
      { t: 0.4, rot: -10, ease: 'inCubic' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.1, rot: 6, ease: 'outQuad' },
      { t: 0.29, rot: -132, ease: 'inOutCubic' },
      { t: 0.33, rot: -136, ease: 'outQuad' },
      { t: 0.4, rot: -12, ease: 'inCubic' },
      { t: 0.52, rot: -10, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.1, rot: 4, ease: 'outQuad' },
      { t: 0.29, rot: -108, ease: 'inOutCubic' },
      { t: 0.33, rot: -112, ease: 'outQuad' },
      { t: 0.4, rot: -33, ease: 'inCubic' },
      { t: 0.52, rot: -36, ease: 'outQuad' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    eye: [
      { t: 0, sy: 1 },
      { t: 0.29, sy: 0.55, ease: 'inOutCubic' },
      { t: 0.4, sy: 1.25, ease: 'inCubic' },
      { t: 1, sy: 1, ease: 'outQuad' },
    ],
  },
  events: [
    { t: 0.33, name: 'swing' },
    { t: 0.4, name: 'hit' },
    { t: 0.4, name: 'land' },
  ],
};

/** Decreto real: alza el mandoble de punta delante del yelmo, como un juramento; la gema del pomo late. Bucle. */
const cast: ClipDef = {
  duration: 1600,
  loop: true,
  look: 0.3,
  tracks: {
    root: [
      { t: 0, rot: -2 },
      { t: 0.5, rot: -3, ease: 'inOutSine' },
      { t: 1, rot: -2, ease: 'inOutSine' },
    ],
    head: [{ t: 0, rot: -5 }],
    armL: [{ t: 0, rot: -8 }],
    armR: [
      { t: 0, rot: -58 },
      { t: 0.5, rot: -62, ease: 'inOutSine' },
      { t: 1, rot: -58, ease: 'inOutSine' },
    ],
    weapon: [
      { t: 0, rot: -122, s: 1 },
      { t: 0.5, rot: -118, s: 1.05, ease: 'inOutSine' },
      { t: 1, rot: -122, s: 1, ease: 'inOutSine' },
    ],
    eye: [{ t: 0, sy: 0.65, sx: 1.05 }],
  },
};

/** Encaja un golpe: se tambalea hacia atrás con todo su peso; la corona se le ladea y tarda en asentarse. */
const hit: ClipDef = {
  duration: 480,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, x: 0, rot: 0 },
      { t: 0.15, x: -5, rot: -7, ease: 'outCubic' },
      { t: 0.6, x: -1, rot: 1.5, ease: 'inOutQuad' },
      { t: 1, x: 0, rot: 0, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: -12, ease: 'outCubic' },
      { t: 0.6, rot: 3, ease: 'inOutQuad' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    crown: [
      { t: 0, rot: 0, x: 0 },
      { t: 0.22, rot: -16, x: -2, ease: 'outCubic' },
      { t: 0.45, rot: 9, x: 1, ease: 'inOutQuad' },
      { t: 0.7, rot: -4, x: 0, ease: 'inOutQuad' },
      { t: 1, rot: 0, x: 0, ease: 'inOutQuad' },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.15, rot: -14, ease: 'outCubic' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    weapon: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: 10, ease: 'outCubic' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    cape: [
      { t: 0, rot: 0 },
      { t: 0.2, rot: 10, ease: 'outCubic' },
      { t: 1, rot: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 1, sx: 1 },
      { t: 0.1, sy: 0.25, sx: 1.25, ease: 'outCubic' },
      { t: 0.55, sy: 0.25, sx: 1.25 },
      { t: 1, sy: 1, sx: 1, ease: 'outQuad' },
    ],
  },
};

// ── La caída del rey ─────────────────────────────────────────────────────────
// Encaja el golpe, se tambalea, se le doblan las rodillas (la túnica se hunde) y se derrumba sobre
// el mandoble con la cabeza gacha. La corona resbala, cae delante, rebota y se queda ladeada en el suelo.
const DIE_ROOT: Key[] = [
  { t: 0, x: 0, rot: 0 },
  { t: 0.08, x: -4, rot: -7, ease: 'outCubic' },
  { t: 0.2, x: -1, rot: 3, ease: 'inOutQuad' },
  { t: 0.3, x: -2, rot: -2, ease: 'inOutQuad' },
  { t: 0.42, x: 0, rot: 2, ease: 'inOutQuad' },
  { t: 0.62, x: 2, rot: 5, ease: 'inCubic' },
  { t: 1, x: 2, rot: 5 },
];
const DIE_HEAD: Key[] = [
  { t: 0, x: 0, y: 0, rot: 0 },
  { t: 0.08, x: 0, y: 0, rot: -12, ease: 'outCubic' },
  { t: 0.3, x: 0, y: 2, rot: 4, ease: 'inOutQuad' },
  { t: 0.42, x: 1, y: 10, rot: 12, ease: 'inCubic' },
  { t: 0.48, x: 1, y: 8, rot: 10, ease: 'outQuad' },
  { t: 0.62, x: 4, y: 22, rot: 30, ease: 'inCubic' },
  { t: 0.68, x: 4, y: 20, rot: 27, ease: 'outQuad' },
  { t: 0.76, x: 4, y: 22, rot: 30, ease: 'inQuad' },
  { t: 1, x: 4, y: 22, rot: 30 },
];
const DIE_CROWN: WorldKey[] = [
  // Instante en que se suelta: la misma pose que tiene encima de la cabeza (t = 0.5).
  { t: 0.5, ...((): { x: number; y: number; rot: number } => {
    const rr = sample(DIE_ROOT, 'rot', 0.5);
    const hr = rr + sample(DIE_HEAD, 'rot', 0.5);
    const [hx, hy] = rotate(NECK[0] + sample(DIE_HEAD, 'x', 0.5), NECK[1] + sample(DIE_HEAD, 'y', 0.5), rr);
    const [cx, cy] = rotate(CROWN_BASE[0] - NECK[0], CROWN_BASE[1] - NECK[1], hr);
    return { x: hx + sample(DIE_ROOT, 'x', 0.5) + cx, y: hy + sample(DIE_ROOT, 'y', 0.5) + cy, rot: hr };
  })() },
  // Resbala hacia delante, dando la vuelta…
  { t: 0.6, x: 40, y: -62, rot: 55, ease: 'outQuad' },
  // …cae al suelo de canto…
  { t: 0.7, x: 50, y: -4, rot: 40, ease: 'inQuad' },
  // …rebota y se balancea hasta quedarse ladeada.
  { t: 0.78, x: 52, y: -10, rot: -14, ease: 'outQuad' },
  { t: 0.84, x: 53, y: -4, rot: 16, ease: 'inQuad' },
  { t: 0.91, x: 53, y: -4, rot: 4, ease: 'inOutQuad' },
  { t: 1, x: 53, y: -4, rot: 12, ease: 'inOutQuad' },
];

const die: ClipDef = {
  duration: 1600,
  hold: true,
  breath: 0,
  look: 0,
  blink: false,
  tracks: {
    root: DIE_ROOT,
    head: DIE_HEAD,
    crown: [
      { t: 0, rot: 0 },
      { t: 0.12, rot: -10, ease: 'outCubic' },
      { t: 0.3, rot: 6, ease: 'inOutQuad' },
      { t: 0.42, rot: 10, x: 2, ease: 'inOutQuad' },
      ...crownFollow(DIE_ROOT, DIE_HEAD, DIE_CROWN, 0.02),
    ],
    // Se le doblan las rodillas en dos golpes: la túnica se aplasta sobre el aro.
    body: [
      { t: 0, y: 0, sy: 1, rot: 0 },
      { t: 0.08, rot: -4, ease: 'outCubic' },
      { t: 0.3, y: 0, sy: 1, rot: 0, ease: 'inOutQuad' },
      { t: 0.42, y: 6, sy: 0.9, rot: 3, ease: 'inCubic' },
      { t: 0.48, y: 5, sy: 0.92, ease: 'outQuad' },
      { t: 0.62, y: 10, sy: 0.78, rot: 8, ease: 'inCubic' },
      { t: 0.68, y: 9, sy: 0.8, ease: 'outQuad' },
      { t: 0.76, y: 10, sy: 0.78, ease: 'inQuad' },
    ],
    cape: [
      { t: 0, y: 0, rot: 0 },
      { t: 0.1, rot: 12, ease: 'outCubic' },
      { t: 0.42, y: 8, rot: -4, ease: 'inCubic' },
      { t: 0.62, y: 18, rot: 6, ease: 'inCubic' },
      { t: 0.76, y: 18, rot: 3, ease: 'inQuad' },
    ],
    armL: [
      { t: 0.3, y: 0, rot: 0 },
      { t: 0.42, y: 9, rot: 8, ease: 'inCubic' },
      { t: 0.62, y: 18, rot: 20, ease: 'inCubic' },
    ],
    // Las manos resbalan por el puño hasta la guarda: el mandoble sigue clavado.
    armR: [
      { t: 0, y: 0, rot: 0 },
      { t: 0.08, y: 0, rot: -10, ease: 'outCubic' },
      { t: 0.3, y: 2, rot: 2, ease: 'inOutQuad' },
      { t: 0.42, y: 10, rot: 6, ease: 'inCubic' },
      { t: 0.62, y: 18, rot: 4, ease: 'inCubic' },
    ],
    weapon: [
      { t: 0, y: 0, rot: 0 },
      { t: 0.08, y: 0, rot: 10, ease: 'outCubic' },
      { t: 0.3, y: -2, rot: -2, ease: 'inOutQuad' },
      { t: 0.42, y: -7, rot: -6, ease: 'inCubic' },
      { t: 0.62, y: -11, rot: -8, ease: 'inCubic' },
    ],
    legL: [
      { t: 0.3, sy: 1 },
      { t: 0.62, sy: 0.6, ease: 'inCubic' },
    ],
    legR: [
      { t: 0.3, sy: 1 },
      { t: 0.62, sy: 0.6, ease: 'inCubic' },
    ],
    eye: [
      { t: 0, alpha: 1, sy: 1 },
      { t: 0.08, sy: 0.25, ease: 'outCubic' },
      { t: 0.3, sy: 0.8 },
      { t: 0.5, alpha: 1, sy: 0.6 },
      { t: 0.55, alpha: 0.2 },
      { t: 0.6, alpha: 0.8 },
      { t: 0.66, alpha: 0.1 },
      { t: 0.72, alpha: 0.5 },
      { t: 0.8, alpha: 0, sy: 0.4 },
    ],
  },
  events: [
    { t: 0.42, name: 'step' },
    { t: 0.62, name: 'land' },
    { t: 0.7, name: 'step' },
    { t: 0.84, name: 'step' },
    { t: 1, name: 'gone' },
  ],
};

/** Celebra a lo grande pero sin perder la compostura: alza el mandoble al cielo y da un saltito pesado. */
const cheer: ClipDef = {
  duration: 1100,
  breath: 0,
  tracks: {
    root: [
      { t: 0, y: 0, sx: 1, sy: 1 },
      { t: 0.18, y: 0, sx: 1.06, sy: 0.92, ease: 'outQuad' },
      { t: 0.36, y: -9, sx: 0.97, sy: 1.05, ease: 'outQuad' },
      { t: 0.5, y: 0, sx: 1.08, sy: 0.9, ease: 'inQuad' },
      { t: 0.62, y: 0, sx: 1, sy: 1, ease: 'outQuad' },
      { t: 1, y: 0, sx: 1, sy: 1 },
    ],
    armR: [
      { t: 0, rot: 0 },
      { t: 0.18, rot: 8, ease: 'outQuad' },
      { t: 0.36, rot: -150, ease: 'outBack' },
      { t: 0.8, rot: -146, ease: 'inOutSine' },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    weapon: [
      { t: 0, rot: 0, s: 1 },
      { t: 0.18, rot: 4, ease: 'outQuad' },
      { t: 0.36, rot: -30, s: 1.08, ease: 'outBack' },
      { t: 0.8, rot: -34, s: 1.05, ease: 'inOutSine' },
      { t: 1, rot: 0, s: 1, ease: 'inOutCubic' },
    ],
    armL: [
      { t: 0, rot: 0 },
      { t: 0.36, rot: -50, ease: 'outBack' },
      { t: 0.8, rot: -46 },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    head: [
      { t: 0, rot: 0 },
      { t: 0.36, rot: -9, ease: 'outQuad' },
      { t: 0.5, rot: -5, ease: 'inQuad' },
      { t: 0.8, rot: -8 },
      { t: 1, rot: 0, ease: 'inOutCubic' },
    ],
    crown: [
      { t: 0.36, y: 0, rot: 0 },
      { t: 0.5, y: -4, rot: 6, ease: 'outQuad' },
      { t: 0.6, y: 0, rot: -3, ease: 'inQuad' },
      { t: 0.75, y: 0, rot: 0, ease: 'outQuad' },
    ],
    cape: [
      { t: 0.18, rot: 0 },
      { t: 0.36, rot: 14, ease: 'outQuad' },
      { t: 0.55, rot: -8, ease: 'inOutQuad' },
      { t: 0.8, rot: 0, ease: 'inOutQuad' },
    ],
    eye: [
      { t: 0, sy: 1 },
      { t: 0.36, sy: 0.4, ease: 'outQuad' },
      { t: 0.8, sy: 0.4 },
      { t: 1, sy: 1 },
    ],
  },
  events: [
    { t: 0.2, name: 'swing' },
    { t: 0.5, name: 'land' },
  ],
};

/** En jaque: encogido tras el mandoble cruzado delante, temblando y con la mirada de un lado a otro. Bucle. */
const scared: ClipDef = {
  duration: 560,
  loop: true,
  breath: 0.4,
  tracks: {
    root: [
      { t: 0, x: -2, rot: -4, sy: 0.95 },
      { t: 0.125, x: -1 },
      { t: 0.25, x: -2 },
      { t: 0.375, x: -1 },
      { t: 0.5, x: -2 },
      { t: 0.625, x: -1 },
      { t: 0.75, x: -2 },
      { t: 0.875, x: -1 },
      { t: 1, x: -2 },
    ],
    head: [{ t: 0, y: 4, rot: -6, x: -1 }],
    crown: [
      { t: 0, rot: -3 },
      { t: 0.25, rot: 2 },
      { t: 0.5, rot: -3 },
      { t: 0.75, rot: 2 },
      { t: 1, rot: -3 },
    ],
    armL: [{ t: 0, rot: -20 }],
    armR: [{ t: 0, rot: -24 }],
    weapon: [
      { t: 0, rot: -84 },
      { t: 0.5, rot: -78 },
      { t: 1, rot: -84 },
    ],
    cape: [{ t: 0, rot: -6 }],
    eye: [
      { t: 0, sy: 1.35, sx: 1.15, x: 2 },
      { t: 0.45, sy: 1.35, sx: 1.15, x: 2 },
      { t: 0.55, sy: 1.35, sx: 1.15, x: -2 },
      { t: 0.95, sy: 1.35, sx: 1.15, x: -2 },
      { t: 1, sy: 1.35, sx: 1.15, x: 2 },
    ],
  },
};

/** Inmovilizado: el mandoble se le ha quedado clavado. Tira de él echándose atrás… y no sale. Bucle. */
const pinned: ClipDef = {
  duration: 1000,
  loop: true,
  breath: 0.3,
  look: 0.3,
  tracks: {
    root: [
      { t: 0, rot: -3, sy: 1 },
      { t: 0.35, rot: -9, sy: 1.03, ease: 'inOutQuad' },
      { t: 0.45, rot: 1, sy: 0.95, ease: 'inCubic' },
      { t: 0.55, rot: -3, sy: 1, ease: 'outBack' },
      { t: 0.8, rot: -7, sy: 1.02, ease: 'inOutQuad' },
      { t: 1, rot: -3, sy: 1, ease: 'inOutQuad' },
    ],
    head: [
      { t: 0, rot: 4 },
      { t: 0.35, rot: -6, ease: 'inOutQuad' },
      { t: 0.45, rot: 8, ease: 'inCubic' },
      { t: 1, rot: 4, ease: 'inOutQuad' },
    ],
    crown: [
      { t: 0.4, rot: 0 },
      { t: 0.5, rot: 7, ease: 'outQuad' },
      { t: 0.65, rot: -3, ease: 'inOutQuad' },
      { t: 0.8, rot: 0 },
    ],
    armR: [
      { t: 0, rot: -6 },
      { t: 0.35, rot: -12, ease: 'inOutQuad' },
      { t: 0.45, rot: 0, ease: 'inCubic' },
      { t: 1, rot: -6, ease: 'inOutQuad' },
    ],
    weapon: [
      { t: 0, rot: 8 },
      { t: 0.35, rot: 20, ease: 'inOutQuad' },
      { t: 0.45, rot: 0, ease: 'inCubic' },
      { t: 1, rot: 8, ease: 'inOutQuad' },
    ],
    armL: [{ t: 0, rot: 14 }],
    eye: [
      { t: 0, sy: 0.4, sx: 1.15 },
      { t: 0.35, sy: 0.25, sx: 1.2 },
      { t: 0.45, sy: 1.1, sx: 1.05 },
      { t: 0.6, sy: 0.4, sx: 1.15 },
      { t: 1, sy: 0.4, sx: 1.15 },
    ],
  },
  events: [{ t: 0.45, name: 'step' }],
};

/** Derrota: hincado sobre el mandoble, la cabeza gacha y la corona torcida. Suspira muy despacio. Bucle. */
const sad: ClipDef = {
  duration: 3200,
  loop: true,
  breath: 0.5,
  look: 0.1,
  tracks: {
    body: [
      { t: 0, y: 6, sy: 0.9 },
      { t: 0.5, y: 5, sy: 0.92, ease: 'inOutSine' },
      { t: 1, y: 6, sy: 0.9, ease: 'inOutSine' },
    ],
    head: [
      { t: 0, y: 12, x: 2, rot: 18 },
      { t: 0.45, y: 10, x: 2, rot: 14, ease: 'inOutSine' },
      { t: 0.62, y: 13, x: 2, rot: 21, ease: 'inOutSine' },
      { t: 1, y: 12, x: 2, rot: 18, ease: 'inOutSine' },
    ],
    crown: [{ t: 0, rot: 14, x: 3, y: 1 }],
    cape: [{ t: 0, y: 8, rot: 4 }],
    armL: [{ t: 0, y: 8, rot: 10 }],
    armR: [{ t: 0, y: 9, rot: 3 }],
    weapon: [{ t: 0, y: -6, rot: -4 }],
    legL: [{ t: 0, sy: 0.8 }],
    legR: [{ t: 0, sy: 0.8 }],
    eye: [{ t: 0, sy: 0.4, y: 2 }],
  },
};

/**
 * Aparición: baja del cielo con todo su peso, aterriza aplastando el suelo, se yergue… y la corona,
 * que venía detrás, le cae en la cabeza con un rebote.
 */
const spawn: ClipDef = {
  duration: 860,
  breath: 0,
  blink: false,
  tracks: {
    root: [
      { t: 0, y: -60, alpha: 0, sx: 1, sy: 1 },
      { t: 0.1, alpha: 1 },
      { t: 0.36, y: 0, sx: 0.96, sy: 1.06, ease: 'inQuad' },
      { t: 0.46, y: 0, sx: 1.12, sy: 0.86, ease: 'outQuad' },
      { t: 0.6, y: 0, sx: 0.98, sy: 1.02, ease: 'outQuad' },
      { t: 0.72, y: 0, sx: 1, sy: 1, ease: 'inOutQuad' },
    ],
    cape: [
      { t: 0, rot: -20 },
      { t: 0.36, rot: -24, ease: 'inQuad' },
      { t: 0.5, rot: 10, ease: 'outQuad' },
      { t: 0.8, rot: 0, ease: 'inOutQuad' },
    ],
    crown: [
      { t: 0, y: -40, rot: -20, alpha: 0 },
      { t: 0.36, y: -40, rot: -20, alpha: 1 },
      { t: 0.62, y: 0, rot: 0, ease: 'inQuad' },
      { t: 0.7, y: -5, rot: 6, ease: 'outQuad' },
      { t: 0.78, y: 0, rot: -2, ease: 'inQuad' },
      { t: 0.9, y: 0, rot: 0, ease: 'outQuad' },
    ],
    eye: [
      { t: 0, sy: 0.1 },
      { t: 0.5, sy: 0.1 },
      { t: 0.66, sy: 1.25, ease: 'outBack' },
      { t: 0.85, sy: 1, ease: 'inOutQuad' },
    ],
  },
  events: [
    { t: 0, name: 'pop' },
    { t: 0.37, name: 'land' },
    { t: 0.62, name: 'step' },
  ],
};

export const KING_RIG: RigDef = {
  id: 'monarca',
  piece: 'k',
  height: 131,
  bones,
  proc: {
    breath: {
      period: 3400,
      bones: {
        body: { sy: 0.022, sx: 0.008 },
        head: { y: -1.2 },
        armR: { y: -0.8, phase: 0.05 },
        armL: { y: -0.8, rot: 1, phase: 0.05 },
        cape: { rot: 1.5, phase: 0.2 },
      },
    },
    blink: { bones: ['eye'], every: [2600, 6000] },
    look: { eye: { x: 2.2, y: 1.2 }, head: { x: 0.6, rot: 2 } },
    sway: { cape: { amount: -5, lift: 2, stiffness: 110, damping: 8, max: 22 } },
  },
  anchors: {
    weapon: { bone: 'weapon', x: BLADE_TIP[0], y: BLADE_TIP[1] },
    center: { bone: 'body', x: 0, y: -52 },
    top: { bone: 'head', x: 0, y: -133 },
  },
  clips: { idle, ready, move, attack, cast, hit, die, cheer, scared, pinned, sad, spawn },
};
