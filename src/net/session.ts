/**
 * NetSession: una sala de dos jugadores sobre un transporte P2P.
 *
 * Reparto de papeles:
 *  - El ANFITRIÓN registra la sala (id = 'rdn1-' + código), espera al invitado y manda en todo lo
 *    que necesita un árbitro: colores, id de partida, instante de inicio y desempates al resincronizar.
 *  - El INVITADO llama al id de la sala y, si se corta, es quien vuelve a llamar.
 *
 * La sesión NO sabe ajedrez (no puede importar `core`): transporta jugadas ya validadas por la UI
 * y vigila lo que sí puede saber (turno por paridad, numeración, relojes dentro de rango, ofertas
 * pendientes). Todo lo que entra por la red pasa antes por `parseMessage`.
 */
import { Emitter } from '../shared/emitter';
import { TIME_CONTROLS, isSquare, moveToUci, opposite, uciToMove } from '../shared/types';
import type { Color, EmoteId, GameResult, MoveInput, PlayerInfo, TimeControl } from '../shared/types';
import { makeRoomCode, normalizeRoomCode, randomToken, roomPeerId, secureRandom } from './codes';
import { PeerJsTransport, defaultPeerOptions, isOnlineSupported } from './peerjs-transport';
import type { PeerOptionsLike } from './peerjs-transport';
import {
  MAX_CLOCK_MS,
  MAX_PLIES,
  MAX_START_DELAY_MS,
  PROTOCOL_VERSION,
  cleanPlayerInfo,
  eloFields,
  playerInfoOf,
  isClaimReason,
  isCoherentResult,
  isEmoteId,
  isTimeControlId,
  isToken,
  parseMessage,
} from './protocol';
import type { ByeMsg, GameDescriptor, MoveMsg, NetMessage, PingMsg, SyncMsg } from './protocol';
import { mergeStates, statesDiffer } from './sync';
import { NetError } from './types';
import type { LocalGameState, NetErrorCode, NetEvents, NetStatus } from './types';
import type { Channel, Transport, TransportErrorCode, TransportFactory } from './transport';

/** Tiempos del protocolo, en ms. Exportados para que la UI y los tests no los adivinen. */
export const NET_TIMING = {
  /** Cada cuánto se manda un latido. */
  heartbeatMs: 2_000,
  /** Sin oír nada del rival durante este tiempo, el enlace se da por perdido. */
  livenessTimeoutMs: 6_000,
  /** Tiempo máximo intentando recuperar el enlace antes de rendirse con 'lost'. */
  reconnectWindowMs: 60_000,
  /** Cuenta atrás entre el aviso de inicio y el arranque de los relojes. */
  startCountdownMs: 3_000,
  /** Tiempo máximo para llegar al servidor de señalización al crear o unirse. */
  signalTimeoutMs: 12_000,
  /** Tiempo máximo para completar la primera conexión con la sala. */
  joinWindowMs: 30_000,
  /** Tiempo máximo de cada intento de conexión del invitado. */
  attemptTimeoutMs: 10_000,
  /** Lo que el anfitrión espera el saludo en un canal recién abierto. */
  helloTimeoutMs: 8_000,
  /** Margen tras volver a primer plano (o descongelarse) para oír al rival antes de reconectar. */
  resumeGraceMs: 2_500,
  /** Una jugada sin confirmar se reenvía pasado este tiempo. */
  moveResendMs: 3_000,
  /** Lo que se deja el canal abierto tras un adiós para que llegue a salir. */
  byeFlushMs: 400,
  /** Esperas crecientes entre reintentos; la última se repite. */
  retryDelaysMs: [400, 1_000, 2_000, 4_000, 5_000],
} as const;

/** Respuestas «esa sala no existe» seguidas antes de darla por inexistente en la primera conexión. */
const ROOM_NOT_FOUND_STREAK = 2;
/** Códigos distintos que se prueban si el id de la sala ya está cogido. */
const MAX_ROOM_CODE_ATTEMPTS = 5;
/** Canales a la espera de saludo que el anfitrión tolera a la vez. */
const MAX_PENDING_CHANNELS = 4;
/** Diferencia de reloj por debajo de la cual no merece la pena un `resync`. */
const CLOCK_TOLERANCE_MS = 1_000;
/** Lo que aún puede marcar mi reloj cuando al rival ya le consta que se me acabó (tránsito, redondeos). */
const FLAG_TOLERANCE_MS = 3_000;
/** Latidos seguidos con el mismo desajuste de estado antes de pedir una resincronización. */
const DIGEST_REPEATS = 3;
const SYNC_ASK_MIN_GAP_MS = 5_000;
const SYNC_REPLY_MIN_GAP_MS = 250;
/** Tras tanto tiempo en segundo plano, el anfitrión renueva su registro por si el socket murió callado. */
const SIGNAL_KICK_AFTER_HIDDEN_MS = 10_000;
const EMOTE_WINDOW_MS = 4_000;
const EMOTE_MAX_PER_WINDOW = 6;
const PEER_INFO_MIN_GAP_MS = 1_000;
const GUEST_ID_PREFIX = 'rdn1g-';
const SID_STORAGE_PREFIX = 'rdn.net.sid.';

const ERROR_MESSAGES: Record<NetErrorCode, string> = {
  'room-not-found':
    'No encontramos esa sala. Puede que tu amigo haya cerrado el juego: revisa el código o pídele un link nuevo.',
  'room-full': 'Esa sala ya está completa. Pídele a tu amigo que cree otra y te pase el link.',
  'signal-unreachable': 'No hay conexión con el servidor de salas. Revisa tu internet y vuelve a intentarlo.',
  'connect-timeout':
    'No pudimos conectar con tu rival. Dile que tenga el juego abierto en pantalla y vuelve a intentarlo.',
  'version-mismatch':
    'Tu versión del juego y la de tu rival no coinciden. Recarga la página, pídele que haga lo mismo y vuelve a intentarlo.',
  unsupported: 'Este navegador no permite jugar online. Prueba con Chrome o Safari actualizados.',
  lost: 'Se perdió la conexión con tu rival y no pudimos recuperarla.',
};

const MESSAGES = {
  badCode: 'Ese código no es válido: son 5 letras o números. Revisa el link que te pasaron.',
  peerOutdated:
    'Tu rival necesita actualizar el juego para jugar a ritmo largo: que recargue la página (o actualice la app) y vuelva a entrar.',
  cancelled: 'Saliste de la sala.',
  replaced: 'Esta partida se abrió en otra pestaña. Sigue jugando allí.',
  seatTaken: 'Tu sitio en la sala ya no está disponible. Pídele a tu amigo un link nuevo.',
  noFreeCode: 'No pudimos abrir una sala ahora mismo. Vuelve a intentarlo en unos segundos.',
  roomGone: 'Tu sala dejó de estar disponible en el servidor. Crea una nueva y comparte el link otra vez.',
  hostOffline: 'No hay conexión con el servidor de salas y tu sala ya no es visible. Revisa tu internet y crea otra.',
} as const;

export interface NetSessionOptions {
  /** Cómo te presentas ante el rival. */
  me: PlayerInfo;
  /** Fábrica de transportes. Por defecto, PeerJS (WebRTC). Los tests pasan uno en memoria. */
  transport?: TransportFactory;
  /** Reloj en ms. Por defecto, `Date.now()`. */
  now?: () => number;
  /** Opciones de PeerJS (servidor de señalización, ICE). Por defecto, la nube pública. */
  peerOptions?: PeerOptionsLike;
  /** Azar para códigos, colores e identificadores. Por defecto, criptográfico. */
  rng?: () => number;
}

type Timer = ReturnType<typeof setTimeout>;
type FailureKind = 'none' | 'signal' | 'unavailable' | 'timeout' | 'failed';

interface OutboxEntry {
  msg: MoveMsg;
  sentAt: number;
}

/** Lo que la sesión sabe por su cuenta de la partida en curso. */
interface GameCtx {
  id: string;
  hostColor: Color;
  myColor: Color;
  tc: TimeControl;
  /** Instante local en que arrancan los relojes. */
  startAt: number;
  moves: string[];
  /** Último reloj comunicado por cada bando. */
  clocks: Record<Color, number>;
  /** Cuándo empezó a correr el reloj de quien tiene el turno. */
  turnStartedAt: number;
  result: GameResult | null;
  /** Jugadas mías sin confirmar, por número de medio-movimiento. */
  outbox: Map<number, OutboxEntry>;
  myRematch: boolean;
  theirRematch: boolean;
  /** Rechacé su revancha (por si el rechazo se perdió por el camino). */
  declinedRematch: boolean;
  /** Tengo unas tablas ofrecidas sin contestar. */
  drawOut: boolean;
  /** Me han ofrecido tablas y no he contestado. */
  drawIn: boolean;
  /** Nº de jugadas que había cuando rechacé (o dejé pasar) su última oferta de tablas. */
  declinedDrawAtPly: number | null;
  iResigned: boolean;
}

