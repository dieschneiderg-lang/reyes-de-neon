/**
 * src/tactics — detector de situaciones tácticas. Lógica pura, sin DOM.
 *
 * Tras cada jugada dice qué situaciones tácticas ha CREADO esa jugada (nunca las que ya
 * existían ni las que quedan disponibles para la siguiente). El catálogo de ids vive en
 * `src/shared/tactics.ts`.
 *
 * Qué llevan los campos geométricos de cada evento (casillas tras la jugada):
 *
 *   enroque-*            actor = rey; partner = torre.
 *   al-paso              actor = peón que captura; targets = [casilla del peón capturado] (queda vacía).
 *   coronacion/subprom.  actor = la pieza recién coronada.
 *   jaque*, molino       actor = quien da jaque; targets = [rey]; partner = la que se apartó
 *                        (descubierto, molino) o la otra que da jaque (doble). lines = pieza → rey.
 *   jaque-perpetuo       by = bando que da los jaques; targets = [rey perseguido].
 *   mate*                actor = quien da mate; targets = [rey]; partner = pieza de apoyo
 *                        (alfil del pastor, protectora del beso, segunda pesada de la escalera).
 *   tenedor y familia    actor = la pieza que ataca; targets = objetivos; lines = actor → cada objetivo.
 *   ataque-doble         con dos piezas: actor = la movida, partner = la destapada.
 *   ataque-descubierto   actor = la destapada; partner = la que se apartó; targets = [objetivo].
 *   clavada-*            actor = S; through = [clavada]; targets = [rey o pieza de detrás]; lines = [S → detrás].
 *   pincho               actor = S; targets = [delante, detrás]; lines = [S → detrás].
 *   rayos-x              actor = S; through = [la intermedia]; targets = [objetivo]; lines = [S → objetivo].
 *   bateria              actor = la que llega (o la de delante); partner = la otra; targets = [pieza a la
 *                        que apunta] o []; lines = [la de atrás → adonde apunta].
 *   interferencia        actor = la que se interpone; targets = [pieza que queda sin defensa];
 *                        lines = [defensor cortado → esa pieza].
 *   pieza-colgada, ganar-calidad, cambio
 *                        actor = quien captura; targets = [casilla de la pieza capturada].
 *   sacrificio(-dama)    actor = la pieza entregada; targets = piezas rivales que pueden aceptarla.
 *   eliminar-defensor    actor = quien captura al defensor; targets = piezas que quedan sin defensa;
 *                        lines = casilla del defensor → cada una.
 *   pieza-atrapada       actor = quien la ataca; targets = [la atrapada].
 *   sobrecarga           actor = atacante; targets = las dos piezas defendidas;
 *                        lines = [defensor sobrecargado → cada una] (lines[0].from es el defensor).
 *   desviacion           actor = el señuelo; targets = [defensor desviado]; lines = [defensor → lo que deja caer].
 *   atraccion            actor = el señuelo; targets = [rey o dama atraídos].
 *   peon-*               actor = el peón.
 *   ahogado              actor = la pieza movida; targets = [rey ahogado].
 *   fianchetto           actor = alfil; partner = su peón.
 *   columna-abierta      actor = torre; lines = [la columna, de la base propia al fondo rival].
 *   torre-septima        actor = torre; targets = rey encerrado (si lo está) y peones de esa fila.
 */
import type { TacticEvent } from '../shared/tactics';
import type { TacticContext } from './analysis';
import { detectTacticsUnsafe } from './detect';

export type { TacticContext } from './analysis';

/** Devuelve las tácticas creadas por la jugada, ordenadas de más a menos intensidad. */
export function detectTactics(ctx: TacticContext): TacticEvent[] {
  try {
    return detectTacticsUnsafe(ctx);
  } catch (err) {
    // Las animaciones nunca bloquean la partida: ante datos corruptos, se calla.
    console.error('[tactics] no se pudo analizar la jugada', err);
    return [];
  }
}
