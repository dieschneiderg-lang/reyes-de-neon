import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TACTIC_INFO, type TacticEvent, type TacticId } from '../../shared/tactics';
import type { Color, MoveRecord, PieceType, Square } from '../../shared/types';
import { parseFenPlacement } from '../board/fen';
import { Camera } from '../fx/camera';
import { FxLayer } from '../fx/layer';
import { budgetFor, choreographyFor, choreographyLayer, resetChoreoWarnings } from '../play/choreography';
import { MoveDirector } from '../play/director';
import { World, type Entity } from '../play/world';
import { Scheduler } from '../time/timeline';
import { MATES } from './mates';
import { installChoreographies } from './index';

/**
 * Casos de dev/tactics/cases.ts con lo que detecta src/tactics en ellos, copiado a mano (la arena no
 * importa el detector). `after` es solo la colocación de piezas.
 */
interface Case {
  before: string;
  after: string;
  from: Square;
  to: Square;
  piece: PieceType;
  color?: Color;
  mate?: boolean;
  captured?: PieceType;
  events: Omit<TacticEvent, 'by'>[];
}

const L = (from: Square, to: Square): { from: Square; to: Square } => ({ from, to });

const CASES: Record<keyof typeof MATES, Case> = {
  mate: {
    before: '6k1/8/6K1/8/8/8/8/R7', after: 'R5k1/8/6K1/8/8/8/8/8', from: 'a1', to: 'a8', piece: 'r', mate: true,
    events: [{ id: 'mate', actor: 'a8', targets: ['g8'], lines: [L('a8', 'g8')], intensity: 5 }],
  },
  'mate-pasillo': {
    before: '6k1/5ppp/8/8/8/8/8/R5K1', after: 'R5k1/5ppp/8/8/8/8/8/6K1', from: 'a1', to: 'a8', piece: 'r', mate: true,
    events: [{ id: 'mate-pasillo', actor: 'a8', targets: ['g8'], lines: [L('a8', 'g8')], intensity: 5 }],
  },
  'mate-coz': {
    before: '6rk/6pp/7N/8/8/8/8/6K1', after: '6rk/5Npp/8/8/8/8/8/6K1', from: 'h6', to: 'f7', piece: 'n', mate: true,
    events: [{ id: 'mate-coz', actor: 'f7', targets: ['h8'], lines: [L('f7', 'h8')], intensity: 5 }],
  },
  'mate-pastor': {
    before: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR', after: 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR',
    from: 'h5', to: 'f7', piece: 'q', captured: 'p', mate: true,
    events: [{ id: 'mate-pastor', actor: 'f7', partner: 'c4', targets: ['e8'], lines: [L('f7', 'e8'), L('c4', 'f7')], intensity: 5 }],
  },
  'mate-loco': {
    before: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR', after: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR',
    from: 'd8', to: 'h4', piece: 'q', color: 'b', mate: true,
    events: [{ id: 'mate-loco', actor: 'h4', targets: ['e1'], lines: [L('h4', 'e1')], intensity: 5 }],
  },
  'mate-beso': {
    before: '7k/8/6K1/8/8/8/1Q6/8', after: '7k/6Q1/6K1/8/8/8/8/8', from: 'b2', to: 'g7', piece: 'q', mate: true,
    events: [{ id: 'mate-beso', actor: 'g7', partner: 'g6', targets: ['h8'], lines: [L('g7', 'h8'), L('g6', 'g7')], intensity: 5 }],
  },
  'mate-charreteras': {
    before: '3rkr2/8/8/8/8/8/Q7/4K3', after: '3rkr2/8/4Q3/8/8/8/8/4K3', from: 'a2', to: 'e6', piece: 'q', mate: true,
    events: [{ id: 'mate-charreteras', actor: 'e6', targets: ['e8'], lines: [L('e6', 'e8')], intensity: 5 }],
  },
  'mate-escalera': {
    before: '6k1/R7/8/8/8/8/8/1R4K1', after: '1R4k1/R7/8/8/8/8/8/6K1', from: 'b1', to: 'b8', piece: 'r', mate: true,
    events: [{ id: 'mate-escalera', actor: 'b8', partner: 'a7', targets: ['g8'], lines: [L('b8', 'g8'), L('a7', 'h7')], intensity: 5 }],
  },
  'mate-peon': {
    before: '7k/5K2/6P1/8/8/8/8/1B6', after: '7k/5KP1/8/8/8/8/8/1B6', from: 'g6', to: 'g7', piece: 'p', mate: true,
    events: [{ id: 'mate-peon', actor: 'g7', targets: ['h8'], lines: [L('g7', 'h8')], intensity: 5 }],
  },
  ahogado: {
    before: '7k/5K2/8/8/8/8/8/6Q1', after: '7k/5K2/6Q1/8/8/8/8/8', from: 'g1', to: 'g6', piece: 'q',
    events: [{ id: 'ahogado', actor: 'g6', targets: ['h8'], intensity: 4 }],
  },
};

