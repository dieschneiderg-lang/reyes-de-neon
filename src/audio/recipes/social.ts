/**
 * Recetas de emotes (gestos vocales sintéticos, cómicos) y de avisos de red.
 *
 * La «voz» es una sierra pasada por dos formantes en paralelo: mover los formantes cambia la
 * vocal (a, o, u, i) y mover el tono hace el gesto (risa, llanto, sorpresa…).
 */
import type { SfxId } from '../../shared/sfx';
import type { Curve, EnvOpts, Kit } from '../kit';
import { hz } from '../notes';
import type { Recipe } from './types';

interface VoxOpts extends EnvOpts {
  at?: number;
  dur: number;
  /** Tono (Hz). */
  f: Curve;
  gain: number;
  /** Primer y segundo formante (Hz). */
  f1: Curve;
  f2: Curve;
  vib?: { rate: Curve; cents: number; delay?: number };
  type?: OscillatorType;
}

const VOWEL = {
  a: [850, 1300],
  o: [500, 900],
  u: [340, 820],
  i: [300, 2300],
} as const;

/** Una sílaba de voz sintética. */
function vox(k: Kit, o: VoxOpts): void {
  const at = o.at ?? 0;
  const src = k.osc(o.type ?? 'sawtooth', o.f, at, o.dur);
  if (o.vib) {
    const delay = Math.min(o.vib.delay ?? 0, o.dur * 0.8);
    k.lfo(o.vib.rate, o.vib.cents, at + delay, o.dur - delay, src.detune);
  }
  const env = k.env(at, o.dur, o.gain, o);
  const low = k.filter('bandpass', o.f1, 5, at);
  const high = k.filter('bandpass', o.f2, 8, at);
  const highLevel = k.gain(0.7);
  src.connect(low);
  src.connect(high);
  low.connect(env);
  high.connect(highLevel);
  highLevel.connect(env);
  env.connect(k.out);
}

