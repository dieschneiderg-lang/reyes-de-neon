/**
 * Las canciones del juego, como datos y funciones puras: dado un paso del secuenciador y la
 * intensidad, cada canción dice qué notas suenan. Aquí no hay WebAudio; de sintetizar se
 * encarga `deck.ts`.
 *
 * Toda la música es original. La forma está pensada para no cansar: vueltas de 8 compases,
 * un relleno cada 4, y secciones que alternan de una vuelta a otra (entra o calla la melodía,
 * hay un respiro sin batería…), de modo que la repetición exacta tarda 16 o 32 compases.
 *
 * Tonalidades: menú en si menor; partida y frenesí en re menor (el frenesí añade el mi bemol
 * frigio para la urgencia); victoria en re mayor y derrota en si menor, que desembocan en el menú.
 */
import type { MusicMood } from '../../shared/sfx';
import { midi, midis } from '../notes';

export type SongMood = Exclude<MusicMood, 'off'>;
export const SONG_MOODS: readonly SongMood[] = ['menu', 'match', 'frenzy', 'victory', 'defeat'];

export const STEPS_PER_BAR = 16;

/** Cada instrumento es una «pista» monofónica: sus notas no se solapan. */
export type Lane = 'bass' | 'arp' | 'lead' | 'pad' | 'kick' | 'snare' | 'hat';
export const LANES: readonly Lane[] = ['bass', 'arp', 'lead', 'pad', 'kick', 'snare', 'hat'];

export interface NoteEvent {
  lane: Lane;
  /** Notas MIDI: una en bajo, arpegio y melodía; tres en el colchón; ninguna en la percusión. */
  notes: readonly number[];
  /** Duración de la nota en pasos (admite decimales). */
  steps: number;
  /** Fuerza, 0–1. */
  vel: number;
  /** Apertura del filtro, 0–1. */
  bright: number;
  /** Solo charles: abierto. */
  open?: boolean;
}

export interface SongPos {
  /** Paso absoluto desde el inicio de la canción. */
  abs: number;
  /** Vuelta (cada vuelta son `bars` compases). */
  loop: number;
  /** Compás dentro de la vuelta. */
  bar: number;
  /** Semicorchea dentro del compás, 0–15. */
  step: number;
}

/** Timbre de cada canción: lo usa `deck.ts` para montar los instrumentos. */
export interface Patch {
  /** Nivel general de la canción. */
  level: number;
  bass: { wave: OscillatorType; cutoff: readonly [number, number]; level: number; sub: number };
  arp: { wave: OscillatorType; cutoff: readonly [number, number]; level: number; echo: number; pan: number };
  lead: { wave: OscillatorType; cutoff: number; level: number; echo: number; vibrato: number; pan: number };
  pad: { cutoff: number; level: number; attack: number };
  drums: { kick: number; snare: number; hat: number };
  /** Eco con realimentación sincronizado al tempo (en pasos). */
  echo: { steps: number; feedback: number; tone: number };
}

export interface Song {
  mood: SongMood;
  bpm: number;
  /** Compases por vuelta. */
  bars: number;
  /** true = remate: suena una vez y da paso al menú. */
  oneShot: boolean;
  patch: Patch;
  /** Añade a `out` las notas que empiezan en esta posición. */
  events(pos: SongPos, intensity: number, out: NoteEvent[]): void;
}

// ── Utilidades de escritura ──────────────────────────────────────────────────────────────

interface Chord {
  bass: number;
  pad: readonly number[];
  arp: readonly number[];
}

function ch(bass: string, pad: string, arp: string): Chord {
  return { bass: midi(bass), pad: midis(pad), arp: midis(arp) };
}

/** Un compás tiene uno o dos acordes (el segundo entra en la mitad). */
type Harmony = readonly (readonly Chord[])[];

function chordAt(harmony: Harmony, bar: number, step: number): Chord {
  const chords = harmony[bar]!;
  return chords.length > 1 && step >= 8 ? chords[1]! : chords[0]!;
}

