import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SfxId } from '../../shared/sfx';
import type { TacticEvent } from '../../shared/tactics';
import { START_FEN, type MoveRecord } from '../../shared/types';
import { parseFenPlacement } from '../board/fen';
import { Camera } from '../fx/camera';
import { FxLayer } from '../fx/layer';
import { Scheduler } from '../time/timeline';
import { registerChoreography } from './choreography';
import { MoveDirector } from './director';
import { World } from './world';
import GAME from './fixtures/sample-game.json';

const RECORDS = GAME as MoveRecord[];

function setup() {
  const world = new World();
  const fx = new FxLayer();
  const camera = new Camera();
  const scheduler = new Scheduler();
  const director = new MoveDirector({ world, fx, camera, scheduler });
  const sounds: SfxId[] = [];
  director.audio = { play: (id) => sounds.push(id), setMood() {} };
  world.sync(parseFenPlacement(START_FEN));
  const step = (dt: number) => {
    scheduler.update(dt);
    world.update(dt);
    fx.update(dt);
    camera.update(dt);
  };
  /** Avanza hasta que termine la animación y devuelve los ms que ha durado. */
  const run = (dt = 16): number => {
    let t = 0;
    while (director.animating && t < 10_000) {
      step(dt);
      t += dt;
    }
    return t;
  };
  return { world, fx, camera, scheduler, director, sounds, step, run };
}

afterEach(() => vi.restoreAllMocks());