interface Attempt {
  phase: 'signal' | 'dial' | 'hello';
  channel: Channel | null;
  off: Array<() => void>;
}

type PendingCall =
  | { kind: 'create'; resolve: (code: string) => void; reject: (error: NetError) => void }
  | { kind: 'join'; resolve: () => void; reject: (error: NetError) => void };

function samePlayer(a: PlayerInfo | null, b: PlayerInfo | null): boolean {
  if (a === null || b === null) return a === b;
  return a.name === b.name && a.trophies === b.trophies && a.rating === b.rating && a.ratingRd === b.ratingRd;
}

function retryDelay(attempt: number): number {
  const delays = NET_TIMING.retryDelaysMs;
  return delays[Math.min(Math.max(0, attempt), delays.length - 1)];
}

function clampClock(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_CLOCK_MS, Math.max(0, Math.round(value)));
}

function uciOfMsg(msg: MoveMsg): string {
  return msg.from + msg.to + (msg.promo ?? '');
}

/** Asiento del invitado en una sala. Sobrevive a una recarga de la pestaña para poder retomar la partida. */
function loadSeatId(code: string, rng: () => number): string {
  const key = SID_STORAGE_PREFIX + code;
  try {
    const storage = (globalThis as { sessionStorage?: Storage }).sessionStorage;
    if (storage) {
      const saved = storage.getItem(key);
      if (isToken(saved)) return saved;
      const fresh = randomToken(16, rng);
      storage.setItem(key, fresh);
      return fresh;
    }
  } catch {
    // Almacenamiento bloqueado (modo privado, iframes…): el asiento vive solo en memoria.
  }
  return randomToken(16, rng);
}

export class NetSession {
  readonly events = new Emitter<NetEvents>();

  private me: PlayerInfo;
  private readonly makeTransport: TransportFactory;
  private readonly realTransport: boolean;
  private readonly now: () => number;
  private readonly rng: () => number;
  /** Identifica esta ejecución de la página: distingue «reconecto» de «recargué y vuelvo». */
  private readonly epoch: string;

  private current: NetStatus = 'idle';
  private role: 'host' | 'guest' | null = null;
  private code: string | null = null;
  private timeControl: TimeControl | null = null;
  private peerInfo: PlayerInfo | null = null;
  private rtt: number | null = null;
  private stateProvider: (() => LocalGameState) | null = null;
  private pendingCall: PendingCall | null = null;
  private readonly timers = new Map<string, Timer>();

  private transport: Transport | null = null;
  private transportOff: Array<() => void> = [];
  private link: Channel | null = null;
  private linkOff: Array<() => void> = [];

  // Anfitrión
  private guest: { sid: string; epoch: string } | null = null;
  private readonly pendingChannels = new Map<Channel, { off: Array<() => void>; timer: Timer }>();
  private openAttempts = 0;
  private signalRetries = 0;

  // Invitado
  private sid = '';
  private attempt: Attempt | null = null;
  private attemptCount = 0;
  private unavailableStreak = 0;
  private everOpened = false;
  private joined = false;
  private lastFailure: FailureKind = 'none';
  /** El transporte quedó en un estado dudoso tras un intento fallido: se renueva antes del siguiente. */
  private staleTransport = false;
  private helloSentAt = 0;

  // Latido
  private lastHeardAt = 0;
  private lastTickAt = 0;
  private deadlineAt = 0;
  private pingSeq = 0;
  private readonly pingsOut = new Map<number, number>();

  // Partida
  private game: GameCtx | null = null;
  private digestKey = '';
  private digestRepeats = 0;
  private lastSyncAskAt = Number.NEGATIVE_INFINITY;
  private lastSyncReplyAt = Number.NEGATIVE_INFINITY;
  private lastPeerInfoAt = Number.NEGATIVE_INFINITY;
  private emotesOut: number[] = [];
  private emotesIn: number[] = [];

  // Entorno (pestaña)
  private envOff: Array<() => void> = [];
  private hiddenAt: number | null = null;

  constructor(opts: NetSessionOptions) {
    this.me = cleanPlayerInfo(opts.me);
    this.now = opts.now ?? (() => Date.now());
    this.rng = opts.rng ?? secureRandom;
    this.realTransport = !opts.transport;
    const peerOptions = opts.peerOptions;
    this.makeTransport =
      opts.transport ?? (() => new PeerJsTransport({ ...defaultPeerOptions(), ...peerOptions }));
    this.epoch = randomToken(10, this.rng);
  }

  // ── Estado público ────────────────────────────────────────────────────────

  get status(): NetStatus {
    return this.current;
  }

  get roomCode(): string | null {
    return this.code;
  }

  get isHost(): boolean {
    return this.role === 'host';
  }

  get opponent(): PlayerInfo | null {
    return this.peerInfo ? { ...this.peerInfo } : null;
  }

  /** Ida y vuelta suavizada con el rival, en ms. `null` hasta la primera medida. */
  get latencyMs(): number | null {
    return this.rtt === null ? null : Math.round(this.rtt);
  }

  // ── Salas ─────────────────────────────────────────────────────────────────

  /**
   * Abre una sala nueva. Resuelve con el código cuando ya está registrada en el servidor de
   * señalización (estado 'waiting'). Rechaza con `NetError`; el mismo error sale por `events.error`.
   */
  createRoom(timeControl: TimeControl): Promise<string> {
    if (this.current !== 'idle' && this.current !== 'closed') this.leave();
    const tcId = timeControl?.id;
    if (!isTimeControlId(tcId)) {
      return Promise.reject(new TypeError('[net] createRoom: control de tiempo desconocido'));
    }
    return new Promise<string>((resolve, reject) => {
      this.pendingCall = { kind: 'create', resolve, reject };
      if (this.realTransport && !isOnlineSupported()) {
        this.fail('unsupported');
        return;
      }
      this.role = 'host';
      // La tabla compartida manda: el invitado reconstruye el control a partir del id.
      this.timeControl = TIME_CONTROLS[tcId];
      this.openAttempts = 0;
      this.signalRetries = 0;
      this.attachEnv();
      this.setStatus('opening');
      this.setTimer('signal', NET_TIMING.signalTimeoutMs, () => this.fail('signal-unreachable'));
      this.openRoom();
    });
  }

  /**
   * Entra en la sala de `code`. Resuelve cuando hay conexión con el anfitrión y el saludo está
   * completo (estado 'connected'); el evento `start` llega justo después.
   */
  joinRoom(code: string): Promise<void> {
    if (this.current !== 'idle' && this.current !== 'closed') this.leave();
    const normalized = normalizeRoomCode(code);
    return new Promise<void>((resolve, reject) => {
      this.pendingCall = { kind: 'join', resolve, reject };
      if (!normalized) {
        this.fail('room-not-found', MESSAGES.badCode);
        return;
      }
      if (this.realTransport && !isOnlineSupported()) {
        this.fail('unsupported');
        return;
      }
      this.role = 'guest';
      this.code = normalized;
      this.sid = loadSeatId(normalized, this.rng);
      this.joined = false;
      this.everOpened = false;
      this.attemptCount = 0;
      this.unavailableStreak = 0;
      this.lastFailure = 'none';
      this.staleTransport = false;
      this.attachEnv();
      this.setStatus('connecting');
      this.setTimer('signal', NET_TIMING.signalTimeoutMs, () => {
        if (!this.everOpened) this.fail('signal-unreachable');
      });
      this.deadlineAt = this.now() + NET_TIMING.joinWindowMs;
      this.setTimer('deadline', NET_TIMING.joinWindowMs, () => this.onDeadline());
      this.startAttempt();
    });
  }

  /** La UI entrega aquí su foto de la partida; se usa para resincronizar tras una reconexión. */
  setStateProvider(fn: () => LocalGameState): void {
    this.stateProvider = typeof fn === 'function' ? fn : null;
  }

  /** Sale de la sala avisando al rival. La sesión queda en 'closed' y se puede reutilizar. */
  leave(): void {
    if (this.current === 'idle' || this.current === 'closed') return;
    const pending = this.pendingCall;
    this.pendingCall = null;
    this.teardown(true);
    this.events.emit('status', { status: 'closed' });
    pending?.reject(new NetError('lost', MESSAGES.cancelled));
  }

  /** Cambia cómo te presentas. Si hay rival conectado, se entera al momento. */
  updateMe(me: PlayerInfo): void {
    const next = cleanPlayerInfo(me);
    if (samePlayer(this.me, next)) return;
    this.me = next;
    this.send({ t: 'me', name: next.name, trophies: next.trophies, ...eloFields(next) });
  }

