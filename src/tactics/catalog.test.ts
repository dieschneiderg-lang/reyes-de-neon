/**
 * Catálogo completo: para CADA uno de los 50 ids, al menos dos casos positivos y dos
 * negativos «casi» (posiciones parecidas en las que NO debe saltar).
 */
import { describe, expect, it } from 'vitest';
import { TACTIC_IDS } from '../shared/tactics';
import type { TacticEvent, TacticId } from '../shared/tactics';
import { START_FEN } from '../shared/types';
import { eventOf, play } from './testkit';
import type { Step } from './testkit';

interface Case {
  /** Posición de partida (por defecto, la inicial). */
  fen?: string;
  /** Jugadas en SAN o UCI; se comprueba lo detectado en la ÚLTIMA. */
  moves: string[];
  /** Comprobaciones extra sobre el evento (solo en positivos). */
  check?: (e: TacticEvent, step: Step) => void;
  note?: string;
}

interface Spec {
  pos: Case[];
  neg: Case[];
}

const S = START_FEN;
const seq = (text: string): string[] => text.split(/\s+/).filter((t) => t && !/^\d+\.$/.test(t)).map((t) => t.replace(/^\d+\.+/, ''));

const LEGAL = seq('1.e4 e5 2.Nf3 d6 3.Bc4 Bg4 4.Nc3 g6 5.Nxe5 Bxd1 6.Bxf7+ Ke7 7.Nd5#');
const OPERA = seq(
  '1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8#',
);
const TORRE_LASKER = seq(
  '1.d4 Nf6 2.Nf3 e6 3.Bg5 c5 4.e3 cxd4 5.exd4 Be7 6.Nbd2 d6 7.c3 Nbd7 8.Bd3 b6 9.Nc4 Bb7 10.Qe2 Qc7 11.O-O O-O 12.Rfe1 Rfe8 13.Rad1 Nf8 14.Bc1 Nd5 15.Ng5 b5 16.Na3 b4 17.cxb4 Nxb4 18.Qh5 Bxg5 19.Bxg5 Nxd3 20.Rxd3 Qa5 21.b4 Qf5 22.Rg3 h6 23.Nc4 Qd5 24.Ne3 Qb5 25.Bf6 Qxh5 26.Rxg7+ Kh8 27.Rxf7+ Kg8 28.Rg7+ Kh8 29.Rxb7+',
);
const upTo = (moves: string[], san: string): string[] => moves.slice(0, moves.indexOf(san) + 1);

const PERPETUAL = ['Kg2', 'Qe4+', 'Kg1', 'Qe1+', 'Kg2', 'Qe4+', 'Kg1', 'Qe1+'];

