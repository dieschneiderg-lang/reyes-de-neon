import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TACTIC_INFO, type TacticEvent, type TacticId } from '../../shared/tactics';
import type { Color, MoveRecord, PieceType, PromotionPiece, Square } from '../../shared/types';
import { parseFenPlacement } from '../board/fen';
import { Camera } from '../fx/camera';
import { FxLayer } from '../fx/layer';
import { budgetFor, choreographyFor, choreographyLayer, resetChoreoWarnings } from '../play/choreography';
import { MoveDirector } from '../play/director';
import { World } from '../play/world';
import { Scheduler } from '../time/timeline';
import { ESPECIALES_JAQUES } from './especiales-jaques';
import { installChoreographies } from './index';

/**
 * Casos reales (los de dev/tactics/cases.ts: posición previa + jugada + lo que detecta src/tactics),
 * copiados a mano para no importar el detector desde la arena. Solo colocación de piezas.
 */
interface Case {
  before: string;
  after: string;
  from: Square;
  to: Square;
  piece: PieceType;
  color?: Color;
  check?: boolean;
  captured?: PieceType;
  capturedSquare?: Square;
  enPassant?: boolean;
  castle?: 'k' | 'q';
  rookMove?: { from: Square; to: Square };
  promotion?: PromotionPiece;
  events: Omit<TacticEvent, 'by'>[];
}

const CASTLES = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R';

const CASES: Record<keyof typeof ESPECIALES_JAQUES, Case> = {
  'enroque-corto': {
    before: CASTLES, after: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R4RK1', from: 'e1', to: 'g1', piece: 'k', castle: 'k', rookMove: { from: 'h1', to: 'f1' },
    events: [{ id: 'enroque-corto', actor: 'g1', partner: 'f1', targets: [], intensity: 2 }],
  },
  'enroque-largo': {
    before: CASTLES, after: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/2KR3R', from: 'e1', to: 'c1', piece: 'k', castle: 'q', rookMove: { from: 'a1', to: 'd1' },
    events: [{ id: 'enroque-largo', actor: 'c1', partner: 'd1', targets: [], intensity: 2 }],
  },
  'al-paso': {
    before: 'rnbqkb1r/ppp1pppp/5n2/3pP3/8/8/PPPP1PPP/RNBQKBNR', after: 'rnbqkb1r/ppp1pppp/3P1n2/8/8/8/PPPP1PPP/RNBQKBNR',
    from: 'e5', to: 'd6', piece: 'p', captured: 'p', capturedSquare: 'd5', enPassant: true,
    events: [{ id: 'al-paso', actor: 'd6', targets: ['d5'], intensity: 3 }],
  },
  coronacion: {
    before: '8/P7/8/8/8/8/k7/4K3', after: 'Q7/8/8/8/8/8/k7/4K3', from: 'a7', to: 'a8', piece: 'p', promotion: 'q',
    events: [{ id: 'coronacion', actor: 'a8', targets: [], intensity: 4 }],
  },
  subpromocion: {
    before: '8/P7/8/8/8/8/k7/4K3', after: 'N7/8/8/8/8/8/k7/4K3', from: 'a7', to: 'a8', piece: 'p', promotion: 'n',
    events: [{ id: 'subpromocion', actor: 'a8', targets: [], intensity: 4 }],
  },
  jaque: {
    before: '4k3/8/8/8/8/8/8/R3K3', after: 'R3k3/8/8/8/8/8/8/4K3', from: 'a1', to: 'a8', piece: 'r', check: true,
    events: [{ id: 'jaque', actor: 'a8', targets: ['e8'], lines: [{ from: 'a8', to: 'e8' }], intensity: 2 }],
  },
  'jaque-doble': {
    before: '4k3/8/8/8/4N3/8/8/4R1K1', after: '4k3/8/5N2/8/8/8/8/4R1K1', from: 'e4', to: 'f6', piece: 'n', check: true,
    events: [{ id: 'jaque-doble', actor: 'f6', partner: 'e1', targets: ['e8'], lines: [{ from: 'f6', to: 'e8' }, { from: 'e1', to: 'e8' }], intensity: 4 }],
  },
  'jaque-descubierto': {
    before: '4k3/8/8/8/4N3/8/8/4R1K1', after: '4k3/8/8/2N5/8/8/8/4R1K1', from: 'e4', to: 'c5', piece: 'n', check: true,
    events: [{ id: 'jaque-descubierto', actor: 'e1', partner: 'c5', targets: ['e8'], lines: [{ from: 'e1', to: 'e8' }], intensity: 3 }],
  },
  'jaque-cruzado': {
    before: '2k5/8/8/8/1b6/8/8/2Q1K3', after: '2k5/8/8/8/1b6/2Q5/8/4K3', from: 'c1', to: 'c3', piece: 'q', check: true,
    events: [{ id: 'jaque-cruzado', actor: 'c3', targets: ['c8'], lines: [{ from: 'c3', to: 'c8' }], intensity: 4 }],
  },
  'jaque-intermedio': {
    before: 'k7/8/8/8/8/8/3r4/3QK3', after: 'k7/8/8/8/Q7/8/3r4/4K3', from: 'd1', to: 'a4', piece: 'q', check: true,
    events: [{ id: 'jaque-intermedio', actor: 'a4', targets: ['a8'], lines: [{ from: 'a4', to: 'a8' }], intensity: 3 }],
  },
  'jaque-perpetuo': {
    before: 'k7/8/8/8/4q3/8/8/6K1', after: 'k7/8/8/8/8/8/8/4q1K1', from: 'e4', to: 'e1', piece: 'q', color: 'b', check: true,
    events: [{ id: 'jaque-perpetuo', actor: 'e1', targets: ['g1'], lines: [{ from: 'e1', to: 'g1' }], intensity: 3 }],
  },
};