/** Dos tácticas del grupo en la misma jugada (no lo produce el detector, que da un único mate: prueba de política). */
const COMBO: Case = {
  ...CASES['mate-beso'],
  events: [...CASES['mate-beso'].events, { id: 'mate', actor: 'g7', targets: ['h8'], lines: [L('g7', 'h8')], intensity: 5 }],
};

function record(c: Case): MoveRecord {
  const color = c.color ?? 'w';
  return {
    from: c.from, to: c.to, color, piece: c.piece, san: '', uci: `${c.from}${c.to}`, captured: c.captured,
    isEnPassant: false, castle: null, isCheck: !!c.mate, isCheckmate: !!c.mate,
    fenAfter: `${c.after} ${color === 'w' ? 'b' : 'w'} - - 0 1`, ply: 1,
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
  let maxZoom = 1;
  let minAlpha = 1;
  let minScale = 1;
  let maxScale = 1;
  let minRate = Infinity;
  const run = (dt = 16): number => {
    let t = 0;
    while (director.animating && t < 20_000) {
      scheduler.update(dt);
      world.update(dt);
      fx.update(dt);
      camera.update(dt);
      maxZoom = Math.max(maxZoom, camera.zoom);
      for (const e of world.entities) {
        if (!e.square) continue;
        minAlpha = Math.min(minAlpha, e.alpha);
        minScale = Math.min(minScale, e.scale);
        maxScale = Math.max(maxScale, e.scale);
        minRate = Math.min(minRate, e.puppet.rate);
      }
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
  return { world, fx, director, banners, run, step, stats: () => ({ maxZoom, minAlpha, minScale, maxScale, minRate }) };
}

const eventsOf = (c: Case): TacticEvent[] => c.events.map((e) => ({ ...e, by: c.color ?? 'w' }));
const baseMs = (c: Case): number => {
  const s = setup(c);
  void s.director.play(record(c), []);
  return s.run();
};
const ids = Object.keys(CASES) as (keyof typeof CASES)[];

beforeAll(() => installChoreographies());
afterEach(() => vi.restoreAllMocks());

describe('mates y ahogado: coreografías propias', () => {
  it('las 10 están registradas en la capa propia y son distintas entre sí', () => {
    expect(ids).toHaveLength(10);
    for (const id of ids) {
      expect(TACTIC_INFO[id as TacticId].category === 'mate' || id === 'ahogado').toBe(true);
      expect(choreographyLayer(id), id).toBe('defined');
    }
    expect(new Set(ids.map((id) => choreographyFor(id)!.during)).size).toBe(10);
  });

  it.each(ids)('%s: sin avisos, tablero exacto, dentro de presupuesto, un cartel y todo en su sitio', (id) => {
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
    // Es la cinemática del juego: que se note (más de un segundo añadido en los mates).
    if (id !== 'ahogado') expect(ms - base, id).toBeGreaterThan(1000);
    expect(s.banners).toEqual([TACTIC_INFO[id].banner]);
    const rec = record(c);
    for (const e of s.world.entities) {
      // El rey que recibe mate se queda tumbado (su 'die' termina en pose fija); el resto, en reposo.
      const mated = rec.isCheckmate && e.type === 'k' && e.color !== rec.color;
      expect(e.puppet.clipName, `${id}: ${e.square}`).toMatch(mated ? /^die$/ : /^(idle|ready)$/);
      expect(e.scale, `${id}: escala de ${e.square}`).toBe(1);
      expect(e.alpha, `${id}: alfa de ${e.square}`).toBe(1);
      expect(e.puppet.rate, `${id}: velocidad de ${e.square}`).toBeCloseTo(1, 6);
    }
  });

  it('el rey cae con su clip die (sin encogerse ni desvanecerse), el peón crece; el beso funde al rey y el ahogado apaga el resto', () => {
    const run = (id: keyof typeof CASES) => {
      const s = setup(CASES[id]);
      void s.director.play(record(CASES[id]), eventsOf(CASES[id]));
      s.run();
      return s.stats();
    };
    for (const id of ids.filter((x) => x !== 'ahogado') as (keyof typeof CASES)[]) {
      const c = CASES[id];
      const rec = record(c);
      const s = setup(c);
      const seen = new Set<string>();
      void s.director.play(rec, eventsOf(c));
      let king: Entity | undefined;
      while (s.director.animating) {
        s.step(1, 16);
        king = s.world.entities.find((e) => e.type === 'k' && e.color !== rec.color);
        if (king) seen.add(king.puppet.clipName);
      }
      expect(seen.has('die'), id).toBe(true);
      // Tumbado, en el último fotograma del clip, visible y a su tamaño.
      for (let i = 0; i < 150; i++) s.step(1, 16);
      expect(king!.puppet.clipName, id).toBe('die');
      expect(king!.puppet.ended, id).toBe(true);
      expect(king!.alpha, id).toBe(1);
    }
    expect(run('mate').minRate).toBeLessThan(0.5);
    expect(run('mate-peon').maxScale).toBeGreaterThan(1.3);
    expect(run('mate-beso').minAlpha).toBeLessThan(0.5);
    expect(run('ahogado').minAlpha).toBeLessThan(0.5);
  });

  it('con movimiento reducido: sin cámara ni cambios de escala', () => {
    for (const id of ids) {
      const s = setup(CASES[id], true);
      void s.director.play(record(CASES[id]), eventsOf(CASES[id]));
      s.run();
      expect(s.stats().maxZoom, id).toBe(1);
      expect(s.stats().maxScale, id).toBe(1);
      expect(s.stats().minScale, id).toBe(1);
    }
  });

  it('saltadas a media animación quedan limpias (alfa, escala, velocidad y clips)', () => {
    const skip = (c: Case, frames: number, events: TacticEvent[]) => {
      const s = setup(c);
      void s.director.play(record(c), events);
      s.step(frames, 16);
      s.director.finishCurrent();
      expect(s.world.verify(parseFenPlacement(c.after))).toEqual([]);
      for (const e of s.world.entities) {
        expect(e.scale).toBe(1);
        expect(e.alpha).toBe(1);
        // (La jugada base puede dejar al rey en su clip de jaque, reescalado: solo se mira el reposo.)
        if (/^(idle|ready)$/.test(e.puppet.clipName)) expect(e.puppet.rate).toBeCloseTo(1, 6);
      }
      return s.world.entities.map((e) => `${e.square}:${/^(idle|ready)$/.test(e.puppet.clipName) ? 'reposo' : e.puppet.clipName}`).sort();
    };
    for (const [id, c] of Object.entries(CASES)) {
      for (const frames of [10, 30, 60, 100]) {
        const base = skip(c, frames, []);
        for (const clip of skip(c, frames, eventsOf(c))) {
          if (!clip.endsWith(':reposo')) expect(base, `${id} @${frames}`).toContain(clip);
        }
      }
    }
  });

  it('dos tácticas del grupo en la misma jugada: un solo cartel (la principal) y el presupuesto de mate', () => {
    const base = baseMs(COMBO);
    const warn = vi.spyOn(console, 'warn');
    const s = setup(COMBO);
    void s.director.play(record(COMBO), eventsOf(COMBO));
    const ms = s.run();
    expect(warn).not.toHaveBeenCalled();
    expect(s.banners).toEqual([TACTIC_INFO['mate-beso'].banner]);
    expect(ms - base).toBeLessThanOrEqual(budgetFor(COMBO.events[0]).extra + 16);
    expect(s.world.verify(parseFenPlacement(COMBO.after))).toEqual([]);
    for (const e of s.world.entities) {
      expect(e.scale).toBe(1);
      expect(e.alpha).toBe(1);
    }
  });
});