  /**
   * Comprueba la conexión ahora mismo. Se llama sola al volver la pestaña a primer plano o al
   * recuperar la red; la UI puede llamarla si sospecha (por ejemplo, al tocar «reintentar»).
   */
  checkConnection(): void {
    const now = this.now();
    const hiddenFor = this.hiddenAt === null ? 0 : now - this.hiddenAt;
    this.hiddenAt = null;
    switch (this.current) {
      case 'connected': {
        if (!this.link) return;
        const probeAt = now;
        this.lastTickAt = now;
        this.sendPing();
        this.setTimer('probe', NET_TIMING.resumeGraceMs, () => {
          if (this.current === 'connected' && this.lastHeardAt < probeAt) this.linkLost(false);
        });
        return;
      }
      case 'reconnecting':
        if (now >= this.deadlineAt) {
          this.onDeadline();
          return;
        }
        if (this.link) this.sendPing();
        if (this.role === 'guest') {
          if (!this.attempt) {
            this.attemptCount = 0;
            this.startAttempt();
          }
        } else {
          this.kickSignal(hiddenFor);
        }
        return;
      case 'waiting':
        this.kickSignal(hiddenFor);
        return;
      default:
        return;
    }
  }

  // ── Partida: lo que envía la UI ───────────────────────────────────────────

  /**
   * Envía una jugada propia ya validada. `ply` es su número de medio-movimiento (1 = primera de
   * blancas) y `clockMs` el tiempo que te queda tras jugarla, incremento incluido.
   * Si no hay conexión, queda guardada y sale al reconectar.
   */
  sendMove(move: MoveInput, ply: number, clockMs: number): void {
    const g = this.game;
    if (!g) return;
    if (!move || !isSquare(move.from) || !isSquare(move.to) || move.from === move.to) {
      console.warn('[net] sendMove: jugada mal formada', move);
      return;
    }
    const promo = move.promotion;
    if (promo !== undefined && promo !== 'q' && promo !== 'r' && promo !== 'b' && promo !== 'n') {
      console.warn('[net] sendMove: promoción no válida', promo);
      return;
    }
    if (!Number.isInteger(ply) || ply < 1 || ply > MAX_PLIES) {
      console.warn('[net] sendMove: número de jugada fuera de rango', ply);
      return;
    }
    if ((ply % 2 === 1 ? 'w' : 'b') !== g.myColor) {
      console.warn('[net] sendMove: no es tu turno según la numeración', ply);
      return;
    }
    const uci = moveToUci(move);
    if (ply <= g.moves.length) {
      // Repetida: ya la tenemos. Si no coincide, la UI y la red no ven la misma partida.
      if (g.moves[ply - 1] !== uci) console.warn('[net] sendMove: la jugada', ply, 'ya existe y es distinta');
      return;
    }
    if (ply > g.moves.length + 1) {
      // La sesión va por detrás de la UI: solo puede pasar si se le escapó algo. Se pone al día con la UI.
      const provided = this.readProvider(g);
      if (!provided || provided.moves.length < ply - 1) {
        console.warn('[net] sendMove: faltan jugadas anteriores a la', ply);
        return;
      }
      g.moves = provided.moves.slice(0, ply - 1);
    }
    const now = this.now();
    const clock = clampClock(clockMs, this.runningClock(g, g.myColor, now));
    g.moves.push(uci);
    g.clocks[g.myColor] = clock;
    g.turnStartedAt = now;
    if (g.drawIn) {
      // Jugar sin contestar es decir que no.
      g.drawIn = false;
      g.declinedDrawAtPly = g.moves.length;
    }
    const msg: MoveMsg = { t: 'move', g: g.id, ply, from: move.from, to: move.to, clock };
    if (promo) msg.promo = promo;
    g.outbox.set(ply, { msg, sentAt: now });
    this.send(msg);
  }

  /** Manda un emote. Son efímeros: si no hay conexión, se pierden. */
  sendEmote(id: EmoteId): void {
    if (!isEmoteId(id)) return;
    if (!this.allowEmote(this.emotesOut)) return;
    this.send({ t: 'emote', id });
  }

  /** Te rindes en la partida en curso. */
  resign(): void {
    const g = this.game;
    if (!g || g.result) return;
    // La UI puede haber anotado ya la rendición antes de llamar aquí; cualquier otro final, no.
    const ui = this.readProvider(g)?.result;
    if (ui && !(ui.reason === 'resign' && ui.winner === opposite(g.myColor))) return;
    g.result = { winner: opposite(g.myColor), reason: 'resign' };
    g.iResigned = true;
    this.clearDrawOffers(g);
    this.send({ t: 'resign', g: g.id });
  }

  /** Ofreces tablas. Si el rival ya te las había ofrecido, equivale a aceptarlas. */
  offerDraw(): void {
    const g = this.game;
    if (!g || this.isOver(g) || g.drawOut) return;
    if (g.drawIn) {
      this.answerDraw(true);
      return;
    }
    g.drawOut = true;
    this.send({ t: 'drawOffer', g: g.id });
  }

  /** Contestas a unas tablas que te han ofrecido. Sin oferta pendiente, no hace nada. */
  answerDraw(accepted: boolean): void {
    const g = this.game;
    if (!g || !g.drawIn) return;
    g.drawIn = false;
    if (accepted && !this.isOver(g)) {
      g.result = { winner: null, reason: 'agreement' };
      g.drawOut = false;
    } else {
      accepted = false;
      g.declinedDrawAtPly = g.moves.length;
    }
    this.send({ t: 'drawAnswer', g: g.id, accepted });
  }

  /**
   * Declaras el final de la partida. Bandera y abandono ('timeout', 'timeout-insufficient',
   * 'abandon') se le comunican al rival; el resto (mate, ahogado, repeticiones…) lo deduce cada
   * lado de las jugadas, así que aquí solo se anota para resincronizar y para la revancha.
   */
  declareResult(result: GameResult): void {
    const g = this.game;
    if (!g || !result || !isCoherentResult(result)) return;
    if (result.reason === 'resign' && result.winner === opposite(g.myColor)) {
      this.resign();
      return;
    }
    if (g.result) return;
    g.result = { winner: result.winner, reason: result.reason };
    this.clearDrawOffers(g);
    if (isClaimReason(result.reason)) {
      this.send({ t: 'gameOver', g: g.id, winner: result.winner, reason: result.reason });
    }
  }

  /** Pides revancha. Cuando los dos la piden, el anfitrión lanza otra partida con los colores cambiados. */
  offerRematch(): void {
    const g = this.game;
    if (!g || g.myRematch) return;
    g.myRematch = true;
    g.declinedRematch = false;
    this.send({ t: 'rematchOffer', g: g.id });
    this.maybeStartRematch(g);
  }

  /** Rechazas la revancha (o retiras la tuya). */
  declineRematch(): void {
    const g = this.game;
    if (!g) return;
    g.myRematch = false;
    g.theirRematch = false;
    g.declinedRematch = true;
    this.send({ t: 'rematchDeclined', g: g.id });
  }

  // ── Señalización y transporte ─────────────────────────────────────────────

  private openRoom(): void {
    this.openAttempts++;
    this.code = makeRoomCode(this.rng);
    this.closeTransport();
    const transport = this.makeTransport();
    this.transport = transport;
    this.bindTransport(transport);
    transport.open(roomPeerId(this.code), 'host');
  }

  private bindTransport(transport: Transport): void {
    this.transportOff = [
      transport.events.on('open', () => {
        if (this.transport === transport) this.onSignalOpen();
      }),
      transport.events.on('signalDown', () => {
        if (this.transport === transport) this.onSignalDown();
      }),
      transport.events.on('channel', ({ channel, incoming }) => {
        if (this.transport === transport) this.onChannel(channel, incoming);
        else channel.close();
      }),
      transport.events.on('error', ({ code }) => {
        if (this.transport === transport) this.onTransportError(code);
      }),
    ];
  }

  private closeTransport(): void {
    for (const off of this.transportOff) off();
    this.transportOff = [];
    const transport = this.transport;
    this.transport = null;
    transport?.close();
  }

  private onSignalOpen(): void {
    if (this.role === 'host') {
      this.clearTimer('signal-retry');
      this.clearTimer('open-retry');
      this.signalRetries = 0;
      if (this.current === 'opening') {
        this.clearTimer('signal');
        this.setStatus('waiting');
        const pending = this.pendingCall;
        if (pending?.kind === 'create' && this.code !== null) {
          this.pendingCall = null;
          pending.resolve(this.code);
        }
      } else if (this.current === 'reconnecting' && !this.guest) {
        // Lo que se había caído era el registro de la sala, no un rival.
        this.clearTimer('deadline');
        this.setStatus('waiting');
      }
      return;
    }
    this.everOpened = true;
    this.clearTimer('signal');
    if (this.attempt?.phase === 'signal') this.dial();
  }

