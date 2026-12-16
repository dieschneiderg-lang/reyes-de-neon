import { describe, expect, it } from 'vitest';
import { StepScheduler } from './scheduler';

function collect(s: StepScheduler, now: number, limit?: number): { step: number; time: number }[] {
  const out: { step: number; time: number }[] = [];
  s.advance(now, (step, time) => out.push({ step, time }), limit);
  return out;
}

describe('StepScheduler', () => {
  it('emite los pasos dentro de la ventana, en orden y sin repetir', () => {
    const s = new StepScheduler({ origin: 1, stepDur: 0.1, lookahead: 0.25 });
    expect(collect(s, 1).map((e) => e.step)).toEqual([0, 1, 2]);
    expect(collect(s, 1)).toEqual([]);
    expect(collect(s, 1.1).map((e) => e.step)).toEqual([3]);
  });

  it('las horas están en una rejilla fija: sin deriva tras miles de pasos', () => {
    const s = new StepScheduler({ origin: 0.5, stepDur: 60 / 118 / 4, lookahead: 0.2 });
    let last = 0;
    for (let now = 0; now < 600; now += 0.025) {
      for (const e of collect(s, now)) {
        expect(e.time).toBeCloseTo(0.5 + e.step * s.stepDur, 9);
        expect(e.step).toBe(last === 0 && e.step === 0 ? 0 : last + 1);
        last = e.step;
      }
    }
    expect(last).toBeGreaterThan(4000);
    expect(s.skippedSteps).toBe(0);
  });

  it('si el temporizador se atasca, salta lo vencido y conserva la fase', () => {
    const s = new StepScheduler({ origin: 0, stepDur: 0.1, lookahead: 0.2 });
    collect(s, 0);
    const out = collect(s, 5.03); // 5 s de atasco
    expect(out[0]!.time).toBeGreaterThanOrEqual(5.03 - 0.03 - 1e-9);
    expect(out.length).toBeLessThanOrEqual(3);
    for (const e of out) expect(e.time / 0.1).toBeCloseTo(e.step, 6);
    expect(s.skippedSteps).toBeGreaterThan(40);
  });

  it('una secuencia finita termina y no emite más', () => {
    const s = new StepScheduler({ origin: 0, stepDur: 0.5, lookahead: 10, totalSteps: 4 });
    expect(collect(s, 0).map((e) => e.step)).toEqual([0, 1, 2, 3]);
    expect(s.done).toBe(true);
    expect(s.endTime).toBe(2);
    expect(collect(s, 100)).toEqual([]);
  });

  it('el límite recorta el horizonte', () => {
    const s = new StepScheduler({ origin: 0, stepDur: 0.1, lookahead: 10 });
    expect(collect(s, 0, 0.35).map((e) => e.step)).toEqual([0, 1, 2, 3]);
  });

  it('rechaza parámetros absurdos', () => {
    expect(() => new StepScheduler({ origin: 0, stepDur: 0, lookahead: 1 })).toThrow();
    expect(() => new StepScheduler({ origin: 0, stepDur: 1, lookahead: 0 })).toThrow();
  });
});
