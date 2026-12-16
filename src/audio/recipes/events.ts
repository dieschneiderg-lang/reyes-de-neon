/**
 * Recetas de los momentos de la partida: toques tácticos, reloj, resultado y progreso.
 *
 * Tonalidad: lo que suena durante la partida va en re menor pentatónico (re fa sol la do), que es
 * la tonalidad de la música de partida; resultado y progreso van en re mayor / si menor, la del menú.
 */
import type { SfxId } from '../../shared/sfx';
import type { Kit } from '../kit';
import { hz } from '../notes';
import type { Recipe } from './types';

/** Nota de «metal» de fanfarria: sierra con filtro que se abre en el ataque y vibrato tardío. */
function brass(k: Kit, at: number, note: string, dur: number, gain: number, to?: AudioNode): void {
  const f = hz(note);
  k.tone({
    type: 'sawtooth',
    at,
    f,
    dur,
    gain,
    to,
    lp: [[0, 900], [0.04, Math.min(5200, f * 6)], [Math.max(0.08, dur), Math.min(2600, f * 3)]],
    shape: 'flat',
    a: 0.012,
    r: Math.min(0.12, dur * 0.4),
    vib: dur > 0.3 ? { rate: 5.5, cents: 14, delay: 0.16 } : undefined,
  });
}

/** Punteo: triángulo con una pizca de cuadrada, para escalas y arpegios rápidos. */
function pluck(k: Kit, at: number, f: number, dur: number, gain: number, to?: AudioNode): void {
  k.tone({ type: 'triangle', at, f, dur, gain, to, floor: 0.03 });
  k.tone({ type: 'square', at, f, dur: dur * 0.7, gain: gain * 0.25, to, lp: [[0, 5000], [dur * 0.6, 1400]] });
}

