/**
 * API pública del motor de ajedrez del bot.
 *
 *   const bot = new BotEngine();
 *   const { move } = await bot.think({ moves, level: 3, clockMs, incMs });
 *
 * `BotEngine` trabaja en un Web Worker y añade el retardo humano. `searchPosition`, `perft`
 * y `legalMovesUci` son funciones puras (sin Worker) para tests y como plan B.
 */
export { BotEngine } from './bot';
export type { BotEngineOptions } from './bot';
export { legalMovesUci, perft, searchPosition } from './think';
export type { BotThinkRequest, BotThinkResult, SearchPositionLimits } from './think';
export { humanDelayMs, planTime, THINK_CAP_MS } from './timeman';
export type { DelayHints, TimeMode, TimePlan } from './timeman';
