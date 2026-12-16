/**
 * Desbloqueos: temas de tablero y emotes que se ganan al alcanzar ciertos trofeos.
 * Cuenta el MÁXIMO HISTÓRICO: lo que se desbloquea no se pierde al bajar.
 */
import { BOARD_THEMES, BOARD_THEME_IDS } from '../shared/themes';
import type { BoardThemeId } from '../shared/themes';
import { EMOTE_IDS } from '../shared/types';
import type { EmoteId } from '../shared/types';

export type Unlockable =
  | { kind: 'theme'; id: BoardThemeId; name: string }
  | { kind: 'emote'; id: EmoteId; name: string };

/** Se desbloquea al alcanzar esos trofeos (cuenta el máximo histórico). */
export interface UnlockRule {
  item: Unlockable;
  minTrophies: number;
}

/** Nombre visible de cada emote. */
export const EMOTE_NAMES: Readonly<Record<EmoteId, string>> = Object.freeze({
  risa: 'Risa',
  llanto: 'Llanto',
  furia: 'Furia',
  pulgar: 'Pulgar arriba',
  gg: 'Bien jugado',
  uy: '¡Uy!',
  zzz: 'Siesta',
  corona: 'Corona',
});

/** Lo que trae todo perfil nuevo. */
export const STARTER_THEMES: readonly BoardThemeId[] = Object.freeze(['neon'] as const);
export const STARTER_EMOTES: readonly EmoteId[] = Object.freeze(['risa', 'pulgar', 'uy', 'gg'] as const);

const theme = (id: BoardThemeId, minTrophies: number): UnlockRule =>
  Object.freeze({ item: Object.freeze({ kind: 'theme', id, name: BOARD_THEMES[id].name } as const), minTrophies });
const emote = (id: EmoteId, minTrophies: number): UnlockRule =>
  Object.freeze({ item: Object.freeze({ kind: 'emote', id, name: EMOTE_NAMES[id] } as const), minTrophies });

/**
 * Reparto, de menor a mayor. Criterios:
 *  - El primero cae a los 30 trofeos: una victoria online típica (+30) o cinco contra el bot más fácil.
 *    La primera sesión ya se lleva algo.
 *  - Cada ascenso de liga hasta «Muralla de Torres» estrena tema (150, 350, 600) y a mitad de cada
 *    tramo espera un emote (250, 475).
 *  - En la parte alta los tramos son largos, así que los premios se intercalan con los ascensos:
 *    tema a los 750, ascenso a los 900, emote a los 1100 y el tema 'trono' con la última liga (1300).
 *  Resultado: contando ascensos y desbloqueos, siempre hay un premio a 200 trofeos o menos.
 */
export const UNLOCKS: readonly UnlockRule[] = Object.freeze([
  emote('llanto', 30),
  theme('plasma', 150),
  emote('furia', 250),
  theme('circuito', 350),
  emote('zzz', 475),
  theme('solar', 600),
  theme('glaciar', 750),
  emote('corona', 1100),
  theme('trono', 1300),
]);

/** El siguiente desbloqueo pendiente para ese máximo histórico, o null si ya está todo. */
export function nextUnlock(bestTrophies: number): UnlockRule | null {
  return UNLOCKS.find((rule) => !(bestTrophies >= rule.minTrophies)) ?? null;
}

export function isBoardThemeId(value: unknown): value is BoardThemeId {
  return typeof value === 'string' && (BOARD_THEME_IDS as readonly string[]).includes(value);
}

export function isEmoteId(value: unknown): value is EmoteId {
  return typeof value === 'string' && (EMOTE_IDS as readonly string[]).includes(value);
}

/**
 * Lista canónica de temas desbloqueados: los iniciales, los ganados por trofeos y los que ya
 * se tenían, sin repetidos y en el orden de BOARD_THEME_IDS.
 */
export function unlockedThemes(bestTrophies: number, owned: readonly BoardThemeId[] = []): BoardThemeId[] {
  const set = new Set<BoardThemeId>([...STARTER_THEMES, ...owned]);
  for (const rule of UNLOCKS) {
    if (rule.item.kind === 'theme' && bestTrophies >= rule.minTrophies) set.add(rule.item.id);
  }
  return BOARD_THEME_IDS.filter((id) => set.has(id));
}

/** Igual que `unlockedThemes`, para los emotes (en el orden de EMOTE_IDS). */
export function unlockedEmotes(bestTrophies: number, owned: readonly EmoteId[] = []): EmoteId[] {
  const set = new Set<EmoteId>([...STARTER_EMOTES, ...owned]);
  for (const rule of UNLOCKS) {
    if (rule.item.kind === 'emote' && bestTrophies >= rule.minTrophies) set.add(rule.item.id);
  }
  return EMOTE_IDS.filter((id) => set.has(id));
}
