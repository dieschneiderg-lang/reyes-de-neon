/**
 * src/training — entrenadores serios para el jugador de club. Lógica pura (sin DOM ni ui/stage).
 *
 *  - `./endgames`: finales teóricos validados con Stockfish, sesión contra el motor y progreso.
 *  - `./openings`: explorador (base de Lichess), repertorio, entrenamiento espaciado y desviaciones.
 *
 * La repetición espaciada es la misma que la de los ejercicios (src/practice/srs.ts).
 * Importa de los submódulos: `import { EndgameSession } from '../training/endgames'`.
 */
export * as endgames from './endgames';
export * as openings from './openings';
export { VersionedStore, detectLocalStorage } from './storage';
export type { StorageLike, VersionedStoreOptions } from './storage';
