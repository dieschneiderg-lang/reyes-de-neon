import { describe, expect, it } from 'vitest';
import { TIME_CONTROLS } from '../shared/types';
import type { TimeControl } from '../shared/types';
import { Clock } from './clock';

/** Reloj simulado: el tiempo solo avanza cuando el test lo dice. */
function fakeTime(start = 1_000) {
  let t = start;
  return {
    now: () => t,
    advance(ms: number) {
      t += ms;
    },
    setTo(value: number) {
      t = value;
    },
  };
}

const TURBO = TIME_CONTROLS.turbo; // 2 min + 1 s
const BALA = TIME_CONTROLS.bala; // 1 min, sin incremento

describe('Clock', () => {
  it('empieza parado y con el tiempo base en los dos lados', () => {
    const time = fakeTime();
    const clock = new Clock(TURBO, time.now);
    expect(clock.running).toBeNull();
    time.advance(50_000);
    expect(clock.remaining('w')).toBe(120_000);
    expect(clock.remaining('b')).toBe(120_000);
    expect(clock.isFlagged('w')).toBe(false);
    expect(clock.overtime('w')).toBe(0);
  });

  it('solo corre el reloj del bando que se arranca', () => {
    const time = fakeTime();
    const clock = new Clock(TURBO, time.now);
    clock.start('w');
    expect(clock.running).toBe('w');
    time.advance(3_500);
    expect(clock.remaining('w')).toBe(116_500);
    expect(clock.remaining('b')).toBe(120_000);
    // Preguntar no gasta tiempo.
    expect(clock.remaining('w')).toBe(116_500);
  });

  it('press suma el incremento, arranca al rival y devuelve el tiempo restante', () => {
    const time = fakeTime();
    const clock = new Clock(TURBO, time.now);
    clock.start('w');
    time.advance(4_000);
    expect(clock.press('w')).toBe(117_000); // 120 − 4 + 1
    expect(clock.running).toBe('b');
    time.advance(10_000);
    expect(clock.remaining('w')).toBe(117_000);
    expect(clock.remaining('b')).toBe(110_000);
    expect(clock.press('b')).toBe(111_000);
    expect(clock.running).toBe('w');
    time.advance(1_000);
    expect(clock.remaining('w')).toBe(116_000);
    expect(clock.remaining('b')).toBe(111_000);
  });

  it('sin incremento, press no regala nada', () => {
    const time = fakeTime();
    const clock = new Clock(BALA, time.now);
    clock.start('w');
    time.advance(2_000);
    expect(clock.press('w')).toBe(58_000);
    expect(clock.press('b')).toBe(60_000); // jugada instantánea
    expect(clock.running).toBe('w');
  });

  it('una jugada instantánea solo suma el incremento', () => {
    const time = fakeTime();
    const clock = new Clock(TURBO, time.now);
    clock.start('b');
    expect(clock.press('b')).toBe(121_000);
    expect(clock.running).toBe('w');
  });

  it('press del bando que no corre no cambia nada', () => {
    const time = fakeTime();
    const clock = new Clock(TURBO, time.now);
    // Con los dos parados.
    expect(clock.press('w')).toBe(120_000);
    expect(clock.press('b')).toBe(120_000);
    expect(clock.running).toBeNull();
    // Con el otro corriendo.
    clock.start('w');
    time.advance(5_000);
    expect(clock.press('b')).toBe(120_000);
    expect(clock.running).toBe('w');
    expect(clock.remaining('w')).toBe(115_000);
    expect(clock.remaining('b')).toBe(120_000);
    time.advance(5_000);
    expect(clock.press('b')).toBe(120_000);
    expect(clock.remaining('w')).toBe(110_000);
    // Y el que sí corre sigue pudiendo pulsar con normalidad.
    expect(clock.press('w')).toBe(111_000);
    expect(clock.running).toBe('b');
  });

  it('stop detiene los dos y conserva los tiempos', () => {
    const time = fakeTime();
    const clock = new Clock(TURBO, time.now);
    clock.start('w');
    time.advance(7_000);
    clock.stop();
    expect(clock.running).toBeNull();
    time.advance(999_999);
    expect(clock.remaining('w')).toBe(113_000);
    expect(clock.remaining('b')).toBe(120_000);
    clock.stop(); // dos veces no rompe
    expect(clock.remaining('w')).toBe(113_000);
    // Después de parar, press no hace nada.
    expect(clock.press('w')).toBe(113_000);
    expect(clock.running).toBeNull();
  });

  it('start cambia de bando descontando al que corría', () => {
    const time = fakeTime();
    const clock = new Clock(TURBO, time.now);
    clock.start('w');
    time.advance(2_000);
    clock.start('b'); // sin incremento: no es una jugada
    expect(clock.running).toBe('b');
    time.advance(3_000);
    expect(clock.remaining('w')).toBe(118_000);
    expect(clock.remaining('b')).toBe(117_000);
    // Arrancar al que ya corre no le quita ni le da tiempo.
    clock.start('b');
    time.advance(1_000);
    expect(clock.remaining('b')).toBe(116_000);
  });

  it('la bandera cae al agotarse el tiempo y remaining nunca es negativo', () => {
    const time = fakeTime();
    const clock = new Clock(BALA, time.now);
    clock.start('w');
    time.advance(59_999);
    expect(clock.remaining('w')).toBe(1);
    expect(clock.isFlagged('w')).toBe(false);
    expect(clock.overtime('w')).toBe(0);
    time.advance(1);
    expect(clock.remaining('w')).toBe(0);
    expect(clock.isFlagged('w')).toBe(true);
    expect(clock.overtime('w')).toBe(0);
    time.advance(5_000_000);
    expect(clock.remaining('w')).toBe(0);
    expect(clock.isFlagged('w')).toBe(true);
    expect(clock.overtime('w')).toBe(5_000_000);
    expect(clock.isFlagged('b')).toBe(false);
    expect(clock.remaining('b')).toBe(60_000);
    clock.stop();
    expect(clock.remaining('w')).toBe(0);
    expect(clock.overtime('w')).toBe(5_000_000);
  });

  it('una bandera caída no se levanta con el incremento', () => {
    const time = fakeTime();
    const clock = new Clock(TURBO, time.now);
    clock.start('w');
    time.advance(120_500);
    expect(clock.press('w')).toBe(0);
    expect(clock.isFlagged('w')).toBe(true);
    expect(clock.overtime('w')).toBe(500);
    // El reloj del rival sí arranca: quien decide qué pasa es la partida, no el reloj.
    expect(clock.running).toBe('b');
    time.advance(1_000);
    expect(clock.remaining('w')).toBe(0);
    expect(clock.remaining('b')).toBe(119_000);
  });

  it('set fija el tiempo de un reloj parado', () => {
    const time = fakeTime();
    const clock = new Clock(TURBO, time.now);
    clock.start('w');
    time.advance(1_000);
    clock.set('b', 42_000);
    expect(clock.remaining('b')).toBe(42_000);
    expect(clock.remaining('w')).toBe(119_000);
    expect(clock.running).toBe('w');
    time.advance(1_000);
    expect(clock.remaining('b')).toBe(42_000);
    expect(clock.remaining('w')).toBe(118_000);
  });

  it('set sobre el reloj que corre: sigue corriendo desde el valor nuevo', () => {
    const time = fakeTime();
    const clock = new Clock(TURBO, time.now);
    clock.start('w');
    time.advance(30_000);
    clock.set('w', 10_000);
    expect(clock.running).toBe('w');
    expect(clock.remaining('w')).toBe(10_000);
    time.advance(4_000);
    expect(clock.remaining('w')).toBe(6_000);
    expect(clock.press('w')).toBe(7_000);
  });

  it('set puede tirar una bandera o levantarla', () => {
    const time = fakeTime();
    const clock = new Clock(BALA, time.now);
    clock.start('w');
    clock.set('w', 0);
    expect(clock.isFlagged('w')).toBe(true);
    clock.set('b', -500); // negativo = cero
    expect(clock.remaining('b')).toBe(0);
    expect(clock.isFlagged('b')).toBe(true);
    time.advance(2_000);
    expect(clock.overtime('w')).toBe(2_000);
    clock.set('w', 3_000);
    expect(clock.isFlagged('w')).toBe(false);
    expect(clock.overtime('w')).toBe(0);
    time.advance(1_000);
    expect(clock.remaining('w')).toBe(2_000);
  });

  it('set ignora NaN', () => {
    const time = fakeTime();
    const clock = new Clock(BALA, time.now);
    clock.set('w', Number.NaN);
    expect(clock.remaining('w')).toBe(60_000);
  });

  it('aguanta un reloj inyectado que retrocede o devuelve basura', () => {
    const time = fakeTime(10_000);
    const clock = new Clock(BALA, time.now);
    clock.start('w');
    time.setTo(4_000); // el tiempo va hacia atrás
    expect(clock.remaining('w')).toBe(60_000);
    time.setTo(Number.NaN);
    expect(clock.remaining('w')).toBe(60_000);
    expect(clock.press('w')).toBe(60_000);
    time.setTo(11_000);
    expect(clock.remaining('w')).toBe(60_000);
    expect(clock.remaining('b')).toBe(59_000);
    expect(Number.isNaN(clock.remaining('b'))).toBe(false);
  });

  it('admite tiempos con decimales (los de performance.now)', () => {
    const time = fakeTime(0.25);
    const clock = new Clock(BALA, time.now);
    clock.start('w');
    time.advance(1234.5);
    expect(clock.remaining('w')).toBeCloseTo(58_765.5, 6);
  });

  it('rechaza ritmos sin sentido', () => {
    const bad = (patch: Partial<TimeControl>): TimeControl => ({ ...BALA, ...patch });
    expect(() => new Clock(bad({ baseMs: -1 }))).toThrow(RangeError);
    expect(() => new Clock(bad({ baseMs: Number.NaN }))).toThrow(RangeError);
    expect(() => new Clock(bad({ incMs: -5 }))).toThrow(RangeError);
    expect(() => new Clock(bad({ incMs: Number.NaN }))).toThrow(RangeError);
  });

  it('sin reloj inyectado usa el del sistema', () => {
    const clock = new Clock(BALA);
    clock.start('w');
    const first = clock.remaining('w');
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThanOrEqual(60_000);
    // No se espera tiempo real: basta con que el reloj no vaya hacia delante.
    expect(clock.remaining('w')).toBeLessThanOrEqual(first);
    clock.stop();
    expect(clock.running).toBeNull();
  });
});