  private onSignalDown(): void {
    if (this.role !== 'host') return;
    if (this.current === 'waiting') {
      this.deadlineAt = this.now() + NET_TIMING.reconnectWindowMs;
      this.setTimer('deadline', NET_TIMING.reconnectWindowMs, () => this.onDeadline());
      this.setStatus('reconnecting');
    }
    if (this.current === 'reconnecting' || this.current === 'connected') this.scheduleSignalRetry();
  }

  private onTransportError(code: TransportErrorCode): void {
    switch (code) {
      case 'unsupported':
        this.fail('unsupported');
        return;
      case 'id-taken':
        if (this.role === 'guest') {
          this.attemptFailed('signal');
        } else if (this.current === 'opening') {
          if (this.openAttempts < MAX_ROOM_CODE_ATTEMPTS) this.openRoom();
          else this.fail('signal-unreachable', MESSAGES.noFreeCode);
        } else if (this.current === 'waiting' || this.current === 'reconnecting') {
          // Otro extremo se quedó con el id de la sala mientras estábamos fuera: ya no hay sala que recuperar.
          if (this.guest) this.fail('lost');
          else this.fail('signal-unreachable', MESSAGES.roomGone);
        }
        return;
      case 'signal':
        if (this.role === 'guest') {
          if (this.attempt && this.attempt.phase !== 'hello') this.attemptFailed('signal');
        } else if (this.current === 'opening') {
          // El temporizador 'signal' pone el límite; mientras tanto, insistimos.
          this.setTimer('open-retry', retryDelay(1), () => this.transport?.refresh());
        } else {
          this.scheduleSignalRetry();
        }
        return;
      case 'peer-unavailable':
        if (this.role === 'guest' && this.attempt?.phase === 'dial') this.attemptFailed('unavailable');
        return;
      case 'failed':
        if (this.role === 'guest' && this.attempt?.phase === 'dial') this.attemptFailed('failed');
        return;
    }
  }

  /** Anfitrión: insiste en re-registrar la sala mientras la señalización esté caída. */
  private scheduleSignalRetry(): void {
    if (this.role !== 'host' || !this.transport || this.timers.has('signal-retry')) return;
    const delay = retryDelay(this.signalRetries++);
    this.setTimer('signal-retry', delay, () => {
      const transport = this.transport;
      if (!transport || this.role !== 'host') return;
      if (transport.signalUp) {
        this.signalRetries = 0;
        return;
      }
      transport.refresh();
      this.scheduleSignalRetry();
    });
  }

  private kickSignal(hiddenFor: number): void {
    const transport = this.transport;
    if (!transport || this.role !== 'host') return;
    if (!transport.signalUp) {
      this.clearTimer('signal-retry');
      this.signalRetries = 0;
      transport.refresh();
      this.scheduleSignalRetry();
      return;
    }
    if (hiddenFor < SIGNAL_KICK_AFTER_HIDDEN_MS) return;
    // El socket puede haber muerto callado mientras la pestaña dormía. Se deja un momento por si
    // traía una llamada pendiente y, si no entra nadie, se renueva el registro.
    this.setTimer('signal-kick', NET_TIMING.resumeGraceMs, () => {
      if (this.current !== 'waiting' && this.current !== 'reconnecting') return;
      if (this.pendingChannels.size > 0) return;
      this.transport?.refresh(true);
    });
  }

  // ── Invitado: intentos de conexión ────────────────────────────────────────

  private startAttempt(): void {
    if (this.role !== 'guest' || this.attempt || this.code === null) return;
    if (this.current !== 'connecting' && this.current !== 'reconnecting') return;
    this.clearTimer('retry');
    this.attemptCount++;
    this.attempt = { phase: 'signal', channel: null, off: [] };
    this.setTimer('attempt', NET_TIMING.attemptTimeoutMs, () => this.attemptFailed('timeout'));

    let transport = this.transport;
    const stale = this.staleTransport;
    this.staleTransport = false;
    if (transport && (stale || !transport.signalUp)) {
      if (this.link) {
        // El canal viejo cuelga de este transporte y aún puede revivir: se renueva solo la señalización.
        transport.refresh(stale);
        if (transport.signalUp) this.dial();
        return;
      }
      // Sin nada que conservar, un transporte nuevo es lo más limpio (el id del invitado da igual).
      this.closeTransport();
      transport = null;
    }
    if (!transport) {
      transport = this.makeTransport();
      this.transport = transport;
      this.bindTransport(transport);
      transport.open(GUEST_ID_PREFIX + randomToken(12, this.rng), 'guest');
      return;
    }
    this.dial();
  }

  private dial(): void {
    const attempt = this.attempt;
    const transport = this.transport;
    if (!attempt || attempt.phase !== 'signal' || !transport || this.code === null) return;
    attempt.phase = 'dial';
    transport.connect(roomPeerId(this.code));
  }

  private attemptFailed(kind: Exclude<FailureKind, 'none'>): void {
    const attempt = this.attempt;
    if (!attempt) return;
    this.attempt = null;
    this.clearTimer('attempt');
    for (const off of attempt.off) off();
    attempt.channel?.close();
    this.transport?.cancelConnect();
    this.lastFailure = kind;
    this.unavailableStreak = kind === 'unavailable' ? this.unavailableStreak + 1 : 0;
    // «No existe» es una respuesta sana del servidor; lo demás deja el transporte en duda.
    if (kind !== 'unavailable') this.staleTransport = true;

    if (!this.joined && this.unavailableStreak >= ROOM_NOT_FOUND_STREAK) {
      this.fail('room-not-found');
      return;
    }
    const delay = retryDelay(this.attemptCount - 1);
    if (this.now() + delay >= this.deadlineAt) {
      // No da tiempo a otro intento: que decida el temporizador de plazo.
      return;
    }
    this.setTimer('retry', delay, () => this.startAttempt());
  }

  private onDeadline(): void {
    if (this.current === 'connecting') {
      if (!this.everOpened || this.lastFailure === 'signal') this.fail('signal-unreachable');
      else if (this.lastFailure === 'unavailable') this.fail('room-not-found');
      else this.fail('connect-timeout');
      return;
    }
    if (this.current !== 'reconnecting') return;
    if (this.role === 'host' && !this.guest) this.fail('signal-unreachable', MESSAGES.hostOffline);
    else this.fail('lost');
  }

  // ── Canales y saludo ──────────────────────────────────────────────────────

  private onChannel(channel: Channel, incoming: boolean): void {
    if (this.role === 'host') {
      if (!incoming || this.pendingChannels.size >= MAX_PENDING_CHANNELS) {
        channel.close();
        return;
      }
      const entry = {
        off: [
          channel.events.on('data', ({ data }) => this.onPendingData(channel, data)),
          channel.events.on('close', () => this.forgetPending(channel)),
        ],
        timer: setTimeout(() => {
          this.forgetPending(channel);
          channel.close();
        }, NET_TIMING.helloTimeoutMs),
      };
      this.pendingChannels.set(channel, entry);
      return;
    }

    const attempt = this.attempt;
    if (incoming || !attempt || attempt.phase !== 'dial') {
      channel.close();
      return;
    }
    // Punto de no retorno: desde aquí el canal nuevo es el bueno y el viejo se suelta.
    this.dropLink();
    attempt.phase = 'hello';
    attempt.channel = channel;
    attempt.off = [
      channel.events.on('data', ({ data }) => this.onHandshakeData(channel, data)),
      channel.events.on('close', () => {
        if (this.attempt?.channel === channel) this.attemptFailed('failed');
      }),
    ];
    this.helloSentAt = this.now();
    channel.send({
      t: 'hello',
      v: PROTOCOL_VERSION,
      sid: this.sid,
      epoch: this.epoch,
      name: this.me.name,
      trophies: this.me.trophies,
      ...eloFields(this.me),
      long: true,
    });
  }

  private forgetPending(channel: Channel): void {
    const entry = this.pendingChannels.get(channel);
    if (!entry) return;
    this.pendingChannels.delete(channel);
    clearTimeout(entry.timer);
    for (const off of entry.off) off();
  }

