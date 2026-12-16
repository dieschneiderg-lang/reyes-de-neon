import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { legalMovesUci, perft } from './index';

/** Generador pseudoaleatorio con semilla (mulberry32) para que el test sea reproducible. */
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

function chessJsMoves(fen: string): string[] {
  const c = new Chess(fen);
  return c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''));
}

function sameMoves(fen: string): void {
  const mine = legalMovesUci(fen).sort();
  const theirs = chessJsMoves(fen).sort();
  expect(mine, fen).toEqual(theirs);
}

describe('reglas: casos límite', () => {
  it('captura al paso con clavada horizontal: no es legal', () => {
    // Rey a5, peón b5 blanco, peón c5 negro (acaba de avanzar), torre negra h5: b5xc6 e.p. dejaría el rey en jaque.
    const fen = '8/8/8/KPp4r/8/8/8/7k w - c6 0 1';
    expect(legalMovesUci(fen)).not.toContain('b5c6');
    sameMoves(fen);
  });
  it('captura al paso normal sí es legal', () => {
    const fen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1';
    expect(legalMovesUci(fen)).toContain('e5d6');
    sameMoves(fen);
  });
  it('no se enroca a través de casillas atacadas, ni en jaque, pero sí con la torre b atacada', () => {
    // Torre negra en f8 ataca f1: no se puede O-O blanco.
    expect(legalMovesUci('4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1')).not.toContain('e1g1');
    expect(legalMovesUci('4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1')).toContain('e1c1');
    // Casilla b1 atacada (no el rey): el enroque largo sigue siendo legal.
    expect(legalMovesUci('1r2k3/8/8/8/8/8/8/R3K3 w Q - 0 1')).toContain('e1c1');
    // En jaque no se enroca.
    expect(legalMovesUci('4k3/8/8/8/8/8/4r3/R3K2R w KQ - 0 1')).not.toContain('e1g1');
    sameMoves('4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    sameMoves('1r2k3/8/8/8/8/8/8/R3K3 w Q - 0 1');
  });
  it('promociones: las cuatro piezas, con y sin captura', () => {
    const fen = '1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1';
    const mv = legalMovesUci(fen);
    for (const p of 'qrbn') {
      expect(mv).toContain(`a7a8${p}`);
      expect(mv).toContain(`a7b8${p}`);
    }
    sameMoves(fen);
  });
  it('FEN de entrada con clavadas, jaque doble y ahogado', () => {
    sameMoves('4k3/8/8/8/1b6/8/3N4/4K3 w - - 0 1');
    sameMoves('4k3/8/8/8/8/5n2/4r3/4K3 w - - 0 1'); // jaque doble: solo mueve el rey
    expect(legalMovesUci('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toEqual([]);
  });
});

describe('validación cruzada con chess.js', () => {
  it('las jugadas legales coinciden en > 3000 posiciones de partidas aleatorias', () => {
    const rand = mulberry32(20240607);
    let positions = 0;
    let withEp = 0;
    let withCastle = 0;
    let withPromo = 0;
    for (let game = 0; game < 60 && positions < 3300; game++) {
      const c = new Chess();
      for (let ply = 0; ply < 160 && !c.isGameOver(); ply++) {
        const fen = c.fen();
        const theirs = c
          .moves({ verbose: true })
          .map((m) => m.from + m.to + (m.promotion ?? ''))
          .sort();
        const mine = legalMovesUci(fen).sort();
        if (mine.join() !== theirs.join()) expect(mine, fen).toEqual(theirs);
        positions++;
        const verbose = c.moves({ verbose: true });
        // Sesgo hacia jugadas «raras» para ejercitar enroques, al paso y coronaciones.
        const special = verbose.filter((m) => m.flags.includes('e') || m.flags.includes('k') || m.flags.includes('q') || m.promotion);
        const pool = special.length > 0 && rand() < 0.7 ? special : verbose;
        const pick = pool[Math.floor(rand() * pool.length)];
        if (pick.flags.includes('e')) withEp++;
        if (pick.flags.includes('k') || pick.flags.includes('q')) withCastle++;
        if (pick.promotion) withPromo++;
        c.move(pick);
      }
    }
    expect(positions).toBeGreaterThanOrEqual(3000);
    expect(withEp).toBeGreaterThan(0);
    expect(withCastle).toBeGreaterThan(5);
    expect(withPromo).toBeGreaterThan(0);
    console.log(`validación cruzada: ${positions} posiciones (e.p. ${withEp}, enroques ${withCastle}, coronaciones ${withPromo})`);
  });
});

describe('perft (API pública)', () => {
  it('perft() devuelve las cuentas exactas', () => {
    expect(perft('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 4)).toBe(197281);
    expect(perft('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 0)).toBe(1);
  });
});
