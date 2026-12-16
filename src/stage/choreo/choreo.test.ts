import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SFX_IDS, TACTIC_CATEGORY_SFX, type SfxId } from '../../shared/sfx';
import { TACTIC_IDS, TACTIC_INFO, type TacticEvent, type TacticId } from '../../shared/tactics';
import { BOARD_THEMES } from '../../shared/themes';
import { START_FEN, type MoveRecord, type Square } from '../../shared/types';
import { parseFenPlacement } from '../board/fen';
import { Camera } from '../fx/camera';
import { FxLayer } from '../fx/layer';
import { budgetFor, choreographyFor, choreographyLayer, limitChoreographyLayer, resetChoreoWarnings } from '../play/choreography';
import { MoveDirector } from '../play/director';
import { World } from '../play/world';
import GAME from '../play/fixtures/sample-game.json';
import { Scheduler } from '../time/timeline';
import { installChoreographies } from './index';
import { buildResult, RESULT_MS } from './result';

const RECORDS = GAME as MoveRecord[];
const NXF7 = RECORDS.findIndex((r) => r.san === 'Nxf7');

function setup(reducedMotion = false) {
  const world = new World();
  const fx = new FxLayer();
  const camera = new Camera();
  camera.enabled = !reducedMotion;
  const scheduler = new Scheduler();
  const director = new MoveDirector({ world, fx, camera, scheduler });
  director.reducedMotion = reducedMotion;
  const sounds: SfxId[] = [];
  const banners: string[] = [];
  director.audio = { play: (id) => void sounds.push(id), setMood() {} };
  fx.onBanner = (text) => void banners.push(text);
  world.sync(parseFenPlacement(START_FEN));
  for (let i = 0; i < NXF7; i++) void director.play(RECORDS[i], [], { instant: true });
  let maxZoom = 1;
  let texts = 0;
  const run = (dt = 16): number => {
    let t = 0;
    while (director.animating && t < 20_000) {
      const before = fx.effects.length;
      scheduler.update(dt);
      world.update(dt);
      texts += fx.effects.slice(before).filter((e) => e.kind === 'text').length;
      fx.update(dt);
      camera.update(dt);
      maxZoom = Math.max(maxZoom, camera.zoom);
      t += dt;
    }
    return t;
  };
  const step = (frames: number, dt: number): void => {
    for (let i = 0; i < frames; i++) {
      scheduler.update(dt);
      world.update(dt);
      fx.update(dt);
      camera.update(dt);
    }
  };
  return { world, fx, camera, director, sounds, banners, run, step, stats: () => ({ maxZoom, texts }) };
}

/** Un evento sintético pero coherente con la posición tras Nxf7 (blancas atacan). */
function eventFor(id: TacticId, rec: MoveRecord): TacticEvent {
  const cat = TACTIC_INFO[id].category;
  const enemy = Object.entries(parseFenPlacement(rec.fenAfter))
    .filter(([, p]) => p && p.color !== rec.color)
    .map(([sq]) => sq as Square);
  const king = enemy.find((sq) => parseFenPlacement(rec.fenAfter)[sq]?.type === 'k')!;
  const targets = cat === 'jaque' || cat === 'mate' || cat === 'final' ? [king] : enemy.filter((sq) => sq !== king).slice(0, 3);
  return {
    id,
    by: rec.color,
    actor: rec.to,
    targets,
    through: ['e7'],
    partner: 'c4',
    lines: [{ from: rec.to, to: targets[0] }],
    intensity: TACTIC_INFO[id].intensity,
  };
}

beforeAll(() => installChoreographies());
afterEach(() => vi.restoreAllMocks());

describe('registro de coreografías', () => {
  it('los 50 ids tienen coreografía (al menos la genérica)', () => {
    expect(TACTIC_IDS).toHaveLength(50);
    for (const id of TACTIC_IDS) {
      expect(choreographyFor(id), id).toBeDefined();
      expect(choreographyLayer(id), id).not.toBeNull();
    }
  });

  it('se puede limitar a las genéricas (páginas de prueba)', () => {
    const restore = limitChoreographyLayer('default');
    expect(TACTIC_IDS.every((id) => choreographyLayer(id) === 'default')).toBe(true);
    restore();
  });

  it('installChoreographies es idempotente', () => {
    const before = choreographyFor('tenedor');
    installChoreographies();
    expect(choreographyFor('tenedor')).toBe(before);
  });
});