  /** Anfitrión: datos de un canal que aún no ha saludado. */
  private onPendingData(channel: Channel, data: unknown): void {
    if (!this.pendingChannels.has(channel)) return;
    const msg = parseMessage(data);
    if (!msg) return;
    if (msg.t === 'alien') {
      this.turnAway(channel, 'version');
      return;
    }
    if (msg.t !== 'hello') return;
    if (this.guest && this.guest.sid !== msg.sid) {
      this.turnAway(channel, 'full');
      return;
    }
    if (this.timeControl?.pace === 'long' && msg.long !== true) {
      // Versión antigua: no conoce este ritmo. Se le rechaza con 'version' (su aviso: «recarga») y la
      // sala sigue esperando a alguien con el juego al día.
      this.turnAway(channel, 'version');
      this.events.emit('peerOutdated', { message: MESSAGES.peerOutdated });
      return;
    }
    this.forgetPending(channel);

    const info: PlayerInfo = playerInfoOf(msg);
    const isNew = this.guest === null;
    const freshPage = !isNew && this.guest?.epoch !== msg.epoch;
    this.guest = { sid: msg.sid, epoch: msg.epoch };
    // Si el canal anterior sigue ahí es un canal viejo o la misma sala abierta en otra pestaña.
    if (this.link && this.link !== channel) this.dropLink({ t: 'bye', reason: 'replaced' });
    this.adoptLink(channel);
    this.clearTimer('deadline');
    this.clearTimer('probe');
    this.clearTimer('signal-kick');
    const tc = this.timeControl;
    if (!tc) return;
    channel.send({ t: 'welcome', v: PROTOCOL_VERSION, name: this.me.name, trophies: this.me.trophies, tc: tc.id, ...eloFields(this.me) });
    const changed = !samePlayer(this.peerInfo, info);
    this.peerInfo = info;
    this.setStatus('connected');
    if (this.link !== channel) return;
    if (changed) this.events.emit('opponent', { info: { ...info } });
    if (this.link !== channel) return;

    const g = this.game;
    if (isNew || !g) {
      this.startHeartbeat();
      this.startGame(this.rng() < 0.5 ? 'w' : 'b');
      this.sendPing();
      return;
    }
    if (freshPage) {
      // El invitado recargó la página: no recuerda nada. Lo que tuviera a medias con él ya no vale.
      g.outbox.clear();
      g.theirRematch = false;
      g.drawIn = false;
    }
    this.afterLinkUp(false);
  }

  private turnAway(channel: Channel, reason: 'full' | 'version'): void {
    this.forgetPending(channel);
    channel.send({ t: 'reject', reason });
    this.closeSoon(channel);
  }

  /** Invitado: respuesta al saludo en el canal recién abierto. */
  private onHandshakeData(channel: Channel, data: unknown): void {
    const attempt = this.attempt;
    if (!attempt || attempt.channel !== channel) return;
    const msg = parseMessage(data);
    if (!msg) return;
    if (msg.t === 'alien') {
      this.fail('version-mismatch');
      return;
    }
    if (msg.t === 'reject') {
      if (msg.reason === 'version') this.fail('version-mismatch');
      else if (this.joined) this.fail('lost', MESSAGES.seatTaken);
      else this.fail('room-full');
      return;
    }
    if (msg.t !== 'welcome') return;

    for (const off of attempt.off) off();
    this.attempt = null;
    this.clearTimer('attempt');
    this.clearTimer('retry');
    this.clearTimer('deadline');
    this.clearTimer('signal');
    this.attemptCount = 0;
    this.unavailableStreak = 0;
    this.lastFailure = 'none';
    const first = !this.joined;
    this.joined = true;
    this.timeControl = TIME_CONTROLS[msg.tc];
    this.adoptLink(channel);
    this.sampleRtt(this.now() - this.helloSentAt);
    if (this.link !== channel) return;
    const info: PlayerInfo = playerInfoOf(msg);
    const changed = !samePlayer(this.peerInfo, info);
    this.peerInfo = info;
    this.setStatus('connected');
    if (this.link !== channel) return;
    if (changed) this.events.emit('opponent', { info: { ...info } });
    if (this.link !== channel) return;
    if (first) {
      const pending = this.pendingCall;
      if (pending?.kind === 'join') {
        this.pendingCall = null;
        pending.resolve();
      }
    }
    this.afterLinkUp(false);
  }

  private adoptLink(channel: Channel): void {
    this.dropLink();
    this.link = channel;
    this.lastHeardAt = this.now();
    this.pingsOut.clear();
    this.linkOff = [
      channel.events.on('data', ({ data }) => this.onLinkData(channel, data)),
      channel.events.on('close', () => this.onLinkClosed(channel)),
    ];
  }

  private dropLink(notice?: ByeMsg): void {
    for (const off of this.linkOff) off();
    this.linkOff = [];
    const old = this.link;
    this.link = null;
    if (!old) return;
    if (notice && old.send(notice)) this.closeSoon(old);
    else old.close();
  }

  /** Cierra un canal dejando un momento para que salga lo último que se envió por él. */
  private closeSoon(channel: Channel): void {
    setTimeout(() => channel.close(), NET_TIMING.byeFlushMs);
  }

  /** El enlace vuelve a estar en pie (saludo nuevo o canal viejo que revive). */
  private afterLinkUp(revived: boolean): void {
    this.digestKey = '';
    this.digestRepeats = 0;
    this.startHeartbeat();
    if (this.game) {
      // Primero el estado completo y después las jugadas sin confirmar: quien va por detrás
      // recibe `resync` y las repetidas se descartan por su número.
      this.sendSync(revived);
      this.resendUnacked(true);
    }
    this.sendPing();
  }

  // ── Latido y pérdida del enlace ───────────────────────────────────────────

  private startHeartbeat(): void {
    if (this.timers.has('tick')) return;
    this.lastTickAt = this.now();
    this.setTimer('tick', NET_TIMING.heartbeatMs, () => this.tick());
  }

  private tick(): void {
    this.setTimer('tick', NET_TIMING.heartbeatMs, () => this.tick());
    const now = this.now();
    const gap = now - this.lastTickAt;
    this.lastTickAt = now;
    if (this.current === 'reconnecting' && now >= this.deadlineAt) {
      this.onDeadline();
      return;
    }
    if (!this.link) return;
    if (this.current === 'connected') {
      if (gap > 2 * NET_TIMING.heartbeatMs + 500) {
        // La pestaña estuvo congelada: lo que haya llegado mientras tanto aún está por procesar.
        // Se da un margen corto en vez de declarar el corte nada más despertar.
        const floor = now - (NET_TIMING.livenessTimeoutMs - NET_TIMING.resumeGraceMs);
        if (this.lastHeardAt < floor) this.lastHeardAt = floor;
      }
      if (now - this.lastHeardAt >= NET_TIMING.livenessTimeoutMs) this.linkLost(false);
    }
    if (!this.link) return;
    this.sendPing();
    if (this.current === 'connected') this.resendUnacked(false);
  }

  private sendPing(): void {
    const link = this.link;
    if (!link) return;
    const id = ++this.pingSeq;
    this.pingsOut.set(id, this.now());
    if (this.pingsOut.size > 16) {
      const oldest = this.pingsOut.keys().next().value;
      if (oldest !== undefined) this.pingsOut.delete(oldest);
    }
    const state = this.localState();
    const ping: PingMsg = {
      t: 'ping',
      id,
      g: this.game ? this.game.id : null,
      n: Math.min(state.moves.length, MAX_PLIES),
      r: state.result ? 1 : 0,
    };
    link.send(ping);
  }

  private onPong(id: number): void {
    const sentAt = this.pingsOut.get(id);
    if (sentAt === undefined) return;
    for (const key of [...this.pingsOut.keys()]) {
      if (key <= id) this.pingsOut.delete(key);
    }
    this.sampleRtt(this.now() - sentAt);
  }

  private sampleRtt(ms: number): void {
    const sample = Math.max(0, ms);
    this.rtt = this.rtt === null ? sample : this.rtt * 0.7 + sample * 0.3;
    this.events.emit('latency', { rttMs: Math.round(this.rtt) });
  }

  /** `channelClosed`: el canal se cerró del todo (no hay nada que pueda revivir). */
  private linkLost(channelClosed: boolean): void {
    if (this.current !== 'connected') return;
    if (channelClosed) this.dropLink();
    this.clearTimer('probe');
    this.deadlineAt = this.now() + NET_TIMING.reconnectWindowMs;
    this.setTimer('deadline', NET_TIMING.reconnectWindowMs, () => this.onDeadline());
    this.setStatus('reconnecting');
    // Un listener de 'status' pudo llamar a leave(): TypeScript no ve ese cambio.
    if ((this.current as NetStatus) !== 'reconnecting') return;
    if (this.role === 'guest') {
      this.attemptCount = 0;
      this.lastFailure = 'none';
      this.setTimer('retry', retryDelay(0), () => this.startAttempt());
    } else if (this.transport && !this.transport.signalUp) {
      this.scheduleSignalRetry();
    }
  }

  private onLinkClosed(channel: Channel): void {
    if (this.link !== channel) return;
    if (this.current === 'connected') this.linkLost(true);
    else this.dropLink();
  }

