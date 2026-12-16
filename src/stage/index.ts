/**
 * API pública de la arena (src/stage). Lo demás del módulo es interno.
 *
 *   const stage = new Stage({ container, theme, orientation: 'w', audio });
 *   stage.setPositionFromFen(fen);
 *   stage.setInteraction({ color: 'w', legalMovesFrom: (sq) => game.moves(sq), premoveFor: null });
 *   stage.events.on('moveIntent', ({ from, to, premove }) => …);
 *   await stage.playMove(record, tactics);
 *
 * Fase 2 (coreografías tácticas): `registerChoreography(tacticId, { before, during, after })`
 * — ver play/choreography.ts; ayudas y política de carteles/intensidad en choreo/kit.ts; las 50
 * genéricas en choreo/defaults.ts (se instalan solas al crear la Stage). Fin de partida sin jugada:
 * `stage.playResult('win' | 'loss' | 'draw', winner?, { banner? })`. Personajes: guía en rig/types.ts y ejemplo en characters/pawn.ts.
 */
export { Stage } from './stage';
export type { StageOptions, StageEvents, Highlights, DebugState } from './stage';
export type { InteractionConfig } from './input/interaction';
export { mountPortrait } from './portrait';
export type { PortraitOptions, PortraitHandle } from './portrait';
export { registerChoreography, defineChoreography, CHOREO_BUDGET, budgetFor } from './play/choreography';
export type { Choreography, ChoreoContext, MoveTimes, ChoreoBudget } from './play/choreography';
export type { ResultKind, ResultOptions } from './choreo/result';
export type { FxLayer, FxPoint, FxTarget, BannerOptions, BannerTone } from './fx/layer';
export type { Camera } from './fx/camera';
export type { Entity } from './play/world';