/** Patrón de 16 pasos: 'x' fuerte, 'o' medio, '-' fantasma, '.' silencio. */
function hit(pattern: string, step: number): number {
  switch (pattern.charCodeAt(step)) {
    case 120:
      return 1;
    case 111:
      return 0.62;
    case 45:
      return 0.34;
    default:
      return 0;
  }
}

/** Melodía de un compás: [paso, nota, duración en pasos]. */
type Phrase = readonly (readonly [number, string, number])[];

function leadAt(phrases: readonly Phrase[], pos: SongPos, out: NoteEvent[], vel: number, bright: number, transpose = 0): void {
  for (const [step, note, len] of phrases[pos.bar]!) {
    if (step === pos.step) {
      out.push({ lane: 'lead', notes: [midi(note) + transpose], steps: len - 0.25, vel, bright });
    }
  }
}

function drum(out: NoteEvent[], lane: 'kick' | 'snare', vel: number): void {
  if (vel > 0) out.push({ lane, notes: [], steps: 1, vel, bright: 0.5 });
}

function hat(out: NoteEvent[], vel: number, open = false, steps = 0.45): void {
  if (vel > 0) out.push({ lane: 'hat', notes: [], steps, vel, bright: 0.5, open });
}

const isFill = (pos: SongPos): boolean => pos.bar % 4 === 3;

// ── Menú: synthwave tranquilo, 92 bpm, si menor ──────────────────────────────────────────

const MENU_HARMONY: Harmony = [
  [ch('B2', 'D4 F#4 C#5', 'B3 F#4 C#5 D5')],
  [ch('G2', 'D4 F#4 B4', 'G3 D4 F#4 B4')],
  [ch('E2', 'D4 G4 B4', 'E3 B3 D4 G4')],
  [ch('F#2', 'C#4 E4 A4', 'F#3 C#4 E4 A4')],
  [ch('B2', 'D4 F#4 B4', 'B3 F#4 B4 D5')],
  [ch('A2', 'D4 F#4 A4', 'A3 F#4 A4 D5')],
  [ch('G2', 'D4 F#4 B4', 'G3 D4 F#4 B4')],
  [ch('A2', 'D4 E4 A4', 'A3 E4 A4 D5'), ch('A2', 'C#4 E4 A4', 'A3 E4 A4 C#5')],
];

const MENU_LEAD: readonly Phrase[] = [
  [[0, 'F#5', 6], [6, 'E5', 2], [8, 'D5', 6], [14, 'B4', 2]],
  [[0, 'D5', 8], [8, 'E5', 4], [12, 'F#5', 4]],
  [[0, 'G5', 6], [6, 'F#5', 2], [8, 'E5', 8]],
  [[0, 'C#5', 6], [6, 'E5', 4], [10, 'F#5', 6]],
  [[0, 'B5', 6], [6, 'A5', 2], [8, 'F#5', 8]],
  [[0, 'A5', 4], [4, 'F#5', 4], [8, 'D5', 4], [12, 'E5', 4]],
  [[0, 'D5', 10], [10, 'B4', 6]],
  [[0, 'E5', 8], [8, 'C#5', 8]],
];

const MENU_ARP_A = [0, 1, 2, 3, 2, 1, 2, 3];
const MENU_ARP_B = [0, 2, 1, 3, 2, 3, 1, 2];

