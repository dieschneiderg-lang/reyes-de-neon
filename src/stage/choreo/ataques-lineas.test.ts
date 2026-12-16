import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TACTIC_INFO, type TacticEvent, type TacticId } from '../../shared/tactics';
import type { MoveRecord, PieceType, Square } from '../../shared/types';
import { parseFenPlacement } from '../board/fen';
import { Camera } from '../fx/camera';
import { FxLayer } from '../fx/layer';
import { budgetFor, choreographyFor, choreographyLayer, resetChoreoWarnings } from '../play/choreography';
import { MoveDirector } from '../play/director';
import { World } from '../play/world';
import { Scheduler } from '../time/timeline';
import { ATAQUES_LINEAS } from './ataques-lineas';
import { installChoreographies } from './index';

/**
 * Casos reales (posición previa + jugada + lo que detecta src/tactics), copiados a mano para no
 * importar el detector desde la arena. fenAfter es solo la colocación de piezas.
 */
interface Case {
  before: string;
  after: string;
  from: Square;
  to: Square;
  piece: PieceType;
  check?: boolean;
  captured?: PieceType;
  events: Omit<TacticEvent, 'by'>[];
}

const CASES: Record<keyof typeof ATAQUES_LINEAS, Case> = {
  tenedor: {
    before: '1r3r1k/8/8/2N5/8/8/8/6K1', after: '1r3r1k/3N4/8/8/8/8/8/6K1', from: 'c5', to: 'd7', piece: 'n',
    events: [{ id: 'tenedor', actor: 'd7', targets: ['f8', 'b8'], lines: [{ from: 'd7', to: 'f8' }, { from: 'd7', to: 'b8' }], intensity: 3 }],
  },
  'ataque-doble': {
    before: 'k7/7r/8/1n6/8/8/8/3Q2K1', after: 'k7/7r/8/1n6/8/3Q4/8/6K1', from: 'd1', to: 'd3', piece: 'q',
    events: [{ id: 'ataque-doble', actor: 'd3', targets: ['h7', 'b5'], lines: [{ from: 'd3', to: 'h7' }, { from: 'd3', to: 'b5' }], intensity: 3 }],
  },
  tridente: {
    before: '2r1r2k/5q2/8/8/2N5/8/8/6K1', after: '2r1r2k/5q2/3N4/8/8/8/8/6K1', from: 'c4', to: 'd6', piece: 'n',
    events: [{ id: 'tridente', actor: 'd6', targets: ['f7', 'e8', 'c8'], lines: [{ from: 'd6', to: 'f7' }, { from: 'd6', to: 'e8' }, { from: 'd6', to: 'c8' }], intensity: 4 }],
  },
  'ataque-cuadruple': {
    before: '3k4/1n5n/8/8/b6b/8/8/4Q1K1', after: '3k4/1n5n/8/8/b3Q2b/8/8/6K1', from: 'e1', to: 'e4', piece: 'q',
    events: [{ id: 'ataque-cuadruple', actor: 'e4', targets: ['h7', 'h4', 'a4', 'b7'], intensity: 5 }],
  },
  'tenedor-real': {
    before: '4k3/8/8/1q1N4/8/8/8/6K1', after: '4k3/2N5/8/1q6/8/8/8/6K1', from: 'd5', to: 'c7', piece: 'n', check: true,
    events: [{ id: 'tenedor-real', actor: 'c7', targets: ['e8', 'b5'], intensity: 5 }],
  },
  'tenedor-familiar': {
    before: '3q4/2r3k1/8/8/3N4/8/8/6K1', after: '3q4/2r3k1/4N3/8/8/8/8/6K1', from: 'd4', to: 'e6', piece: 'n', check: true,
    events: [{ id: 'tenedor-familiar', actor: 'e6', targets: ['g7', 'd8', 'c7'], intensity: 5 }],
  },
  'ataque-descubierto': {
    before: 'k7/8/8/4n3/8/4B3/8/4R1K1', after: 'k7/8/8/4n3/8/8/3B4/4R1K1', from: 'e3', to: 'd2', piece: 'b',
    events: [{ id: 'ataque-descubierto', actor: 'e1', partner: 'd2', targets: ['e5'], lines: [{ from: 'e1', to: 'e5' }], intensity: 3 }],
  },
  'clavada-absoluta': {
    before: 'r1bqkbnr/ppp2ppp/2np4/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R', after: 'r1bqkbnr/ppp2ppp/2np4/1B2p3/3PP3/5N2/PPP2PPP/RNBQK2R',
    from: 'f1', to: 'b5', piece: 'b',
    events: [{ id: 'clavada-absoluta', actor: 'b5', through: ['c6'], targets: ['e8'], lines: [{ from: 'b5', to: 'e8' }], intensity: 3 }],
  },
  'clavada-relativa': {
    before: 'rnbqkb1r/pppp1ppp/4pn2/8/3P4/5N2/PPP1PPPP/RNBQKB1R', after: 'rnbqkb1r/pppp1ppp/4pn2/6B1/3P4/5N2/PPP1PPPP/RN1QKB1R',
    from: 'c1', to: 'g5', piece: 'b',
    events: [{ id: 'clavada-relativa', actor: 'g5', through: ['f6'], targets: ['d8'], lines: [{ from: 'g5', to: 'd8' }], intensity: 3 }],
  },
  pincho: {
    before: 'q3k3/8/8/8/8/8/8/6KR', after: 'q3k2R/8/8/8/8/8/8/6K1', from: 'h1', to: 'h8', piece: 'r', check: true,
    events: [{ id: 'pincho', actor: 'h8', targets: ['e8', 'a8'], lines: [{ from: 'h8', to: 'a8' }], intensity: 5 }],
  },
  'rayos-x': {
    before: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR', after: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR',
    from: 'd1', to: 'h5', piece: 'q',
    events: [{ id: 'rayos-x', actor: 'h5', through: ['f7'], targets: ['e8'], lines: [{ from: 'h5', to: 'e8' }], intensity: 2 }],
  },
  bateria: {
    before: 'k7/8/8/8/8/8/5R2/3R2K1', after: 'k7/8/8/8/8/8/3R4/3R2K1', from: 'f2', to: 'd2', piece: 'r',
    events: [{ id: 'bateria', actor: 'd2', partner: 'd1', targets: [], lines: [{ from: 'd1', to: 'd8' }], intensity: 2 }],
  },
  interferencia: {
    before: '3r4/5N1k/8/4P3/3n4/8/8/3R2K1', after: '3r4/7k/3N4/4P3/3n4/8/8/3R2K1', from: 'f7', to: 'd6', piece: 'n',
    events: [{ id: 'interferencia', actor: 'd6', targets: ['d4'], lines: [{ from: 'd8', to: 'd4' }], intensity: 3 }],
  },
};