describe('coreografías por defecto: cada una de las 50', () => {
  const rec = RECORDS[NXF7];
  const base = (() => {
    const s = setup();
    void s.director.play(rec, []);
    return s.run();
  })();

  it.each([...TACTIC_IDS])('%s: no falla, deja el tablero exacto, respeta su presupuesto y la política', (id) => {
    resetChoreoWarnings();
    const warn = vi.spyOn(console, 'warn');
    const s = setup();
    const ev = eventFor(id, rec);
    void s.director.play(rec, [ev]);
    const ms = s.run();
    expect(warn).not.toHaveBeenCalled();
    expect(s.world.verify(parseFenPlacement(rec.fenAfter))).toEqual([]);
    // Tiempo añadido a la jugada dentro del presupuesto de su intensidad (± un fotograma).
    expect(ms - base, `${id} añade ${ms - base} ms`).toBeLessThanOrEqual(budgetFor(ev).extra + 16);
    // Cartel solo de intensidad ≥ 3, y con su texto.
    if (ev.intensity >= 3) expect(s.banners).toEqual([TACTIC_INFO[id].banner]);
    else expect(s.banners).toEqual([]);
    // Todos los personajes vuelven a su reposo.
    for (const e of s.world.entities) expect(e.puppet.clipName, `${id}: ${e.square}`).toMatch(/^(idle|ready)$/);
    expect(s.sounds.every((x) => (SFX_IDS as readonly string[]).includes(x))).toBe(true);
  });

  it('saltadas a media animación, también quedan limpias', () => {
    for (const id of TACTIC_IDS) {
      const s = setup();
      void s.director.play(rec, [eventFor(id, rec)]);
      s.step(30, 16); // a media jugada (≈ 480 ms)
      s.director.finishCurrent();
      expect(s.world.verify(parseFenPlacement(rec.fenAfter)), id).toEqual([]);
      for (const e of s.world.entities) expect(e.puppet.clipName, id).toMatch(/^(idle|ready)$/);
    }
  });
});