const MENU: Song = {
  mood: 'menu',
  bpm: 92,
  bars: 8,
  oneShot: false,
  patch: {
    level: 0.9,
    bass: { wave: 'sawtooth', cutoff: [220, 620], level: 0.5, sub: 0.5 },
    arp: { wave: 'sawtooth', cutoff: [700, 2600], level: 0.2, echo: 0.5, pan: -0.25 },
    lead: { wave: 'triangle', cutoff: 2600, level: 0.3, echo: 0.45, vibrato: 12, pan: 0.15 },
    pad: { cutoff: 950, level: 0.16, attack: 0.35 },
    drums: { kick: 0.6, snare: 0.22, hat: 0.1 },
    echo: { steps: 3, feedback: 0.42, tone: 2400 },
  },
  events(pos, _intensity, out) {
    const { bar, step } = pos;
    const chords = MENU_HARMONY[bar]!;
    const chord = chordAt(MENU_HARMONY, bar, step);
    const sectionB = pos.loop % 2 === 1;
    const fill = isFill(pos);
    // Arranque: los dos primeros compases de todos entran sin batería.
    const intro = pos.loop === 0 && bar < 2;

    // Colchón: un acorde por compás (dos en el último).
    if (step === 0 || (step === 8 && chords.length > 1)) {
      const len = chords.length > 1 ? 8 : 16;
      out.push({ lane: 'pad', notes: chord.pad, steps: len - 0.75, vel: 0.6, bright: 0.5 });
    }

    // Bajo: notas largas; en los rellenos camina.
    if (step === 0) out.push({ lane: 'bass', notes: [chord.bass], steps: 5.5, vel: 0.8, bright: 0.4 });
    if (step === 8) out.push({ lane: 'bass', notes: [chord.bass], steps: fill ? 3.5 : 5.5, vel: 0.7, bright: 0.35 });
    if (fill && step === 12) out.push({ lane: 'bass', notes: [chord.bass + 12], steps: 1.7, vel: 0.65, bright: 0.5 });
    if (step === 14 && (fill || sectionB)) out.push({ lane: 'bass', notes: [chord.bass + 7], steps: 1.7, vel: 0.6, bright: 0.5 });

    // Arpegio en corcheas; en los rellenos, una carrerilla de semicorcheas una octava arriba.
    if (fill && step >= 12) {
      out.push({ lane: 'arp', notes: [chord.arp[step - 12]! + 24], steps: 0.8, vel: 0.5 + (step - 12) * 0.08, bright: 0.7 });
    } else if (step % 2 === 0) {
      const pattern = sectionB ? MENU_ARP_B : MENU_ARP_A;
      const accent = step % 4 === 0;
      out.push({ lane: 'arp', notes: [chord.arp[pattern[step / 2]!]! + 12], steps: 1.6, vel: accent ? 0.7 : 0.5, bright: accent ? 0.6 : 0.4 });
    }

    // Melodía: solo en las vueltas impares.
    if (sectionB) leadAt(MENU_LEAD, pos, out, 0.7, 0.5);

    // Batería suave.
    if (!intro) {
      drum(out, 'kick', hit(fill ? 'x.......x.....o.' : sectionB ? 'x.......x.o.....' : 'x.......x.......', step));
      drum(out, 'snare', hit(fill ? '....o.......o-ox' : sectionB ? '....o.......o...' : '....-.......o...', step));
      hat(out, hit(sectionB ? '..o...o...o...o.' : '..-...-...-...-.', step));
    }
  },
};

// ── Partida: pulso con bajo y arpegio, 118 bpm, re menor ─────────────────────────────────

const MATCH_HARMONY: Harmony = [
  [ch('D2', 'D4 F4 A4', 'D4 F4 A4 D5')],
  [ch('D2', 'C4 F4 A4', 'D4 F4 A4 C5')],
  [ch('Bb1', 'D4 F4 Bb4', 'Bb3 D4 F4 Bb4')],
  [ch('C2', 'C4 E4 G4', 'C4 E4 G4 C5')],
  [ch('D2', 'D4 F4 A4', 'D4 A4 D5 F5')],
  [ch('F2', 'C4 F4 A4', 'F4 A4 C5 F5')],
  [ch('G2', 'D4 G4 Bb4', 'G4 Bb4 D5 G5')],
  [ch('A1', 'C#4 E4 A4', 'A3 C#4 E4 A4')],
];

