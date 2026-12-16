/**
 * API pública del módulo de red: multijugador P2P entre dos teléfonos con PeerJS (WebRTC).
 *
 *   const net = new NetSession({ me: { name: 'Ana', trophies: 120 } });
 *   const code = await net.createRoom(TIME_CONTROLS.turbo);   // anfitrión
 *   const link = roomLink(code, location.href);                // para compartir por WhatsApp
 *   await otherNet.joinRoom(parseRoomFromUrl(location.href)!); // invitado
 *   net.events.on('start', (info) => …);
 */
export type { NetStatus, NetErrorCode, StartInfo, NetEvents, LocalGameState } from './types';
export { NetError } from './types';
export { NetSession, NET_TIMING } from './session';
export type { NetSessionOptions } from './session';
export { makeRoomCode, normalizeRoomCode, roomLink, parseRoomFromUrl } from './codes';
export { isOnlineSupported, peerOptionsFromUrl } from './peerjs-transport';
export type { PeerOptionsLike } from './peerjs-transport';
export type { Transport, TransportFactory, Channel } from './transport';
/** Transporte en memoria: para tests de otros módulos (p. ej. la UI) sin red real. */
export { MemoryNetwork } from './memory-transport';