describe('playMove: invariante sobre una partida completa', () => {
  it('la partida de ejemplo tiene todas las jugadas especiales', () => {
    expect(RECORDS.some((r) => r.castle === 'k' && r.color === 'w')).toBe(true);
    expect(RECORDS.some((r) => r.castle && r.color === 'b')).toBe(true);
    expect(RECORDS.some((r) => r.isEnPassant)).toBe(true);
    expect(RECORDS.some((r) => r.promotion)).toBe(true);
    expect(RECORDS.some((r) => r.isCheckmate)).toBe(true);
    expect(new Set(RECORDS.filter((r) => r.captured).map((r) => r.piece))).toEqual(new Set(['p', 'n', 'b', 'r', 'q', 'k']));
  });

  it('reproducida fotograma a fotograma, cada jugada termina igual que fenAfter (sin autocorrecciones)', () => {
    const warn = vi.spyOn(console, 'warn');
    const { world, director, run } = setup();
    for (const rec of RECORDS) {
      void director.play(rec);
      // El estado lógico cambia al instante.
      expect(world.at(rec.to)?.color).toBe(rec.color);
      run();
      expect(world.verify(parseFenPlacement(rec.fenAfter)), rec.san).toEqual([]);
      expect(world.entities.length).toBe(Object.keys(parseFenPlacement(rec.fenAfter)).length);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('cola: cada jugada nueva salta la anterior a su estado final (ritmo bala)', async () => {
    const warn = vi.spyOn(console, 'warn');
    const { world, director, step } = setup();
    const promises: Promise<void>[] = [];
    RECORDS.forEach((rec, i) => {
      promises.push(director.play(rec));
      // Interrupciones en momentos distintos: antes de empezar, a mitad de ataque, casi al final.
      for (let k = 0; k < i % 5; k++) step(37 + 23 * k);
      expect(world.verify(parseFenPlacement(rec.fenAfter)).every((s) => !/falta|sobra|debería/.test(s))).toBe(true);
    });
    director.finishCurrent();
    await Promise.all(promises);
    expect(world.verify(parseFenPlacement(RECORDS[RECORDS.length - 1].fenAfter))).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('instant deja el estado final sin sonido ni efectos', async () => {
    const { world, director, sounds, fx } = setup();
    for (const rec of RECORDS) await director.play(rec, [], { instant: true });
    expect(world.verify(parseFenPlacement(RECORDS[RECORDS.length - 1].fenAfter))).toEqual([]);
    expect(sounds).toEqual([]);
    expect(fx.busy).toBe(false);
    expect(director.animating).toBe(false);
  });

  it('si lo de la pantalla no encaja con la jugada, sincroniza y avisa', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { world, director } = setup();
    await director.play(RECORDS[2]); // exd5 sin haber jugado e4 d5
    expect(warn).toHaveBeenCalled();
    expect(world.verify(parseFenPlacement(RECORDS[2].fenAfter))).toEqual([]);
  });

  it('autocorrige con aviso si algo deja el mundo distinto de fenAfter', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { world, director, run } = setup();
    const rec = { ...RECORDS[0], fenAfter: RECORDS[1].fenAfter }; // fenAfter «mentiroso»
    void director.play(rec);
    run();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(world.verify(parseFenPlacement(RECORDS[1].fenAfter))).toEqual([]);
  });
});

describe('playMove: tiempos y sonido', () => {
  it('jugada normal 180–260 ms; captura 420–650 ms', () => {
    const { director, run } = setup();
    for (const rec of RECORDS) {
      void director.play(rec);
      const ms = run(2);
      if (rec.promotion || rec.isCheck || rec.castle) continue; // llevan su propio remate
      if (rec.captured) expect(ms, rec.san).toBeGreaterThanOrEqual(420);
      if (rec.captured) expect(ms, rec.san).toBeLessThanOrEqual(650);
      if (!rec.captured) expect(ms, rec.san).toBeGreaterThanOrEqual(180);
      if (!rec.captured) expect(ms, rec.san).toBeLessThanOrEqual(262);
    }
  });

  it('suena lo justo en cada tipo de jugada', () => {
    const { director, sounds, run } = setup();
    const byType = (pred: (r: MoveRecord) => boolean): SfxId[] => {
      const rec = RECORDS.find(pred)!;
      const idx = RECORDS.indexOf(rec);
      const s = setup();
      for (let i = 0; i < idx; i++) void s.director.play(RECORDS[i], [], { instant: true });
      s.sounds.length = 0;
      void s.director.play(rec);
      s.run();
      return s.sounds;
    };
    expect(byType((r) => r.san === 'e4')).toEqual(['move-p']);
    expect(byType((r) => r.san === 'Nxf7')).toEqual(expect.arrayContaining(['atk-n', 'die-p']));
    expect(byType((r) => r.san === 'Bxc3')).toEqual(expect.arrayContaining(['atk-b', 'beam', 'die-n', 'move-b']));
    expect(byType((r) => r.castle === 'k')).toContain('castle');
    expect(byType((r) => r.isEnPassant)).toEqual(expect.arrayContaining(['atk-p', 'die-p', 'en-passant']));
    expect(byType((r) => !!r.promotion)).toEqual(expect.arrayContaining(['promote', 'check']));
    expect(byType((r) => r.isCheckmate)).toContain('checkmate');
    void director;
    void sounds;
    void run;
  });
});

describe('coreografías de tácticas (fase 2)', () => {
  it('before/during/after se enganchan a los instantes clave y el invariante se mantiene', () => {
    const calls: string[] = [];
    const nxf7 = RECORDS.findIndex((r) => r.san === 'Nxf7');
    const off = registerChoreography('tenedor', {
      before: (ctx) => {
        calls.push('before');
        ctx.fx.reticle(ctx.tactic.targets[0]);
        return 150;
      },
      during: (ctx) => {
        calls.push(`during ${ctx.times.start} ${ctx.times.impact > ctx.times.start} ${ctx.times.arrive >= ctx.times.impact}`);
        ctx.timeline.at(ctx.times.impact, () => calls.push('impact'));
        ctx.timeline.at(ctx.times.arrive, () => ctx.fx.beam(() => ctx.pointOf(ctx.mover, 'weapon'), ctx.tactic.targets[1]));
      },
      after: (ctx) => {
        calls.push('after');
        ctx.timeline.at(ctx.times.end + 200, (skipped) => calls.push(skipped ? 'end-skip' : 'end'));
      },
    });
    const { world, director, run } = setup();
    for (let i = 0; i < nxf7; i++) void director.play(RECORDS[i], [], { instant: true });
    const tactic: TacticEvent = { id: 'tenedor', by: 'w', actor: 'f7', targets: ['d8', 'h8'], intensity: 3 };
    void director.play(RECORDS[nxf7], [tactic]);
    const ms = run();
    off();
    expect(calls).toEqual(['before', 'during 150 true true', 'after', 'impact', 'end']);
    expect(ms).toBeGreaterThan(650);
    expect(world.verify(parseFenPlacement(RECORDS[nxf7].fenAfter))).toEqual([]);
  });
});
