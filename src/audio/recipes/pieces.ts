/**
 * Recetas de los personajes: desplazamiento, ataque y muerte de cada pieza.
 * Cada uno tiene su timbre:
 *   p Chispa   — daga eléctrica: agudo, rápido, con chisporroteo.
 *   n Galope   — cascos, lanza metálica y un relincho sintético breve.
 *   b Vidente  — láser fino y deslizamiento etéreo.
 *   r Bastión  — todo grave: orugas y cañonazo.
 *   q Centella — látigo de plasma: silbido que acelera y chasquido.
 *   k Monarca  — pasos solemnes y mandoble pesado; su caída es la más larga.
 */
import type { SfxId } from '../../shared/sfx';
import type { Kit } from '../kit';
import type { Recipe } from './types';

/** Relincho sintético: diente de sierra con trino rápido por un formante nasal. */
function whinny(k: Kit, at: number, contour: readonly (readonly [number, number])[], dur: number, gain: number): void {
  k.tone({
    type: 'sawtooth',
    at,
    dur,
    gain,
    f: contour,
    vib: { rate: 17, cents: 120 },
    bp: [[0, 1750], [dur, 1100]],
    q: 2.2,
    pts: [[0.12, 1], [0.6, 0.8]],
  });
}

/** Tintineo metálico: FM inarmónica y corta. */
function clink(k: Kit, at: number, f: number, dur: number, gain: number, ratio = 2.76, to?: AudioNode): void {
  k.tone({ at, f, dur, gain, to, fm: { ratio, index: [[0, 3.2], [dur * 0.7, 0.3]] }, floor: 0.01 });
}

