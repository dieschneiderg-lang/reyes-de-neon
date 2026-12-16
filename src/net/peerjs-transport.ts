/**
 * Transporte real: WebRTC con PeerJS.
 *
 *  - PeerJS se carga con `import()` dinámico: solo se descarga cuando alguien juega online y no
 *    rompe los entornos sin navegador (tests).
 *  - El canal usa la serialización «raw» de PeerJS y nosotros hacemos el JSON: así controlamos el
 *    tamaño y un mensaje corrupto del otro extremo no lanza excepciones dentro de la librería.
 *  - `reliable: true` es lo que hace que PeerJS pida un canal ORDENADO además de fiable.
 *  - No se toca la lista de servidores STUN/TURN por defecto de PeerJS salvo que nos pasen otra.
 */
import type { DataConnection, Peer, PeerOptions } from 'peerjs';
import { Emitter } from '../shared/emitter';
import { randomToken } from './codes';
import { decodeFrame, encodeFrame } from './protocol';
import type { NetMessage } from './protocol';
import type {
  Channel,
  ChannelEvents,
  Transport,
  TransportErrorCode,
  TransportEvents,
  TransportRole,
} from './transport';

/** Opciones de PeerJS que se pueden sobrescribir. Sin nada, se usa la nube pública de PeerJS. */
export interface PeerOptionsLike {
  host?: string;
  port?: number;
  path?: string;
  secure?: boolean;
  key?: string;
  /**
   * Configuración de RTCPeerConnection. Si no trae `iceServers`, se conservan los STUN/TURN
   * por defecto de PeerJS.
   */
  config?: RTCConfiguration;
  /** Nivel de log de PeerJS: 0 nada … 3 todo. */
  debug?: number;
  /** Cada cuánto late el socket de señalización, en ms. */
  pingInterval?: number;
}

/** Un canal entrante que no llega a abrirse en este tiempo se descarta. */
const INCOMING_OPEN_TIMEOUT_MS = 30_000;
/**
 * Al re-registrar un id que el servidor aún recuerda, PeerServer no vuelve a mandar «OPEN».
 * Si en este tiempo no ha habido error ni desconexión, damos el registro por bueno.
 */
const ASSUME_OPEN_MS = 2_000;
const MAX_INCOMING_PENDING = 8;

/** ¿Hay WebRTC con canales de datos en este navegador? */
export function isOnlineSupported(): boolean {
  const g = globalThis as { RTCPeerConnection?: unknown; WebSocket?: unknown };
  const ctor = g.RTCPeerConnection;
  if (typeof ctor !== 'function') return false;
  const proto = (ctor as { prototype?: { createDataChannel?: unknown } }).prototype;
  return typeof proto?.createDataChannel === 'function' && typeof g.WebSocket === 'function';
}

/**
 * Lee las opciones de PeerJS de la query de una URL, para apuntar a un PeerServer local en pruebas:
 * `?peerHost=localhost&peerPort=9184&peerPath=/&peerSecure=0`. Devuelve `{}` si no hay ninguna.
 */
export function peerOptionsFromUrl(url: string): PeerOptionsLike {
  const options: PeerOptionsLike = {};
  let params: URLSearchParams;
  try {
    const hashAt = url.indexOf('#');
    const noHash = hashAt >= 0 ? url.slice(0, hashAt) : url;
    const queryAt = noHash.indexOf('?');
    params = new URLSearchParams(queryAt >= 0 ? noHash.slice(queryAt + 1) : '');
  } catch {
    return options;
  }
  const host = params.get('peerHost');
  if (host && /^[A-Za-z0-9.\-[\]:]{1,253}$/.test(host)) options.host = host;
  const port = Number(params.get('peerPort'));
  if (params.has('peerPort') && Number.isInteger(port) && port > 0 && port < 65536) options.port = port;
  const path = params.get('peerPath');
  if (path && /^\/[A-Za-z0-9/_\-.]{0,100}$/.test(path)) options.path = path;
  const secure = params.get('peerSecure');
  if (secure !== null) options.secure = secure === '1' || secure.toLowerCase() === 'true';
  return options;
}

/**
 * ¿Se permiten los parámetros `peer*` de la URL? Solo en desarrollo o si la página se sirve desde
 * la máquina local o la red local: en producción, un link no debe poder desviar la señalización.
 */
export function urlOverridesAllowed(hostname: string, dev: boolean): boolean {
  if (dev) return true;
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '[::1]' || h === '::1' || h.endsWith('.local') || h.endsWith('.localhost')) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** Opciones por defecto: las de la URL si están permitidas; si no, la nube pública de PeerJS. */
export function defaultPeerOptions(): PeerOptionsLike {
  const loc = (globalThis as { location?: { href?: string; hostname?: string } }).location;
  if (!loc || typeof loc.href !== 'string') return {};
  const dev = import.meta.env?.DEV === true;
  if (!urlOverridesAllowed(String(loc.hostname ?? ''), dev)) return {};
  return peerOptionsFromUrl(loc.href);
}

