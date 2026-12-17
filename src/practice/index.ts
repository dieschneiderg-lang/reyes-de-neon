/**
 * src/practice — ejercicios de táctica al estilo Lichess. Lógica pura (sin DOM ni ui/stage).
 *
 *   const bank = new PuzzleBank(createFetchLoader());
 *   const store = new PracticeStore();
 *   const pick = await bank.pick({ target: targetRating(r, 'normal'), theme: null, isPlayed: (gi) => store.isPlayed(gi) });
 *   const s = new PuzzleSession(pick.puzzle, { onVerdict: (win) => store.record({ … win }) });
 *   s.start(); s.attempt({ from, to }); s.advance(); …
 *
 * Datos: `public/puzzles/` (base de ejercicios de Lichess, CC0), ver data.ts.
 */
export { PuzzleBank, PICK_WINDOWS, pickInWindow } from './bank';
export type { PickOptions, PickResult } from './bank';
export { createFetchLoader, parseChunk, parseIndex, parsePuzzleRow } from './data';
export type { Puzzle, PuzzleChunkInfo, PuzzleIndex, PuzzleLoader } from './data';
export {
  DIFFICULTY_NAMES,
  DIFFICULTY_OFFSET,
  START_RATING,
  expectedScore,
  isDifficulty,
  kFactor,
  targetRating,
  updateRating,
} from './rating';
export type { Difficulty, RatingUpdate } from './rating';
export { PuzzleSession } from './session';
export type { AttemptResult, Hint, PlayedMove, SessionOptions, SessionOutcome, SessionPhase } from './session';
export {
  DAILY_GOAL_MS,
  PRACTICE_STORAGE_KEY,
  PracticeStore,
  applyResult,
  bitCount,
  bitGet,
  bitSet,
  createPracticeState,
  currentStreak,
  dayKey,
  decodeBits,
  encodeBits,
  loadPracticeState,
  serializePracticeState,
  themeAccuracy,
  todayStats,
} from './progress';
export type { PracticeState, PracticeStoreOptions, RecordInput, RecordResult, ThemeStats } from './progress';
export { PUZZLE_THEMES, PUZZLE_THEME_IDS, THEME_GROUPS, isPuzzleThemeId, themesByGroup } from './themes';
export type { PuzzleThemeGroup, PuzzleThemeId, PuzzleThemeInfo } from './themes';