describe('Clock: ritmos largos', () => {
  it('existen 10+0, 15+10, 30+0 y 60+30, marcados como largos', () => {
    const tcs = Object.values(TIME_CONTROLS).filter((tc) => tc.pace === 'long');
    expect(tcs.map((tc) => [tc.baseMs / 60_000, tc.incMs / 1000])).toEqual([
      [10, 0],
      [15, 10],
      [30, 0],
      [60, 30],
    ]);
    for (const tc of Object.values(TIME_CONTROLS)) expect(tc.pace === 'long').toBe(tc.baseMs >= 600_000);
  });

  it('60+30: el incremento se suma en cada jugada y el reloj puede pasar de la base', () => {
    const time = fakeTime();
    const clock = new Clock(TIME_CONTROLS.torneo, time.now);
    clock.start('w');
    for (let i = 0; i < 40; i++) {
      time.advance(10_000); // blancas piensan 10 s y ganan 30
      clock.press('w');
      time.advance(90_000); // negras piensan 90 s y ganan 30
      clock.press('b');
    }
    expect(clock.remaining('w')).toBe(3_600_000 + 40 * 20_000);
    expect(clock.remaining('b')).toBe(3_600_000 - 40 * 60_000);
  });

  it('15+10: sin tiempo no hay incremento (la bandera no se levanta)', () => {
    const time = fakeTime();
    const clock = new Clock(TIME_CONTROLS.rapida15, time.now);
    clock.start('w');
    time.advance(900_001);
    expect(clock.isFlagged('w')).toBe(true);
    clock.press('w');
    expect(clock.remaining('w')).toBe(0);
  });
});
