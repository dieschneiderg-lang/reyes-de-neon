/**
 * src/training/openings — entrenador de aperturas.
 *
 *   // (a) Explorador (base de Lichess, CC0)
 *   const book = await loadOpeningBook();
 *   const { opening, continuations } = book.explore(history.map((m) => m.uci));
 *
 *   // (b) Repertorio
 *   const rep = new RepertoireStore();
 *   rep.addPresets('both');                                   // repertorio «de club» validado
 *   rep.addLine('w', '1.e4 e5 2.Nf3 Nc6 3.Bc4', 'Mi Italiana');  // propia (SAN o UCI)
 *   rep.addLine('b', book.lines[i].moves, book.lines[i].name, 'catalog');
 *
 *   // (c) Entrenamiento con repetición espaciada por posición
 *   const pick = rep.pickNextLine('w');                       // vencidas > nuevas > repaso libre
 *   const drill = new LineDrill(pick.line, { index: rep.index('w'), onPosition: (fen, ok) => rep.recordPosition('w', fen, ok) });
 *   drill.start(); drill.attempt({ from: 'e2', to: 'e4' }); drill.advance(); …
 *
 *   // (d) Tras una partida real
 *   rep.checkGame('w', game.history.map((m) => m.uci));      // { status, followedPlies, deviation }
 */
export { OpeningBook, createOpeningFetchLoader, loadOpeningBook, normalizeSearch, parseOpeningData } from './book';
export type { ExploreResult, OpeningContinuation, OpeningDataLoader, OpeningLineData, OpeningName } from './book';
export { LineDrill } from './drill';
export type { DrillAttempt, DrillOptions, DrillPhase } from './drill';
export { epdOf, parseMove, replay, sanOf, tokenizeMoves } from './moves';
export type { ReplayResult } from './moves';
export { PRESET_LINES } from './presets';
export {
  MAX_LINES,
  MAX_LINE_PLIES,
  REPERTOIRE_STORAGE_KEY,
  REPERTOIRE_VERSION,
  RepertoireIndex,
  RepertoireStore,
  applyPositionResult,
  checkGameAgainstRepertoire,
  emptyRepertoire,
  linePositionKeys,
  loadRepertoire,
  parseLine,
  pickNextLine,
  positionKey,
  positionStatus,
  serializeRepertoire,
  shortHash,
} from './repertoire';
export type {
  AddLineResult,
  LineParse,
  LinePick,
  LineSource,
  PositionInfo,
  PositionStatus,
  RepertoireCheck,
  RepertoireDeviation,
  RepertoireLine,
  RepertoireState,
} from './repertoire';
export type { PresetLine, RepertoireColor } from './types';