export const SOCIAL = {
  // ── Emotes ───────────────────────────────────────────────────────────────────────────
  /** Risa: seis «ja» rápidos que saltan de nota. */
  'emote-risa': (k) => {
    [520, 690, 500, 740, 560, 430].forEach((f, i) => {
      vox(k, { at: i * 0.085, dur: 0.066, f: [[0, f * 1.08], [0.06, f * 0.9]], gain: 1.6, f1: VOWEL.a[0], f2: VOWEL.a[1], a: 0.006, r: 0.02, shape: 'flat' });
    });
  },
  /** Llanto: un hipo y un quejido largo que baja temblando («bu-uaaah»). */
  'emote-llanto': (k) => {
    vox(k, { dur: 0.2, f: [[0, 620], [0.18, 520]], gain: 1.5, f1: VOWEL.o[0], f2: VOWEL.o[1], pts: [[0.2, 1], [0.7, 0.7]] });
    vox(k, {
      at: 0.26,
      dur: 0.76,
      f: [[0, 700], [0.7, 370]],
      gain: 1.7,
      f1: [[0, 620], [0.7, 340]],
      f2: [[0, 1150], [0.7, 820]],
      vib: { rate: 6.5, cents: 95 },
      pts: [[0.08, 1], [0.6, 0.8]],
    });
  },
  /** Furia: gruñido grave y rasposo con resoplido. */
  'emote-furia': (k) => {
    const growl = k.through(k.shaper('drive', 4), k.gain(0.5));
    const formant = k.filter('bandpass', [[0, 560], [0.45, 760]], 2.5);
    const rough = k.gain(0.5);
    k.lfo(31, 0.5, 0, 0.5, rough.gain, 'sawtooth');
    const env = k.env(0, 0.5, 2.4, { pts: [[0.1, 0.8], [0.7, 1]] });
    k.osc('sawtooth', [[0, 82], [0.4, 104]], 0, 0.5).connect(formant);
    k.osc('square', [[0, 41], [0.4, 52]], 0, 0.5).connect(formant);
    formant.connect(rough);
    rough.connect(env);
    env.connect(growl);
    k.noise({ dur: 0.5, gain: 0.16, bp: 2500, q: 1, trem: { rate: 31, depth: 0.9, type: 'sawtooth' }, pts: [[0.2, 0.6], [0.8, 1]] });
  },
  /** Pulgar arriba: «ding» afirmativo, limpio. */
  'emote-pulgar': (k) => {
    k.click(0, 4000, 0.2, 2, 0.012);
    k.bell(0.005, hz('A6'), 0.55, 0.36, 3.5, 1.6);
    k.bell(0.005, hz('D6'), 0.4, 0.14, 2, 1);
  },
  /** GG: dos notas amables, tercera mayor hacia arriba. */
  'emote-gg': (k) => {
    const notes: [number, string, number][] = [[0, 'D5', 0.17], [0.18, 'F#5', 0.32]];
    for (const [at, note, dur] of notes) {
      const f = hz(note);
      k.tone({ at, f, dur, gain: 0.4, shape: 'flat', a: 0.012, r: dur * 0.5 });
      k.tone({ type: 'triangle', at, f: f * 2, dur, gain: 0.08, shape: 'flat', a: 0.012, r: dur * 0.5 });
    }
  },
  /** ¡Uy!: glissando de sorpresa, de «u» a «i». */
  'emote-uy': (k) => {
    vox(k, {
      dur: 0.32,
      f: [[0, 320], [0.2, 1150], [0.3, 980]],
      gain: 1.6,
      f1: [[0, 340], [0.2, 300]],
      f2: [[0, 820], [0.2, 2300]],
      pts: [[0.15, 0.7], [0.65, 1]],
    });
  },
  /** Zzz: ronquido al inspirar y silbidito al soltar el aire. */
  'emote-zzz': (k) => {
    k.noise({ dur: 0.5, gain: 0.8, lp: 600, trem: { rate: 24, depth: 0.95, type: 'sawtooth' }, pts: [[0.7, 1]] });
    k.tone({ type: 'sawtooth', f: [[0, 62], [0.45, 74]], dur: 0.5, gain: 0.3, lp: 260, trem: { rate: 24, depth: 0.9, type: 'sawtooth' }, pts: [[0.7, 1]] });
    k.tone({ at: 0.58, f: [[0, 950], [0.4, 620]], dur: 0.45, gain: 0.18, pts: [[0.2, 1], [0.7, 0.6]] });
    k.noise({ at: 0.58, dur: 0.45, gain: 0.25, bp: [[0, 1900], [0.4, 1300]], q: 2, pts: [[0.2, 1], [0.7, 0.5]] });
  },
  /** Corona: mini fanfarria de tres notas (ta-ta-TAAA) con chispa. */
  'emote-corona': (k) => {
    const notes: [number, string, number][] = [[0, 'A5', 0.07], [0.09, 'A5', 0.07], [0.18, 'D6', 0.4]];
    for (const [at, note, dur] of notes) {
      k.tone({ type: 'square', at, f: hz(note), dur, gain: 0.22, lp: 3600, shape: 'flat', a: 0.006, r: Math.min(0.15, dur * 0.4) });
    }
    k.tone({ type: 'square', at: 0.18, f: hz('F#5'), dur: 0.4, gain: 0.13, lp: 3000, shape: 'flat', a: 0.006, r: 0.15 });
    k.tone({ type: 'square', at: 0.18, f: hz('A5'), dur: 0.4, gain: 0.11, lp: 3000, shape: 'flat', a: 0.006, r: 0.15 });
    k.bell(0.2, hz('D7'), 0.3, 0.1, 2, 1.4);
  },

  // ── Red ──────────────────────────────────────────────────────────────────────────────
  /** Llega el rival: portal que se abre y dos notas que suben. */
  'opponent-joined': (k) => {
    k.noise({ dur: 0.16, gain: 0.3, bp: [[0, 500], [0.15, 3500]], q: 3, pts: [[0.85, 1]] });
    k.tone({ type: 'triangle', f: hz('A4'), dur: 0.13, gain: 0.36, floor: 0.05 });
    k.tone({ type: 'triangle', at: 0.13, f: hz('D5'), dur: 0.27, gain: 0.4, floor: 0.03 });
    k.bell(0.13, hz('D6'), 0.25, 0.1, 2, 1.2);
  },
  /** Se va el rival: tres notas que bajan mientras se cierra el filtro. */
  'opponent-left': (k) => {
    const notes: [number, string, number][] = [[0, 'D5', 0.12], [0.12, 'A4', 0.14], [0.26, 'F4', 0.24]];
    for (const [at, note, dur] of notes) {
      k.tone({ type: 'sawtooth', at, f: hz(note), dur, gain: 0.3, lp: [[0, 3000 - at * 6000], [dur, 500]], floor: 0.05 });
    }
    k.noise({ dur: 0.42, gain: 0.25, bp: [[0, 3000], [0.4, 400]], q: 3, floor: 0.05 });
  },
  /** Reconectado: dos pitidos de «buscando» y uno más alto de «enlazado». */
  reconnected: (k) => {
    k.tone({ f: hz('A5'), dur: 0.05, gain: 0.32, shape: 'flat', r: 0.012 });
    k.tone({ at: 0.08, f: hz('A5'), dur: 0.05, gain: 0.32, shape: 'flat', r: 0.012 });
    k.tone({ at: 0.16, f: hz('D6'), dur: 0.22, gain: 0.36, floor: 0.03 });
    k.tone({ at: 0.16, f: [[0, 2400], [0.06, 4700]], dur: 0.07, gain: 0.06, fm: { ratio: 0.25, index: 2 } });
  },
  /** Oferta de tablas: tres notas de madera con la última hacia arriba, como una pregunta. */
  'draw-offer': (k) => {
    const wood = (at: number, f: Curve, dur: number): void => {
      k.tone({ at, f, dur, gain: 0.4, fm: { ratio: 4, index: [[0, 1.2], [0.03, 0.05]] }, floor: 0.02 });
    };
    wood(0, hz('G5'), 0.14);
    wood(0.15, hz('A5'), 0.13);
    wood(0.3, [[0, hz('C6')], [0.05, hz('C6')], [0.2, hz('C6') * 1.06]], 0.24);
  },
} satisfies Partial<Record<SfxId, Recipe>>;