function mapPeerError(type: string): TransportErrorCode {
  switch (type) {
    case 'browser-incompatible':
      return 'unsupported';
    case 'unavailable-id':
      return 'id-taken';
    case 'peer-unavailable':
      return 'peer-unavailable';
    case 'webrtc':
      return 'failed';
    default:
      // network, server-error, socket-error, socket-closed, disconnected, ssl-unavailable, invalid-*.
      return 'signal';
  }
}

class PeerChannel implements Channel {
  readonly events = new Emitter<ChannelEvents>();
  private closed = false;

  constructor(
    private readonly conn: DataConnection,
    /** Avisa al transporte de que el canal ya no cuenta (cerrado por nosotros o por el otro lado). */
    private readonly onDispose: () => void,
  ) {
    conn.on('data', (raw) => {
      if (this.closed) return;
      const value = decodeFrame(raw);
      if (value !== undefined) this.events.emit('data', { data: value });
    });
    conn.on('close', () => this.lost());
    // Un error en un canal ya abierto lo deja inservible: lo tratamos como cierre.
    conn.on('error', () => this.lost());
    conn.on('iceStateChanged', (state) => {
      if (state === 'failed' || state === 'closed') this.lost();
    });
  }

  get isOpen(): boolean {
    return !this.closed && this.conn.open;
  }

  send(message: NetMessage): boolean {
    if (!this.isOpen) return false;
    const frame = encodeFrame(message);
    if (frame === null) return false;
    try {
      void this.conn.send(frame);
      return true;
    } catch {
      return false;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    safeClose(this.conn);
    this.onDispose();
  }

  private lost(): void {
    if (this.closed) return;
    this.closed = true;
    safeClose(this.conn);
    this.onDispose();
    this.events.emit('close', {});
  }
}

function safeClose(conn: DataConnection): void {
  try {
    conn.close();
  } catch {
    // PeerJS puede lanzar si la conexión ya estaba a medio desmontar; nos da igual.
  }
}

export class PeerJsTransport implements Transport {
  readonly events = new Emitter<TransportEvents>();

  private peer: Peer | null = null;
  private id: string | null = null;
  private role: TransportRole | null = null;
  private up = false;
  private closed = false;
  /** Evita atender eventos de un Peer que ya hemos sustituido. */
  private peerSeq = 0;
  private dialing: DataConnection | null = null;
  private readonly incoming = new Map<DataConnection, ReturnType<typeof setTimeout>>();
  private readonly channels = new Set<PeerChannel>();
  private assumeTimer: ReturnType<typeof setTimeout> | null = null;
  /** El mismo token en cada registro: el servidor nos deja recuperar el id tras un corte. */
  private readonly token = randomToken(16);

  constructor(private readonly options: PeerOptionsLike = {}) {}

  get signalUp(): boolean {
    return this.up;
  }

  open(id: string, role: TransportRole): void {
    if (this.closed || this.id !== null) return;
    this.id = id;
    this.role = role;
    void this.createPeer();
  }

  connect(remoteId: string): void {
    if (this.closed) return;
    this.cancelConnect();
    const peer = this.peer;
    if (!peer || peer.destroyed || peer.disconnected) {
      this.emitErrorSoon('signal', 'sin conexión con el servidor de señalización');
      return;
    }
    let conn: DataConnection | undefined;
    try {
      conn = peer.connect(remoteId, { reliable: true, serialization: 'raw', label: 'rdn' });
    } catch (err) {
      this.emitErrorSoon('failed', String(err));
      return;
    }
    if (!conn) {
      this.emitErrorSoon('signal', 'PeerJS no pudo iniciar la conexión');
      return;
    }
    const dialed = conn;
    this.dialing = dialed;
    dialed.on('open', () => {
      if (this.dialing !== dialed || this.closed) {
        safeClose(dialed);
        return;
      }
      this.dialing = null;
      this.announce(dialed, false);
    });
    dialed.on('error', (err) => {
      if (this.dialing !== dialed) return;
      this.dialing = null;
      safeClose(dialed);
      this.events.emit('error', { code: 'failed', detail: String(err?.type ?? err) });
    });
  }

  cancelConnect(): void {
    const conn = this.dialing;
    if (!conn) return;
    this.dialing = null;
    safeClose(conn);
  }