const MATCH_LEAD_A: readonly Phrase[] = [
  [[0, 'A4', 4], [4, 'D5', 4], [8, 'F5', 6], [14, 'E5', 2]],
  [[0, 'D5', 8], [12, 'A4', 4]],
  [[0, 'Bb4', 4], [4, 'D5', 4], [8, 'F5', 4], [12, 'G5', 4]],
  [[0, 'E5', 6], [6, 'C5', 2], [8, 'G4', 8]],
  [[0, 'A5', 6], [6, 'G5', 2], [8, 'F5', 4], [12, 'D5', 4]],
  [[0, 'C5', 4], [4, 'F5', 4], [8, 'A5', 8]],
  [[0, 'Bb5', 6], [6, 'A5', 2], [8, 'G5', 4], [12, 'D5', 4]],
  [[0, 'E5', 4], [4, 'C#5', 4], [8, 'A4', 4], [12, 'C#5', 2], [14, 'E5', 2]],
];

const MATCH_LEAD_B: readonly Phrase[] = [
  [[0, 'D5', 3], [3, 'F5', 3], [6, 'A5', 2], [8, 'D6', 6], [14, 'C6', 2]],
  [[0, 'A5', 6], [6, 'F5', 2], [8, 'D5', 8]],
  [[0, 'F5', 4], [4, 'D5', 4], [8, 'Bb4', 4], [12, 'D5', 4]],
  [[0, 'E5', 4], [4, 'G5', 4], [8, 'C6', 6]],
  [[0, 'D6', 3], [3, 'A5', 3], [6, 'F5', 2], [8, 'A5', 8]],
  [[0, 'C6', 6], [6, 'A5', 2], [8, 'F5', 4], [12, 'A5', 4]],
  [[0, 'G5', 4], [4, 'Bb5', 4], [8, 'D6', 6], [14, 'Bb5', 2]],
  [[0, 'A5', 6], [6, 'G5', 2], [8, 'E5', 4], [12, 'C#5', 4]],
];

const MATCH_ARP_A = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 3, 1, 2];
const MATCH_ARP_B = [3, 2, 1, 0, 1, 2, 3, 2, 3, 2, 1, 0, 1, 2, 1, 3];

/** Bajo de la partida: [paso, semitonos sobre la fundamental, duración]. Tres niveles de actividad. */
type BassLine = readonly (readonly [number, number, number])[];
const MATCH_BASS_CALM: BassLine = [[0, 0, 3.5], [4, 0, 1.6], [6, 12, 1.6], [8, 0, 3.5], [12, 0, 1.6], [14, 7, 1.6]];
const MATCH_BASS_PULSE: BassLine = [[0, 0, 1.5], [2, 0, 1.5], [4, 0, 1.5], [6, 12, 1.5], [8, 0, 1.5], [10, 0, 1.5], [12, 0, 1.5], [14, 12, 1.5]];
const MATCH_BASS_DRIVE: BassLine = [
  [0, 0, 1.5], [2, 0, 0.85], [3, 0, 0.85], [4, 0, 1.5], [6, 12, 0.85], [7, 0, 0.85],
  [8, 0, 1.5], [10, 0, 0.85], [11, 0, 0.85], [12, 0, 1.5], [14, 12, 0.85], [15, 7, 0.85],
];
/** Relleno del bajo: el último tiempo sube y baja de octava. */
const BASS_FILL: BassLine = [[12, 0, 0.85], [13, 12, 0.85], [14, 7, 0.85], [15, 12, 0.85]];

function bassLine(line: BassLine, fill: boolean, chord: Chord, step: number, out: NoteEvent[], bright: number): void {
  const source = fill && step >= 12 ? BASS_FILL : line;
  for (const [at, semis, len] of source) {
    if (at !== step) continue;
    // En un relleno, la última nota normal antes del tiempo 4 se acorta para no pisarlo.
    const steps = fill && at < 12 ? Math.min(len, 12 - at - 0.15) : len;
    out.push({ lane: 'bass', notes: [chord.bass + semis], steps, vel: step % 4 === 0 ? 0.85 : 0.65, bright });
  }
}