const CASES: Record<TacticId, Spec> = {
  // ── Jugadas especiales ───────────────────────────────────────────────────
  'enroque-corto': {
    pos: [
      { fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', moves: ['O-O'], check: (e) => expect([e.actor, e.partner]).toEqual(['g1', 'f1']) },
      { fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R b KQkq - 0 1', moves: ['O-O'], check: (e) => expect([e.actor, e.partner]).toEqual(['g8', 'f8']) },
    ],
    neg: [
      { fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', moves: ['O-O-O'] },
      { fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', moves: ['Kf1'] },
    ],
  },
  'enroque-largo': {
    pos: [
      { fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', moves: ['O-O-O'], check: (e) => expect([e.actor, e.partner]).toEqual(['c1', 'd1']) },
      { fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R b KQkq - 0 1', moves: ['O-O-O'], check: (e) => expect([e.actor, e.partner]).toEqual(['c8', 'd8']) },
    ],
    neg: [
      { fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', moves: ['O-O'] },
      { fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', moves: ['Rd1'] },
    ],
  },
  'al-paso': {
    pos: [
      { moves: seq('e4 Nf6 e5 d5 exd6'), check: (e) => expect([e.actor, e.targets]).toEqual(['d6', ['d5']]) },
      { moves: seq('a3 e5 a4 e4 d4 exd3'), check: (e) => expect(e.targets).toEqual(['d4']) },
    ],
    neg: [{ moves: seq('e4 Nf6 e5 d5 exf6') }, { moves: seq('e4 d5 exd5') }],
  },
  coronacion: {
    pos: [
      { fen: '8/P7/8/8/8/8/k7/4K3 w - - 0 1', moves: ['a8=Q'], check: (e) => expect(e.actor).toBe('a8') },
      { fen: '4k3/8/8/8/8/8/p6K/8 b - - 0 1', moves: ['a1=Q'] },
    ],
    neg: [
      { fen: '8/P7/8/8/8/8/k7/4K3 w - - 0 1', moves: ['a8=N'] },
      { fen: '8/P7/8/8/8/8/k7/4K3 w - - 0 1', moves: ['Kd2'] },
    ],
  },
  subpromocion: {
    pos: [
      { fen: '8/P7/8/8/8/8/k7/4K3 w - - 0 1', moves: ['a8=N'] },
      { fen: '8/P7/8/8/8/8/k7/4K3 w - - 0 1', moves: ['a8=R'] },
    ],
    neg: [
      { fen: '8/P7/8/8/8/8/k7/4K3 w - - 0 1', moves: ['a8=Q'] },
      { fen: '8/P7/8/8/8/8/k7/4K3 w - - 0 1', moves: ['Ke2'] },
    ],
  },

  // ── Jaques ───────────────────────────────────────────────────────────────
  jaque: {
    pos: [
      { fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', moves: ['Ra8+'], check: (e) => expect([e.actor, e.targets]).toEqual(['a8', ['e8']]) },
      { moves: seq('d4 e5 dxe5 Bb4+') },
    ],
    neg: [
      { fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', moves: ['Ra7'] },
      { fen: '4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', moves: ['Nf6+'], note: 'jaque doble: no se anuncia además «jaque»' },
    ],
  },
  'jaque-doble': {
    pos: [
      { fen: '4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', moves: ['Nf6+'], check: (e) => expect([e.actor, e.partner]).toEqual(['f6', 'e1']) },
      { fen: '4r1k1/8/8/4n3/8/8/8/4K3 b - - 0 1', moves: ['Nd3+'] },
    ],
    neg: [
      { fen: '4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', moves: ['Nc5+'] },
      { fen: '4k3/8/8/8/4N3/8/8/5RK1 w - - 0 1', moves: ['Nf6+'] },
    ],
  },
  'jaque-descubierto': {
    pos: [
      { fen: '4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', moves: ['Nc5+'], check: (e) => expect([e.actor, e.partner, e.targets]).toEqual(['e1', 'c5', ['e8']]) },
      { fen: '4r1k1/8/8/4n3/8/8/8/4K3 b - - 0 1', moves: ['Nc4+'] },
    ],
    neg: [
      { fen: '4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', moves: ['Nf6+'] },
      { fen: '4k3/4p3/8/8/4N3/8/8/4R1K1 w - - 0 1', moves: ['Nc5'] },
    ],
  },
  'jaque-cruzado': {
    pos: [
      { fen: '2k5/8/8/8/1b6/8/8/2Q1K3 w - - 0 1', moves: ['Qc3+'] },
      { fen: '2q1k3/8/8/1B6/8/8/8/2K5 b - - 0 1', moves: ['Qc6+'] },
    ],
    neg: [
      { fen: '2k5/8/8/8/1b6/8/8/2Q1K3 w - - 0 1', moves: ['Qd2'] },
      { fen: '2k5/8/8/8/8/8/8/3QK3 w - - 0 1', moves: ['Qc2+'] },
    ],
  },
  'jaque-intermedio': {
    pos: [
      { fen: 'k7/8/8/3r4/8/8/3R4/3QK3 b - - 0 1', moves: ['Rxd2', 'Qa4+'] },
      { fen: 'k2q4/3r4/8/8/3R4/8/8/K7 w - - 0 1', moves: ['Rxd7', 'Qa5+'] },
      { moves: upTo(LEGAL, 'Bxf7+'), note: 'Legal: en vez de recuperar la dama, jaque' },
    ],
    neg: [
      { fen: 'k7/8/8/3r4/8/8/3R4/3QK3 b - - 0 1', moves: ['Rxd2', 'Qxd2'] },
      { fen: 'k7/8/8/8/p1b5/1P6/8/3QK3 b - - 0 1', moves: ['Bxb3', 'Qd5+'], note: 'recapturar costaba la dama: no es intermedia' },
      { moves: upTo(OPERA, 'Qb8+'), note: 'Ópera: Qb8+ no es intermedia (Rxd7 perdía material)' },
    ],
  },
  'jaque-perpetuo': {
    pos: [
      { fen: 'k7/8/8/8/8/8/8/4q1K1 w - - 0 1', moves: PERPETUAL, check: (e) => expect([e.by, e.targets]).toEqual(['b', ['g1']]) },
      {
        fen: 'k7/8/8/4q3/8/8/8/7K b - - 0 1',
        moves: ['Qe4+', 'Kg1', 'Qe1+', 'Kg2', 'Qe4+', 'Kg1', 'Qe1+', 'Kg2', 'Qe4+', 'Kg1'],
        note: 'la repetición la completa quien huye: el perpetuo es del rival',
        check: (e) => expect([e.by, e.targets]).toEqual(['b', ['g1']]),
      },
    ],
    neg: [
      { fen: 'k7/8/8/8/8/8/8/4q1K1 w - - 0 1', moves: PERPETUAL.slice(0, 6) },
      { fen: 'k7/8/8/8/8/8/8/K6R w - - 0 1', moves: ['Rh2', 'Kb8', 'Rh1', 'Ka8', 'Rh2', 'Kb8', 'Rh1', 'Ka8'], note: 'tablas por repetición sin jaques' },
    ],
  },

  // ── Mates ────────────────────────────────────────────────────────────────
  mate: {
    pos: [
      { fen: '6k1/8/6K1/8/8/8/8/R7 w - - 0 1', moves: ['Ra8#'] },
      { moves: LEGAL, note: 'mate de Legal' },
      { moves: OPERA, note: 'Ópera: Rd8#' },
    ],
    neg: [
      { fen: '6k1/8/6K1/8/8/8/8/R7 w - - 0 1', moves: ['Ra7'] },
      { fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', moves: ['Ra8#'], note: 'es del pasillo, no «mate» a secas' },
    ],
  },
  'mate-pasillo': {
    pos: [
      { fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', moves: ['Ra8#'], check: (e) => expect([e.actor, e.targets]).toEqual(['a8', ['g8']]) },
      { fen: 'r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1', moves: ['Ra1#'] },
    ],
    neg: [
      { fen: '6k1/5p1p/8/8/8/8/8/R5K1 w - - 0 1', moves: ['Ra8+'] },
      { fen: '6k1/R7/8/8/8/8/8/1R4K1 w - - 0 1', moves: ['Rb8#'], note: 'la huida la tapa una torre rival: escalera' },
    ],
  },
  'mate-coz': {
    pos: [
      { fen: '6rk/6pp/7N/8/8/8/8/6K1 w - - 0 1', moves: ['Nf7#'], check: (e) => expect([e.actor, e.targets]).toEqual(['f7', ['h8']]) },
      { fen: '7k/8/8/8/8/n7/PP6/KR6 b - - 0 1', moves: ['Nc2#'] },
      { fen: 'r6k/6pp/7N/8/8/1Q6/8/6K1 w - - 0 1', moves: ['Qg8+', 'Rxg8', 'Nf7#'], note: 'legado de Philidor' },
    ],
    neg: [
      { fen: '6rk/6p1/7N/8/8/8/8/6K1 w - - 0 1', moves: ['Nf7+'] },
      { fen: '6rk/6p1/7N/8/8/8/7R/6K1 w - - 0 1', moves: ['Nf7#'], note: 'mate doble con h7 libre: no es de la coz' },
    ],
  },
  'mate-pastor': {
    pos: [
      { moves: seq('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'), check: (e) => expect([e.actor, e.partner]).toEqual(['f7', 'c4']) },
      { moves: seq('e4 e5 a3 Bc5 a4 Qh4 a5 Qxf2#') },
    ],
    neg: [
      { moves: seq('e4 e5 Nf3 Nc6 Ng5 d6 Qf3 Nd4 Qxf7#'), note: 'apoyada por caballo, no por alfil' },
      { fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 30', moves: ['Qxf7#'], note: 'a mitad de partida no es el pastor' },
    ],
  },
  'mate-loco': {
    pos: [
      { moves: seq('f3 e5 g4 Qh4#'), check: (e) => expect([e.actor, e.targets]).toEqual(['h4', ['e1']]) },
      { moves: seq('e4 g5 d4 f6 Qh5#') },
    ],
    neg: [
      { fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 20', moves: ['Qh4#'] },
      { moves: seq('f3 e5 Nh3 Qh4+') },
    ],
  },
  'mate-beso': {
    pos: [
      { fen: '7k/8/6K1/8/8/8/1Q6/8 w - - 0 1', moves: ['Qg7#'], check: (e) => expect([e.actor, e.partner]).toEqual(['g7', 'g6']) },
      { fen: '8/8/8/8/8/1k6/7q/K7 b - - 0 1', moves: ['Qb2#'] },
    ],
    neg: [
      { fen: '7k/8/8/8/8/8/1Q6/6K1 w - - 0 1', moves: ['Qg7+'] },
      { fen: '7k/8/6K1/8/8/8/8/Q7 w - - 0 1', moves: ['Qa8#'], note: 'dama lejos del rey' },
    ],
  },
  'mate-charreteras': {
    pos: [
      { fen: '3rkr2/8/8/8/8/8/Q7/4K3 w - - 0 1', moves: ['Qe6#'], check: (e) => expect(e.targets).toEqual(['e8']) },
      { fen: '4k3/q7/8/8/8/8/8/3RKR2 b - - 0 1', moves: ['Qe3#'] },
      { fen: '3rkr2/8/4K3/8/7Q/8/8/8 w - - 0 1', moves: ['Qe7#'] },
    ],
    neg: [
      { fen: '4kr2/8/8/8/8/8/Q7/4K3 w - - 0 1', moves: ['Qe6+'] },
      { fen: '3rkr2/3bqn2/8/1N6/8/8/8/K7 w - - 0 1', moves: ['Nc7#'], note: 'rodeado del todo y mate de caballo: coz' },
    ],
  },
  'mate-escalera': {
    pos: [
      { fen: '6k1/R7/8/8/8/8/8/1R4K1 w - - 0 1', moves: ['Rb8#'], check: (e) => expect([e.actor, e.partner]).toEqual(['b8', 'a7']) },
      { fen: '1r4k1/8/8/8/8/8/r7/6K1 b - - 0 1', moves: ['Rb1#'] },
    ],
    neg: [
      { fen: '6k1/5ppp/8/8/8/8/8/RR4K1 w - - 0 1', moves: ['Ra8#'], note: 'la huida la tapan sus peones: pasillo' },
      { fen: '6k1/8/8/8/8/8/R7/1R4K1 w - - 0 1', moves: ['Rb8+'] },
    ],
  },
  'mate-peon': {
    pos: [
      { fen: '7k/5K2/6P1/8/8/8/8/1B6 w - - 0 1', moves: ['g7#'], check: (e) => expect(e.actor).toBe('g7') },
      { fen: '6b1/8/8/8/8/1p6/2k5/K7 b - - 0 1', moves: ['b2#'] },
    ],
    neg: [
      { fen: '7k/5K2/6P1/8/8/8/8/8 w - - 0 1', moves: ['g7+'] },
      { fen: 'k7/2P5/1K6/8/8/8/8/8 w - - 0 1', moves: ['c8=Q#'], note: 'corona y da mate la dama' },
    ],
  },

  // ── Ataques múltiples ────────────────────────────────────────────────────
  tenedor: {
    pos: [
      { fen: '1r3r1k/8/8/2N5/8/8/8/6K1 w - - 0 1', moves: ['Nd7'], check: (e) => expect([e.actor, [...e.targets].sort()]).toEqual(['d7', ['b8', 'f8']]) },
      { fen: '8/8/2n1b3/8/3PP3/8/8/k5K1 w - - 0 1', moves: ['d5'] },
    ],
    neg: [
      { fen: '1r3r1k/8/2b5/2N5/8/8/8/6K1 w - - 0 1', moves: ['Nd7'], note: 'el caballo se pierde gratis' },
      { fen: '5r1k/p7/1b6/2N5/8/8/8/7K w - - 0 1', moves: ['Nd7'], note: 'el alfil defendido no es objetivo real' },
    ],
  },
  'ataque-doble': {
    pos: [
      { fen: 'k7/7r/8/1n6/8/8/8/3Q2K1 w - - 0 1', moves: ['Qd3'], check: (e) => expect([e.actor, e.targets]).toEqual(['d3', ['h7', 'b5']]) },
      { fen: 'k7/8/8/4n3/7r/4B3/8/4R1K1 w - - 0 1', moves: ['Bg5'], check: (e) => expect([e.actor, e.partner, e.targets]).toEqual(['g5', 'e1', ['h4', 'e5']]) },
    ],
    neg: [
      { fen: 'k2r4/7r/8/1n6/8/8/8/3Q2K1 w - - 0 1', moves: ['Qd3'], note: 'la dama se pierde' },
      { fen: '8/k7/2p3p1/1p3p2/8/8/8/3Q2K1 w - - 0 1', moves: ['Qd3'], note: 'peones defendidos' },
    ],
  },
  tridente: {
    pos: [
      { fen: '2r1r2k/5q2/8/8/2N5/8/8/6K1 w - - 0 1', moves: ['Nd6'], check: (e) => expect([e.targets.length, e.targets[0]]).toEqual([3, 'f7']) },
      { fen: '3k4/1n5n/8/8/b7/8/8/4Q1K1 w - - 0 1', moves: ['Qe4'] },
    ],
    neg: [
      { fen: '3kr3/1n5n/8/8/b7/8/8/4Q1K1 w - - 0 1', moves: ['Qe4'] },
      { fen: '6k1/1n5p/8/8/b7/8/8/4Q1K1 w - - 0 1', moves: ['Qe4'], note: 'solo dos objetivos reales: ataque doble' },
    ],
  },
  'ataque-cuadruple': {
    pos: [
      { fen: '3k4/1n5n/8/8/b6b/8/8/4Q1K1 w - - 0 1', moves: ['Qe4'] },
      { fen: 'k2r1r2/2b3b1/8/8/3N4/8/8/6K1 w - - 0 1', moves: ['Ne6'] },
    ],
    neg: [
      { fen: '3kr3/1n5n/8/8/b6b/8/8/4Q1K1 w - - 0 1', moves: ['Qe4'] },
      { fen: '6k1/1n5p/8/8/b6b/8/8/4Q1K1 w - - 0 1', moves: ['Qe4'], note: 'tres objetivos reales: tridente' },
    ],
  },
  'tenedor-real': {
    pos: [
      { fen: '4k3/8/8/1q1N4/8/8/8/6K1 w - - 0 1', moves: ['Nc7+'], check: (e) => expect(e.targets).toEqual(['e8', 'b5']) },
      { fen: '8/8/2k1q3/8/2PP4/8/8/6K1 w - - 0 1', moves: ['d5+'] },
    ],
    neg: [
      { fen: '1b2k3/8/8/1q1N4/8/8/8/6K1 w - - 0 1', moves: ['Nc7+'] },
      { fen: '4k3/8/p7/1q6/8/8/7Q/6K1 w - - 0 1', moves: ['Qe5+'] },
    ],
  },
  'tenedor-familiar': {
    pos: [
      { fen: '3q4/2r3k1/8/8/3N4/8/8/6K1 w - - 0 1', moves: ['Ne6+'], check: (e) => expect(e.targets).toEqual(['g7', 'd8', 'c7']) },
      { fen: '6k1/8/8/3n4/8/8/2R3K1/3Q4 b - - 0 1', moves: ['Ne3+'] },
    ],
    neg: [
      { fen: '3q4/2r2pk1/8/8/3N4/8/8/6K1 w - - 0 1', moves: ['Ne6+'] },
      { fen: '3q4/2p3k1/8/8/3N4/8/8/6K1 w - - 0 1', moves: ['Ne6+'], note: 'el peón defendido no cuenta: tenedor real' },
    ],
  },
  'ataque-descubierto': {
    pos: [
      { fen: 'k7/8/8/4n3/8/4B3/8/4R1K1 w - - 0 1', moves: ['Bd2'], check: (e) => expect([e.actor, e.partner, e.targets]).toEqual(['e1', 'd2', ['e5']]) },
      { fen: '4r1k1/8/4b3/8/4N3/8/8/6K1 b - - 0 1', moves: ['Bd7'] },
    ],
    neg: [
      { fen: 'k7/8/3p4/4n3/8/4B3/8/4R1K1 w - - 0 1', moves: ['Bd2'] },
      { fen: 'k7/8/8/4n3/8/4B3/4P3/4R1K1 w - - 0 1', moves: ['Bd2'] },
    ],
  },

  // ── Líneas ───────────────────────────────────────────────────────────────
  'clavada-absoluta': {
    pos: [
      { moves: seq('e4 e5 Nf3 Nc6 d4 d6 Bb5'), check: (e) => expect([e.actor, e.through, e.targets]).toEqual(['b5', ['c6'], ['e8']]) },
      { fen: '4kb2/8/8/8/8/8/3N4/4K3 b - - 0 1', moves: ['Bb4'] },
    ],
    neg: [
      { moves: seq('e4 e5 Nf3 Nc6 d4 d6 Bb5 a6 h3'), note: 'la clavada ya existía' },
      { fen: '4k3/4r3/8/8/8/8/8/R5K1 w - - 0 1', moves: ['Re1'], note: 'la clavada captura al clavador' },
    ],
  },
  'clavada-relativa': {
    pos: [
      { moves: seq('d4 Nf6 Nf3 e6 Bg5'), check: (e) => expect([e.actor, e.through, e.targets]).toEqual(['g5', ['f6'], ['d8']]) },
      { moves: seq('e4 e5 Nf3 d6 d4 Bg4') },
    ],
    neg: [
      { fen: '2rk4/8/8/8/2n5/8/8/R5K1 w - - 0 1', moves: ['Rc1'], note: 'detrás, torre defendida que no vale más que la torre' },
      { moves: seq('d4 Nf6 Nf3 e6 Bg5 h6 Bh4'), note: 'la clavada ya existía' },
    ],
  },
  pincho: {
    pos: [
      { fen: 'q3k3/8/8/8/8/8/8/6KR w - - 0 1', moves: ['Rh8+'], check: (e) => expect(e.targets).toEqual(['e8', 'a8']) },
      { fen: '1k6/8/5r2/4q3/8/8/1P6/4B1K1 w - - 0 1', moves: ['Bc3'], check: (e) => expect(e.targets).toEqual(['e5', 'f6']) },
    ],
    neg: [
      { fen: '1k6/8/5r2/4q3/8/8/8/4B1K1 w - - 0 1', moves: ['Bc3'], note: 'la dama se come al alfil' },
      { fen: '1k6/8/5p2/4q3/8/8/1P6/4B1K1 w - - 0 1', moves: ['Bc3'], note: 'detrás solo hay un peón' },
    ],
  },
  'rayos-x': {
    pos: [
      { moves: seq('e4 e5 Bc4 Nc6 Qh5'), check: (e) => expect([e.actor, e.through, e.targets]).toEqual(['h5', ['f7'], ['e8']]) },
      { fen: 'k2q4/3p4/8/8/8/8/8/R5K1 w - - 0 1', moves: ['Rd1'] },
    ],
    neg: [
      { fen: 'k2q4/3p4/3p4/8/8/8/8/R5K1 w - - 0 1', moves: ['Rd1'], note: 'dos piezas en medio' },
      { fen: 'k2q4/3p4/8/8/8/8/8/3R2K1 w - - 0 1', moves: ['Rd2'], note: 'la alineación ya existía' },
    ],
  },
  bateria: {
    pos: [
      { fen: 'k7/8/8/8/8/8/5R2/3R2K1 w - - 0 1', moves: ['Rfd2'], check: (e) => expect([e.actor, e.partner]).toEqual(['d2', 'd1']) },
      { moves: upTo(OPERA, 'Qb3'), note: 'Ópera: dama y alfil contra f7', check: (e) => expect(e.targets).toEqual(['f7']) },
    ],
    neg: [
      { fen: 'k7/8/8/8/8/8/PPP5/R5RK w - - 0 1', moves: ['Rad1'], note: 'torres conectadas en la primera fila' },
      { fen: 'k7/8/8/8/8/8/3R4/3R2K1 w - - 0 1', moves: ['Rd4'], note: 'la batería ya existía' },
      { moves: [], note: 'posición inicial' },
    ],
  },
  interferencia: {
    pos: [
      { fen: '3r4/5N1k/8/4P3/3n4/8/8/3R2K1 w - - 0 1', moves: ['Nd6'], check: (e) => expect([e.actor, e.targets, e.lines]).toEqual(['d6', ['d4'], [{ from: 'd8', to: 'd4' }]]) },
      { fen: '3r2k1/8/8/3N4/4p3/8/5n1K/3R4 b - - 0 1', moves: ['Nd3'] },
    ],
    neg: [
      { fen: '3r4/5N1k/8/8/3n4/8/8/3R2K1 w - - 0 1', moves: ['Nd6'], note: 'la pieza que se interpone cae gratis' },
      { fen: '3r4/5N1k/8/4P3/3n4/2P5/8/3R2K1 w - - 0 1', moves: ['Nd6'], note: 'd4 ya se ganaba antes' },
    ],
  },

  // ── Material ─────────────────────────────────────────────────────────────
  'pieza-colgada': {
    pos: [
      { fen: 'k7/8/8/3n4/8/8/8/3R2K1 w - - 0 1', moves: ['Rxd5'], check: (e) => expect([e.actor, e.targets, e.intensity]).toEqual(['d5', ['d5'], 3]) },
      { fen: 'k2r4/8/8/8/3Q4/8/8/6K1 b - - 0 1', moves: ['Rxd4'], check: (e) => expect(e.intensity).toBe(5) },
    ],
    neg: [
      { fen: 'k7/8/4p3/3n4/8/8/8/3R2K1 w - - 0 1', moves: ['Rxd5'] },
      { moves: seq('e4 d5 exd5') },
    ],
  },
  'ganar-calidad': {
    pos: [
      { fen: '1k6/8/4p3/3r4/8/2N5/8/6K1 w - - 0 1', moves: ['Nxd5'] },
      { fen: '6k1/8/8/2b5/8/4R3/3P4/6K1 b - - 0 1', moves: ['Bxe3'] },
    ],
    neg: [
      { fen: '1k6/8/8/3r4/8/2N5/8/6K1 w - - 0 1', moves: ['Nxd5'], note: 'torre indefensa: pieza colgada' },
      { fen: '1k6/8/4p3/3r4/8/8/8/3R2K1 w - - 0 1', moves: ['Rxd5'], note: 'torre por torre: cambio' },
    ],
  },
  cambio: {
    pos: [
      { fen: '1k6/8/4p3/3r4/8/8/8/3R2K1 w - - 0 1', moves: ['Rxd5'] },
      { moves: seq('e4 d5 exd5 Qxd5') },
    ],
    neg: [
      { fen: '1k6/8/4p3/3r4/8/2N5/8/6K1 w - - 0 1', moves: ['Nxd5'] },
      { fen: 'k7/8/4p3/3n4/8/8/8/3R2K1 w - - 0 1', moves: ['Rxd5'], note: 'torre por caballo: no es igualado' },
    ],
  },
  sacrificio: {
    pos: [
      { fen: 'r1bq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 0 8', moves: ['Bxh7+'], note: 'regalo griego' },
      { moves: upTo(LEGAL, 'Nxe5'), note: 'Legal: Nxe5' },
    ],
    neg: [
      { fen: '1k1r4/8/8/8/8/8/8/2N3K1 w - - 0 1', moves: ['Nd3'], note: 'simple error' },
      { fen: '6k1/6pp/8/8/8/3B4/8/6K1 w - - 0 1', moves: ['Bxh7+'], note: 'sin fuerzas de ataque' },
    ],
  },
  'sacrificio-dama': {
    pos: [
      { moves: upTo(OPERA, 'Qb8+'), note: 'Ópera' },
      { fen: 'r6k/6pp/7N/8/8/1Q6/8/6K1 w - - 0 1', moves: ['Qg8+'], note: 'legado de Philidor' },
    ],
    neg: [
      { fen: 'k7/8/8/3r4/8/8/8/Q5K1 w - - 0 1', moves: ['Qd4'] },
      { fen: 'k7/8/1r6/8/8/8/8/Q5K1 w - - 0 1', moves: ['Qa7+'], note: 'jaque sin continuación' },
    ],
  },
  'eliminar-defensor': {
    pos: [
      { fen: 'k7/3n4/8/1B2b3/8/8/8/4R1K1 w - - 0 1', moves: ['Bxd7'], check: (e) => expect([e.actor, e.targets]).toEqual(['d7', ['e5']]) },
      { fen: '4r1k1/8/8/8/1b2B3/8/3N4/K7 b - - 0 1', moves: ['Bxd2'] },
    ],
    neg: [
      { fen: 'k7/3n4/8/1B2b3/8/8/8/6K1 w - - 0 1', moves: ['Bxd7'], note: 'e5 no estaba atacada' },
      { fen: 'k7/3n4/5p2/1B2b3/8/8/8/4R1K1 w - - 0 1', moves: ['Bxd7'], note: 'e5 sigue defendida por un peón' },
    ],
  },
  'pieza-atrapada': {
    pos: [
      { fen: 'r3k3/Bpp5/8/8/8/8/8/4K3 b - - 0 1', moves: ['b6'], check: (e) => expect(e.targets).toEqual(['a7']) },
      { fen: '7N/p7/5k2/8/8/8/P7/K7 b - - 0 1', moves: ['Kg7'], check: (e) => expect([e.actor, e.targets]).toEqual(['g7', ['h8']]) },
    ],
    neg: [
      { fen: 'r3k3/Bp6/8/8/8/8/8/4K3 b - - 0 1', moves: ['b6'], note: 'el alfil se escapa comiendo b6' },
      { fen: 'r3k3/B1p4p/1p6/8/8/8/8/4K3 b - - 0 1', moves: ['h6'], note: 'ya estaba atrapado' },
    ],
  },
  sobrecarga: {
    pos: [
      { fen: 'k7/8/4q3/3n4/6b1/8/8/3R1NK1 w - - 0 1', moves: ['Nh2'], check: (e) => expect(e.lines?.[0].from).toBe('e6') },
      { fen: '3r1nk1/8/8/6B1/3N4/4Q3/8/K7 b - - 0 1', moves: ['Nh7'] },
    ],
    neg: [
      { fen: 'k7/8/4q3/3n4/6b1/8/7N/3R2K1 w - - 0 1', moves: ['Kh1'], note: 'ya estaba sobrecargada' },
      { fen: 'k7/8/2p1q3/3n4/6b1/8/8/3R1NK1 w - - 0 1', moves: ['Nh2'], note: 'd5 tiene otro defensor' },
    ],
  },
  desviacion: {
    pos: [
      { fen: '7k/r2q4/8/8/2B5/8/8/R5K1 w - - 0 1', moves: ['Be6'], check: (e) => expect([e.actor, e.targets, e.lines]).toEqual(['e6', ['d7'], [{ from: 'd7', to: 'a7' }]]) },
      { fen: 'r5k1/8/8/2b5/8/8/R2Q4/7K b - - 0 1', moves: ['Be3'] },
      { moves: upTo(OPERA, 'Qb8+'), note: 'Ópera: el caballo de d7 deja d8' },
    ],
    neg: [
      { fen: '7k/r2q1p2/8/8/2B5/8/8/R5K1 w - - 0 1', moves: ['Be6'], note: 'también puede capturar un peón' },
      { fen: '7k/r2q4/8/8/2B5/8/8/6K1 w - - 0 1', moves: ['Be6'], note: 'a7 no estaba atacada' },
    ],
  },
  atraccion: {
    pos: [
      { fen: '4k3/3qp3/8/8/2B3N1/8/8/6K1 w - - 0 1', moves: ['Bf7+'], check: (e) => expect(e.targets).toContain('e8') },
      { fen: '4Q3/8/1k3P2/7P/8/N3P3/3B4/5KN1 w - - 1 44', moves: ['Ba5+'], note: 'Kxa5 y Qb5#' },
    ],
    neg: [
      { fen: '4k3/3qp3/8/8/2B5/8/8/6K1 w - - 0 1', moves: ['Bf7+'], note: 'sin caballo no hay castigo' },
      { fen: '4k3/3qp3/8/8/2B5/8/5N2/6K1 w - - 0 1', moves: ['Bf7+'] },
    ],
  },
  molino: {
    pos: [
      { moves: TORRE_LASKER, note: 'Torre–Lasker', check: (e) => expect([e.actor, e.partner]).toEqual(['f6', 'b7']) },
      { fen: '7k/1p3pRp/5B2/8/8/8/8/6K1 w - - 0 1', moves: ['Rxf7+', 'Kg8', 'Rg7+', 'Kh8', 'Rxb7+'] },
    ],
    neg: [
      { fen: '7k/6Rp/5B2/8/8/8/8/6K1 w - - 0 1', moves: ['Rf7+', 'Kg8', 'Rg7+', 'Kh8', 'Re7+'], note: 'sin capturas' },
      { fen: '7k/1p3pRp/5B2/8/8/8/8/6K1 w - - 0 1', moves: ['Rxf7+'], note: 'primera descubierta' },
    ],
  },

  // ── Peones, finales y estilo ─────────────────────────────────────────────
  'peon-pasado': {
    pos: [
      { fen: 'k7/8/8/3p4/4P3/8/8/K7 w - - 0 1', moves: ['exd5'], check: (e) => expect(e.actor).toBe('d5') },
      { fen: 'k7/8/8/4p3/3P4/8/8/K7 w - - 0 1', moves: ['d5'] },
    ],
    neg: [
      { fen: 'k7/2p5/8/8/3P4/8/8/K7 w - - 0 1', moves: ['d5'] },
      { fen: 'k7/8/8/8/3P4/8/8/K7 w - - 0 1', moves: ['d5'], note: 'ya era pasado' },
    ],
  },
  'peon-septima': {
    pos: [
      { fen: 'k7/8/3P4/8/8/8/8/K7 w - - 0 1', moves: ['d7'] },
      { fen: 'k7/8/8/8/8/3p4/8/7K b - - 0 1', moves: ['d2'] },
    ],
    neg: [
      { fen: '4k3/8/3P4/8/8/8/8/K7 w - - 0 1', moves: ['d7+'], note: 'se pierde gratis' },
      { fen: 'k7/8/8/3P4/8/8/8/K7 w - - 0 1', moves: ['d6'] },
    ],
  },
  ahogado: {
    pos: [
      { fen: '7k/5K2/8/8/8/8/8/6Q1 w - - 0 1', moves: ['Qg6'], check: (e) => expect(e.targets).toEqual(['h8']) },
      { fen: 'K7/8/1q6/8/8/8/8/7k b - - 0 1', moves: ['Kh2'] },
    ],
    neg: [
      { fen: '7k/5K2/8/8/8/8/8/6Q1 w - - 0 1', moves: ['Qg7#'] },
      { fen: '7k/5K2/8/8/8/8/8/6Q1 w - - 0 1', moves: ['Qg5'] },
    ],
  },
  fianchetto: {
    pos: [
      { moves: seq('g3 e5 Bg2'), check: (e) => expect([e.actor, e.partner]).toEqual(['g2', 'g3']) },
      { moves: seq('e4 b6 d4 Bb7') },
    ],
    neg: [
      { moves: seq('g4 e5 Bg2') },
      { fen: 'rnbqkbnr/pppppppp/8/8/8/6P1/PPPPPP1P/RNBQKBNR w KQkq - 0 30', moves: ['Bg2'] },
    ],
  },
  'columna-abierta': {
    pos: [
      { fen: 'k7/p7/8/8/8/8/P7/R5K1 w - - 0 1', moves: ['Rd1'], check: (e) => expect(e.lines).toEqual([{ from: 'd1', to: 'd8' }]) },
      { fen: 'r3k3/p7/8/8/8/8/P7/4K3 b q - 0 1', moves: ['O-O-O'] },
    ],
    neg: [
      { fen: 'k7/p7/8/8/8/8/P2P4/R5K1 w - - 0 1', moves: ['Rd1'] },
      { fen: 'k7/8/8/8/8/8/8/R5K1 w - - 0 1', moves: ['Rd1'], note: 'ya venía de otra columna abierta' },
    ],
  },
  'torre-septima': {
    pos: [
      { fen: '6k1/p4ppp/8/8/8/8/8/3R2K1 w - - 0 1', moves: ['Rd7'] },
      { fen: '3r2k1/8/8/8/8/8/PPP5/6K1 b - - 0 1', moves: ['Rd2'] },
    ],
    neg: [
      { fen: '2k5/p4ppp/8/8/8/8/8/3R2K1 w - - 0 1', moves: ['Rd7'], note: 'se pierde' },
      { fen: '8/8/k7/8/8/8/8/3R2K1 w - - 0 1', moves: ['Rd7'], note: 'nada que atacar' },
    ],
  },
};

function lastStep(c: Case): Step {
  const steps = play(c.fen ?? S, c.moves);
  return steps[steps.length - 1];
}

describe('tactics: catálogo completo', () => {
  it('hay casos para los 50 ids', () => {
    expect(Object.keys(CASES).sort()).toEqual([...TACTIC_IDS].sort());
  });

  for (const id of TACTIC_IDS) {
    const spec = CASES[id];
    describe(id, () => {
      it(`≥ 2 positivos y ≥ 2 negativos`, () => {
        expect(spec.pos.length).toBeGreaterThanOrEqual(2);
        expect(spec.neg.length).toBeGreaterThanOrEqual(2);
      });
      spec.pos.forEach((c, i) => {
        it(`positivo ${i + 1}${c.note ? ` (${c.note})` : ''}: ${c.moves.slice(-1)[0]}`, () => {
          const step = lastStep(c);
          const e = eventOf(step, id);
          c.check?.(e, step);
        });
      });
      spec.neg.forEach((c, i) => {
        it(`negativo ${i + 1}${c.note ? ` (${c.note})` : ''}: ${c.moves.slice(-1)[0] ?? '—'}`, () => {
          if (c.moves.length === 0) return; // la posición inicial: no hay jugada que analizar
          const step = lastStep(c);
          expect(step.ids, `${step.move.san} en ${step.ctx.fenBefore}`).not.toContain(id);
        });
      });
    });
  }
});
