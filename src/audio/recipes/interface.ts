/**
 * Recetas de interfaz, flujo de partida y selección de casillas.
 * Los de interfaz son muy cortos (< 120 ms) y discretos: se oyen cientos de veces por sesión.
 */
import type { SfxId } from '../../shared/sfx';
import { hz } from '../notes';
import type { Recipe } from './types';

export const INTERFACE = {
  // ── Interfaz ─────────────────────────────────────────────────────────────────────────
  /** Toque: «tic» agudo con una gota de tono. */
  'ui-tap': (k) => {
    k.tone({ type: 'triangle', f: [[0, 1250], [0.035, 820]], dur: 0.045, gain: 0.5, r: 0.01 });
    k.noise({ dur: 0.016, gain: 0.22, hp: 5000, r: 0.006 });
  },
  /** Atrás: gota que cae. */
  'ui-back': (k) => {
    k.tone({ f: [[0, 700], [0.075, 400]], dur: 0.09, gain: 0.5, r: 0.015 });
    k.tone({ type: 'triangle', f: [[0, 1400], [0.06, 800]], dur: 0.06, gain: 0.1 });
  },
  /** Confirmar: dos notas que suben una quinta. */
  'ui-confirm': (k) => {
    k.tone({ type: 'triangle', f: hz('D6'), dur: 0.05, gain: 0.42 });
    k.tone({ type: 'triangle', f: hz('A6'), at: 0.045, dur: 0.065, gain: 0.5, floor: 0.05 });
    k.tone({ f: hz('A7'), at: 0.045, dur: 0.05, gain: 0.08 });
  },
  /** Error: dos zumbidos graves y ásperos. */
  'ui-error': (k) => {
    for (const at of [0, 0.058]) {
      k.tone({ type: 'square', f: 156, at, dur: 0.046, gain: 0.3, lp: 1100, shape: 'flat', r: 0.01 });
      k.tone({ type: 'square', f: 166, at, dur: 0.046, gain: 0.22, lp: 900, shape: 'flat', r: 0.01 });
    }
  },
  /** Interruptor: chasquido seco con resonancia. */
  'ui-toggle': (k) => {
    k.click(0, 3200, 0.55, 3, 0.02);
    k.tone({ f: 1560, at: 0.004, dur: 0.03, gain: 0.28 });
  },
  /** Abrir panel: barrido corto hacia arriba. */
  'ui-open': (k) => {
    k.tone({ f: [[0, 420], [0.09, 1250]], dur: 0.105, gain: 0.4, pts: [[0.5, 1], [0.8, 0.7]] });
    k.noise({ dur: 0.1, gain: 0.3, bp: [[0, 1200], [0.09, 5200]], q: 2, pts: [[0.7, 1]] });
  },
  /** Cerrar panel: el mismo gesto, hacia abajo. */
  'ui-close': (k) => {
    k.tone({ f: [[0, 1250], [0.09, 420]], dur: 0.105, gain: 0.4, pts: [[0.2, 1], [0.6, 0.6]] });
    k.noise({ dur: 0.1, gain: 0.3, bp: [[0, 5200], [0.09, 1200]], q: 2, pts: [[0.15, 1], [0.6, 0.4]] });
  },

  // ── Flujo de partida ─────────────────────────────────────────────────────────────────
  /** ¡Rival encontrado!: tres campanas que suben, con brillo y un golpe de bombo. */
  'match-found': (k) => {
    const fx = k.echo(0.12, 0.35, 0.3);
    k.bell(0, hz('D5'), 0.3, 0.3, 3.5, 2.4, fx);
    k.bell(0.09, hz('A5'), 0.3, 0.3, 3.5, 2.4, fx);
    k.bell(0.18, hz('D6'), 0.6, 0.36, 3.5, 2.8, fx);
    k.thump(0, 150, 60, 0.18, 0.5);
    k.noise({ at: 0.14, dur: 0.4, gain: 0.07, hp: 6000, pts: [[0.15, 1], [0.5, 0.4]] });
  },
  /** Cuenta atrás: «toc» de madera afinado. */
  'countdown-tick': (k) => {
    k.tone({ f: [[0, 1000], [0.03, 880]], dur: 0.075, gain: 0.5, floor: 0.02 });
    k.click(0, 2400, 0.25, 2, 0.014);
  },
  /** ¡Ya!: nota alta y llena, con golpe. */
  'countdown-go': (k) => {
    k.tone({ type: 'square', f: hz('D6'), dur: 0.4, gain: 0.26, lp: [[0, 6000], [0.35, 1800]], hold: 0.08, floor: 0.05 });
    k.tone({ type: 'sawtooth', f: hz('D5'), dur: 0.4, gain: 0.22, lp: [[0, 4000], [0.35, 1200]], hold: 0.08, floor: 0.05 });
    k.tone({ type: 'sawtooth', f: hz('A5'), dur: 0.36, gain: 0.12, lp: 3000, hold: 0.06, floor: 0.05 });
    k.noise({ dur: 0.09, gain: 0.3, hp: 4000 });
    k.thump(0, 170, 55, 0.2, 0.6);
  },

  // ── Selección y jugadas ──────────────────────────────────────────────────────────────
  /** Seleccionar pieza: gotita que sube. */
  select: (k) => {
    k.tone({ type: 'triangle', f: [[0, 560], [0.05, 840]], dur: 0.07, gain: 0.45, floor: 0.05 });
    k.tone({ f: 1680, at: 0.02, dur: 0.07, gain: 0.1 });
  },
  /** Soltar pieza: la gotita baja, más floja. */
  deselect: (k) => {
    k.tone({ type: 'triangle', f: [[0, 760], [0.05, 480]], dur: 0.065, gain: 0.4 });
  },
  /** Jugada ilegal: «bonk» de goma, sin sonar a regañina. */
  illegal: (k) => {
    k.tone({ f: [[0, 235], [0.1, 150]], dur: 0.125, gain: 0.55, fm: { ratio: 1.5, index: [[0, 1.3], [0.1, 0.15]] }, floor: 0.03 });
    k.tone({ type: 'triangle', f: [[0, 250], [0.09, 168]], dur: 0.11, gain: 0.2 });
    k.click(0, 700, 0.2, 1.2, 0.02);
  },
  /** Premovimiento armado: dos tics de pestillo, muy discretos. */
  'premove-set': (k) => {
    const fx = k.echo(0.07, 0.25, 0.25, 5000);
    k.tone({ f: 1320, dur: 0.03, gain: 0.32, to: fx });
    k.tone({ f: 1980, at: 0.055, dur: 0.04, gain: 0.36, to: fx });
  },
  /** Premovimiento disparado: cremallera rapidísima con tope. */
  'premove-fire': (k) => {
    k.tone({ type: 'sawtooth', f: [[0, 320], [0.07, 2400]], dur: 0.085, gain: 0.3, bp: [[0, 600], [0.07, 3600]], q: 2.5, pts: [[0.6, 1]] });
    k.click(0.07, 4200, 0.4, 2, 0.02);
    k.tone({ f: 2400, at: 0.07, dur: 0.04, gain: 0.16 });
  },
} satisfies Partial<Record<SfxId, Recipe>>;
