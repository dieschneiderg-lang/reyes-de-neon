// Guardas de seguridad de la interfaz.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { urlOverridesAllowed } from '../net/peerjs-transport';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('seguridad: servidor de salas', () => {
  it('la interfaz nunca lee de la URL el servidor de salas (lo decide src/net, solo en desarrollo o red local)', () => {
    const offenders = sources(join(__dirname)).filter((file) => readFileSync(file, 'utf8').includes('peerOptionsFromUrl'));
    expect(offenders).toEqual([]);
  });

  it('en la web publicada no se aceptan los parámetros de servidor de pruebas', () => {
    expect(urlOverridesAllowed('dieschneiderg-lang.github.io', false)).toBe(false);
    expect(urlOverridesAllowed('example.com', false)).toBe(false);
    expect(urlOverridesAllowed('localhost', false)).toBe(true);
    expect(urlOverridesAllowed('192.168.1.20', false)).toBe(true);
  });
});
