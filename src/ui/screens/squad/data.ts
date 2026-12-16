// Datos de presentación del escuadrón (sin DOM).
import { CLIP_NAMES, type ClipName } from '../../../shared/characters';
import { attackSfx, deathSfx, moveSfx, type SfxId } from '../../../shared/sfx';
import type { PieceType } from '../../../shared/types';

/** Nombre de la pieza de ajedrez que encarna cada personaje. */
export const PIECE_NAMES: Record<PieceType, string> = {
  p: 'Peón',
  n: 'Caballo',
  b: 'Alfil',
  r: 'Torre',
  q: 'Dama',
  k: 'Rey',
};

/** Cómo se mueve cada pieza, en una frase. */
export const MOVE_TEXT: Record<PieceType, string> = {
  p: 'Avanza una casilla (dos en su primer paso) y captura en diagonal.',
  n: 'Salta en «L» por encima de cualquiera: dos casillas y una de lado.',
  b: 'Se desliza en diagonal todo lo lejos que quiera.',
  r: 'Recorre filas y columnas enteras en línea recta.',
  q: 'Junta torre y alfil: recto o en diagonal, sin límite.',
  k: 'Una casilla en cualquier dirección. Si cae, pierdes.',
};

/** Etiqueta de cada pose (lo que se ve al tocar la tarjeta). */
export const CLIP_LABELS: Record<ClipName, string> = {
  idle: 'En reposo',
  ready: 'En guardia',
  move: 'Marchando',
  attack: '¡Ataque!',
  cast: 'Apuntando',
  hit: '¡Au!',
  die: 'K.O.',
  cheer: '¡Celebrando!',
  scared: 'Con miedo',
  pinned: 'Clavado',
  sad: 'Derrotado',
  spawn: 'Aparece',
};

/** Poses por las que se pasa al tocar, empezando en la que sigue a «idle». */
export const TAP_CLIPS: readonly ClipName[] = CLIP_NAMES.filter((c) => c !== 'idle');

/** Siguiente pose del ciclo; tras la última vuelve al reposo y de ahí a la primera. */
export function nextClip(current: ClipName): ClipName {
  if (current === TAP_CLIPS[TAP_CLIPS.length - 1]) return 'idle';
  if (current === 'idle') return TAP_CLIPS[0];
  const i = TAP_CLIPS.indexOf(current);
  return TAP_CLIPS[(i + 1) % TAP_CLIPS.length];
}

/** Sonido que acompaña a cada pose (null = ninguno propio: suena un toque genérico). */
export function sfxForClip(piece: PieceType, clip: ClipName): SfxId | null {
  switch (clip) {
    case 'attack':
      return attackSfx(piece);
    case 'move':
      return moveSfx(piece);
    case 'die':
      return deathSfx(piece);
    case 'cheer':
      return 'sparkle';
    case 'hit':
      return 'impact-light';
    case 'spawn':
      return 'whoosh';
    case 'cast':
      return 'scan';
    default:
      return null;
  }
}
