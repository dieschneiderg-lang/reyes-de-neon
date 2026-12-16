/**
 * Resincronización tras un corte. Lógica pura: dos fotos del estado (la del anfitrión y la del
 * invitado) entran, y sale el estado acordado. Los DOS lados ejecutan la misma función con los
 * mismos datos, así que llegan al mismo resultado sin negociar nada más.
 *
 * Reglas:
 *  - Jugadas: al ser por turnos, una lista solo puede ser prefijo de la otra; gana la más larga.
 *    Si divergen (no debería pasar), manda el estado completo del anfitrión.
 *  - Resultado: es «pegajoso». Si cualquiera de los dos dio la partida por terminada, terminada
 *    queda. Si los dos tienen resultados distintos, manda el del anfitrión.
 *  - Relojes: cada jugador es la autoridad sobre SU reloj. Quien movió durante el corte no cobra al
 *    rival el tiempo que tardó en llegarle la jugada: el tiempo de tránsito no se le cobra a nadie.
 */
import type { Color, GameResult } from '../shared/types';
import type { LocalGameState } from './types';

export interface MergedState extends LocalGameState {
  /** Las listas de jugadas no eran prefijo una de la otra y se impuso el anfitrión. */
  diverged: boolean;
}

/** ¿`a` es prefijo de `b` (o son iguales)? */
export function isPrefix(a: readonly string[], b: readonly string[]): boolean {
  if (a.length > b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function sameResult(a: GameResult | null, b: GameResult | null): boolean {
  if (a === null || b === null) return a === b;
  return a.winner === b.winner && a.reason === b.reason;
}

/**
 * Funde los estados de anfitrión e invitado de UNA MISMA partida (`gameId` iguales).
 * `hostColor` dice de quién es cada reloj.
 */
export function mergeStates(host: LocalGameState, guest: LocalGameState, hostColor: Color): MergedState {
  const hostIsPrefix = isPrefix(host.moves, guest.moves);
  const guestIsPrefix = isPrefix(guest.moves, host.moves);

  if (!hostIsPrefix && !guestIsPrefix) {
    return {
      gameId: host.gameId,
      moves: host.moves.slice(),
      clocks: { w: host.clocks.w, b: host.clocks.b },
      running: host.result ? null : host.running,
      result: host.result,
      diverged: true,
    };
  }

  // Iguales → el anfitrión hace de referencia para lo que no sea de nadie (el turno).
  const ahead = guestIsPrefix ? host : guest;
  const guestColor: Color = hostColor === 'w' ? 'b' : 'w';
  const result = host.result ?? guest.result;
  const clocks = { w: 0, b: 0 } as Record<Color, number>;
  clocks[hostColor] = host.clocks[hostColor];
  clocks[guestColor] = guest.clocks[guestColor];

  return {
    gameId: host.gameId,
    moves: ahead.moves.slice(),
    clocks,
    running: result ? null : ahead.running,
    result,
    diverged: false,
  };
}

/**
 * ¿Tiene que adoptar `mine` el estado acordado? Sí si cambian las jugadas, el resultado o el turno,
 * o si algún reloj se aparta más de `clockToleranceMs` (los relojes en marcha nunca coinciden al ms).
 */
export function statesDiffer(mine: LocalGameState, merged: LocalGameState, clockToleranceMs: number): boolean {
  if (mine.moves.length !== merged.moves.length || !isPrefix(mine.moves, merged.moves)) return true;
  if (!sameResult(mine.result, merged.result)) return true;
  if (mine.running !== merged.running) return true;
  // Con la partida terminada, los relojes ya no importan: no molestamos por eso.
  if (merged.result) return false;
  return (
    Math.abs(mine.clocks.w - merged.clocks.w) > clockToleranceMs ||
    Math.abs(mine.clocks.b - merged.clocks.b) > clockToleranceMs
  );
}
