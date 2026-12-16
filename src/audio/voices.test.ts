import { describe, expect, it } from 'vitest';
import { VoicePool } from './voices';
import type { PoolVoice } from './voices';

const v = (start: number, end: number, priority = 0): PoolVoice => ({ start, end, priority });

describe('VoicePool', () => {
  it('roba la voz más antigua al llegar al límite', () => {
    const pool = new VoicePool<PoolVoice>(3);
    const [a, b, c, d] = [v(0, 9), v(1, 9), v(2, 9), v(3, 9)];
    for (const x of [a, b, c]) expect(pool.add(x)).toEqual([]);
    expect(pool.add(d)).toEqual([a]);
    expect(pool.list()).toEqual([b, c, d]);
  });

  it('las protegidas se roban en último lugar', () => {
    const pool = new VoicePool<PoolVoice>(2);
    const fanfare = v(0, 9, 1);
    const tap = v(1, 9);
    pool.add(fanfare);
    pool.add(tap);
    expect(pool.add(v(2, 9))).toEqual([tap]);
    expect(pool.list()).toContain(fanfare);
  });

  it('si todas son protegidas, cae la más antigua', () => {
    const pool = new VoicePool<PoolVoice>(2);
    const a = v(0, 9, 1);
    pool.add(a);
    pool.add(v(1, 9, 1));
    expect(pool.add(v(2, 9, 1))).toEqual([a]);
  });

  it('reap retira solo las terminadas y remove es idempotente', () => {
    const pool = new VoicePool<PoolVoice>(5);
    const a = v(0, 1);
    const b = v(0, 5);
    pool.add(a);
    pool.add(b);
    expect(pool.reap(2)).toEqual([a]);
    expect(pool.size).toBe(1);
    expect(pool.remove(a)).toBe(false);
    expect(pool.clear()).toEqual([b]);
    expect(pool.size).toBe(0);
  });

  it('nunca supera el límite, pase lo que pase', () => {
    const pool = new VoicePool<PoolVoice>(14);
    for (let i = 0; i < 1000; i++) pool.add(v(i % 7, 99, i % 5 === 0 ? 1 : 0));
    expect(pool.size).toBe(14);
    expect(() => new VoicePool(0)).toThrow();
  });
});
