import { describe, expect, it } from 'vitest';
import {
  ROOM_CODE_ALPHABET,
  makeRoomCode,
  normalizeRoomCode,
  parseRoomFromUrl,
  randomToken,
  roomLink,
  roomPeerId,
} from './codes';
import { peerOptionsFromUrl, urlOverridesAllowed } from './peerjs-transport';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

describe('códigos de sala', () => {
  it('el alfabeto no tiene caracteres confundibles', () => {
    for (const ch of 'ILO01') expect(ROOM_CODE_ALPHABET.includes(ch)).toBe(false);
    expect(ROOM_CODE_ALPHABET.length).toBe(31);
  });

  it('makeRoomCode da 5 caracteres válidos y es estable con un rng fijo', () => {
    const rng = seeded(7);
    for (let i = 0; i < 2000; i++) {
      const code = makeRoomCode(rng);
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/);
      expect(normalizeRoomCode(code)).toBe(code);
    }
    expect(makeRoomCode(seeded(1))).toBe(makeRoomCode(seeded(1)));
  });

  it('un rng defectuoso no saca caracteres fuera del alfabeto', () => {
    for (const bad of [NaN, 1, -5, 99, Infinity]) {
      expect(makeRoomCode(() => bad)).toMatch(/^[A-Z2-9]{5}$/);
      expect(randomToken(8, () => bad)).toMatch(/^[a-z0-9]{8}$/);
    }
  });

  it('con el rng por defecto salen códigos variados', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(makeRoomCode());
    expect(seen.size).toBeGreaterThan(190);
  });

  it('normalizeRoomCode tolera minúsculas, espacios y guiones', () => {
    expect(normalizeRoomCode('abcde')).toBe('ABCDE');
    expect(normalizeRoomCode(' ab-cd e ')).toBe('ABCDE');
    expect(normalizeRoomCode('AB–CD_E')).toBe('ABCDE');
    expect(normalizeRoomCode('x7k2m')).toBe('X7K2M');
  });

  it('normalizeRoomCode rechaza basura', () => {
    const bad: unknown[] = [
      '',
      'ABCD',
      'ABCDEF',
      'ABCD1',
      'ABCDO',
      'ABCDI',
      'abcdl',
      'ÁBCDE',
      'AB.DE',
      'A'.repeat(1000),
      null,
      undefined,
      12345,
      {},
      'ABC\u0000DE',
    ];
    for (const value of bad) expect(normalizeRoomCode(value as string)).toBeNull();
  });

  it('roomPeerId usa el prefijo de la versión', () => {
    expect(roomPeerId('ABCDE')).toBe('rdn1-ABCDE');
  });
});

describe('links', () => {
  it('ida y vuelta', () => {
    const rng = seeded(3);
    for (const base of ['https://x.github.io/reyes/', 'http://localhost:5173/', 'https://a.b/c/?q=1', 'https://a.b/#viejo']) {
      for (let i = 0; i < 50; i++) {
        const code = makeRoomCode(rng);
        const link = roomLink(code, base);
        expect(link.endsWith(`#sala=${code}`)).toBe(true);
        expect(link.split('#').length).toBe(2);
        expect(parseRoomFromUrl(link)).toBe(code);
      }
    }
  });

  it('roomLink canoniza el código', () => {
    expect(roomLink('ab-cde', 'https://x.io/')).toBe('https://x.io/#sala=ABCDE');
  });

  it('parseRoomFromUrl tolera puntuación, mayúsculas en la clave, query y espacios codificados', () => {
    expect(parseRoomFromUrl('https://x.io/#sala=abcde.')).toBe('ABCDE');
    expect(parseRoomFromUrl('https://x.io/#SALA=ABCDE')).toBe('ABCDE');
    expect(parseRoomFromUrl('https://x.io/?sala=ABCDE')).toBe('ABCDE');
    expect(parseRoomFromUrl('https://x.io/#otra=1&sala=AB%20CDE')).toBe('ABCDE');
    expect(parseRoomFromUrl('https://x.io/?peerHost=localhost#sala=ABCDE')).toBe('ABCDE');
  });

  it('parseRoomFromUrl devuelve null con basura', () => {
    const bad: unknown[] = [
      '',
      'https://x.io/',
      'https://x.io/#sala=',
      'https://x.io/#sala=ABC',
      'https://x.io/#sala=%E0%A4%A',
      'https://x.io/#sala=OOOOO',
      'https://x.io/#salas=ABCDE',
      '#' + 'sala=ABCDE'.repeat(1000),
      null,
      42,
    ];
    for (const value of bad) expect(parseRoomFromUrl(value as string)).toBeNull();
  });
});

describe('opciones de PeerJS desde la URL', () => {
  it('lee host, puerto, ruta y secure', () => {
    expect(peerOptionsFromUrl('http://localhost:5184/dev/net.html?peerHost=localhost&peerPort=9184&peerPath=/&peerSecure=0#sala=ABCDE')).toEqual({
      host: 'localhost',
      port: 9184,
      path: '/',
      secure: false,
    });
    expect(peerOptionsFromUrl('https://x.io/')).toEqual({});
  });

  it('descarta valores raros', () => {
    expect(peerOptionsFromUrl('http://x/?peerHost=evil<script>&peerPort=99999&peerPath=nobarra')).toEqual({});
  });

  it('solo se permiten en desarrollo o en red local', () => {
    expect(urlOverridesAllowed('usuario.github.io', false)).toBe(false);
    expect(urlOverridesAllowed('usuario.github.io', true)).toBe(true);
    for (const h of ['localhost', '127.0.0.1', '192.168.1.20', '10.0.0.5', '172.20.1.1', 'mi-pc.local']) {
      expect(urlOverridesAllowed(h, false)).toBe(true);
    }
    for (const h of ['172.32.0.1', '8.8.8.8', 'localhost.evil.com']) expect(urlOverridesAllowed(h, false)).toBe(false);
  });
});
