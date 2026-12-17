/**
 * API pública del motor de ajedrez del bot.
 *
 *   const bot = new BotEngine();
 *   const { move } = await bot.think({ moves, level: 3, clockMs, incMs });
 *
 * `BotEngine` trabaja en un Web Worker y añade el retardo humano. El nivel 5 lo juega
 * `StockfishEngine` (Stockfish en WASM, cargado bajo demanda); `createBotEngine(level)` elige. `searchPosition`, `perft`
 * y `legalMovesUci` son funciones puras (sin Worker) para tests y como plan B.
 */
export { BotEngine } from './bot';
export { createBotEngine, StockfishEngine } from './stockfish';
export type { StockfishEngineOptions, StockfishStatus } from './stockfish';
export type { BotEngineOptions } from './bot';
export { legalMovesUci, perft, searchPosition } from './think';
export type { BotThinkRequest, BotThinkResult, SearchPositionLimits } from './think';
export { humanDelayMs, planTime, THINK_CAP_MS } from './timeman';
export type { DelayHints, TimeMode, TimePlan } from './timeman';
