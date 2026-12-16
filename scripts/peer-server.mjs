#!/usr/bin/env node
/**
 * Servidor de señalización PeerJS LOCAL, solo para pruebas (el juego usa la nube pública de PeerJS).
 *
 *   node scripts/peer-server.mjs            → ws://localhost:9184/  (path '/')
 *   PEER_PORT=9300 PEER_HOST=127.0.0.1 node scripts/peer-server.mjs
 *
 * La página se apunta a él con: ?peerHost=localhost&peerPort=9184&peerPath=/&peerSecure=0
 * (solo se aceptan esos parámetros en desarrollo o desde la red local).
 */
import { PeerServer } from 'peer';

const port = Number(process.env.PEER_PORT ?? 9184);
// IPv4 en todas las interfaces: funciona en máquinas sin IPv6 y deja probar con móviles de la red local.
const host = process.env.PEER_HOST ?? '0.0.0.0';
const quiet = process.argv.includes('--quiet');

const server = PeerServer({ host, port, path: '/', allow_discovery: false }, () => {
  console.log(`[peer-server] escuchando en ws://localhost:${port}/ (path "/")`);
});

server.on('connection', (client) => {
  if (!quiet) console.log(`[peer-server] + ${client.getId()}`);
});
server.on('disconnect', (client) => {
  if (!quiet) console.log(`[peer-server] - ${client.getId()}`);
});
server.on('error', (err) => console.error('[peer-server] error', err));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('[peer-server] cerrando');
    process.exit(0);
  });
}
