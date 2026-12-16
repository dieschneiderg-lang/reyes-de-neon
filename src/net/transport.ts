/**
 * Abstracción de transporte: lo mínimo que la sesión necesita de la red.
 *
 *  - Un `Transport` es un extremo registrado en un servidor de señalización con un id.
 *    El anfitrión se registra con el id de la sala y espera canales; el invitado se registra con
 *    un id cualquiera y abre un canal hacia el id del anfitrión.
 *  - Un `Channel` es un canal de datos ordenado y fiable entre dos extremos, que transporta
 *    mensajes JSON del protocolo.
 *
 * Hay dos implementaciones: `PeerJsTransport` (WebRTC de verdad) y `MemoryTransport` (para tests).
 * La sesión no sabe con cuál habla.
 */
import type { Emitter } from '../shared/emitter';
import type { NetMessage } from './protocol';

export type TransportRole = 'host' | 'guest';

export type TransportErrorCode =
  /** El navegador no tiene WebRTC. */
  | 'unsupported'
  /** El id pedido ya está registrado por otro (otra sala con el mismo código). */
  | 'id-taken'
  /** El servidor de señalización dice que el destino no está registrado. */
  | 'peer-unavailable'
  /** No se llega al servidor de señalización, o se cayó la conexión con él. */
  | 'signal'
  /** La conexión P2P no se pudo establecer (negociación o ICE fallidos). */
  | 'failed';

export type ChannelEvents = {
  /** Mensaje ya deserializado, SIN validar: hay que pasarlo por `parseMessage`. */
  data: { data: unknown };
  /** El canal se cerró sin que lo cerrásemos nosotros (lo cerró el otro extremo o se rompió). */
  close: {};
};

export interface Channel {
  readonly events: Emitter<ChannelEvents>;
  readonly isOpen: boolean;
  /** Envía un mensaje. Devuelve `false` si el canal está cerrado o el mensaje no cabe; nunca lanza. */
  send(message: NetMessage): boolean;
  /** Cierra el canal desde este lado. No emite `close` aquí; sí en el otro extremo. */
  close(): void;
}

export type TransportEvents = {
  /** Registrado en el servidor de señalización (la primera vez y tras cada `refresh`). */
  open: { id: string };
  /** Se perdió la conexión con el servidor de señalización. Los canales abiertos siguen vivos. */
  signalDown: {};
  /** Canal abierto y listo: entrante (anfitrión) o el que pedimos con `connect` (invitado). */
  channel: { channel: Channel; incoming: boolean };
  error: { code: TransportErrorCode; detail: string };
};

export interface Transport {
  readonly events: Emitter<TransportEvents>;
  /** ¿Estamos registrados ahora mismo en el servidor de señalización? */
  readonly signalUp: boolean;
  /** Registra este extremo con `id`. Responde con `open` o con `error`. Se llama una sola vez. */
  open(id: string, role: TransportRole): void;
  /** Pide un canal hacia `remoteId`. Responde con `channel` o con `error`. Solo un intento a la vez. */
  connect(remoteId: string): void;
  /** Abandona el intento de `connect` en curso, si lo hay. */
  cancelConnect(): void;
  /**
   * Vuelve a registrar el MISMO id si se cayó la señalización. Con `force`, renueva la conexión
   * aunque parezca viva (un socket puede estar muerto sin que el navegador se haya enterado).
   */
  refresh(force?: boolean): void;
  /** Cierra todo: canales y registro. El objeto no se puede reutilizar. */
  close(): void;
}

export type TransportFactory = () => Transport;