describe('política de cartel y sonido', () => {
  it('con tres tácticas en la misma jugada: un cartel (la más intensa), un sonido de táctica, ≤ 2 etiquetas', () => {
    const rec = RECORDS[NXF7];
    const s = setup();
    const tactics = [eventFor('tenedor', rec), eventFor('clavada-relativa', rec), eventFor('sacrificio', rec)];
    void s.director.play(rec, tactics);
    s.run();
    expect(s.banners).toEqual([TACTIC_INFO.sacrificio.banner]);
    const tacticSounds = new Set<SfxId>([...Object.values(TACTIC_CATEGORY_SFX), 'tactic-epic']);
    expect(s.sounds.filter((x) => tacticSounds.has(x))).toEqual(['tactic-material']);
    expect(s.stats().texts).toBeLessThanOrEqual(2);
  });

  it('el máximo de 2 etiquetas se cumple siempre, también en combos de tácticas que ponen etiqueta («+3», «CAMBIO»…)', () => {
    const rec = RECORDS[NXF7];
    const pool: TacticId[] = ['pieza-colgada', 'ganar-calidad', 'cambio', 'sacrificio', 'eliminar-defensor', 'rayos-x', 'fianchetto', 'bateria'];
    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        for (let k = j + 1; k < pool.length; k++) {
          const s = setup();
          const labels: string[] = [];
          const float = s.fx.floatText.bind(s.fx);
          s.fx.floatText = (at, text, o = {}) => {
            if (o.label) labels.push(text);
            return float(at, text, o);
          };
          void s.director.play(rec, [eventFor(pool[i], rec), eventFor(pool[j], rec), eventFor(pool[k], rec)]);
          s.run();
          expect(labels.length, `${pool[i]} + ${pool[j]} + ${pool[k]}: ${labels.join(' | ')}`).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  it('los textos del lienzo son solo letras, cifras y signos básicos (nada de glifos ♚ ♥ que Android pinta como emoji o cuadrado)', () => {
    const rec = RECORDS[NXF7];
    for (const id of TACTIC_IDS) {
      const s = setup();
      const texts: string[] = [];
      const float = s.fx.floatText.bind(s.fx);
      s.fx.floatText = (at, text, o) => {
        texts.push(text);
        return float(at, text, o);
      };
      void s.director.play(rec, [eventFor(id, rec)]);
      s.run();
      for (const t of texts) expect(t, `${id}: «${t}»`).toMatch(/^[\p{L}\p{N} +\-−×=¡!¿?.,:%]+$/u);
    }
  });

  it('el cartel lleva las casillas de los protagonistas para no taparlos', () => {
    const rec = RECORDS[NXF7];
    const s = setup();
    const avoid: string[][] = [];
    s.fx.onBanner = (_t, o) => void avoid.push([...(o.avoid ?? [])]);
    const ev = eventFor('tenedor', rec);
    void s.director.play(rec, [ev]);
    s.run();
    expect(avoid).toHaveLength(1);
    expect(avoid[0]).toContain(rec.to);
    for (const t of ev.targets) if (s.world.at(t)) expect(avoid[0]).toContain(t);
  });

  it('intensidad 1–2: sin cartel grande, como mucho una etiqueta', () => {
    const rec = RECORDS[NXF7];
    const s = setup();
    void s.director.play(rec, [eventFor('cambio', rec), eventFor('rayos-x', rec)]);
    s.run();
    expect(s.banners).toEqual([]);
    expect(s.stats().texts).toBeLessThanOrEqual(2);
  });

  it('movimiento reducido: el mate no mueve la cámara', () => {
    const rec = RECORDS[NXF7];
    const s = setup(true);
    void s.director.play(rec, [eventFor('mate', rec)]);
    s.run();
    expect(s.stats().maxZoom).toBe(1);
    expect(s.banners).toEqual(['¡JAQUE MATE!']);
  });
});

describe('playResult (fin de partida sin jugada)', () => {
  it('el ganador celebra, el perdedor se hunde y al final todos vuelven al reposo', () => {
    const world = new World();
    world.sync(parseFenPlacement(START_FEN));
    const fx = new FxLayer();
    const banners: string[] = [];
    fx.onBanner = (t) => void banners.push(t);
    const scheduler = new Scheduler();
    const deps = { world, fx, camera: new Camera(), theme: BOARD_THEMES.neon, reducedMotion: false };
    const h = scheduler.play(buildResult(deps, 'loss', 'w'));
    for (let t = 0; t < 1500; t += 16) {
      scheduler.update(16);
      world.update(16);
    }
    expect(world.at('e8')!.puppet.clipName).toBe('cheer');
    expect(world.at('e1')!.puppet.clipName).toBe('sad');
    expect(banners).toEqual([]);
    for (let t = 0; t < RESULT_MS; t += 16) scheduler.update(16);
    expect(h.running).toBe(false);
    for (const e of world.entities) expect(e.puppet.clipName).toBe('idle');
  });

  it('tablas con cartel opcional; saltada, queda en reposo', () => {
    const world = new World();
    world.sync(parseFenPlacement(START_FEN));
    const fx = new FxLayer();
    const banners: string[] = [];
    fx.onBanner = (t) => void banners.push(t);
    const scheduler = new Scheduler();
    const deps = { world, fx, camera: new Camera(), theme: BOARD_THEMES.neon, reducedMotion: true };
    const h = scheduler.play(buildResult(deps, 'draw', 'b', undefined, { banner: true }));
    scheduler.update(200);
    expect(banners).toEqual(['TABLAS']);
    h.finish();
    for (const e of world.entities) expect(e.puppet.clipName).toBe('idle');
  });
});
