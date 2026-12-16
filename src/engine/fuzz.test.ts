import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { BotLevel } from '../shared/types';
import { searchPosition } from './index';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('fuzz: la búsqueda jamás devuelve una jugada ilegal', () => {
  it('1500 posiciones de partidas aleatorias × niveles × límites diminutos (1 a 400 nodos) y por tiempo', () => {
    const rand = mulberry32(777);
    let checked = 0;
    for (let game = 0; game < 30; game++) {
      const c = new Chess();
      const history: string[] = [];
      for (let ply = 0; ply < 120 && !c.isGameOver(); ply++) {
        if (ply % 3 === 0 && checked < 1500) {
          const level = (1 + Math.floor(rand() * 4)) as BotLevel;
          const nodes = [1, 3, 10, 50, 400][Math.floor(rand() * 5)];
          const timed = rand() < 0.1;
          const r = searchPosition(
            { moves: history, level, clockMs: 2000 + Math.floor(rand() * 60_000), incMs: rand() < 0.3 ? 1000 : 0 },
            timed ? { maxMs: 5, seed: checked } : { maxNodes: nodes, seed: checked },
          );
          const legal = c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''));
          expect(legal, `${c.fen()} nivel ${level}`).toContain(r.uci);
          expect(r.move.from + r.move.to + (r.move.promotion ?? '')).toBe(r.uci);
          expect(Number.isFinite(r.scoreCp)).toBe(true);
          expect(Math.abs(r.scoreCp)).toBeLessThanOrEqual(30_000);
          checked++;
        }
        const ms = c.moves({ verbose: true });
        const pick = ms[Math.floor(rand() * ms.length)];
        c.move(pick);
        history.push(pick.from + pick.to + (pick.promotion ?? ''));
      }
    }
    expect(checked).toBeGreaterThanOrEqual(1000);
  });

  it('posiciones con historial de repeticiones y contador de 50 jugadas altos', () => {
    // Vaivén de torres: la repetición está a un paso; la búsqueda debe seguir devolviendo jugadas legales.
    const shuffle = ['a1a2', 'a8a7', 'a2a1', 'a7a8'];
    const moves = [...shuffle, ...shuffle];
    for (const level of [1, 2, 3, 4] as const) {
      const r = searchPosition(
        { moves, startFen: 'r3k3/8/8/8/8/8/8/R3K3 w - - 0 1', level, clockMs: 60_000, incMs: 0 },
        { maxNodes: 5000, seed: 3 },
      );
      expect(r.uci).toMatch(/^[a-h][1-8][a-h][1-8]$/);
    }
    // Contador de 99 medias jugadas: la siguiente jugada que no sea captura/peón lleva a tablas, el motor no explota.
    const r = searchPosition({ moves: [], startFen: 'r3k3/8/8/8/8/8/8/R3K3 w - - 99 120', level: 4, clockMs: 60_000, incMs: 0 }, { maxNodes: 5000, seed: 1 });
    expect(r.uci).toBeTruthy();
  });

  it('una ventaja grande no se evapora por la regla de repetición: con dama de más y mate lejano sigue avanzando', () => {
    const r = searchPosition(
      { moves: [], startFen: '8/8/8/4k3/8/8/2Q5/K7 w - - 0 1', level: 4, clockMs: 60_000, incMs: 0 },
      { maxNodes: 100_000, seed: 1 },
    );
    expect(r.scoreCp).toBeGreaterThan(500);
  });

  it('fila de final difícil: la torre se defiende de la clavada horizontal en la búsqueda (captura al paso ilegal no se juega)', () => {
    const fen = '8/8/8/KPp4r/8/8/8/7k w - c6 0 1';
    for (const level of [1, 2, 3, 4] as const) {
      for (let s = 0; s < 20; s++) {
        const r = searchPosition({ moves: [], startFen: fen, level, clockMs: 60_000, incMs: 0 }, { maxNodes: 2000, seed: s });
        expect(r.uci).not.toBe('b5c6');
      }
    }
  });
});
