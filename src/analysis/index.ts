/**
 * API pública del análisis con Stockfish.
 *
 *   const analyzer = new Analyzer({ rules });             // un worker de Stockfish propio
 *   const result = await analyzer.analyzeGame({ moves }, { onProgress });
 *   const watch = analyzer.watchPosition({ moves }, { multiPv: 3, onUpdate });
 *   await watch.stop();
 *   analyzer.dispose();
 *
 * Única excepción a la regla de módulos: importa el canal UCI de `src/engine/uci.ts` (arranque del
 * worker y lectura de líneas), nada más. Las reglas (SAN, FEN) llegan inyectadas con `rules`.
 */
export { Analyzer, DEFAULT_MOVETIME_MS, infoToScore } from './analyzer';
export type {
  AnalyzeGameOptions,
  AnalyzerOptions,
  GameAnalysis,
  GameInput,
  Line,
  MovePort,
  PlyAnalysis,
  PositionInput,
  PositionLine,
  PositionUpdate,
  PositionWatch,
  Terminal,
  WatchOptions,
} from './analyzer';
export { EngineError } from './session';
export {
  BEST_EQUIVALENT_WIN_LOSS,
  centipawnLoss,
  classifyMove,
  formatScore,
  gameAccuracy,
  MOVE_CLASS_LABEL,
  MOVE_CLASSES,
  moveAccuracy,
  WIN_LOSS_THRESHOLDS,
  winPercent,
  winPercentFor,
} from './scoring';
export type { MoveClass, Score } from './scoring';