export const EVENTS = {
  // ── Toques por categoría táctica ─────────────────────────────────────────────────────
  /** Ataque múltiple: dos púas que se abren desde la misma nota y muerden. */
  'tactic-ataque': (k) => {
    k.tone({ type: 'sawtooth', f: [[0, 660], [0.16, 1320]], dur: 0.2, gain: 0.24, lp: 4500, drive: 2, pts: [[0.1, 0.7], [0.8, 1]] });
    k.tone({ type: 'sawtooth', f: [[0, 660], [0.16, 330]], dur: 0.2, gain: 0.24, lp: 3000, drive: 2, pts: [[0.1, 0.7], [0.8, 1]] });
    k.noise({ at: 0.18, dur: 0.03, gain: 0.5, hp: 3000 });
    k.tone({ type: 'square', at: 0.18, f: 1320, dur: 0.1, gain: 0.16, lp: 5000 });
    k.tone({ type: 'square', at: 0.18, f: 330, dur: 0.1, gain: 0.2, lp: 2500 });
  },
  /** Táctica de línea: un haz que se tensa y un «ping» de cuerda tirante. */
  'tactic-linea': (k) => {
    k.tone({ type: 'sawtooth', f: 220, dur: 0.22, gain: 0.9, bp: [[0, 400], [0.2, 4200]], q: 12, pts: [[0.15, 0.6], [0.9, 1]] });
    k.tone({ f: [[0, 440], [0.2, 880]], dur: 0.22, gain: 0.14, pts: [[0.9, 1]] });
    k.bell(0.21, hz('D6'), 0.32, 0.3, 2, 1.6);
    k.tone({ type: 'triangle', at: 0.21, f: hz('A5'), dur: 0.16, gain: 0.1 });
  },
  /** Ganancia de material: caja registradora de neón («ca-chin»). */
  'tactic-material': (k) => {
    k.click(0, 3500, 0.45, 2, 0.022);
    k.bell(0.02, hz('A5'), 0.12, 0.3, 3.5, 2.5);
    k.bell(0.1, hz('E6'), 0.42, 0.34, 3.5, 2.5);
    k.tone({ at: 0.1, f: hz('E7'), dur: 0.25, gain: 0.07 });
  },
  /** Peón con futuro: tres pasitos de 8 bits que suben. */
  'tactic-peon': (k) => {
    const notes: [number, string, number][] = [[0, 'D5', 0.06], [0.075, 'F5', 0.06], [0.15, 'A5', 0.12]];
    for (const [at, note, dur] of notes) {
      k.tone({ type: 'square', at, f: hz(note), dur, gain: 0.24, lp: 3200, crush: 8, shape: 'flat', r: dur > 0.1 ? 0.05 : 0.012 });
    }
  },
  /** Estilo: arpa que barre un acorde de novena, con clase. */
  'tactic-estilo': (k) => {
    const fx = k.echo(0.1, 0.22, 0.28, 4000);
    ['D5', 'F5', 'A5', 'C6', 'E6'].forEach((note, i) => {
      const at = i * 0.04;
      k.tone({ type: 'triangle', at, f: hz(note), dur: 0.24, gain: 0.24, to: fx, lp: [[0, 5000], [0.2, 1500]], floor: 0.02 });
    });
    k.bell(0.2, hz('E6'), 0.3, 0.1, 2, 1, fx);
  },
  /** Momento épico (intensidad 5): toma de aire, impacto y acorde abierto con chispas. */
  'tactic-epic': (k) => {
    k.noise({ dur: 0.18, gain: 0.4, bp: [[0, 400], [0.16, 5000]], q: 2, pts: [[0.92, 1]] });
    k.tone({ type: 'sawtooth', f: [[0, 110], [0.16, 293]], dur: 0.18, gain: 0.22, lp: 3000, pts: [[0.92, 1]] });
    k.thump(0.18, 100, 34, 0.6, 1, 1.8);
    k.noise({ at: 0.18, dur: 0.5, gain: 0.45, lp: [[0, 5000], [0.4, 300]], floor: 0.02 });
    const fx = k.echo(0.16, 0.4, 0.3, 3500);
    for (const [note, detune] of [['D4', -7], ['A4', 6], ['D5', -5], ['F5', 7], ['A5', -6]] as const) {
      k.tone({ type: 'sawtooth', at: 0.18, detune, f: hz(note), dur: 1.1, gain: 0.12, to: fx, lp: [[0, 6000], [0.9, 900]], hold: 0.12, floor: 0.03 });
    }
    ['D6', 'F6', 'A6', 'D7'].forEach((note, i) => {
      k.bell(0.3 + i * 0.06, hz(note), 0.22, 0.14, 2, 1.5, fx);
    });
  },

  // ── Reloj ────────────────────────────────────────────────────────────────────────────
  /** Poco tiempo: tic seco con latido debajo. */
  'tick-low': (k) => {
    k.click(0, 1900, 0.5, 4, 0.02);
    k.tone({ f: [[0, 1100], [0.02, 700]], dur: 0.03, gain: 0.3 });
    k.thump(0, 76, 50, 0.09, 0.55);
  },
  /** Empieza el frenesí: subidón que acelera y remata con dos pitidos de alarma. */
  'frenzy-start': (k) => {
    k.tone({
      type: 'sawtooth',
      f: [[0, 196], [0.55, 1568]],
      dur: 0.6,
      gain: 0.28,
      lp: [[0, 800], [0.55, 7000]],
      trem: { rate: [[0, 8], [0.55, 32]], depth: 0.7 },
      pts: [[0.92, 1]],
    });
    k.noise({ dur: 0.6, gain: 0.4, bp: [[0, 600], [0.55, 8000]], q: 2, pts: [[0.92, 1]] });
    k.thump(0.6, 140, 45, 0.25, 0.8, 1.5);
    k.noise({ at: 0.6, dur: 0.12, gain: 0.35, hp: 3500 });
    k.tone({ type: 'square', at: 0.62, f: hz('D6'), dur: 0.08, gain: 0.22, lp: 4500, shape: 'flat', r: 0.015 });
    k.tone({ type: 'square', at: 0.72, f: hz('D6'), dur: 0.16, gain: 0.24, lp: 4500, shape: 'flat', r: 0.05 });
  },
  /** Cae la bandera: bocina de fin de partida. */
  flag: (k) => {
    const horn = k.through(k.filter('lowpass', 1700, 1.2), k.shaper('drive', 2.5), k.env(0, 0.85, 0.42, { shape: 'flat', a: 0.012, r: 0.09 }));
    const droop = (f: number): [number, number][] => [[0, f], [0.68, f], [0.85, f * 0.93]];
    const voices: [OscillatorType, number, number][] = [['sawtooth', 146.8, 0.3], ['sawtooth', 148.6, 0.3], ['sawtooth', 220, 0.2], ['sawtooth', 222.2, 0.16], ['square', 73.4, 0.22]];
    for (const [type, f, level] of voices) {
      const g = k.gain(level);
      k.osc(type, droop(f), 0, 0.85).connect(g);
      g.connect(horn);
    }
    k.noise({ dur: 0.85, gain: 0.06, lp: 3000, shape: 'flat', a: 0.012, r: 0.09 });
  },

  // ── Resultado y progreso ─────────────────────────────────────────────────────────────
  /**
   * Victoria (~2,1 s, re mayor): arpegio que trepa, nota sostenida, paso y salto a la octava,
   * armonizado en terceras, con timbal, platillo y dos chispas finales. Melodía propia.
   */
  victory: (k) => {
    const fx = k.echo(0.15, 0.22, 0.22, 3500);
    const lead: [number, string, number][] = [[0, 'A4', 0.13], [0.14, 'D5', 0.13], [0.28, 'F#5', 0.13], [0.42, 'A5', 0.44], [0.9, 'B5', 0.17], [1.08, 'D6', 0.85]];
    for (const [at, note, dur] of lead) brass(k, at, note, dur, 0.2, fx);
    const harmony: [number, string, number][] = [[0.42, 'F#5', 0.44], [0.9, 'G5', 0.17], [1.08, 'A5', 0.85], [1.08, 'F#5', 0.85]];
    for (const [at, note, dur] of harmony) brass(k, at, note, dur, 0.11, fx);
    const low: [number, string, number][] = [[0.42, 'D3', 0.44], [0.9, 'G3', 0.17], [1.08, 'D3', 0.85]];
    for (const [at, note, dur] of low) brass(k, at, note, dur, 0.16);
    k.thump(0.42, 120, 62, 0.22, 0.5);
    k.thump(1.08, 110, 52, 0.4, 0.7);
    k.noise({ at: 1.08, dur: 0.7, gain: 0.13, hp: 6000, floor: 0.02 });
    k.bell(1.22, hz('A6'), 0.3, 0.1, 2, 1.4, fx);
    k.bell(1.34, hz('D7'), 0.45, 0.1, 2, 1.4, fx);
  },
  /** Derrota (~2,1 s, re menor): frase que baja escalón a escalón y se apaga con un golpe sordo. */
  defeat: (k) => {
    const phrase: [number, string, number][] = [[0, 'D5', 0.34], [0.36, 'C5', 0.22], [0.6, 'A4', 0.34], [0.96, 'F4', 0.3]];
    for (const [at, note, dur] of phrase) {
      const f = hz(note);
      const bend: [number, number][] = [[0, f], [dur * 0.65, f], [dur, f * 0.965]];
      k.tone({ type: 'triangle', at, f: bend, dur, gain: 0.34, shape: 'flat', a: 0.015, r: 0.06 });
      k.tone({ type: 'sawtooth', at, f: bend, dur, gain: 0.13, lp: 1300, shape: 'flat', a: 0.015, r: 0.06 });
    }
    const last = hz('D4');
    const sink: [number, number][] = [[0, last], [0.35, last], [0.85, last * 0.94]];
    k.tone({ type: 'triangle', at: 1.28, f: sink, dur: 0.85, gain: 0.36, vib: { rate: 4.5, cents: 30, delay: 0.2 }, pts: [[0.05, 1], [0.5, 0.7]] });
    k.tone({ type: 'sawtooth', at: 1.28, f: sink, dur: 0.85, gain: 0.14, lp: [[0, 1300], [0.8, 400]], pts: [[0.05, 1], [0.5, 0.6]] });
    k.tone({ type: 'sawtooth', at: 1.28, f: hz('D2'), dur: 0.85, gain: 0.22, lp: [[0, 420], [0.8, 180]], pts: [[0.06, 1], [0.5, 0.6]] });
    k.thump(1.28, 90, 42, 0.3, 0.55);
  },
  /** Tablas: acorde suspendido que no resuelve y un vaivén de dos notas. */
  draw: (k) => {
    for (const note of ['D4', 'G4', 'A4']) {
      k.tone({ type: 'triangle', f: hz(note), dur: 0.9, gain: 0.17, hold: 0.1, floor: 0.03 });
    }
    const sway: [number, string, number][] = [[0, 'A4', 0.2], [0.22, 'G4', 0.2], [0.44, 'A4', 0.5]];
    for (const [at, note, dur] of sway) {
      k.tone({ at, f: hz(note) * 2, dur, gain: 0.2, shape: 'flat', a: 0.015, r: Math.min(0.2, dur * 0.5) });
    }
  },
  /** Trofeos ganados: cuatro monedas que suben, cada una con su rebote a la quinta. */
  'trophy-gain': (k) => {
    ['A5', 'B5', 'D6', 'F#6'].forEach((note, i) => {
      const at = i * 0.085;
      const f = hz(note);
      k.bell(at, f, 0.05, 0.22, 4, 1.8);
      k.bell(at + 0.035, f * 1.5, i === 3 ? 0.3 : 0.1, 0.24, 4, 1.8);
    });
    k.noise({ at: 0.29, dur: 0.2, gain: 0.05, hp: 7000 });
  },
  /** Trofeos perdidos: tres notas que resbalan y un «buomp» grave. */
  'trophy-loss': (k) => {
    ['A5', 'F5', 'D5'].forEach((note, i) => {
      const f = hz(note);
      k.tone({ type: 'triangle', at: i * 0.09, f: [[0, f], [0.07, f * 0.9]], dur: 0.085, gain: 0.34, floor: 0.05 });
    });
    k.tone({ at: 0.28, f: [[0, 196], [0.2, 82]], dur: 0.25, gain: 0.5, floor: 0.03 });
    k.noise({ at: 0.28, dur: 0.12, gain: 0.2, lp: 400 });
  },
  /** Subes de liga: escala a la carrera, redoble y un acorde brillante que se queda. */
  'league-up': (k) => {
    const fx = k.echo(0.15, 0.4, 0.3, 4500);
    ['D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6'].forEach((note, i) => {
      pluck(k, i * 0.05, hz(note), 0.11, 0.2, fx);
    });
    [0.3, 0.345, 0.385].forEach((at, i) => k.thump(at, 105, 72, 0.06, 0.3 + i * 0.12));
    k.thump(0.42, 110, 48, 0.45, 0.8, 1.5);
    k.noise({ dur: 0.42, gain: 0.1, hp: 5000, pts: [[0.95, 1]] });
    k.noise({ at: 0.42, dur: 0.9, gain: 0.16, hp: 5000, floor: 0.02 });
    ['D5', 'A5', 'D6', 'F#6', 'A6'].forEach((note, i) => {
      k.bell(0.42 + i * 0.01, hz(note), 1.1, 0.15, 2, 2, fx);
    });
    for (const note of ['D4', 'A4']) {
      k.tone({ type: 'sawtooth', at: 0.42, f: hz(note), dur: 1.0, gain: 0.1, lp: [[0, 3000], [0.8, 900]], hold: 0.2, floor: 0.05 });
    }
  },
  /** Desbloqueo: cerradura («clic-clac») y campanitas de premio. */
  unlock: (k) => {
    k.click(0, 1300, 0.55, 3, 0.028);
    k.thump(0, 180, 120, 0.055, 0.4);
    k.click(0.09, 2100, 0.5, 3, 0.028);
    k.tone({ type: 'square', at: 0.09, f: 300, dur: 0.035, gain: 0.2, lp: 1500 });
    const fx = k.echo(0.12, 0.35, 0.3, 6000);
    const chime: [number, string, number][] = [[0.2, 'F#6', 0.15], [0.28, 'A6', 0.15], [0.36, 'D7', 0.5]];
    for (const [at, note, dur] of chime) k.bell(at, hz(note), dur, 0.24, 2, 1.6, fx);
  },
} satisfies Partial<Record<SfxId, Recipe>>;