/** Dos tácticas del grupo en la misma jugada: a8=Q+ (coronación que además da jaque). */
const COMBO: Case = {
  before: '4k3/P7/8/8/8/8/8/4K3', after: 'Q3k3/8/8/8/8/8/8/4K3', from: 'a7', to: 'a8', piece: 'p', promotion: 'q', check: true,
  events: [
    { id: 'coronacion', actor: 'a8', targets: [], intensity: 4 },
    { id: 'jaque', actor: 'a8', targets: ['e8'], lines: [{ from: 'a8', to: 'e8' }], intensity: 2 },
  ],
};

function record(c: Case): MoveRecord {
  const color = c.color ?? 'w';
  return {
    from: c.from, to: c.to, promotion: c.promotion, color, piece: c.piece, san: '', uci: `${c.from}${c.to}${c.promotion ?? ''}`,
    captured: c.captured, capturedSquare: c.capturedSquare, isEnPassant: !!c.enPassant, castle: c.castle ?? null, rookMove: c.rookMove,
    isCheck: !!c.check, isCheckmate: false, fenAfter: `${c.after} ${color === 'w' ? 'b' : 'w'} - - 0 1`, ply: 1,
  };
}

function setup(c: Case, reducedMotion = false) {
  const world = new World();
  const fx = new FxLayer();
  const camera = new Camera();
  camera.enabled = !reducedMotion;
  const scheduler = new Scheduler();
  const director = new MoveDirector({ world, fx, camera, scheduler });
  director.reducedMotion = reducedMotion;
  const banners: string[] = [];
  director.audio = { play() {}, setMood() {} };
  fx.onBanner = (text) => void banners.push(text);
  world.sync(parseFenPlacement(c.before));
  let maxLift = 0;
  const run = (dt = 16): number => {
    let t = 0;
    while (director.animating && t < 20_000) {
      scheduler.update(dt);
      world.update(dt);
      fx.update(dt);
      camera.update(dt);
      for (const e of world.entities) if (e.square) maxLift = Math.max(maxLift, e.lift);
      t += dt;
    }
    return t;
  };
  const step = (frames: number, dt: number): void => {
    for (let i = 0; i < frames; i++) {
      scheduler.update(dt);
      world.update(dt);
      fx.update(dt);
    }
  };
  return { world, fx, director, banners, run, step, maxLift: () => maxLift };
}

const eventsOf = (c: Case): TacticEvent[] => c.events.map((e) => ({ ...e, by: c.color ?? 'w' }));
const baseMs = (c: Case): number => {
  const s = setup(c);
  void s.director.play(record(c), []);
  return s.run();
};

