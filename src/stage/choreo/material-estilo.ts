/**
 * Coreografías propias — Material, peones y estilo (categorías 'material', 'peon', 'final' (menos ahogado) y 'estilo').
 *
 * Ids de este archivo (16):
 *   pieza-colgada, ganar-calidad, cambio, sacrificio, sacrificio-dama,
 *   eliminar-defensor, pieza-atrapada, sobrecarga, desviacion, atraccion,
 *   molino, peon-pasado, peon-septima, fianchetto, columna-abierta,
 *   torre-septima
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