const MATCH: Song = {
  mood: 'match',
  bpm: 118,
  bars: 8,
  oneShot: false,
  patch: {
    level: 0.9,
    bass: { wave: 'sawtooth', cutoff: [240, 1000], level: 0.5, sub: 0.45 },
    arp: { wave: 'square', cutoff: [800, 3600], level: 0.13, echo: 0.4, pan: -0.25 },
    lead: { wave: 'sawtooth', cutoff: 3000, level: 0.2, echo: 0.4, vibrato: 10, pan: 0.15 },
    pad: { cutoff: 1100, level: 0.13, attack: 0.25 },
    drums: { kick: 0.7, snare: 0.26, hat: 0.11 },
    echo: { steps: 3, feedback: 0.36, tone: 2800 },
  },
  events(pos, intensity, out) {
    const { bar, step } = pos;
    const chord = chordAt(MATCH_HARMONY, bar, step);
    const section = pos.loop % 4;
    const fill = isFill(pos);
    // Respiro: en la tercera vuelta, los cuatro primeros compases van sin batería y a medio gas.
    const breakdown = section === 2 && bar < 4;
    const bright = 0.3 + 0.6 * intensity;

    if (step === 0) out.push({ lane: 'pad', notes: chord.pad, steps: 15.25, vel: breakdown ? 0.8 : 0.55, bright: 0.4 + 0.4 * intensity });

    const line = breakdown || intensity < 0.34 ? MATCH_BASS_CALM : intensity < 0.67 ? MATCH_BASS_PULSE : MATCH_BASS_DRIVE;
    bassLine(line, fill, chord, step, out, bright);

    // Arpegio: semicorcheas (corcheas si la cosa está tranquila); carrerilla en los rellenos.
    const pattern = pos.loop % 2 === 1 ? MATCH_ARP_B : MATCH_ARP_A;
    if (fill && step >= 12) {
      out.push({ lane: 'arp', notes: [chord.arp[step - 12]! + 24], steps: 0.8, vel: 0.55 + (step - 12) * 0.1, bright: bright + 0.1 });
    } else if (breakdown) {
      if (step % 2 === 0) out.push({ lane: 'arp', notes: [chord.arp[pattern[step]!]!], steps: 1.6, vel: 0.6, bright: bright * 0.8 });
    } else if (intensity >= 0.25 || step % 2 === 0) {
      const sixteenths = intensity >= 0.25;
      const accent = step % 4 === 0;
      out.push({ lane: 'arp', notes: [chord.arp[pattern[step]!]! + 12], steps: sixteenths ? 0.8 : 1.6, vel: accent ? 0.75 : 0.5, bright: accent ? bright + 0.1 : bright });
    }

    // Melodía: en la segunda y la cuarta vuelta, con frases distintas.
    if (section === 1) leadAt(MATCH_LEAD_A, pos, out, 0.7, bright);
    if (section === 3) leadAt(MATCH_LEAD_B, pos, out, 0.75, bright);

    if (!breakdown) {
      const kick = fill ? 'x.......x.x...x.' : intensity < 0.34 ? 'x.......x.......' : intensity < 0.67 ? 'x.......x.x.....' : 'x...x...x...x...';
      drum(out, 'kick', hit(kick, step));
      drum(out, 'snare', hit(fill ? '....x.......xoox' : intensity < 0.2 ? '............o...' : '....x.......x...', step));
      if (intensity >= 0.7) hat(out, hit('o-x-o-x-o-x-o-x-', step));
      else if (intensity >= 0.3) hat(out, hit('..o...o...o...o.', step));
    }
  },
};

// ── Frenesí: 150 bpm, re menor con mi bemol frigio ───────────────────────────────────────

const FRENZY_HARMONY: Harmony = [
  [ch('D2', 'D4 F4 A4', 'D5 F5 A5 D6')],
  [ch('D2', 'D4 F4 A4', 'A4 D5 F5 A5')],
  [ch('Eb2', 'Eb4 G4 Bb4', 'Eb5 G5 Bb5 Eb6')],
  [ch('D2', 'D4 F4 A4', 'D5 F5 A5 D6')],
  [ch('Bb1', 'D4 F4 Bb4', 'D5 F5 Bb5 D6')],
  [ch('G2', 'D4 G4 Bb4', 'D5 G5 Bb5 D6')],
  [ch('Eb2', 'Eb4 G4 Bb4', 'Eb5 G5 Bb5 Eb6')],
  [ch('A1', 'C#4 E4 A4', 'C#5 E5 A5 C#6')],
];

