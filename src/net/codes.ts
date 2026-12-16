/**
 * Códigos de sala y links para compartir.
 *
 * Un código son 5 caracteres de un alfabeto sin los que se confunden al leerlos o dictarlos
 * (I, L, O, 0 y 1 no existen). El link lleva el código en el fragmento (`#sala=XXXXX`): así no
 * viaja a ningún servidor y la misma página estática sirve para todas las salas.
 */

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;
/** Prefijo del id de PeerJS de una sala. El «1» es la versión del protocolo. */
export const ROOM_ID_PREFIX = 'rdn1-';
/** Clave del fragmento de la URL donde viaja el código. */
export const ROOM_URL_KEY = 'sala';

/** Número al azar en [0, 1) con la mejor fuente disponible. */
export function secureRandom(): number {
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    c.getRandomValues(buf);
    return buf[0] / 0x1_0000_0000;
  }
  return Math.random();
}

/** Cadena al azar de `length` caracteres [a-z0-9]: ids de sesión, de partida y de conexión. */
export function randomToken(length: number, rng: () => number = secureRandom): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < length; i++) out += chars[pickIndex(rng, chars.length)];
  return out;
}

function pickIndex(rng: () => number, size: number): number {
  const r = rng();
  // Un rng defectuoso (NaN, 1, negativos) no puede sacarnos del alfabeto.
  if (!Number.isFinite(r)) return 0;
  return Math.min(size - 1, Math.max(0, Math.floor(r * size)));
}

/** Código de sala nuevo: 5 caracteres del alfabeto sin I, L, O, 0 ni 1. */
export function makeRoomCode(rng: () => number = secureRandom): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[pickIndex(rng, ROOM_CODE_ALPHABET.length)];
  return code;
}

/**
 * Limpia lo que haya escrito o pegado el jugador: tolera minúsculas, espacios y guiones.
 * Devuelve el código canónico o `null` si no es un código válido.
 */
export function normalizeRoomCode(input: string): string | null {
  if (typeof input !== 'string' || input.length > 64) return null;
  const cleaned = input.replace(/[\s\-\u2010-\u2015_]+/g, '').toUpperCase();
  if (cleaned.length !== ROOM_CODE_LENGTH) return null;
  for (const ch of cleaned) {
    if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  }
  return cleaned;
}

/** Id de PeerJS con el que el anfitrión registra la sala en el servidor de señalización. */
export function roomPeerId(code: string): string {
  return ROOM_ID_PREFIX + code;
}

/** Link para compartir: `<baseUrl>#sala=CODIGO`. Si `baseUrl` ya traía fragmento, se sustituye. */
export function roomLink(code: string, baseUrl: string): string {
  const base = String(baseUrl ?? '');
  const hashAt = base.indexOf('#');
  const clean = hashAt >= 0 ? base.slice(0, hashAt) : base;
  const canonical = normalizeRoomCode(code) ?? encodeURIComponent(String(code ?? '').trim());
  return `${clean}#${ROOM_URL_KEY}=${canonical}`;
}

/**
 * Saca el código de sala de una URL (`…#sala=ABCDE`). También lo acepta en la query (`?sala=`),
 * por si algún acortador o navegador integrado se come el fragmento. `null` si no hay código válido.
 */
export function parseRoomFromUrl(url: string): string | null {
  if (typeof url !== 'string' || url.length > 4096) return null;
  const hashAt = url.indexOf('#');
  const hash = hashAt >= 0 ? url.slice(hashAt + 1) : '';
  const beforeHash = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const queryAt = beforeHash.indexOf('?');
  const query = queryAt >= 0 ? beforeHash.slice(queryAt + 1) : '';
  return findRoomParam(hash) ?? findRoomParam(query);
}

function findRoomParam(params: string): string | null {
  for (const part of params.split(/[&;]/)) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim().toLowerCase() !== ROOM_URL_KEY) continue;
    let value = part.slice(eq + 1);
    try {
      value = decodeURIComponent(value.replace(/\+/g, ' '));
    } catch {
      // Secuencia % rota: probamos con el texto tal cual.
    }
    // Un link pegado al final de una frase suele arrastrar puntuación: «…#sala=ABCDE.»
    value = value.replace(/[.,;:!?)\]}"'»›]+$/u, '');
    const code = normalizeRoomCode(value);
    if (code) return code;
  }
  return null;
}
