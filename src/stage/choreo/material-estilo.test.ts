import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TACTIC_INFO, type TacticEvent, type TacticId } from '../../shared/tactics';
import type { Color, MoveRecord, PieceType, Square } from '../../shared/types';
import { parseFenPlacement } from '../board/fen';
import { Camera } from '../fx/camera';
import { FxLayer } from '../fx/layer';
import { budgetFor, choreographyFor, choreographyLayer, resetChoreoWarnings } from '../play/choreography';
import { MoveDirector } from '../play/director';
import { World } from '../play/world';
import { Scheduler } from '../time/timeline';
import { installChoreographies } from './index';
import { MATERIAL_ESTILO } from './material-estilo';

/**
 * Casos reales (posición previa + jugada + lo que detecta src/tactics, copiado de dev/tactics/cases.ts
 * resuelto con el detector) para no importar el detector desde la arena. after = solo colocación.
 */
interface Case {
  before: string;
  after: string;
  from: Square;
  to: Square;
  piece: PieceType;
  color: Color;
  check?: boolean;
  captured?: PieceType;
  events: TacticEvent[];
}

const CASES: Record<keyof typeof MATERIAL_ESTILO, Case> = {
  'pieza-colgada': {before: 'k7/8/8/3n4/8/8/8/3R2K1', after: 'k7/8/8/3R4/8/8/8/6K1', from: 'd1', to: 'd5', piece: 'r', color: 'w', captured: 'n', events: [{id: 'pieza-colgada', by: 'w', targets: ['d5'], intensity: 3, actor: 'd5'}]}, 
  'ganar-calidad': {before: '1k6/8/4p3/3r4/8/2N5/8/6K1', after: '1k6/8/4p3/3N4/8/8/8/6K1', from: 'c3', to: 'd5', piece: 'n', color: 'w', captured: 'r', events: [{id: 'ganar-calidad', by: 'w', targets: ['d5'], intensity: 3, actor: 'd5'}]}, 
  cambio: {before: '1k6/8/4p3/3r4/8/8/8/3R2K1', after: '1k6/8/4p3/3R4/8/8/8/6K1', from: 'd1', to: 'd5', piece: 'r', color: 'w', captured: 'r', events: [{id: 'cambio', by: 'w', targets: ['d5'], intensity: 1, actor: 'd5'}]}, 
  sacrificio: {before: 'r1bq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQK2R', after: 'r1bq1rk1/pppn1ppB/4p3/3pP3/1b1P4/2N2N2/PPP2PPP/R1BQK2R', from: 'd3', to: 'h7', piece: 'b', color: 'w', captured: 'p', check: true, events: [{id: 'sacrificio', by: 'w', targets: ['g8'], intensity: 4, actor: 'h7'}, {id: 'jaque', by: 'w', targets: ['g8'], intensity: 2, actor: 'h7', lines: [{from: 'h7', to: 'g8'}]}]}, 
  'sacrificio-dama': {before: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4', after: '1Q2kb1r/p2n1ppp/4q3/4p1B1/4P3/8/PPP2PPP/2KR4', from: 'b3', to: 'b8', piece: 'q', color: 'w', check: true, events: [{id: 'sacrificio-dama', by: 'w', targets: ['d7'], intensity: 5, actor: 'b8'}, {id: 'desviacion', by: 'w', targets: ['d7'], intensity: 5, actor: 'b8'}, {id: 'jaque', by: 'w', targets: ['e8'], intensity: 2, actor: 'b8', lines: [{from: 'b8', to: 'e8'}]}]}, 
  'eliminar-defensor': {before: 'k7/3n4/8/1B2b3/8/8/8/4R1K1', after: 'k7/3B4/8/4b3/8/8/8/4R1K1', from: 'b5', to: 'd7', piece: 'b', color: 'w', captured: 'n', events: [{id: 'eliminar-defensor', by: 'w', targets: ['e5'], intensity: 3, actor: 'd7', lines: [{from: 'd7', to: 'e5'}]}, {id: 'pieza-colgada', by: 'w', targets: ['d7'], intensity: 3, actor: 'd7'}]}, 
  'pieza-atrapada': {before: 'r3k3/Bpp5/8/8/8/8/8/4K3', after: 'r3k3/B1p5/1p6/8/8/8/8/4K3', from: 'b7', to: 'b6', piece: 'p', color: 'b', events: [{id: 'pieza-atrapada', by: 'b', targets: ['a7'], intensity: 3, actor: 'a8', lines: [{from: 'a8', to: 'a7'}]}]}, 
  sobrecarga: {before: 'k7/8/4q3/3n4/6b1/8/8/3R1NK1', after: 'k7/8/4q3/3n4/6b1/8/7N/3R2K1', from: 'f1', to: 'h2', piece: 'n', color: 'w', events: [{id: 'sobrecarga', by: 'w', targets: ['g4', 'd5'], intensity: 3, actor: 'h2', lines: [{from: 'e6', to: 'g4'}, {from: 'e6', to: 'd5'}]}]}, 
  desviacion: {before: '7k/r2q4/8/8/2B5/8/8/R5K1', after: '7k/r2q4/4B3/8/8/8/8/R5K1', from: 'c4', to: 'e6', piece: 'b', color: 'w', events: [{id: 'desviacion', by: 'w', targets: ['d7'], intensity: 4, actor: 'e6', lines: [{from: 'd7', to: 'a7'}]}]}, 
  atraccion: {before: '4k3/3qp3/8/8/2B3N1/8/8/6K1', after: '4k3/3qpB2/8/8/6N1/8/8/6K1', from: 'c4', to: 'f7', piece: 'b', color: 'w', check: true, events: [{id: 'atraccion', by: 'w', targets: ['e8'], intensity: 4, actor: 'f7'}, {id: 'jaque', by: 'w', targets: ['e8'], intensity: 2, actor: 'f7', lines: [{from: 'f7', to: 'e8'}]}]}, 
  molino: {before: 'r3rn1k/pb4R1/3ppB1p/7q/1P1P4/4N3/P4PPP/4R1K1', after: 'r3rn1k/pR6/3ppB1p/7q/1P1P4/4N3/P4PPP/4R1K1', from: 'g7', to: 'b7', piece: 'r', color: 'w', captured: 'b', check: true, events: [{id: 'molino', by: 'w', targets: ['h8'], intensity: 5, actor: 'f6', partner: 'b7', lines: [{from: 'f6', to: 'h8'}]}, {id: 'pieza-colgada', by: 'w', targets: ['b7'], intensity: 3, actor: 'b7'}]}, 
  'peon-pasado': {before: 'k7/8/8/3p4/4P3/8/8/K7', after: 'k7/8/8/3P4/8/8/8/K7', from: 'e4', to: 'd5', piece: 'p', color: 'w', captured: 'p', events: [{id: 'peon-pasado', by: 'w', targets: [], intensity: 2, actor: 'd5'}, {id: 'pieza-colgada', by: 'w', targets: ['d5'], intensity: 1, actor: 'd5'}]}, 
  'peon-septima': {before: 'k7/8/3P4/8/8/8/8/K7', after: 'k7/3P4/8/8/8/8/8/K7', from: 'd6', to: 'd7', piece: 'p', color: 'w', events: [{id: 'peon-septima', by: 'w', targets: [], intensity: 3, actor: 'd7'}]}, 
  fianchetto: {before: 'rnbqkbnr/pppp1ppp/8/4p3/8/6P1/PPPPPP1P/RNBQKBNR', after: 'rnbqkbnr/pppp1ppp/8/4p3/8/6P1/PPPPPPBP/RNBQK1NR', from: 'f1', to: 'g2', piece: 'b', color: 'w', events: [{id: 'fianchetto', by: 'w', targets: [], intensity: 1, actor: 'g2', partner: 'g3'}]}, 
  'columna-abierta': {before: 'k7/p7/8/8/8/8/P7/R5K1', after: 'k7/p7/8/8/8/8/P7/3R2K1', from: 'a1', to: 'd1', piece: 'r', color: 'w', events: [{id: 'columna-abierta', by: 'w', targets: [], intensity: 1, actor: 'd1', lines: [{from: 'd1', to: 'd8'}]}]}, 
  'torre-septima': {before: '6k1/p4ppp/8/8/8/8/8/3R2K1', after: '6k1/p2R1ppp/8/8/8/8/8/6K1', from: 'd1', to: 'd7', piece: 'r', color: 'w', events: [{id: 'torre-septima', by: 'w', targets: ['g8', 'a7', 'f7', 'g7', 'h7'], intensity: 2, actor: 'd7'}]}, 
};

/** Ópera de Morphy, 16.Qb8+: dos tácticas del grupo a la vez (sacrificio de dama + desviación) y jaque. */
const OPERA: Case = CASES['sacrificio-dama'];

function record(c: Case): MoveRecord {
  return {
    from: c.from, to: c.to, color: c.color, piece: c.piece, san: '', uci: `${c.from}${c.to}`, captured: c.captured,
    isEnPassant: false, castle: null, isCheck: !!c.check, isCheckmate: false, fenAfter: `${c.after} ${c.color === 'w' ? 'b' : 'w'} - - 0 1`, ply: 1,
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
  let maxOffset = 0;
  let maxParticles = 0;
  const run = (dt = 16): number => {
    let t = 0;
    while (director.animating && t < 20_000) {
      scheduler.update(dt);
      world.update(dt);
      fx.update(dt);
      camera.update(dt);
      maxZoom = Math.max(maxZoom, camera.zoom);
      maxParticles = Math.max(maxParticles, fx.particles.count);
      for (const e of world.entities) {
        if (!e.square || e.square === c.to) continue;
        const cx = e.square.charCodeAt(0) - 96.5;
        const cy = e.square.charCodeAt(1) - 48.5;
        maxOffset = Math.max(maxOffset, Math.hypot(e.bx - cx, e.by - cy));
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
  return { world, fx, director, banners, run, step, stats: () => ({ maxZoom, maxOffset, maxParticles }) };
}

const baseMs = (c: Case): number => {
  const s = setup(c);
  void s.director.play(record(c), []);
  return s.run();
};

beforeAll(() => installChoreographies());
afterEach(() => vi.restoreAllMocks());

describe('material, peones y estilo: coreografías propias', () => {
  it('las 16 están registradas en la capa propia y son distintas entre sí', () => {
    const ids = Object.keys(MATERIAL_ESTILO) as TacticId[];
    expect(ids).toHaveLength(16);
    for (const id of ids) {
      expect(['material', 'peon', 'final', 'estilo']).toContain(TACTIC_INFO[id].category);
      expect(choreographyLayer(id), id).toBe('defined');
    }
    expect(ids).not.toContain('ahogado');
    expect(new Set(ids.map((id) => choreographyFor(id)!.during)).size).toBe(16);
  });

  it.each(Object.keys(CASES) as (keyof typeof CASES)[])('%s: sin avisos, tablero exacto, dentro de presupuesto y política', (id) => {
    const c = CASES[id];
    const base = baseMs(c);
    resetChoreoWarnings();
    const warn = vi.spyOn(console, 'warn');
    const s = setup(c);
    void s.director.play(record(c), c.events);
    const ms = s.run();
    expect(warn).not.toHaveBeenCalled();
    expect(s.world.verify(parseFenPlacement(c.after))).toEqual([]);
    expect(ms - base, `${id} añade ${ms - base} ms`).toBeLessThanOrEqual(budgetFor(c.events[0]).extra + 16);
    const main = c.events[0];
    if (main.intensity >= 3) expect(s.banners).toEqual([TACTIC_INFO[main.id].banner]);
    else expect(s.banners).toEqual([]);
    expect(s.stats().maxParticles, `${id}: partículas`).toBeLessThan(160);
    for (const e of s.world.entities) expect(e.puppet.clipName, `${id}: ${e.square}`).toMatch(/^(idle|ready)$/);
  });

  it('desviación y atracción arrastran visualmente a la pieza y la devuelven exacta; con movimiento reducido, quietas y sin cámara', () => {
    for (const id of ['desviacion', 'atraccion', 'sobrecarga', 'peon-septima'] as const) {
      const s = setup(CASES[id]);
      void s.director.play(record(CASES[id]), CASES[id].events);
      s.run();
      if (id !== 'peon-septima') expect(s.stats().maxOffset, id).toBeGreaterThan(0.03);
      expect(s.world.verify(parseFenPlacement(CASES[id].after)), id).toEqual([]);
      const r = setup(CASES[id], true);
      void r.director.play(record(CASES[id]), CASES[id].events);
      r.run();
      expect(r.stats().maxOffset, id).toBeLessThan(1e-9);
      expect(r.stats().maxZoom, id).toBe(1);
    }
  });

  it('saltadas a media animación quedan limpias (posiciones y clips)', () => {
    const skipClips = (c: Case, frames: number, events: TacticEvent[]): string[] => {
      const s = setup(c);
      void s.director.play(record(c), events);
      s.step(frames, 16);
      s.director.finishCurrent();
      expect(s.world.verify(parseFenPlacement(c.after))).toEqual([]);
      for (const e of s.world.entities) {
        if (!e.square) continue;
        expect(e.bx).toBe(e.square.charCodeAt(0) - 96.5);
        expect(e.by).toBe(e.square.charCodeAt(1) - 48.5);
      }
      return s.world.entities.map((e) => `${e.square}:${/^(idle|ready)$/.test(e.puppet.clipName) ? 'reposo' : e.puppet.clipName}`).sort();
    };
    for (const [id, c] of Object.entries(CASES)) {
      for (const frames of [12, 24, 40, 60]) {
        // Referencia: la misma jugada con las tácticas de OTROS grupos (el jaque puede dejar al rey en 'hit').
        const base = skipClips(c, frames, c.events.filter((e) => !(e.id in MATERIAL_ESTILO)));
        for (const clip of skipClips(c, frames, c.events)) {
          if (!clip.endsWith(':reposo')) expect(base, `${id} @${frames}`).toContain(clip);
        }
      }
    }
  });

  it('dos tácticas del grupo en la misma jugada (Ópera: sacrificio de dama + desviación): un cartel, presupuesto de la principal', () => {
    const base = baseMs(OPERA);
    const s = setup(OPERA);
    const warn = vi.spyOn(console, 'warn');
    void s.director.play(record(OPERA), OPERA.events);
    const ms = s.run();
    expect(OPERA.events.map((e) => e.id)).toEqual(['sacrificio-dama', 'desviacion', 'jaque']);
    expect(warn).not.toHaveBeenCalled();
    expect(s.banners).toEqual([TACTIC_INFO['sacrificio-dama'].banner]);
    expect(ms - base).toBeLessThanOrEqual(budgetFor(OPERA.events[0]).extra + 16);
    expect(s.world.verify(parseFenPlacement(OPERA.after))).toEqual([]);
  });
});
