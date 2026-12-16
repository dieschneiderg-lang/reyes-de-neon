import { describe, expect, it } from 'vitest';
import { eventsAt, loopSteps, positionOf, SONG_MOODS, SONGS, stepSeconds, STEPS_PER_BAR, LANES } from './songs';
import type { NoteEvent } from './songs';

function bpmOf(mood: (typeof SONG_MOODS)[number]): number {
  return SONGS[mood].bpm;
}

describe('canciones', () => {
  it('tempos pedidos', () => {
    expect(bpmOf('menu')).toBe(92);
    expect(bpmOf('match')).toBe(118);
    expect(bpmOf('frenzy')).toBe(150);
    expect(stepSeconds(SONGS.match)).toBeCloseTo(60 / 118 / 4, 9);
  });

  it('las canciones en bucle tienen al menos 8 compases y los remates son cortos', () => {
    for (const m of ['menu', 'match', 'frenzy'] as const) {
      expect(SONGS[m].oneShot).toBe(false);
      expect(SONGS[m].bars).toBeGreaterThanOrEqual(8);
    }
    for (const m of ['victory', 'defeat'] as const) {
      expect(SONGS[m].oneShot).toBe(true);
      const seconds = loopSteps(SONGS[m]) * stepSeconds(SONGS[m]);
      expect(seconds).toBeGreaterThan(3);
      expect(seconds).toBeLessThan(10);
    }
  });

  it('positionOf recorre compases y vueltas', () => {
    const song = SONGS.match;
    expect(positionOf(song, 0)).toEqual({ abs: 0, loop: 0, bar: 0, step: 0 });
    expect(positionOf(song, STEPS_PER_BAR * 3 + 5)).toMatchObject({ loop: 0, bar: 3, step: 5 });
    expect(positionOf(song, loopSteps(song) + 17)).toMatchObject({ loop: 1, bar: 1, step: 1 });
  });

  it.each(SONG_MOODS)('%s: notas válidas, pistas monofónicas y música en cada compás', (mood) => {
    const song = SONGS[mood];
    const total = loopSteps(song) * (song.oneShot ? 1 : 2);
    const busyUntil = new Map<string, number>();
    const barNotes = new Array<number>(song.bars * (song.oneShot ? 1 : 2)).fill(0);
    for (let abs = 0; abs < total; abs++) {
      for (const ev of eventsAt(song, abs, 0.6)) {
        expect(LANES).toContain(ev.lane);
        expect(ev.steps).toBeGreaterThan(0);
        expect(ev.vel).toBeGreaterThan(0);
        expect(ev.vel).toBeLessThanOrEqual(1);
        expect(ev.bright).toBeGreaterThanOrEqual(0);
        expect(ev.bright).toBeLessThanOrEqual(1.2);
        const expected = ev.lane === 'pad' ? 3 : ev.lane === 'kick' || ev.lane === 'snare' || ev.lane === 'hat' ? 0 : 1;
        if (expected) expect(ev.notes.length).toBeGreaterThanOrEqual(expected);
        for (const n of ev.notes) expect(n).toBeGreaterThan(20), expect(n).toBeLessThan(110);
        // La nota anterior de la misma pista no puede seguir sonando (salvo el relevo de un paso entero).
        if (ev.lane !== 'kick') {
          const until = busyUntil.get(ev.lane) ?? -1;
          expect(abs, `${mood} ${ev.lane} paso ${abs}`).toBeGreaterThanOrEqual(until - 1e-6 - (ev.lane === 'pad' ? 1 : 0));
        }
        busyUntil.set(ev.lane, abs + ev.steps);
        barNotes[Math.floor(abs / STEPS_PER_BAR)]!++;
      }
    }
    for (const n of barNotes) expect(n).toBeGreaterThan(0);
  });

  it.each(['menu', 'match', 'frenzy'] as const)('%s: no repite compases idénticos y tiene relleno cada 4', (mood) => {
    const song = SONGS[mood];
    const sig = (bar: number): string => {
      const parts: string[] = [];
      for (let s = 0; s < STEPS_PER_BAR; s++) {
        parts.push(eventsAt(song, bar * STEPS_PER_BAR + s, 0.6).map(summary).join('|'));
      }
      return parts.join('/');
    };
    const bars = Array.from({ length: song.bars }, (_, i) => sig(i));
    // La vuelta tiene variedad real: al menos 5 compases distintos de 8.
    expect(new Set(bars).size).toBeGreaterThanOrEqual(5);
    // Los compases de relleno (4.º y 8.º) difieren del compás anterior.
    expect(bars[3]).not.toBe(bars[2]);
    expect(bars[7]).not.toBe(bars[6]);
    // Dos vueltas consecutivas no son idénticas (secciones que alternan).
    const second = Array.from({ length: song.bars }, (_, i) => sig(song.bars + i));
    expect(second.join('#')).not.toBe(bars.join('#'));
  });

  it('la intensidad cambia la música de partida y valores raros no rompen nada', () => {
    const count = (x: number): number => {
      let n = 0;
      for (let abs = 0; abs < loopSteps(SONGS.match); abs++) n += eventsAt(SONGS.match, abs, x).length;
      return n;
    };
    expect(count(1)).toBeGreaterThan(count(0));
    for (const x of [NaN, Infinity, -4]) expect(() => count(x)).not.toThrow();
  });
});

function summary(e: NoteEvent): string {
  return `${e.lane}:${e.notes.join(',')}:${e.steps}`;
}