const FRENZY_LEAD: readonly Phrase[] = [
  [[0, 'A5', 3], [3, 'D6', 3], [6, 'A5', 2], [8, 'F6', 3], [11, 'E6', 3], [14, 'D6', 2]],
  [[0, 'A5', 3], [3, 'D6', 3], [6, 'A5', 2], [8, 'D6', 8]],
  [[0, 'Bb5', 3], [3, 'Eb6', 3], [6, 'Bb5', 2], [8, 'G6', 3], [11, 'F6', 3], [14, 'Eb6', 2]],
  [[0, 'A5', 3], [3, 'D6', 3], [6, 'F6', 2], [8, 'A6', 8]],
  [[0, 'F6', 3], [3, 'D6', 3], [6, 'Bb5', 2], [8, 'F6', 3], [11, 'D6', 3], [14, 'Bb5', 2]],
  [[0, 'G6', 3], [3, 'D6', 3], [6, 'Bb5', 2], [8, 'G6', 8]],
  [[0, 'G6', 3], [3, 'Eb6', 3], [6, 'Bb5', 2], [8, 'Eb6', 3], [11, 'G6', 3], [14, 'Bb6', 2]],
  [[0, 'A6', 2], [2, 'E6', 2], [4, 'C#6', 2], [6, 'A5', 2], [8, 'C#6', 2], [10, 'E6', 2], [12, 'A6', 4]],
];

const FRENZY_BASS = [0, 0, 12, 0, 0, 12, 0, 0, 12, 0, 0, 12, 0, 0, 12, 12];
const FRENZY_ARP_A = [0, 1, 2, 3, 0, 1, 2, 3, 1, 2, 3, 2, 1, 2, 3, 2];
const FRENZY_ARP_B = [3, 1, 2, 0, 3, 1, 2, 0, 3, 2, 1, 2, 3, 2, 1, 0];

const FRENZY: Song = {
  mood: 'frenzy',
  bpm: 150,
  bars: 8,
  oneShot: false,
  patch: {
    level: 0.9,
    bass: { wave: 'sawtooth', cutoff: [320, 1500], level: 0.46, sub: 0.4 },
    arp: { wave: 'sawtooth', cutoff: [1000, 5200], level: 0.1, echo: 0.3, pan: -0.3 },
    lead: { wave: 'square', cutoff: 4200, level: 0.14, echo: 0.35, vibrato: 8, pan: 0.2 },
    pad: { cutoff: 2200, level: 0.12, attack: 0.012 },
    drums: { kick: 0.75, snare: 0.3, hat: 0.12 },
    echo: { steps: 2, feedback: 0.3, tone: 3200 },
  },
  events(pos, intensity, out) {
    const { bar, step } = pos;
    const chord = chordAt(FRENZY_HARMONY, bar, step);
    const odd = pos.loop % 2 === 1;
    const fill = isFill(pos);
    const bright = 0.6 + 0.4 * intensity;

    // Colchón a golpes sincopados en vez de sostenido.
    if (step === 0 || step === 6 || step === 10) out.push({ lane: 'pad', notes: chord.pad, steps: 1.7, vel: step === 0 ? 0.8 : 0.6, bright: 0.8 });

    // Bajo en semicorcheas saltando de octava.
    out.push({ lane: 'bass', notes: [chord.bass + FRENZY_BASS[step]!], steps: 0.8, vel: step % 4 === 0 ? 0.9 : 0.65, bright });

    // Arpegio agudo; en los rellenos trepa dos octavas.
    if (fill && step >= 8) {
      const i = step - 8;
      out.push({ lane: 'arp', notes: [chord.arp[i % 4]! + (i >= 4 ? 12 : 0)], steps: 0.8, vel: 0.5 + i * 0.06, bright: 1 });
    } else {
      const pattern = odd ? FRENZY_ARP_B : FRENZY_ARP_A;
      out.push({ lane: 'arp', notes: [chord.arp[pattern[step]!]!], steps: 0.8, vel: step % 4 === 0 ? 0.75 : 0.5, bright });
    }

    // Melodía de sirena. En las vueltas impares solo hace la llamada (primera mitad del compás).
    if (!odd || step < 8) leadAt(FRENZY_LEAD, pos, out, 0.6 + 0.3 * intensity, bright);

    drum(out, 'kick', hit(fill ? (bar === 7 ? 'x...x...x.x.x.x.' : 'x...x...x...x.x.') : 'x...x...x...x...', step));
    drum(out, 'snare', hit(fill ? (bar === 7 ? '....x...o.o.oxxx' : '....x.......xoox') : '....x.......x...', step));
    // Charles en semicorcheas, abierto en los contratiempos.
    if (step % 4 === 2) hat(out, 0.8, true, 0.9);
    else hat(out, step % 4 === 0 ? 0.55 : 0.34);
  },
};

