/**
 * Notas musicales: nombre → número MIDI → frecuencia. Lógica pura.
 * Afinación estándar: A4 = 440 Hz.
 */

const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** 'A4' → 69, 'F#3' → 54, 'Bb2' → 46. Lanza si el nombre no es válido (es un error de programación). */
export function midi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`[audio] nota no válida: "${name}"`);
  const base = SEMITONES[m[1]!]!;
  const accidental = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + base + accidental;
}

/** Frecuencia en Hz de un número MIDI (admite decimales) o de un nombre de nota. */
export function hz(note: number | string): number {
  const n = typeof note === 'string' ? midi(note) : note;
  return 440 * 2 ** ((n - 69) / 12);
}

/** Varias notas separadas por espacios: 'D4 F#4 A4' → [62, 66, 69]. */
export function midis(names: string): number[] {
  return names.trim().split(/\s+/).map(midi);
}