  refresh(force = false): void {
    if (this.closed || this.id === null) return;
    const peer = this.peer;
    if (!peer || peer.destroyed) {
      void this.createPeer();
      return;
    }
    try {
      if (!peer.disconnected) {
        // Conectado (o conectando por primera vez). Solo se renueva si nos lo piden a la fuerza.
        if (!force || !peer.open) return;
        this.up = false;
        peer.disconnect();
      }
      peer.reconnect();
      this.assumeOpenSoon(peer);
    } catch (err) {
      this.up = false;
      this.emitErrorSoon('signal', String(err));
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.up = false;
    this.peerSeq++;
    this.clearAssume();
    this.cancelConnect();
    for (const [conn, timer] of this.incoming) {
      clearTimeout(timer);
      safeClose(conn);
    }
    this.incoming.clear();
    for (const channel of [...this.channels]) channel.close();
    this.channels.clear();
    const peer = this.peer;
    this.peer = null;
    if (peer) {
      try {
        peer.destroy();
      } catch {
        // Nada que hacer: nos vamos igualmente.
      }
    }
  }

  private async createPeer(): Promise<void> {
    const seq = ++this.peerSeq;
    const id = this.id;
    if (id === null) return;
    this.up = false;
    this.clearAssume();
    const old = this.peer;
    this.peer = null;
    if (old && !old.destroyed) {
      try {
        old.destroy();
      } catch {
        // Ya estaba roto: por eso lo sustituimos.
      }
    }

    let PeerCtor: typeof Peer;
    let peerOptions: PeerOptions;
    try {
      const mod = await import('peerjs');
      // Según el empaquetador, PeerJS llega con exportaciones con nombre o solo con `default`.
      PeerCtor = mod.Peer ?? mod.default;
      const defaults = mod.util?.defaultConfig as RTCConfiguration | undefined;
      const { config, ...rest } = this.options;
      peerOptions = { ...rest, token: this.token };
      if (config) peerOptions.config = { ...defaults, ...config };
    } catch (err) {
      if (seq === this.peerSeq && !this.closed) {
        this.events.emit('error', { code: 'unsupported', detail: `no se pudo cargar PeerJS: ${String(err)}` });
      }
      return;
    }
    if (seq !== this.peerSeq || this.closed) return;

    let peer: Peer;
    try {
      peer = new PeerCtor(id, peerOptions);
    } catch (err) {
      this.events.emit('error', { code: 'unsupported', detail: String(err) });
      return;
    }
    this.peer = peer;
    const current = (): boolean => seq === this.peerSeq && !this.closed;

    peer.on('open', () => {
      if (!current()) return;
      this.markOpen();
    });
    peer.on('disconnected', () => {
      if (!current()) return;
      this.clearAssume();
      const wasUp = this.up;
      this.up = false;
      if (wasUp) this.events.emit('signalDown', {});
    });
    peer.on('close', () => {
      if (!current()) return;
      this.clearAssume();
      const wasUp = this.up;
      this.up = false;
      if (wasUp) this.events.emit('signalDown', {});
    });
    peer.on('error', (err) => {
      if (!current()) return;
      const type = String(err?.type ?? '');
      const code = mapPeerError(type);
      if (code === 'peer-unavailable' || code === 'failed') {
        // Errores del intento de conexión en curso; si no hay ninguno, no le importan a nadie.
        const conn = this.dialing;
        if (!conn) return;
        this.dialing = null;
        safeClose(conn);
      }
      if (code === 'signal') this.clearAssume();
      this.events.emit('error', { code, detail: `${type}: ${String(err?.message ?? '')}` });
    });
    peer.on('connection', (conn) => {
      if (!current() || this.role !== 'host' || this.incoming.size >= MAX_INCOMING_PENDING) {
        safeClose(conn);
        return;
      }
      const timer = setTimeout(() => {
        this.incoming.delete(conn);
        safeClose(conn);
      }, INCOMING_OPEN_TIMEOUT_MS);
      this.incoming.set(conn, timer);
      conn.on('open', () => {
        if (!this.incoming.has(conn)) return;
        clearTimeout(timer);
        this.incoming.delete(conn);
        if (!current()) {
          safeClose(conn);
          return;
        }
        this.announce(conn, true);
      });
      conn.on('error', () => {
        if (!this.incoming.has(conn)) return;
        clearTimeout(timer);
        this.incoming.delete(conn);
        safeClose(conn);
      });
    });
  }

  private announce(conn: DataConnection, incoming: boolean): void {
    const channel: PeerChannel = new PeerChannel(conn, () => this.channels.delete(channel));
    this.channels.add(channel);
    this.events.emit('channel', { channel, incoming });
  }

  private markOpen(): void {
    this.clearAssume();
    if (this.id === null) return;
    this.up = true;
    this.events.emit('open', { id: this.id });
  }

  private assumeOpenSoon(peer: Peer): void {
    this.clearAssume();
    const seq = this.peerSeq;
    this.assumeTimer = setTimeout(() => {
      this.assumeTimer = null;
      if (seq !== this.peerSeq || this.closed || this.up) return;
      if (peer.destroyed || peer.disconnected) return;
      this.markOpen();
    }, ASSUME_OPEN_MS);
  }

  private clearAssume(): void {
    if (this.assumeTimer !== null) {
      clearTimeout(this.assumeTimer);
      this.assumeTimer = null;
    }
  }

  private emitErrorSoon(code: TransportErrorCode, detail: string): void {
    const seq = this.peerSeq;
    setTimeout(() => {
      if (seq === this.peerSeq && !this.closed) this.events.emit('error', { code, detail });
    }, 0);
  }
}