  /** El canal viejo ha vuelto a hablar mientras intentábamos reconectar: nos quedamos con él. */
  private revive(): void {
    this.clearTimer('deadline');
    this.clearTimer('retry');
    this.clearTimer('attempt');
    const attempt = this.attempt;
    if (attempt) {
      this.attempt = null;
      for (const off of attempt.off) off();
      attempt.channel?.close();
      this.transport?.cancelConnect();
    }
    this.attemptCount = 0;
    this.setStatus('connected');
    if (this.current !== 'connected') return;
    this.afterLinkUp(true);
  }

  // ── Mensajes entrantes ────────────────────────────────────────────────────

  private onLinkData(channel: Channel, data: unknown): void {
    if (this.link !== channel) return;
    const msg = parseMessage(data);
    if (!msg || msg.t === 'alien') return;
    this.lastHeardAt = this.now();
    if (this.current === 'reconnecting') this.revive();
    if (this.current !== 'connected' || this.link !== channel) return;
    this.dispatch(msg);
  }

  private dispatch(msg: NetMessage): void {
    switch (msg.t) {
      case 'hello':
      case 'welcome':
      case 'reject':
        return; // El saludo ya pasó: aquí no pintan nada.
      case 'bye':
        this.onBye(msg);
        return;
      case 'ping':
        this.link?.send({ t: 'pong', id: msg.id });
        this.checkDigest(msg);
        return;
      case 'pong':
        this.onPong(msg.id);
        return;
      case 'me': {
        const now = this.now();
        if (now - this.lastPeerInfoAt < PEER_INFO_MIN_GAP_MS) return;
        const info: PlayerInfo = playerInfoOf(msg);
        if (samePlayer(this.peerInfo, info)) return;
        this.lastPeerInfoAt = now;
        this.peerInfo = info;
        this.events.emit('opponent', { info: { ...info } });
        return;
      }
      case 'emote':
        if (this.allowEmote(this.emotesIn)) this.events.emit('emote', { id: msg.id });
        return;
      case 'start':
        if (this.role === 'guest' && this.game?.id !== msg.g) this.adoptGame(msg.g, msg);
        return;
      case 'sync':
        this.onSync(msg);
        return;
      default:
        break;
    }

    const g = this.game;
    if (!g || msg.g !== g.id) return; // De otra partida (por ejemplo, la anterior a la revancha).
    switch (msg.t) {
      case 'move':
        this.onMove(g, msg);
        return;
      case 'ack':
        for (const ply of [...g.outbox.keys()]) {
          if (ply <= msg.ply) g.outbox.delete(ply);
        }
        return;
      case 'resign':
        if (this.isOver(g)) return;
        g.result = { winner: g.myColor, reason: 'resign' };
        this.clearDrawOffers(g);
        this.events.emit('resign', {});
        return;
      case 'drawOffer':
        if (this.isOver(g) || g.drawIn) return;
        if (g.drawOut) {
          // Ofertas cruzadas: los dos quieren tablas.
          this.agreeDraw(g);
          return;
        }
        g.drawIn = true;
        g.declinedDrawAtPly = null;
        this.events.emit('drawOffer', {});
        return;
      case 'drawAnswer':
        // Solo vale como respuesta a una oferta MÍA: nadie puede colarme unas tablas.
        if (!g.drawOut) return;
        g.drawOut = false;
        if (msg.accepted && !this.isOver(g)) this.agreeDraw(g);
        else this.events.emit('drawAnswer', { accepted: false });
        return;
      case 'gameOver': {
        if (this.isOver(g)) return;
        // Conectado y hablando no se puede «abandonar»: esa victoria no se la puede apuntar el rival.
        if (msg.reason === 'abandon' && msg.winner !== g.myColor) return;
        if (this.implausibleFlag(g, { winner: msg.winner, reason: msg.reason })) return;
        g.result = { winner: msg.winner, reason: msg.reason };
        this.clearDrawOffers(g);
        this.events.emit('gameOver', { result: { winner: msg.winner, reason: msg.reason } });
        return;
      }
      case 'rematchOffer':
        if (g.theirRematch) return;
        g.theirRematch = true;
        g.declinedRematch = false;
        this.events.emit('rematchOffer', {});
        this.maybeStartRematch(g);
        return;
      case 'rematchDeclined':
        if (!g.myRematch && !g.theirRematch) return;
        g.myRematch = false;
        g.theirRematch = false;
        this.events.emit('rematchDeclined', {});
        return;
    }
  }

  private onBye(msg: ByeMsg): void {
    if (msg.reason === 'replaced') {
      if (this.role === 'guest') this.fail('lost', MESSAGES.replaced);
      return;
    }
    if (this.role === 'guest') {
      // El anfitrión cerró la sala: no hay a dónde volver.
      this.teardown(false);
      this.events.emit('opponent', { info: null });
      if (this.current === 'closed') this.events.emit('status', { status: 'closed' });
      return;
    }
    // El invitado se fue; la sala sigue abierta para quien entre después.
    this.dropLink();
    this.guest = null;
    this.game = null;
    this.peerInfo = null;
    this.rtt = null;
    for (const name of ['tick', 'deadline', 'probe']) this.clearTimer(name);
    this.events.emit('opponent', { info: null });
    if (this.role !== 'host' || this.link) return;
    this.setStatus('waiting');
    if (this.transport && !this.transport.signalUp) this.onSignalDown();
  }

  private onMove(g: GameCtx, msg: MoveMsg): void {
    const uci = uciOfMsg(msg);
    const ack = (): void => {
      this.link?.send({ t: 'ack', g: g.id, ply: msg.ply });
    };
    if (msg.ply <= g.moves.length) {
      // Repetida (reenvío tras un corte): se confirma otra vez y no se vuelve a entregar.
      if (g.moves[msg.ply - 1] === uci) ack();
      else this.askSync();
      return;
    }
    if (msg.ply !== g.moves.length + 1) {
      // Falta alguna jugada por medio: que nos cuenten el estado entero.
      this.askSync();
      return;
    }
    const mover: Color = msg.ply % 2 === 1 ? 'w' : 'b';
    if (mover === g.myColor) return; // No era su turno.
    if (this.isOver(g)) {
      // La partida ya terminó (se cruzó con mi rendición, por ejemplo): llega tarde.
      ack();
      return;
    }
    // Nadie gana tiempo jugando: como mucho, lo que tenía más el incremento.
    const clock = Math.min(msg.clock, g.clocks[mover] + g.tc.incMs);
    g.moves.push(uci);
    g.clocks[mover] = clock;
    g.turnStartedAt = this.now();
    ack();
    if (g.drawOut) {
      // Contestó jugando: es un no.
      g.drawOut = false;
      this.events.emit('drawAnswer', { accepted: false });
      if (this.game !== g) return;
    }
    const move: MoveInput = { from: msg.from, to: msg.to };
    if (msg.promo) move.promotion = msg.promo;
    this.events.emit('move', { move, ply: msg.ply, clockMs: clock });
  }

  private agreeDraw(g: GameCtx): void {
    g.drawIn = false;
    g.drawOut = false;
    g.result = { winner: null, reason: 'agreement' };
    this.events.emit('drawAnswer', { accepted: true });
  }

  private clearDrawOffers(g: GameCtx): void {
    g.drawIn = false;
    g.drawOut = false;
  }

  private maybeStartRematch(g: GameCtx): void {
    if (this.role !== 'host' || this.game !== g) return;
    if (!g.myRematch || !g.theirRematch) return;
    if (this.current !== 'connected' || !this.link) return;
    this.startGame(opposite(g.hostColor));
  }

  // ── Partidas ──────────────────────────────────────────────────────────────

  private newGameCtx(id: string, hostColor: Color, myColor: Color, tc: TimeControl, startAt: number): GameCtx {
    return {
      id,
      hostColor,
      myColor,
      tc,
      startAt,
      moves: [],
      clocks: { w: tc.baseMs, b: tc.baseMs },
      turnStartedAt: startAt,
      result: null,
      outbox: new Map(),
      myRematch: false,
      theirRematch: false,
      declinedRematch: false,
      drawOut: false,
      drawIn: false,
      declinedDrawAtPly: null,
      iResigned: false,
    };
  }

  /** Anfitrión: lanza una partida nueva y se lo dice al invitado. */
  private startGame(hostColor: Color): void {
    const tc = this.timeControl;
    const opponent = this.peerInfo;
    if (!tc || !opponent) return;
    const startsInMs = NET_TIMING.startCountdownMs;
    const g = this.newGameCtx(randomToken(8, this.rng), hostColor, hostColor, tc, this.now() + startsInMs);
    this.game = g;
    this.digestKey = '';
    this.digestRepeats = 0;
    this.link?.send({ t: 'start', g: g.id, hostColor, tc: tc.id, startsInMs });
    this.events.emit('start', {
      gameId: g.id,
      youAre: hostColor,
      timeControl: tc,
      opponent: { ...opponent },
      startsInMs,
    });
  }