// ── Victoria: remate de tres compases, 126 bpm, re mayor ─────────────────────────────────

const VICTORY_HARMONY: Harmony = [
  [ch('D2', 'D4 F#4 A4', 'D5 F#5 A5 D6'), ch('G2', 'D4 G4 B4', 'D5 G5 B5 D6')],
  [ch('A2', 'C#4 E4 A4', 'C#5 E5 A5 C#6'), ch('A2', 'D4 E4 A4', 'D5 E5 A5 D6')],
  [ch('D2', 'D4 F#4 A4', 'D5 F#5 A5 D6')],
];

const VICTORY_LEAD: readonly Phrase[] = [
  [[0, 'F#5', 2], [2, 'A5', 2], [4, 'D6', 4], [8, 'B5', 2], [10, 'D6', 2], [12, 'G6', 4]],
  [[0, 'E6', 3], [3, 'C#6', 3], [6, 'A5', 2], [8, 'E6', 4], [12, 'D6', 2], [14, 'E6', 2]],
  [[0, 'F#6', 10]],
];

const VICTORY: Song = {
  mood: 'victory',
  bpm: 126,
  bars: 3,
  oneShot: true,
  patch: {
    level: 0.95,
    bass: { wave: 'sawtooth', cutoff: [300, 1300], level: 0.46, sub: 0.45 },
    arp: { wave: 'square', cutoff: [1200, 5000], level: 0.11, echo: 0.4, pan: -0.25 },
    lead: { wave: 'sawtooth', cutoff: 4200, level: 0.2, echo: 0.4, vibrato: 12, pan: 0.15 },
    pad: { cutoff: 2400, level: 0.14, attack: 0.03 },
    drums: { kick: 0.75, snare: 0.3, hat: 0.13 },
    echo: { steps: 3, feedback: 0.38, tone: 3600 },
  },
  events(pos, _intensity, out) {
    const { bar, step } = pos;
    const chords = VICTORY_HARMONY[bar]!;
    const chord = chordAt(VICTORY_HARMONY, bar, step);
    const last = bar === 2;

    if (step === 0 || (step === 8 && chords.length > 1)) {
      out.push({ lane: 'pad', notes: chord.pad, steps: last ? 12 : 7.4, vel: 0.8, bright: 0.9 });
    }
    if (last) {
      // Acorde final: bajo largo, arpegio que trepa dos octavas, bombo y platillo.
      if (step === 0) {
        out.push({ lane: 'bass', notes: [chord.bass], steps: 12, vel: 0.9, bright: 0.8 });
        drum(out, 'kick', 1);
        hat(out, 1, true, 7);
      }
      if (step < 8) out.push({ lane: 'arp', notes: [chord.arp[step % 4]! + (step >= 4 ? 12 : 0)], steps: 0.8, vel: 0.7, bright: 1 });
    } else {
      if (step % 2 === 0) out.push({ lane: 'bass', notes: [chord.bass + (step % 8 === 6 ? 12 : 0)], steps: 1.5, vel: step % 4 === 0 ? 0.9 : 0.7, bright: 0.8 });
      out.push({ lane: 'arp', notes: [chord.arp[step % 4]!], steps: 0.8, vel: step % 4 === 0 ? 0.75 : 0.55, bright: 0.9 });
      const roll = bar === 1;
      drum(out, 'kick', hit(roll ? 'x...x...x...x.x.' : 'x...x...x...x...', step));
      drum(out, 'snare', hit(roll ? '....x.......xoxx' : '....x.......x...', step));
      hat(out, hit('..x...x...x...x.', step));
    }
    leadAt(VICTORY_LEAD, pos, out, 0.85, 0.9);
  },
};

