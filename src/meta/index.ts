/**
 * src/meta — el progreso del jugador, guardado en su propio teléfono.
 *
 * Trofeos, ligas, rachas, desbloqueos, Libro de tácticas, ajustes e historial. No hay cuentas ni
 * servidor. Es lógica pura: se puede importar en Node sin tocar `window`; el almacenamiento se
 * inyecta en `ProfileStore` (y si no se indica, se usa localStorage cuando existe).
 *
 *   const store = new ProfileStore();
 *   const preview = store.previewTrophies({ mode: 'online', opponent });   // { win: 30, loss: -20, draw: 0 }
 *   const rewards = store.applyMatch({ mode: 'online', opponent, outcome: 'win', ... });
 */

// Ligas
export { LEAGUES, leagueFor, nextLeague } from './leagues';
export type { League } from './leagues';

// Desbloqueos
export { EMOTE_NAMES, nextUnlock, STARTER_EMOTES, STARTER_THEMES, UNLOCKS } from './unlocks';
export type { Unlockable, UnlockRule } from './unlocks';

// Libro de tácticas
export { MASTERY_NAMES, MASTERY_THRESHOLDS, masteryFor } from './mastery';
export type { Mastery } from './mastery';

// Trofeos (constantes útiles para explicar las reglas en pantalla)
export { BOT_TROPHY_CAPS, MAX_TROPHIES } from './trophies';

// Elo de partidas (Glicko-2)
export {
  BOT_ELO,
  BOT_RD,
  formatElo,
  MIN_RATED_PLIES,
  PROVISIONAL_RD,
  sanitizeOpponentElo,
  UNKNOWN_OPPONENT,
} from './elo';
export type { EloChange, EloState, EloView } from './elo';
export { expectedScore, GLICKO_DEFAULT, glickoUpdate, inflateRd, rateGame } from './glicko';
export type { GlickoGame, GlickoOptions, GlickoRating } from './glicko';

// Perfil
export { DEFAULT_SETTINGS, HISTORY_LIMIT, PROFILE_VERSION, SAVED_MOVES_LIMIT } from './profile';
export type { BoardStyle, MatchSummary, Profile, Settings } from './profile';

// Partidas
export type { MatchOutcomeInput, MatchRewards } from './match';

// Store
export { DEFAULT_STORAGE_KEY, ProfileStore } from './store';
export type { ProfileStoreOptions, StorageLike } from './store';

// Nombres
export { NAME_MAX_LENGTH, randomDefaultName, sanitizeName } from './names';
