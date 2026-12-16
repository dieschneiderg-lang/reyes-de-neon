/**
 * Identificadores de efectos de sonido y estados de música.
 * Contrato entre quien pide un sonido (stage, ui) y quien lo sintetiza (audio).
 * El audio se genera con WebAudio: no hay archivos.
 */
import type { PieceType } from './types';
import type { TacticCategory } from './tactics';

export const SFX_IDS = [
  // Interfaz
  'ui-tap',
  'ui-back',
  'ui-confirm',
  'ui-error',
  'ui-toggle',
  'ui-open',
  'ui-close',
  // Flujo de partida
  'match-found',
  'countdown-tick',
  'countdown-go',
  // Selección y jugadas
  'select',
  'deselect',
  'illegal',
  'premove-set',
  'premove-fire',
  // Desplazamiento de cada personaje
  'move-p',
  'move-n',
  'move-b',
  'move-r',
  'move-q',
  'move-k',
  // Ataque de cada personaje
  'atk-p',
  'atk-n',
  'atk-b',
  'atk-r',
  'atk-q',
  'atk-k',
  // Muerte de cada personaje ('die-k' = el rey cae en el mate)
  'die-p',
  'die-n',
  'die-b',
  'die-r',
  'die-q',
  'die-k',
  // Efectos genéricos de la arena
  'whoosh',
  'impact-light',
  'impact-heavy',
  'beam',
  'chain',
  'shatter',
  'sparkle',
  'scan',
  // Jugadas especiales y estados
  'castle',
  'en-passant',
  'promote',
  'check',
  'double-check',
  'checkmate',
  'stalemate',
  // Toques por categoría táctica
  'tactic-ataque',
  'tactic-linea',
  'tactic-material',
  'tactic-peon',
  'tactic-estilo',
  'tactic-epic',
  // Reloj
  'tick-low',
  'frenzy-start',
  'flag',
  // Resultado y progreso
  'victory',
  'defeat',
  'draw',
  'trophy-gain',
  'trophy-loss',
  'league-up',
  'unlock',
  // Emotes
  'emote-risa',
  'emote-llanto',
  'emote-furia',
  'emote-pulgar',
  'emote-gg',
  'emote-uy',
  'emote-zzz',
  'emote-corona',
  // Red
  'opponent-joined',
  'opponent-left',
  'reconnected',
  'draw-offer',
] as const;

export type SfxId = (typeof SFX_IDS)[number];

export type MusicMood = 'off' | 'menu' | 'match' | 'frenzy' | 'victory' | 'defeat';

export function moveSfx(piece: PieceType): SfxId {
  return `move-${piece}` as SfxId;
}
export function attackSfx(piece: PieceType): SfxId {
  return `atk-${piece}` as SfxId;
}
export function deathSfx(piece: PieceType): SfxId {
  return `die-${piece}` as SfxId;
}

/** Sonido base para una táctica según su categoría (las de intensidad 5 usan 'tactic-epic'). */
export const TACTIC_CATEGORY_SFX: Record<TacticCategory, SfxId> = {
  especial: 'sparkle',
  jaque: 'check',
  mate: 'checkmate',
  ataque: 'tactic-ataque',
  linea: 'tactic-linea',
  material: 'tactic-material',
  peon: 'tactic-peon',
  final: 'stalemate',
  estilo: 'tactic-estilo',
};

/**
 * Lo que stage y ui necesitan del audio. `src/audio` exporta un objeto que lo cumple;
 * así el resto del código no depende de cómo se sintetiza nada.
 */
export interface AudioPort {
  /** Reproduce un efecto. `intensity` 0–1 escala volumen/energía; `pan` −1 (izq.) … 1 (der.). */
  play(id: SfxId, opts?: { intensity?: number; pan?: number; delayMs?: number }): void;
  setMood(mood: MusicMood): void;
}

/** Audio mudo: útil en tests y antes de que el usuario toque la pantalla. */
export const SILENT_AUDIO: AudioPort = {
  play() {},
  setMood() {},
};
