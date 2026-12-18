/**
 * API pública del motor de ajedrez del bot.
 *
 *   const bot = new BotEngine();
 *   const { move } = await bot.think({ moves, level: 3, clockMs, incMs });
 *
 * `BotEngine` trabaja en un Web Worker y añade el retardo humano. El nivel 5 lo juega
 * `StockfishEngine` (Stockfish en WASM, cargado bajo demanda); `createBotEngine(level)` elige.
 * `createStockfishBot({ elo: 1800 })` da un Stockfish con fuerza limitada (UCI_Elo, 1320–3190). `searchPosition`, `perft`
 * y `legalMovesUci` son funciones puras (sin Worker) para tests y como plan B.
 */
export { BotEngine } from './bot';
export {
  clampElo,
  createBotEngine,
  createStockfishBot,
  fallbackLevelForElo,
  isStockfishLevel,
  STOCKFISH_ELO_RANGE,
  STOCKFISH_LEVEL_ELO,
  StockfishEngine,
  stockfishMoveTime,
} from './stockfish';
export type { StockfishEngineOptions, StockfishStatus } from './stockfish';
// Canal UCI compartido con `src/analysis` (que lo importa directamente de './uci' para no arrastrar el bot).
export { createStockfishWorker, parseUciInfo, positionCommand, stockfishUrl } from './uci';
export type { UciInfo } from './uci';
export type { BotEngineOptions } from './bot';
export { legalMovesUci, perft, searchPosition } from './think';
export type { BotThinkRequest, BotThinkResult, SearchPositionLimits } from './think';
export { humanDelayMs, LONG_THINK_CAP_MS, planTime, THINK_CAP_MS, thinkCapMs } from './timeman';
export type { DelayHints, TimeMode, TimePlan } from './timeman';