  /** Invitado: adopta la partida que dicta el anfitrión. */
  private adoptGame(id: string, descriptor: GameDescriptor): void {
    const opponent = this.peerInfo;
    if (!opponent) return;
    const tc = TIME_CONTROLS[descriptor.tc];
    this.timeControl = tc;
    // El aviso tardó media ida y vuelta en llegar: se descuenta para arrancar a la vez.
    const startsInMs = Math.max(0, Math.round(descriptor.startsInMs - (this.rtt ?? 0) / 2));
    const myColor = opposite(descriptor.hostColor);
    this.game = this.newGameCtx(id, descriptor.hostColor, myColor, tc, this.now() + startsInMs);
    this.digestKey = '';
    this.digestRepeats = 0;
    this.events.emit('start', { gameId: id, youAre: myColor, timeControl: tc, opponent: { ...opponent }, startsInMs });
  }

  // ── Estado local y resincronización ───────────────────────────────────────

  /** Reloj de `color` ahora mismo según lo que sabe la sesión (sin la UI). */
  private runningClock(g: GameCtx, color: Color, now: number): number {
    const toMove: Color = g.moves.length % 2 === 0 ? 'w' : 'b';
    if (g.result || toMove !== color || now < g.turnStartedAt) return g.clocks[color];
    return Math.max(0, g.clocks[color] - (now - g.turnStartedAt));
  }

  private shadowState(g: GameCtx): LocalGameState {
    const now = this.now();
    const toMove: Color = g.moves.length % 2 === 0 ? 'w' : 'b';
    return {
      gameId: g.id,
      moves: g.moves.slice(),
      clocks: { w: this.runningClock(g, 'w', now), b: this.runningClock(g, 'b', now) },
      running: g.result || now < g.startAt ? null : toMove,
      result: g.result ? { ...g.result } : null,
    };
  }

  /** Foto que da la UI, saneada. `null` si no hay, si falla o si habla de otra partida. */
  private readProvider(g: GameCtx): LocalGameState | null {
    const provider = this.stateProvider;
    if (!provider) return null;
    let raw: LocalGameState;
    try {
      raw = provider();
    } catch (err) {
      console.warn('[net] el proveedor de estado falló', err);
      return null;
    }
    if (!raw || raw.gameId !== g.id || !Array.isArray(raw.moves) || raw.moves.length > MAX_PLIES) return null;
    for (const uci of raw.moves) {
      if (typeof uci !== 'string' || uciToMove(uci) === null) return null;
    }
    const result = raw.result && isCoherentResult(raw.result) ? { winner: raw.result.winner, reason: raw.result.reason } : null;
    return {
      gameId: g.id,
      moves: raw.moves.slice(),
      clocks: { w: clampClock(raw.clocks?.w, g.clocks.w), b: clampClock(raw.clocks?.b, g.clocks.b) },
      running: !result && (raw.running === 'w' || raw.running === 'b') ? raw.running : null,
      result,
    };
  }

  private localState(): LocalGameState {
    const g = this.game;
    if (!g) return { gameId: null, moves: [], clocks: { w: 0, b: 0 }, running: null, result: null };
    return this.readProvider(g) ?? this.shadowState(g);
  }

  /** ¿Terminó la partida, según la sesión o según la UI? */
  private isOver(g: GameCtx): boolean {
    if (g.result) return true;
    return this.readProvider(g)?.result != null;
  }

  private sendSync(ask: boolean): void {
    const link = this.link;
    if (!link) return;
    const g = this.game;
    const state = this.localState();
    const msg: SyncMsg = {
      t: 'sync',
      g: g ? g.id : null,
      moves: state.moves,
      clocks: state.clocks,
      running: state.running,
      result: state.result,
      rematch: g ? g.myRematch : false,
      draw: g ? g.drawOut && !state.result : false,
      ask,
    };
    if (g && this.role === 'host') {
      const startsInMs = Math.min(MAX_START_DELAY_MS, Math.max(0, Math.round(g.startAt - this.now())));
      msg.game = { hostColor: g.hostColor, tc: g.tc.id, startsInMs };
    }
    link.send(msg);
  }

  private askSync(): void {
    const now = this.now();
    if (now - this.lastSyncAskAt < SYNC_ASK_MIN_GAP_MS) return;
    this.lastSyncAskAt = now;
    this.sendSync(true);
  }

  /** El latido trae un resumen del estado del rival: si lleva varios seguidos sin cuadrar, se resincroniza. */
  private checkDigest(ping: PingMsg): void {
    const g = this.game;
    const myId = g ? g.id : null;
    if (myId === null && ping.g === null) return;
    const state = this.localState();
    const over = state.result ? 1 : 0;
    const same = ping.g === myId && ping.r === over && (over === 1 || ping.n === state.moves.length);
    if (same) {
      this.digestKey = '';
      this.digestRepeats = 0;
      return;
    }
    // Un desajuste suelto es normal (una jugada en vuelo). Solo cuenta si se repite idéntico.
    const key = `${ping.g}|${ping.n}|${ping.r}|${myId}|${state.moves.length}|${over}`;
    if (key === this.digestKey) this.digestRepeats++;
    else {
      this.digestKey = key;
      this.digestRepeats = 1;
    }
    if (this.digestRepeats >= DIGEST_REPEATS) {
      this.digestRepeats = 0;
      this.askSync();
    }
  }

  private onSync(msg: SyncMsg): void {
    const now = this.now();
    if (msg.ask && now - this.lastSyncReplyAt >= SYNC_REPLY_MIN_GAP_MS) {
      this.lastSyncReplyAt = now;
      this.sendSync(false);
    }

    if (this.role === 'guest') {
      if (msg.g === null) return;
      if (!this.game || this.game.id !== msg.g) {
        // El anfitrión está en otra partida (revancha cuyo aviso se perdió, o volvemos tras recargar).
        if (!msg.game) return;
        this.adoptGame(msg.g, msg.game);
        const adopted = this.game;
        if (!adopted || adopted.id !== msg.g) return;
        if (msg.moves.length > 0 || msg.result) {
          const state: LocalGameState = {
            gameId: msg.g,
            moves: msg.moves,
            clocks: this.capClocks(adopted, msg.clocks, msg.moves.length),
            running: msg.result ? null : msg.running,
            result: msg.result,
          };
          this.applyAgreed(adopted, state);
          this.emitResync(state);
          if (this.game !== adopted) return;
        }
        this.reconcileOffers(adopted, msg);
        return;
      }
    } else if (!this.game || msg.g !== this.game.id) {
      // El invitado adoptará nuestra partida en cuanto le llegue nuestro estado.
      return;
    }

    const g = this.game;
    const mine = this.localState();
    const theirColor = opposite(g.myColor);
    const theirs: LocalGameState = {
      gameId: msg.g,
      moves: msg.moves,
      clocks: this.capTheirClock(g, msg, mine),
      running: msg.running,
      result: this.vetResult(g, msg.result, mine),
    };
    const merged = this.role === 'host' ? mergeStates(mine, theirs, g.hostColor) : mergeStates(theirs, mine, g.hostColor);
    if (merged.running === theirColor && theirs.running === theirColor) {
      // Su reloj siguió corriendo mientras el mensaje viajaba.
      merged.clocks[theirColor] = Math.max(0, Math.round(merged.clocks[theirColor] - (this.rtt ?? 0) / 2));
    }
    if (statesDiffer(mine, merged, CLOCK_TOLERANCE_MS)) {
      this.applyAgreed(g, merged);
      this.emitResync(merged);
      if (this.game !== g) return;
    }
    this.reconcileOffers(g, msg);
  }

  /** Ningún reloj puede pasar de la base más los incrementos de las jugadas que lleva ese bando. */
  private capClocks(g: GameCtx, clocks: Record<Color, number>, plies: number): Record<Color, number> {
    const byWhite = Math.ceil(plies / 2);
    const byBlack = Math.floor(plies / 2);
    return {
      w: Math.min(clocks.w, g.tc.baseMs + g.tc.incMs * byWhite),
      b: Math.min(clocks.b, g.tc.baseMs + g.tc.incMs * byBlack),
    };
  }

