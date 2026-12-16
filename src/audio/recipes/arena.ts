/**
 * Recetas de la arena (efectos genéricos que acompañan a las coreografías) y de las
 * jugadas especiales y estados (enroque, al paso, coronación, jaques, mate, ahogado).
 */
import type { SfxId } from '../../shared/sfx';
import { hz } from '../notes';
import type { Recipe } from './types';

export const ARENA = {
  // ── Efectos genéricos ────────────────────────────────────────────────────────────────
  /** Algo corta el aire. */
  whoosh: (k) => {
    k.noise({ dur: 0.28, gain: 0.7, bp: [[0, 350], [0.12, 2600], [0.26, 700]], q: 1.4, pts: [[0.45, 1]] });
    k.noise({ dur: 0.24, gain: 0.1, hp: 4500, pts: [[0.5, 1]] });
  },
  /** Golpe ligero: toque seco. */
  'impact-light': (k) => {
    k.tone({ f: [[0, 320], [0.05, 130]], dur: 0.07, gain: 0.6 });
    k.click(0, 2400, 0.4, 1.2, 0.025);
  },
  /** Golpe pesado: cuerpo contra el suelo. */
  'impact-heavy': (k) => {
    k.thump(0, 150, 40, 0.36, 1, 1.5);
    k.noise({ dur: 0.25, gain: 0.6, lp: [[0, 2600], [0.2, 200]] });
    k.noise({ dur: 0.02, gain: 0.3, hp: 3000 });
  },
  /** Rayo sostenido corto: zumbido de energía con siseo. */
  beam: (k) => {
    // Dos sierras casi al unísono (baten entre sí) por un filtro resonante que tiembla.
    const body = k.through(k.filter('bandpass', 1200, 3), k.env(0, 0.5, 0.5, { shape: 'flat', a: 0.015, r: 0.08 }));
    k.lfo(18, 420, 0, 0.5, body.frequency);
    for (const f of [392, 396.5]) k.osc('sawtooth', f, 0, 0.5).connect(body);
    k.tone({ type: 'square', f: 784, dur: 0.5, gain: 0.07, lp: 3000, shape: 'flat', a: 0.015, r: 0.08 });
    k.noise({ dur: 0.5, gain: 0.07, hp: 5000, shape: 'flat', a: 0.015, r: 0.08, trem: { rate: 36, depth: 0.6 } });
  },
  /** Cadena metálica que se tensa: eslabones y un tirón final. */
  chain: (k) => {
    const links = [0, 0.045, 0.1, 0.14, 0.2, 0.245, 0.31];
    for (const at of links) {
      const f = 2200 + k.rand() * 2000;
      k.tone({ at, f, dur: 0.045, gain: 0.24, fm: { ratio: 2.9, index: [[0, 3], [0.03, 0.4]] } });
      k.click(at, 5000, 0.2, 3, 0.014);
    }
    k.tone({ at: 0.36, f: 620, dur: 0.24, gain: 0.4, fm: { ratio: 1.47, index: [[0, 4], [0.18, 0.3]] } });
    k.thump(0.36, 200, 110, 0.07, 0.4);
  },
  /** Cristal de neón roto: estallido y esquirlas que tintinean al caer. */
  shatter: (k) => {
    k.noise({ dur: 0.06, gain: 0.7, hp: 3000 });
    k.noise({ dur: 0.36, gain: 0.3, bp: [[0, 6000], [0.3, 2500]], q: 0.8, floor: 0.03 });
    for (let i = 0; i < 11; i++) {
      const at = 0.01 + k.rand() * 0.37;
      const f = 2500 + k.rand() * 5000;
      k.tone({ at, f, dur: 0.04 + k.rand() * 0.08, gain: 0.09 + k.rand() * 0.1 });
    }
    k.bell(0.03, 3200, 0.2, 0.14, 2.6, 2);
    k.bell(0.12, 4100, 0.22, 0.12, 2.6, 2);
  },
  /** Destello: cinco chispas que suben, con eco. */
  sparkle: (k) => {
    const fx = k.echo(0.11, 0.35, 0.35, 6000);
    ['D6', 'F#6', 'A6', 'D7', 'F#7'].forEach((note, i) => {
      k.bell(i * 0.055, hz(note), 0.18, 0.24, 2, 1.4, fx);
    });
  },
  /** Escáner de rayos X: barrido ascendente con zumbido de datos y «bip» final. */
  scan: (k) => {
    k.tone({ f: [[0, 280], [0.5, 2800]], dur: 0.52, gain: 0.3, trem: { rate: 30, depth: 0.85, type: 'square' }, shape: 'flat', a: 0.02, r: 0.03 });
    k.noise({ dur: 0.52, gain: 0.6, bp: [[0, 280], [0.5, 2800]], q: 8, shape: 'flat', a: 0.02, r: 0.03 });
    k.tone({ at: 0.56, f: 2800, dur: 0.05, gain: 0.3, shape: 'flat' });
    k.tone({ at: 0.63, f: 3730, dur: 0.07, gain: 0.3, shape: 'flat', r: 0.03 });
  },

  // ── Jugadas especiales y estados ─────────────────────────────────────────────────────
  /** Enroque: dos golpes, el pesado de la torre y el ligero del rey, y un cierre de cerrojo. */
  castle: (k) => {
    k.thump(0, 130, 50, 0.25, 0.9);
    k.noise({ dur: 0.12, gain: 0.5, lp: 700 });
    k.noise({ at: 0.03, dur: 0.13, gain: 0.3, bp: 400, q: 2, pts: [[0.4, 1]] });
    k.tone({ type: 'triangle', at: 0.19, f: [[0, 520], [0.05, 330]], dur: 0.08, gain: 0.5 });
    k.click(0.19, 1800, 0.35, 1.5, 0.03);
    k.bell(0.21, 990, 0.22, 0.12, 2.76, 1.6);
  },
  /** Al paso: tajo furtivo, casi un susurro, con un filo que brilla. */
  'en-passant': (k) => {
    k.noise({ dur: 0.11, gain: 0.3, hp: [[0, 2200], [0.05, 8000], [0.1, 3500]], pts: [[0.5, 1]] });
    k.tone({ at: 0.07, f: 3300, dur: 0.16, gain: 0.2, fm: { ratio: 1.93, index: [[0, 2.5], [0.12, 0.2]] } });
    k.tone({ at: 0.16, f: [[0, 900], [0.06, 500]], dur: 0.07, gain: 0.2 });
  },
  /** Coronación: ascenso luminoso que florece en un acorde mayor. */
  promote: (k) => {
    k.tone({ f: [[0, 300], [0.42, 1180]], dur: 0.48, gain: 0.3, vib: { rate: 9, cents: 18 }, pts: [[0.8, 1]] });
    k.tone({ type: 'triangle', f: [[0, 600], [0.42, 2360]], dur: 0.48, gain: 0.1, pts: [[0.85, 1]] });
    k.noise({ dur: 0.48, gain: 0.3, bp: [[0, 1000], [0.42, 7000]], q: 3, pts: [[0.9, 1]] });
    const fx = k.echo(0.14, 0.4, 0.35, 5000);
    ['D5', 'F#5', 'A5', 'D6'].forEach((note, i) => {
      k.bell(0.44 + i * 0.012, hz(note), 0.8, 0.2, 2, 1.8, fx);
    });
    ['A6', 'D7', 'F#7'].forEach((note, i) => {
      k.bell(0.56 + i * 0.08, hz(note), 0.2, 0.1, 2, 1.2, fx);
    });
  },
  /** Jaque: alarma de dos notas (sube una cuarta). */
  check: (k) => {
    const notes: [number, string, number][] = [[0, 'A5', 0.12], [0.13, 'D6', 0.17]];
    for (const [at, note, dur] of notes) {
      k.tone({ type: 'square', at, f: hz(note), dur, gain: 0.26, lp: 3600, shape: 'flat', r: 0.03, vib: { rate: 28, cents: 14 } });
      k.tone({ at, f: hz(note) / 2, dur, gain: 0.16, shape: 'flat', r: 0.03 });
    }
  },
  /** Jaque doble: la alarma se repite más aguda, más rápida y más sucia. */
  'double-check': (k) => {
    const notes: [number, string, number][] = [[0, 'A5', 0.07], [0.075, 'D6', 0.07], [0.16, 'C6', 0.07], [0.235, 'F6', 0.13]];
    for (const [at, note, dur] of notes) {
      k.tone({ type: 'sawtooth', at, f: hz(note), dur, gain: 0.22, lp: 5200, crush: 6, shape: 'flat', r: 0.02 });
      k.tone({ type: 'square', at, f: hz(note), dur, gain: 0.14, lp: 4200, shape: 'flat', r: 0.02 });
    }
    k.tone({ type: 'square', f: 220, dur: 0.36, gain: 0.1, lp: 1500, trem: { rate: 25, depth: 1, type: 'square' }, shape: 'flat' });
  },
  /** Jaque mate: golpe grave que retumba y acorde menor de sierras con eco. */
  checkmate: (k) => {
    k.thump(0, 84, 30, 0.9, 1, 2);
    k.noise({ dur: 0.7, gain: 0.5, lp: [[0, 3500], [0.6, 150]], floor: 0.02 });
    k.noise({ dur: 0.5, gain: 0.14, hp: 5000, floor: 0.02 });
    const fx = k.echo(0.19, 0.35, 0.3, 2600);
    for (const [note, detune] of [['D3', -8], ['A3', 7], ['D4', -6], ['F4', 8]] as const) {
      k.tone({ type: 'sawtooth', at: 0.06, detune, f: hz(note), dur: 1.5, gain: 0.15, lp: [[0, 3200], [1.2, 400]], hold: 0.15, floor: 0.03, to: fx });
    }
    k.bell(0.06, hz('D5'), 0.9, 0.16, 2, 2, fx);
    k.bell(0.06, hz('A5'), 0.7, 0.1, 2, 2, fx);
  },
  /** Ahogado: la partida se desinfla. */
  stalemate: (k) => {
    k.noise({ dur: 0.75, gain: 0.45, bp: [[0, 3200], [0.7, 350]], q: 1.5, floor: 0.06 });
    k.tone({ type: 'triangle', f: [[0, 520], [0.7, 140]], dur: 0.78, gain: 0.3, vib: { rate: [[0, 9], [0.7, 3]], cents: 60 }, pts: [[0.1, 1], [0.6, 0.5]] });
    k.noise({ at: 0.7, dur: 0.13, gain: 0.3, lp: 500 });
  },
} satisfies Partial<Record<SfxId, Recipe>>;
