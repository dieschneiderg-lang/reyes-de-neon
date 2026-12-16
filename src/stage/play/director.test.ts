import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SfxId } from '../../shared/sfx';
import type { TacticEvent } from '../../shared/tactics';
import { START_FEN, type MoveRecord } from '../../shared/types';
import { parseFenPlacement } from '../board/fen';
import { Camera } from '../fx/camera';
import { FxLayer } from '../fx/layer';
import { Scheduler } from '../time/timeline';
import { registerChoreography, resetChoreoWarnings } from './choreography';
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

describe('playMove: al cerrar o saltar una jugada, todos en su clip de fondo', () => {
  /** ¿Está en reposo? (el rey que recibe mate es la excepción: se queda tumbado). */
  const rested = (world: World, rec: MoveRecord): string[] =>
    world.entities
      .filter((e) => {
        const mated = rec.isCheckmate && e.type === 'k' && e.color !== rec.color;
        return mated ? e.puppet.clipName !== 'die' : !(e.puppet.inBase && e.puppet.clipName === e.puppet.base);
      })
      .map((e) => `${e.square}:${e.puppet.clipName}`);

  const PINCHO: MoveRecord = {
    from: 'h1', to: 'h8', color: 'w', piece: 'r', san: 'Rh8+', uci: 'h1h8', isEnPassant: false, castle: null,
    isCheck: true, isCheckmate: false, fenAfter: 'q3k2R/8/8/8/8/8/8/6K1 b - - 1 1', ply: 1,
  };

  it('saltar justo después de un jaque no deja al rey en su clip de golpe (sin tácticas)', () => {
    const { world, director, step } = setup();
    world.sync(parseFenPlacement('q3k3/8/8/8/8/8/8/6KR w - - 0 1'));
    void director.play(PINCHO);
    // Avanza hasta que el rey encaja el jaque y salta ahí mismo (el jugador ya movió otra vez).
    let n = 0;
    while (world.at('e8')!.puppet.clipName !== 'hit' && n++ < 200) step(16);
    expect(world.at('e8')!.puppet.clipName).toBe('hit');
    director.finishCurrent();
    expect(rested(world, PINCHO)).toEqual([]);
  });

  it('en toda la partida de ejemplo, saltada en cualquier fotograma o terminada, nadie se queda fuera del reposo', () => {
    for (const frames of [3, 12, 24, 40]) {
      const { world, director, step } = setup();
      for (const rec of RECORDS) {
        void director.play(rec);
        for (let k = 0; k < frames && director.animating; k++) step(16);
        director.finishCurrent();
        expect(rested(world, rec), `${rec.san} saltada a ${frames} fotogramas`).toEqual([]);
      }
    }
    const { world, director, run } = setup();
    for (const rec of RECORDS) {
      void director.play(rec);
      run();
      expect(rested(world, rec), rec.san).toEqual([]);
    }
  });

  it('con mate, el rey cae con su clip die y se queda tumbado', () => {
    const { world, director, run } = setup();
    for (const rec of RECORDS) {
      void director.play(rec);
      run();
    }
    const last = RECORDS[RECORDS.length - 1];
    expect(last.isCheckmate).toBe(true);
    const king = world.entities.find((e) => e.type === 'k' && e.color !== last.color)!;
    expect(king.puppet.clipName).toBe('die');
    expect(king.alpha).toBe(1);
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

  it('cortafuegos: una coreografía que falla en cualquier gancho (o en su línea de tiempo) no rompe la jugada', () => {
    resetChoreoWarnings();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const boom = (): never => {
      throw new Error('coreografía rota');
    };
    const offs = [
      registerChoreography('tenedor', { before: boom, during: boom, after: boom }),
      registerChoreography('jaque', {
        during: (ctx) => {
          ctx.timeline.at(ctx.times.arrive, boom);
          ctx.timeline.tween(ctx.times.arrive, 300, boom);
          // Lo que una llamada etiquetada añade en caliente también va protegido.
          ctx.timeline.at(ctx.times.impact, () => void ctx.timeline.at(ctx.times.end, boom));
        },
      }),
      // Una coreografía sana en la misma jugada sigue funcionando.
      registerChoreography('pieza-colgada', { after: (ctx) => void ctx.timeline.at(ctx.times.end, () => calls.push('sana')) }),
    ];
    const calls: string[] = [];
    const tactics: TacticEvent[] = [
      { id: 'tenedor', by: 'w', actor: 'f7', targets: ['d8', 'h8'], intensity: 3 },
      { id: 'jaque', by: 'w', actor: 'f7', targets: ['e8'], intensity: 2 },
      { id: 'pieza-colgada', by: 'w', actor: 'f7', targets: ['f7'], intensity: 3 },
    ];
    const nxf7 = RECORDS.findIndex((r) => r.san === 'Nxf7');
    try {
      // Reproducida fotograma a fotograma…
      const a = setup();
      for (let i = 0; i < nxf7; i++) void a.director.play(RECORDS[i], [], { instant: true });
      expect(() => a.director.play(RECORDS[nxf7], tactics)).not.toThrow();
      expect(() => a.run()).not.toThrow();
      expect(a.director.animating).toBe(false);
      expect(a.world.verify(parseFenPlacement(RECORDS[nxf7].fenAfter))).toEqual([]);
      // …y saltada al final (ritmo bala).
      const b = setup();
      for (let i = 0; i < nxf7; i++) void b.director.play(RECORDS[i], [], { instant: true });
      void b.director.play(RECORDS[nxf7], tactics);
      b.step(50);
      expect(() => b.director.play(RECORDS[nxf7 + 1], [])).not.toThrow();
      b.run();
      expect(b.world.verify(parseFenPlacement(RECORDS[nxf7 + 1].fenAfter))).toEqual([]);
    } finally {
      for (const off of offs) off();
    }
    expect(calls).toEqual(['sana', 'sana']);
    // Un aviso por táctica y fase, no uno por fotograma.
    const keys = warn.mock.calls.map((c) => String(c[0]));
    expect(keys.filter((k) => k.includes('«tenedor»'))).toHaveLength(3);
    expect(keys.filter((k) => k.includes('«jaque»'))).toHaveLength(1);
    expect(keys.some((k) => k.includes('pieza-colgada'))).toBe(false);
    expect(keys.some((k) => k.includes('no coincidía'))).toBe(false);
  });

  it('el preámbulo se recorta al presupuesto de la intensidad (1–2: sin preámbulo)', () => {
    const seen: number[] = [];
    const off = registerChoreography('cambio', {
      before: () => 5000,
      during: (ctx) => void seen.push(ctx.times.start),
    });
    const { director, run } = setup();
    void director.play(RECORDS[0], [{ id: 'cambio', by: 'w', targets: [], intensity: 1 }]);
    run();
    void director.play(RECORDS[1], [{ id: 'cambio', by: 'b', targets: [], intensity: 4 }]);
    run();
    off();
    expect(seen).toEqual([0, 200]);
  });
});

describe('eventos de clip de cada personaje', () => {
  it("fogonazo y humo en el 'fire' de Bastión, polvo en el 'step' del ataque de Galope, golpe al caer el rey", () => {
    const { world, director, fx, sounds } = setup();
    world.sync(parseFenPlacement('4k3/8/8/8/8/8/8/R3K1N1 w - - 0 1'));
    const rook = world.at('a1')!;
    const knight = world.at('g1')!;
    const king = world.at('e8')!;
    rook.puppet.play('attack');
    director.clipEvent(rook, 'fire');
    const afterFire = fx.particles.count;
    expect(afterFire).toBeGreaterThan(10);
    knight.puppet.play('attack');
    director.clipEvent(knight, 'step');
    expect(fx.particles.count).toBeGreaterThan(afterFire);
    // Un 'step' de Galope fuera del ataque no añade nada aquí (el polvo genérico lo pone la Stage).
    const n = fx.particles.count;
    knight.puppet.play('move');
    director.clipEvent(knight, 'step');
    expect(fx.particles.count).toBe(n);
    king.puppet.play('die');
    director.clipEvent(king, 'land');
    expect(sounds).toContain('impact-heavy');
    // Mudo mientras se salta.
    fx.muted = true;
    const m = fx.particles.count;
    director.clipEvent(rook, 'fire');
    expect(fx.particles.count).toBe(m);
  });
});