  /**
   * El rival manda en SU reloj, pero no puede regalarse tiempo: como mucho, lo que yo le veía más
   * el incremento de las jugadas suyas que aún no conocía (y un margen por el tránsito).
   */
  private capTheirClock(g: GameCtx, msg: SyncMsg, mine: LocalGameState): Record<Color, number> {
    const theirColor = opposite(g.myColor);
    const capped = this.capClocks(g, msg.clocks, msg.moves.length);
    let unseen = 0;
    for (let ply = mine.moves.length + 1; ply <= msg.moves.length; ply++) {
      if ((ply % 2 === 1 ? 'w' : 'b') === theirColor) unseen++;
    }
    const limit = mine.clocks[theirColor] + g.tc.incMs * unseen + CLOCK_TOLERANCE_MS;
    capped[theirColor] = Math.min(capped[theirColor], limit);
    return capped;
  }

  /**
   * Resultados del rival que la sesión sabe con certeza que no pueden ser: que yo me rendí sin
   * haberme rendido, o unas tablas pactadas sin oferta mía. El resto se acepta (es pegajoso).
   */
  private vetResult(g: GameCtx, result: GameResult | null, mine: LocalGameState): GameResult | null {
    if (!result) return null;
    if (result.reason === 'resign' && result.winner !== g.myColor && !g.iResigned) return null;
    if (result.reason === 'agreement' && !g.drawOut && mine.result?.reason !== 'agreement') return null;
    if (mine.result === null && this.implausibleFlag(g, result)) return null;
    return result;
  }

  /**
   * ¿El rival dice que me quedé sin tiempo cuando mi reloj aún tiene de sobra (o ni siquiera me
   * tocaba)? Se ignora: si de verdad se me acaba, mi propio reloj lo declarará en un momento.
   */
  private implausibleFlag(g: GameCtx, result: GameResult): boolean {
    if (result.reason !== 'timeout' || result.winner === g.myColor) return false;
    const state = this.localState();
    const toMove: Color = state.moves.length % 2 === 0 ? 'w' : 'b';
    if (toMove !== g.myColor) return true;
    const margin = FLAG_TOLERANCE_MS + (this.rtt ?? 0);
    return state.clocks[g.myColor] > margin;
  }

  private applyAgreed(g: GameCtx, state: LocalGameState): void {
    g.moves = state.moves.slice();
    g.clocks = { w: state.clocks.w, b: state.clocks.b };
    g.result = state.result ? { ...state.result } : null;
    g.turnStartedAt = this.now();
    // De la bandeja de salida solo sobrevive lo que sigue siendo verdad.
    for (const [ply, entry] of [...g.outbox]) {
      if (ply > g.moves.length || g.moves[ply - 1] !== uciOfMsg(entry.msg)) g.outbox.delete(ply);
    }
    if (g.result) this.clearDrawOffers(g);
  }

  private emitResync(state: LocalGameState): void {
    this.events.emit('resync', {
      moves: state.moves.slice(),
      clocks: { w: state.clocks.w, b: state.clocks.b },
      running: state.running,
      result: state.result ? { ...state.result } : null,
    });
  }

  /** Ofertas de revancha y de tablas que pudieron perderse (o cuya respuesta se perdió) en el corte. */
  private reconcileOffers(g: GameCtx, msg: SyncMsg): void {
    if (msg.rematch && !g.theirRematch) {
      if (g.declinedRematch) {
        this.send({ t: 'rematchDeclined', g: g.id });
      } else {
        g.theirRematch = true;
        this.events.emit('rematchOffer', {});
        if (this.game !== g) return;
        this.maybeStartRematch(g);
        if (this.game !== g) return;
      }
    } else if (!msg.rematch && g.theirRematch) {
      g.theirRematch = false;
      g.myRematch = false;
      this.events.emit('rematchDeclined', {});
      if (this.game !== g) return;
    }

    if (msg.draw && !g.drawIn && !this.isOver(g)) {
      if (g.declinedDrawAtPly === g.moves.length) {
        this.send({ t: 'drawAnswer', g: g.id, accepted: false });
      } else if (g.drawOut) {
        this.agreeDraw(g);
      } else {
        g.drawIn = true;
        this.events.emit('drawOffer', {});
      }
    } else if (!msg.draw && g.drawIn) {
      g.drawIn = false;
    }
  }

  // ── Utilidades ────────────────────────────────────────────────────────────

  /** Envía por el enlace solo si la conexión está en pie. */
  private send(msg: NetMessage): boolean {
    if (this.current !== 'connected' || !this.link) return false;
    return this.link.send(msg);
  }

  private resendUnacked(all: boolean): void {
    const g = this.game;
    const link = this.link;
    if (!g || !link || this.current !== 'connected' || g.outbox.size === 0) return;
    const now = this.now();
    const plies = [...g.outbox.keys()].sort((a, b) => a - b);
    for (const ply of plies) {
      const entry = g.outbox.get(ply);
      if (!entry) continue;
      if (all || now - entry.sentAt >= NET_TIMING.moveResendMs) {
        link.send(entry.msg);
        entry.sentAt = now;
      }
    }
  }

  private allowEmote(log: number[]): boolean {
    const now = this.now();
    while (log.length > 0 && now - log[0] >= EMOTE_WINDOW_MS) log.shift();
    if (log.length >= EMOTE_MAX_PER_WINDOW) return false;
    log.push(now);
    return true;
  }

  private setStatus(status: NetStatus): void {
    if (this.current === status) return;
    this.current = status;
    this.events.emit('status', { status });
  }

  private setTimer(name: string, ms: number, fn: () => void): void {
    this.clearTimer(name);
    this.timers.set(
      name,
      setTimeout(() => {
        this.timers.delete(name);
        fn();
      }, ms),
    );
  }

  private clearTimer(name: string): void {
    const timer = this.timers.get(name);
    if (timer === undefined) return;
    clearTimeout(timer);
    this.timers.delete(name);
  }

  private attachEnv(): void {
    if (this.envOff.length > 0) return;
    const doc = (globalThis as { document?: Document }).document;
    if (doc && typeof doc.addEventListener === 'function') {
      const onVisibility = (): void => {
        if (doc.visibilityState === 'hidden') this.hiddenAt = this.now();
        else this.checkConnection();
      };
      doc.addEventListener('visibilitychange', onVisibility);
      this.envOff.push(() => doc.removeEventListener('visibilitychange', onVisibility));
    }
    const win = globalThis as {
      addEventListener?: (type: string, listener: () => void) => void;
      removeEventListener?: (type: string, listener: () => void) => void;
    };
    if (typeof win.addEventListener === 'function' && typeof win.removeEventListener === 'function') {
      const onBack = (): void => this.checkConnection();
      for (const type of ['online', 'pageshow']) {
        win.addEventListener(type, onBack);
        this.envOff.push(() => win.removeEventListener?.(type, onBack));
      }
    }
  }

  /**
   * Fallo sin vuelta atrás: la sesión queda en 'closed'. El error sale por `events.error` (antes
   * que el cambio de estado, para que la UI sepa el motivo) y rechaza la promesa pendiente.
   */
  private fail(code: NetErrorCode, message: string = ERROR_MESSAGES[code]): void {
    const pending = this.pendingCall;
    this.pendingCall = null;
    const wasClosed = this.current === 'closed';
    this.teardown(false);
    this.events.emit('error', { code, message });
    if (!wasClosed && this.current === 'closed') this.events.emit('status', { status: 'closed' });
    pending?.reject(new NetError(code, message));
  }

  /** Suelta todo y deja la sesión en 'closed' SIN emitir el cambio de estado (lo emite quien llama). */
  private teardown(sayBye: boolean): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    for (const off of this.envOff) off();
    this.envOff = [];
    this.hiddenAt = null;

    const attempt = this.attempt;
    this.attempt = null;
    if (attempt) {
      for (const off of attempt.off) off();
      attempt.channel?.close();
    }
    for (const channel of [...this.pendingChannels.keys()]) {
      this.forgetPending(channel);
      channel.close();
    }

    for (const off of this.linkOff) off();
    this.linkOff = [];
    const link = this.link;
    this.link = null;
    for (const off of this.transportOff) off();
    this.transportOff = [];
    const transport = this.transport;
    this.transport = null;

    const saidBye = sayBye && link !== null && link.isOpen && link.send({ t: 'bye', reason: 'leave' });
    if (saidBye) {
      // Se deja un instante para que el adiós salga antes de desmontar la conexión.
      setTimeout(() => {
        link?.close();
        transport?.close();
      }, NET_TIMING.byeFlushMs);
    } else {
      link?.close();
      transport?.close();
    }

    this.role = null;
    this.code = null;
    this.timeControl = null;
    this.peerInfo = null;
    this.rtt = null;
    this.guest = null;
    this.game = null;
    this.joined = false;
    this.everOpened = false;
    this.attemptCount = 0;
    this.unavailableStreak = 0;
    this.signalRetries = 0;
    this.staleTransport = false;
    this.pingsOut.clear();
    this.emotesIn = [];
    this.emotesOut = [];
    this.digestKey = '';
    this.digestRepeats = 0;
    this.current = 'closed';
  }
}
