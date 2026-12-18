/** Tipos del entrenador de aperturas. Sin dependencias (lo importa también el validador en Node). */

export type RepertoireColor = 'w' | 'b';

/** Línea predefinida en SAN, desde la posición inicial, separada por espacios. */
export interface PresetLine {
  color: RepertoireColor;
  name: string;
  san: string;
}
