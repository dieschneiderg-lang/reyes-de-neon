/**
 * Tipos públicos del módulo de red. Viven aparte para que protocolo, sincronización y sesión
 * los compartan sin importarse en círculo; `index.ts` los reexporta.
 */
import type { Color, EmoteId, GameResult, MoveInput, PlayerInfo, TimeControl } from '../shared/types';

export type NetStatus = 'idle' | 'opening' | 'waiting' | 'connecting' | 'connected' | 'reconnecting' | 'closed';

export type NetErrorCode =
  | 'room-not-found'
  | 'room-full'
  | 'signal-unreachable'
  | 'connect-timeout'
  | 'version-mismatch'
  | 'unsupported'
  | 'lost';

export interface StartInfo {
  gameId: string;
  youAre: Color;
  timeControl: TimeControl;
  opponent: PlayerInfo;
  /** Cuenta atrás sincronizada hasta que arrancan los relojes, en ms desde este instante. */
  startsInMs: number;
}

/**
 * Eventos de la sesión.
 *
 * Es un alias de tipo y no una `interface` a propósito: `Emitter<E extends Record<string, unknown>>`
 * no acepta interfaces (les falta la firma de índice implícita). La forma es idéntica.
 */
export type NetEvents = {
  status: { status: NetStatus };
  /** `message` va en español y listo para enseñárselo al jugador. */
  error: { code: NetErrorCode; message: string };
  /** Llegó el rival (o cambió su nombre/trofeos). `null`: salió de la sala por su cuenta. */
  opponent: { info: PlayerInfo | null };
  /** Empieza una partida: la primera, una revancha o la que estaba en curso al volver a entrar. */
  start: StartInfo;
  /** Jugada del rival y el tiempo que le queda a ÉL tras jugarla (incremento incluido). */
  move: { move: MoveInput; ply: number; clockMs: number };
  emote: { id: EmoteId };
  resign: {};
  drawOffer: {};
  drawAnswer: { accepted: boolean };
  /** El rival declara el final: bandera o abandono. */
  gameOver: { result: GameResult };
  rematchOffer: {};
  rematchDeclined: {};
  latency: { rttMs: number };
  /**
   * Anfitrión de una sala de ritmo largo: alguien con una versión antigua del juego (que no conoce los
   * ritmos largos) intentó entrar y se le rechazó. La sala sigue esperando. `message` va en español.
   */
  peerOutdated: { message: string };
  /**
   * Tras reconectar, el estado acordado entre los dos no coincide con el mío: hay que adoptarlo
   * entero (jugadas, relojes, turno y resultado).
   */
  resync: { moves: string[]; clocks: Record<Color, number>; running: Color | null; result: GameResult | null };
};

/** Foto del estado de la partida tal como la ve este lado. La da la UI con `setStateProvider`. */
export interface LocalGameState {
  gameId: string | null;
  /** Lista completa de jugadas en UCI ('e2e4', 'e7e8q'). */
  moves: string[];
  clocks: Record<Color, number>;
  /** Reloj que está corriendo ahora mismo, o `null` si ninguno. */
  running: Color | null;
  result: GameResult | null;
}

/** Error de red con código estable y mensaje en español. Es lo que rechazan `createRoom` y `joinRoom`. */
export class NetError extends Error {
  readonly code: NetErrorCode;

  constructor(code: NetErrorCode, message: string) {
    super(message);
    this.name = 'NetError';
    this.code = code;
  }
}
