import { describe, expect, it } from 'vitest';
import { CLIP_NAMES } from '../../../shared/characters';
import { CLIP_LABELS, TAP_CLIPS, nextClip, sfxForClip } from './data';

describe('escuadrón', () => {
  it('el ciclo de poses recorre todas y vuelve al reposo', () => {
    const seen = new Set<string>();
    let c = nextClip('idle');
    for (let i = 0; i < CLIP_NAMES.length + 2 && c !== 'idle'; i++) {
      seen.add(c);
      c = nextClip(c);
    }
    expect(c).toBe('idle');
    expect(seen.size).toBe(TAP_CLIPS.length);
    expect(seen.size).toBe(CLIP_NAMES.length - 1);
  });
  it('todas las poses tienen etiqueta', () => {
    for (const n of CLIP_NAMES) expect(CLIP_LABELS[n]).toBeTruthy();
  });
  it('ataque y movimiento suenan distinto por pieza', () => {
    expect(sfxForClip('q', 'attack')).toBe('atk-q');
    expect(sfxForClip('n', 'move')).toBe('move-n');
    expect(sfxForClip('p', 'ready')).toBeNull();
  });
});
