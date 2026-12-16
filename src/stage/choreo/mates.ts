/**
 * Coreografías propias — Mates y ahogado (categorías 'mate' + 'ahogado').
 *
 * Ids de este archivo (10):
 *   mate, mate-pasillo, mate-coz, mate-pastor, mate-loco,
 *   mate-beso, mate-charreteras, mate-escalera, mate-peon, ahogado
 *
 * Cómo se rellena: dentro de register(), una llamada por táctica a
 *   defineChoreography('<id>', { during(ctx) { … } });
 * (import { defineChoreography } from '../play/choreography'; ayudas en ./kit, ejemplo en su cabecera).
 * Lo que se defina aquí pisa la coreografía genérica de ./defaults.ts; si quieres partir de ella,
 * defaultChoreography(id) la devuelve. Lo que no se defina, sigue con la genérica.
 * Política de carteles, sonido y tiempos: la de ./kit.ts (kit.announce, kit.deadline…).
 * Verificación visual: dev/tactics.html?id=<id>&auto=1 y dev/tactics/sheet.cjs.
 */

/** La llama src/stage/choreo/index.ts una sola vez, después de registrar las genéricas. */
export function register(): void {}
