import { describe, expect, it } from 'vitest';
import { EASINGS, outBack, outCubic } from './easing';
import { Scheduler, Timeline } from './timeline';

describe('easings', () => {
  it('todas empiezan en 0 y acaban en 1', () => {
    for (const [name, fn] of Object.entries(EASINGS)) {
      expect(fn(0), name).toBeCloseTo(0, 6);
      expect(fn(1), name).toBeCloseTo(1, 6);
    }
  });
  it('outBack se pasa de 1 antes de volver', () => {
    expect(Math.max(...[0.5, 0.6, 0.7, 0.8].map(outBack))).toBeGreaterThan(1);
  });
});

describe('Timeline', () => {
  it('ejecuta llamadas en su instante y tweens con easing, terminando exactos', () => {
    const log: string[] = [];
    const o = { x: 0 };
    const tl = new Timeline()
      .at(100, () => log.push('a'))
      .tween(0, 200, (k) => (o.x = k * 10), outCubic)
      .at(50, () => log.push('b'));
    tl.advance(60);
    expect(log).toEqual(['b']);
    expect(o.x).toBeCloseTo(outCubic(60 / 200) * 10, 6);
    tl.advance(60);
    expect(log).toEqual(['b', 'a']);
    expect(tl.advance(200)).toBe(true);
    expect(o.x).toBe(10);
    expect(tl.done).toBe(true);
  });

  it('to() parte del valor que haya al empezar', () => {
    const o = { x: 5, y: 1 };
    const tl = new Timeline().set(0, o, { x: 100 }).to(10, o, { x: 200 }, 100);
    tl.advance(60);
    expect(o.x).toBeCloseTo(150, 6);
    tl.advance(100);
    expect(o.x).toBe(200);
  });

  it('finish() deja el mismo estado final que reproducirla, y en el mismo orden', () => {
    const build = (log: string[], o: { x: number; y: number }) =>
      new Timeline()
        .tween(0, 300, (k) => (o.x = 100 * k))
        .at(150, () => log.push('mid'))
        .to(200, o, { y: 7 }, 50)
        .at(300, () => log.push('end'))
        .at(120, (skipped) => log.push(skipped ? 'skip' : 'play'));
    const la: string[] = [];
    const a = { x: 0, y: 0 };
    const ta = build(la, a);
    while (!ta.advance(16));
    const lb: string[] = [];
    const b = { x: 0, y: 0 };
    const tb = build(lb, b);
    tb.advance(40);
    tb.finish();
    expect(b).toEqual(a);
    expect(lb).toEqual(['skip', 'mid', 'end']);
    expect(la).toEqual(['play', 'mid', 'end']);
    expect(tb.done).toBe(true);
  });

  it('finish() ejecuta también lo que añadan las llamadas al saltar', () => {
    const log: string[] = [];
    const tl = new Timeline();
    tl.at(10, () => {
      log.push('a');
      tl.at(500, () => log.push('b'));
    });
    tl.finish();
    expect(log).toEqual(['a', 'b']);
  });

  it('cursor: secuencias, esperas, paralelo y anidado', () => {
    const log: Array<[string, number]> = [];
    let now = 0;
    const mark = (s: string) => () => log.push([s, now]);
    const child = new Timeline().at(0, mark('c0')).at(40, mark('c40'));
    const tl = new Timeline().then(mark('s')).wait(100).then(mark('w')).append(child).then(mark('after'));
    tl.parallel(new Timeline().at(10, mark('p1')), new Timeline().at(30, mark('p2'))).then(mark('fin'));
    expect(tl.duration).toBe(170);
    for (now = 10; now <= 200; now += 10) tl.advance(10);
    expect(log).toEqual([
      ['s', 10],
      ['w', 100],
      ['c0', 100],
      ['c40', 140],
      ['after', 140],
      ['p1', 150],
      ['p2', 170],
      ['fin', 170],
    ]);
  });
});

describe('Scheduler', () => {
  it('reproduce, salta al final, cancela y resuelve las promesas', async () => {
    const s = new Scheduler();
    const o = { x: 0 };
    const h1 = s.play(new Timeline().tween(0, 100, (k) => (o.x = k)));
    const h2 = s.delay(1000, () => (o.x = -1));
    s.update(50);
    expect(o.x).toBeCloseTo(0.5);
    h1.finish();
    expect(o.x).toBe(1);
    expect(h1.state).toBe('skipped');
    h2.cancel();
    s.update(2000);
    expect(o.x).toBe(1);
    await Promise.all([h1.finished, h2.finished]);
    expect(s.busy).toBe(false);
  });

  it('timeScale acelera', () => {
    const s = new Scheduler();
    let hit = false;
    s.play(new Timeline().at(100, () => (hit = true)), 2);
    s.update(50);
    expect(hit).toBe(true);
  });
});