export const PIECES = {
  // ── Desplazamiento ───────────────────────────────────────────────────────────────────
  /** Chispa marcha a saltitos: dos «boing» cortos y agudos. */
  'move-p': (k) => {
    for (let i = 0; i < 2; i++) {
      const at = i * 0.085;
      k.tone({ at, dur: 0.065, gain: 0.45, f: [[0, 520 + 70 * i], [0.03, 900 + 110 * i], [0.06, 640 + 60 * i]], floor: 0.05 });
      k.noise({ at: at + 0.05, dur: 0.016, gain: 0.14, hp: 3200 });
    }
  },
  /** Galope salta: tres golpes de casco (ta-da-DUM) con un servo de fondo. */
  'move-n': (k) => {
    const hoofs: [number, number, number][] = [[0, 1250, 0.32], [0.07, 1050, 0.34], [0.17, 820, 0.5]];
    for (const [at, f, gain] of hoofs) {
      k.noise({ at, dur: 0.04, gain, bp: f, q: 4 });
      k.thump(at, f * 0.19, f * 0.1, 0.055, gain * 1.1);
    }
    k.tone({ type: 'sawtooth', f: [[0, 190], [0.12, 340], [0.2, 230]], dur: 0.2, gain: 0.1, lp: 900, pts: [[0.5, 1]] });
  },
  /** Vidente flota: deslizamiento suave con vibrato, casi un theremín. */
  'move-b': (k) => {
    k.tone({ f: [[0, 660], [0.26, 990]], dur: 0.3, gain: 0.34, vib: { rate: 7, cents: 28 }, pts: [[0.3, 1], [0.7, 0.8]] });
    k.tone({ type: 'triangle', f: [[0, 1320], [0.26, 1980]], dur: 0.3, gain: 0.07, pts: [[0.4, 1], [0.7, 0.6]] });
    k.noise({ dur: 0.3, gain: 0.3, bp: [[0, 2000], [0.26, 4200]], q: 7, pts: [[0.4, 1], [0.8, 0.4]] });
  },
  /** Bastión rueda: orugas graves con traqueteo y un «clonc» al frenar. */
  'move-r': (k) => {
    k.noise({ dur: 0.3, gain: 0.9, lp: 240, trem: { rate: 26, depth: 0.75, type: 'square' }, shape: 'flat', a: 0.02, r: 0.05 });
    k.tone({ type: 'sawtooth', f: [[0, 50], [0.28, 62]], dur: 0.3, gain: 0.32, lp: 320, trem: { rate: 26, depth: 0.6 }, shape: 'flat', a: 0.02, r: 0.05 });
    k.thump(0.27, 140, 62, 0.09, 0.6);
    k.click(0.27, 700, 0.3, 1.5, 0.025);
  },
  /** Centella cruza el tablero: zumbido eléctrico que acelera. */
  'move-q': (k) => {
    k.noise({ dur: 0.15, gain: 0.5, bp: [[0, 900], [0.12, 6500]], q: 1.5, pts: [[0.6, 1]] });
    k.tone({ type: 'sawtooth', f: [[0, 500], [0.11, 2200]], dur: 0.13, gain: 0.16, lp: 5000, pts: [[0.7, 1]] });
    k.tone({ f: [[0, 1800], [0.1, 3600]], dur: 0.12, gain: 0.1, fm: { ratio: 0.31, index: 3 }, pts: [[0.7, 1]] });
  },
  /** Monarca camina: dos pasos pesados con roce de armadura. */
  'move-k': (k) => {
    for (const at of [0, 0.17]) {
      k.thump(at, 112, 54, 0.12, 0.75);
      k.noise({ at, dur: 0.05, gain: 0.25, lp: 520 });
      clink(k, at + 0.012, 1280 + at * 600, 0.05, 0.09, 1.47);
    }
  },

  // ── Ataque ───────────────────────────────────────────────────────────────────────────
  /** Daga eléctrica: tajo agudo y rapidísimo con chispa. */
  'atk-p': (k) => {
    k.noise({ dur: 0.08, gain: 0.4, hp: [[0, 9000], [0.07, 3500]] });
    k.tone({ f: [[0, 2400], [0.09, 900]], dur: 0.1, gain: 0.4, fm: { ratio: 2.7, index: [[0, 3], [0.09, 0.3]] } });
    k.tone({ type: 'square', f: 3100, at: 0.03, dur: 0.05, gain: 0.07, trem: { rate: 90, depth: 1, type: 'square' } });
  },
  /** Lanza de justa: relincho breve, estocada y metal que vibra. */
  'atk-n': (k) => {
    whinny(k, 0, [[0, 950], [0.07, 1500], [0.16, 1250], [0.26, 700]], 0.28, 0.5);
    k.noise({ at: 0.19, dur: 0.07, gain: 0.3, hp: [[0, 2000], [0.06, 6000]], pts: [[0.7, 1]] });
    clink(k, 0.25, 520, 0.3, 0.3);
    clink(k, 0.25, 1310, 0.2, 0.16, 1.41);
    k.thump(0.25, 180, 90, 0.08, 0.4);
  },
  /** Láser fino: «piu» que cae en picado. */
  'atk-b': (k) => {
    k.tone({ f: [[0, 3400], [0.16, 420]], dur: 0.19, gain: 0.42, fm: { ratio: 0.5, index: [[0, 0.8], [0.16, 0.1]] }, floor: 0.05 });
    k.tone({ type: 'square', f: [[0, 3400], [0.16, 420]], dur: 0.19, gain: 0.07, hp: 700, floor: 0.05 });
    k.tone({ f: [[0, 5200], [0.07, 2600]], dur: 0.08, gain: 0.1 });
  },
  /** Cañón de pecho: estampido grave con cola de trueno. */
  'atk-r': (k) => {
    k.thump(0, 125, 36, 0.5, 0.95, 2);
    k.noise({ dur: 0.45, gain: 0.7, lp: [[0, 1500], [0.35, 140]], floor: 0.02 });
    k.noise({ dur: 0.03, gain: 0.4, hp: 1800 });
    k.noise({ at: 0.05, dur: 0.6, gain: 0.5, lp: 95, floor: 0.03 });
  },
  /** Látigo de plasma: silbido que acelera y chasquido seco con chispa. */
  'atk-q': (k) => {
    k.noise({ dur: 0.15, gain: 0.45, bp: [[0, 500], [0.13, 7000]], q: 2.5, pts: [[0.9, 1]] });
    k.noise({ at: 0.14, dur: 0.035, gain: 0.85, hp: 2500 });
    k.tone({
      type: 'sawtooth',
      at: 0.145,
      dur: 0.12,
      gain: 0.22,
      f: [[0, 3200], [0.1, 1100]],
      fm: { ratio: 3.3, index: 2 },
      trem: { rate: 70, depth: 0.8, type: 'square' },
    });
  },
  /** Mandoble real: el aire se aparta y cae el acero. */
  'atk-k': (k) => {
    k.noise({ dur: 0.26, gain: 0.55, bp: [[0, 250], [0.16, 1100], [0.24, 350]], q: 1.2, pts: [[0.7, 1]] });
    k.thump(0.22, 96, 38, 0.4, 0.95, 1.6);
    k.tone({ at: 0.22, f: 196, dur: 0.5, gain: 0.32, fm: { ratio: 1.47, index: [[0, 5], [0.4, 0.3]] }, floor: 0.01 });
    k.tone({ at: 0.22, f: 470, dur: 0.3, gain: 0.16, fm: { ratio: 3.1, index: [[0, 3], [0.25, 0.2]] } });
    k.noise({ at: 0.22, dur: 0.2, gain: 0.45, lp: [[0, 2600], [0.18, 300]] });
  },

  // ── Muerte ───────────────────────────────────────────────────────────────────────────
  /** Chispa revienta: «pop» y cuatro destellos que caen. */
  'die-p': (k) => {
    k.tone({ f: [[0, 480], [0.03, 1500], [0.09, 280]], dur: 0.1, gain: 0.55, floor: 0.05 });
    k.noise({ at: 0.02, dur: 0.05, gain: 0.3, bp: 2200, q: 1 });
    [2600, 2100, 1700, 1300].forEach((f, i) => {
      k.tone({ at: 0.09 + i * 0.045, f, dur: 0.055, gain: 0.16 - i * 0.03 });
    });
  },
  /** Galope cae: relincho que se desinfla y chatarra por el suelo. */
  'die-n': (k) => {
    whinny(k, 0, [[0, 1150], [0.3, 380]], 0.34, 0.45);
    clink(k, 0.26, 900, 0.07, 0.22);
    clink(k, 0.34, 1200, 0.07, 0.18);
    clink(k, 0.41, 760, 0.1, 0.2);
    k.thump(0.3, 150, 70, 0.12, 0.5);
  },
  /** Vidente se desmaterializa: la señal se rompe en escalones y se apaga. */
  'die-b': (k) => {
    k.tone({
      f: [[0, 1800], [0.38, 180]],
      dur: 0.42,
      gain: 0.45,
      fm: { ratio: 0.52, index: [[0, 0.5], [0.38, 6]] },
      trem: { rate: [[0, 12], [0.38, 45]], depth: 0.9, type: 'square' },
      crush: 5,
      floor: 0.08,
    });
    k.bell(0, 2400, 0.16, 0.2, 2.1, 1.5);
  },
  /** Bastión se derrumba: estampido y cascotes. */
  'die-r': (k) => {
    k.thump(0, 100, 40, 0.3, 0.85, 1.5);
    k.noise({ dur: 0.6, gain: 0.7, lp: [[0, 900], [0.5, 150]], trem: { rate: 18, depth: 0.7, type: 'sawtooth' }, floor: 0.04 });
    const debris: [number, number][] = [[0.15, 160], [0.27, 130], [0.36, 180], [0.47, 110]];
    for (const [at, f] of debris) {
      k.thump(at, f, f * 0.55, 0.075, 0.4);
      k.click(at, f * 3.2, 0.25, 1.5, 0.022);
    }
  },
  /** Centella se apaga: el plasma chisporrotea cuesta abajo y hace «pof». */
  'die-q': (k) => {
    k.tone({
      type: 'sawtooth',
      f: [[0, 2400], [0.4, 140]],
      dur: 0.43,
      gain: 0.32,
      lp: [[0, 6000], [0.4, 700]],
      trem: { rate: [[0, 55], [0.4, 14]], depth: 1, type: 'square' },
      floor: 0.1,
    });
    k.noise({ dur: 0.38, gain: 0.22, hp: [[0, 6000], [0.35, 2500]], trem: { rate: 40, depth: 0.9 }, floor: 0.05 });
    k.tone({ at: 0.4, f: [[0, 300], [0.04, 900], [0.07, 200]], dur: 0.085, gain: 0.4 });
  },
  /**
   * El rey cae en el mate: gemido largo que se hunde, impacto contra el suelo,
   * la corona rodando y un acorde menor que se apaga. Es el sonido más largo del juego.
   */
  'die-k': (k) => {
    // Caída: dos sierras desafinadas que resbalan dos octavas mientras se cierra el filtro.
    for (const detune of [-12, 12]) {
      k.tone({
        type: 'sawtooth',
        detune,
        f: [[0, 220], [0.25, 233], [1.3, 58]],
        dur: 1.4,
        gain: 0.26,
        lp: [[0, 2400], [1.3, 300]],
        vib: { rate: 5, cents: 22 },
        pts: [[0.08, 1], [0.8, 0.8]],
      });
    }
    k.tone({ type: 'triangle', f: [[0, 880], [1.2, 180]], dur: 1.3, gain: 0.1, trem: { rate: 9, depth: 0.8 }, pts: [[0.1, 1], [0.8, 0.5]] });
    // Impacto.
    k.thump(1.3, 82, 30, 0.7, 1, 1.8);
    k.noise({ at: 1.3, dur: 0.6, gain: 0.6, lp: [[0, 1800], [0.5, 120]], floor: 0.02 });
    // La corona rueda por el suelo: tintineos cada vez más seguidos y más flojos.
    const crown: [number, number, number, number][] = [[1.5, 2100, 0.25, 0.2], [1.68, 2400, 0.2, 0.15], [1.82, 2250, 0.18, 0.11], [1.92, 2500, 0.32, 0.09]];
    for (const [at, f, dur, gain] of crown) k.bell(at, f, dur, gain, 2.4, 2);
    // Acorde menor grave que se queda en el aire.
    for (const f of [73.4, 110, 174.6]) {
      k.tone({ type: 'sawtooth', at: 1.3, f, dur: 1.05, gain: 0.14, lp: [[0, 700], [0.9, 260]], pts: [[0.05, 1], [0.5, 0.6]] });
    }
  },
} satisfies Partial<Record<SfxId, Recipe>>;