/** Una jugada donde coinciden dos tácticas del grupo (detectada de verdad: Qfc4 en una partida sintética). */
const COMBO: Case = {
  before: '2k5/r7/np3P2/p1bQ1b2/P4Q2/4P3/1p5P/2B1R1K1', after: '2k5/r7/np3P2/p1bQ1b2/P1Q5/4P3/1p5P/2B1R1K1', from: 'f4', to: 'c4', piece: 'q',
  events: [
    { id: 'clavada-absoluta', actor: 'c4', through: ['c5'], targets: ['c8'], lines: [{ from: 'c4', to: 'c8' }], intensity: 3 },
    { id: 'bateria', actor: 'c4', partner: 'd5', targets: [], lines: [{ from: 'c4', to: 'g8' }], intensity: 2 },
  ],
};

function record(c: Case): MoveRecord {
  return {
    from: c.from, to: c.to, color: 'w', piece: c.piece, san: '', uci: `${c.from}${c.to}`, captured: c.captured,
    isEnPassant: false, castle: null, isCheck: !!c.check, isCheckmate: false, fenAfter: `${c.after} b - - 0 1`, ply: 1,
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
  let maxScale = 1;
  const run = (dt = 16): number => {
    let t = 0;
    while (director.animating && t < 20_000) {
      scheduler.update(dt);
      world.update(dt);
      fx.update(dt);
      camera.update(dt);
      maxZoom = Math.max(maxZoom, camera.zoom);
      for (const e of world.entities) {
        if (e.square) minAlpha = Math.min(minAlpha, e.alpha);
        maxScale = Math.max(maxScale, e.scale);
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
  return { world, fx, director, banners, run, step, stats: () => ({ maxZoom, minAlpha, maxScale }) };
}

const eventsOf = (c: Case): TacticEvent[] => c.events.map((e) => ({ ...e, by: 'w' }));
const baseMs = (c: Case): number => {
  const s = setup(c);
  void s.director.play(record(c), []);
  return s.run();
};

beforeAll(() => installChoreographies());
afterEach(() => vi.restoreAllMocks());

describe('ataques múltiples y líneas: coreografías propias', () => {
  it('las 13 están registradas en la capa propia y son distintas entre sí', () => {
    const ids = Object.keys(ATAQUES_LINEAS) as TacticId[];
    expect(ids).toHaveLength(13);
    for (const id of ids) {
      expect(['ataque', 'linea']).toContain(TACTIC_INFO[id].category);
      expect(choreographyLayer(id), id).toBe('defined');
    }
    expect(new Set(ids.map((id) => choreographyFor(id)!.during)).size).toBe(13);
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
    for (const e of s.world.entities) expect(e.puppet.clipName, `${id}: ${e.square}`).toMatch(/^(idle|ready)$/);
  });

  it('rayos X: la pieza atravesada se vuelve translúcida un instante y recupera su opacidad', () => {
    const s = setup(CASES['rayos-x']);
    void s.director.play(record(CASES['rayos-x']), eventsOf(CASES['rayos-x']));
    s.run();
    expect(s.stats().minAlpha).toBeLessThan(0.6);
    expect(s.world.at('f7')!.alpha).toBe(1);
  });

  it('batería: se cargan (escala) y vuelven a su tamaño; con movimiento reducido, sin escala ni cámara', () => {
    const s = setup(CASES.bateria);
    void s.director.play(record(CASES.bateria), eventsOf(CASES.bateria));
    s.run();
    expect(s.stats().maxScale).toBeGreaterThan(1.02);
    expect(s.world.at('d2')!.scale).toBe(1);
    for (const id of ['bateria', 'ataque-cuadruple', 'pincho'] as const) {
      const r = setup(CASES[id], true);
      void r.director.play(record(CASES[id]), eventsOf(CASES[id]));
      r.run();
      expect(r.stats().maxZoom, id).toBe(1);
      expect(r.stats().maxScale, id).toBe(1);
    }
  });

  it('saltadas a media animación quedan limpias (alfa, escala y clips)', () => {
    // Clips tras saltar la jugada SIN tácticas: la jugada base puede dejar al rey en 'hit' si se salta
    // justo tras el jaque (comportamiento del director, no de estas coreografías). Se compara con eso.
    const skipClips = (c: Case, frames: number, events: TacticEvent[]): string[] => {
      const s = setup(c);
      void s.director.play(record(c), events);
      s.step(frames, 16);
      s.director.finishCurrent();
      expect(s.world.verify(parseFenPlacement(c.after))).toEqual([]);
      return s.world.entities.map((e) => `${e.square}:${/^(idle|ready)$/.test(e.puppet.clipName) ? 'reposo' : e.puppet.clipName}`).sort();
    };
    for (const [id, c] of Object.entries(CASES)) {
      for (const frames of [12, 24, 40]) {
        const base = skipClips(c, frames, []);
        // Cada personaje queda en reposo o, como mucho, como lo deja la jugada base.
        for (const clip of skipClips(c, frames, eventsOf(c))) {
          if (!clip.endsWith(':reposo')) expect(base, `${id} @${frames}`).toContain(clip);
        }
      }
    }
  });

  it('dos tácticas del grupo en la misma jugada (clavada + batería): un cartel, presupuesto de la principal', () => {
    const base = baseMs(COMBO);
    const s = setup(COMBO);
    const warn = vi.spyOn(console, 'warn');
    void s.director.play(record(COMBO), eventsOf(COMBO));
    const ms = s.run();
    expect(warn).not.toHaveBeenCalled();
    expect(s.banners).toEqual([TACTIC_INFO['clavada-absoluta'].banner]);
    expect(ms - base).toBeLessThanOrEqual(budgetFor(COMBO.events[0]).extra + 16);
    expect(s.world.verify(parseFenPlacement(COMBO.after))).toEqual([]);
  });
});
