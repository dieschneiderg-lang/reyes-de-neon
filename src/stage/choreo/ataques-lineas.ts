/**
 * Coreografías propias — Ataques múltiples y líneas (categorías 'ataque' y 'linea').
 *
 * Ids de este archivo (13):
 *   tenedor, ataque-doble, tridente, ataque-cuadruple, tenedor-real,
 *   tenedor-familiar, ataque-descubierto, clavada-absoluta, clavada-relativa, pincho,
 *   rayos-x, bateria, interferencia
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