beforeAll(() => installChoreographies());
afterEach(() => vi.restoreAllMocks());

describe('jugadas especiales y jaques: coreografías propias', () => {
  it('las 11 están registradas en la capa propia y son distintas entre sí', () => {
    const ids = Object.keys(ESPECIALES_JAQUES) as TacticId[];
    expect(ids).toHaveLength(11);
    for (const id of ids) {
      expect(['especial', 'jaque']).toContain(TACTIC_INFO[id].category);
      expect(choreographyLayer(id), id).toBe('defined');
    }
    expect(new Set(ids.map((id) => choreographyFor(id)!)).size).toBe(11);
  });

  it.each(Object.keys(CASES) as (keyof typeof CASES)[])('%s: sin avisos, tablero exacto, dentro de presupuesto y política', (id) => {
    const c = CASES[id];
    const base = baseMs(c);
    resetChoreoWarnings();
    const warn = vi.spyOn(console, 'warn');
    const s = setup(c);
    const events = eventsOf(c);
    void s.director.play(record(c), events);
    const ms = s.run();
    expect(warn).not.toHaveBeenCalled();
    expect(s.world.verify(parseFenPlacement(c.after))).toEqual([]);
    expect(ms - base, `${id} añade ${ms - base} ms`).toBeLessThanOrEqual(budgetFor(events[0]).extra + 16);
    if (events[0].intensity >= 3) expect(s.banners).toEqual([TACTIC_INFO[id].banner]);
    else expect(s.banners).toEqual([]);
    // Un respingo sin bucle de la jugada base (el 'hit' del rey en jaque) puede seguir al acabar: se le deja terminar.
    s.step(60, 16);
    for (const e of s.world.entities) {
      expect(e.puppet.clipName, `${id}: ${e.square}`).toMatch(/^(idle|ready)$/);
      expect(e.lift, `${id}: ${e.square} vuelve al suelo`).toBe(0);
    }
  });

  it('coronación: el recluta se eleva y vuelve al suelo; con movimiento reducido no se eleva', () => {
    const s = setup(CASES.coronacion);
    void s.director.play(record(CASES.coronacion), eventsOf(CASES.coronacion));
    s.run();
    expect(s.maxLift()).toBeGreaterThan(0.1); // en la fila de arriba se eleva poco (no hay sitio)
    expect(s.world.at('a8')!.lift).toBe(0);
    const r = setup(CASES.coronacion, true);
    void r.director.play(record(CASES.coronacion), eventsOf(CASES.coronacion));
    r.run();
    expect(r.maxLift()).toBe(0);
  });

  it('saltadas a media animación quedan limpias (tablero, altura y clips)', () => {
    const skipClips = (c: Case, frames: number, events: TacticEvent[]): string[] => {
      const s = setup(c);
      void s.director.play(record(c), events);
      s.step(frames, 16);
      s.director.finishCurrent();
      expect(s.world.verify(parseFenPlacement(c.after))).toEqual([]);
      for (const e of s.world.entities) expect(e.lift).toBe(0);
      return s.world.entities.map((e) => `${e.square}:${/^(idle|ready)$/.test(e.puppet.clipName) ? 'reposo' : e.puppet.clipName}`).sort();
    };
    for (const [id, c] of Object.entries(CASES)) {
      for (const frames of [10, 22, 34, 50]) {
        const base = skipClips(c, frames, []);
        for (const clip of skipClips(c, frames, eventsOf(c))) {
          if (!clip.endsWith(':reposo')) expect(base, `${id} @${frames}`).toContain(clip);
        }
      }
    }
  });

  it('dos tácticas del grupo en la misma jugada (coronación + jaque): un cartel, presupuesto de la principal', () => {
    const base = baseMs(COMBO);
    const s = setup(COMBO);
    const warn = vi.spyOn(console, 'warn');
    void s.director.play(record(COMBO), eventsOf(COMBO));
    const ms = s.run();
    expect(warn).not.toHaveBeenCalled();
    expect(s.banners).toEqual([TACTIC_INFO.coronacion.banner]);
    expect(ms - base).toBeLessThanOrEqual(budgetFor(COMBO.events[0]).extra + 16);
    expect(s.world.verify(parseFenPlacement(COMBO.after))).toEqual([]);
  });
});