// ── Derrota: remate de dos compases lentos, 84 bpm, si menor ─────────────────────────────

const DEFEAT_HARMONY: Harmony = [
  [ch('B2', 'D4 F#4 B4', 'B3 D4 F#4 B4'), ch('G2', 'D4 G4 B4', 'G3 B3 D4 G4')],
  [ch('E2', 'E4 G4 B4', 'E3 G3 B3 E4'), ch('F#2', 'C#4 F#4 B4', 'F#3 B3 C#4 F#4')],
];

const DEFEAT_LEAD: readonly Phrase[] = [
  [[0, 'F#5', 6], [6, 'E5', 2], [8, 'D5', 6], [14, 'B4', 2]],
  [[0, 'B4', 4], [4, 'A4', 4], [8, 'G4', 4], [12, 'F#4', 4]],
];

const DEFEAT: Song = {
  mood: 'defeat',
  bpm: 84,
  bars: 2,
  oneShot: true,
  patch: {
    level: 0.9,
    bass: { wave: 'sawtooth', cutoff: [180, 420], level: 0.5, sub: 0.5 },
    arp: { wave: 'triangle', cutoff: [500, 1500], level: 0.2, echo: 0.55, pan: -0.2 },
    lead: { wave: 'triangle', cutoff: 1800, level: 0.34, echo: 0.5, vibrato: 16, pan: 0.1 },
    pad: { cutoff: 700, level: 0.2, attack: 0.3 },
    drums: { kick: 0.5, snare: 0.2, hat: 0.08 },
    echo: { steps: 3, feedback: 0.46, tone: 1800 },
  },
  events(pos, _intensity, out) {
    const { bar, step } = pos;
    const chord = chordAt(DEFEAT_HARMONY, bar, step);
    if (step % 8 === 0) {
      out.push({ lane: 'pad', notes: chord.pad, steps: 7.4, vel: 0.75, bright: 0.3 });
      out.push({ lane: 'bass', notes: [chord.bass], steps: 7.2, vel: 0.75, bright: 0.2 });
    }
    // Arpegio que gotea hacia abajo, una nota por tiempo.
    if (step % 4 === 0) out.push({ lane: 'arp', notes: [chord.arp[3 - ((step / 4) % 4)]! + 12], steps: 3, vel: 0.5, bright: 0.3 });
    if (step === 0) drum(out, 'kick', 0.7);
    leadAt(DEFEAT_LEAD, pos, out, 0.75, 0.4);
  },
};

// ── Acceso ───────────────────────────────────────────────────────────────────────────────

export const SONGS: Record<SongMood, Song> = { menu: MENU, match: MATCH, frenzy: FRENZY, victory: VICTORY, defeat: DEFEAT };

/** Segundos que dura una semicorchea de la canción. */
export function stepSeconds(song: Song): number {
  return 60 / song.bpm / 4;
}

/** Pasos de una vuelta completa. */
export function loopSteps(song: Song): number {
  return song.bars * STEPS_PER_BAR;
}

export function positionOf(song: Song, abs: number): SongPos {
  const perLoop = loopSteps(song);
  const inLoop = ((abs % perLoop) + perLoop) % perLoop;
  return { abs, loop: Math.floor(abs / perLoop), bar: Math.floor(inLoop / STEPS_PER_BAR), step: inLoop % STEPS_PER_BAR };
}

/** Las notas que empiezan en el paso absoluto `abs`. */
export function eventsAt(song: Song, abs: number, intensity: number): NoteEvent[] {
  const out: NoteEvent[] = [];
  const x = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0;
  song.events(positionOf(song, abs), x, out);
  return out;
}
