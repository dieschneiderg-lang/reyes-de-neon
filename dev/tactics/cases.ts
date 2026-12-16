/**
 * Casos reales «posición + jugada» de las 50 tácticas (solo desarrollo), sacados de los positivos de
 * src/tactics/catalog.test.ts. Cada caso es una posición de partida (FEN, por defecto la inicial) y
 * una secuencia de jugadas; la que cuenta es la ÚLTIMA (las anteriores dan el historial, p. ej. al
 * jaque perpetuo o al molino). `resolveCase` la juega con chess.js y ejecuta detectTactics.
 *
 * Comprobación: `npx vitest run --config dev/tactics/vitest.config.ts` (cases.test.ts) verifica que
 * cada caso produce su táctica.
 */
import { TACTIC_IDS, type TacticEvent, type TacticId } from '../../src/shared/tactics';
import type { MoveRecord } from '../../src/shared/types';
import { GAMES, play, seq } from '../../src/tactics/testkit';

export interface TacticCase {
  /** Posición de partida (por defecto, la inicial). */
  fen?: string;
  /** Jugadas (SAN o UCI); la última es la que produce la táctica. */
  moves: string[];
  note?: string;
}

const OPERA = seq(GAMES.opera);
const TORRE_LASKER = seq(GAMES.torreLasker).slice(0, 57);
const upTo = (moves: string[], san: string): string[] => moves.slice(0, moves.indexOf(san) + 1);
const PERPETUAL = ['Kg2', 'Qe4+', 'Kg1', 'Qe1+', 'Kg2', 'Qe4+', 'Kg1', 'Qe1+'];
const CASTLES = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';

export const CASES: Record<TacticId, TacticCase> = {
  'enroque-corto': { fen: CASTLES, moves: ['O-O'] },
  'enroque-largo': { fen: CASTLES, moves: ['O-O-O'] },
  'al-paso': { moves: seq('e4 Nf6 e5 d5 exd6') },
  coronacion: { fen: '8/P7/8/8/8/8/k7/4K3 w - - 0 1', moves: ['a8=Q'] },
  subpromocion: { fen: '8/P7/8/8/8/8/k7/4K3 w - - 0 1', moves: ['a8=N'] },
  jaque: { fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', moves: ['Ra8+'] },
  'jaque-doble': { fen: '4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', moves: ['Nf6+'] },
  'jaque-descubierto': { fen: '4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', moves: ['Nc5+'] },
  'jaque-cruzado': { fen: '2k5/8/8/8/1b6/8/8/2Q1K3 w - - 0 1', moves: ['Qc3+'] },
  'jaque-intermedio': { fen: 'k7/8/8/3r4/8/8/3R4/3QK3 b - - 0 1', moves: ['Rxd2', 'Qa4+'] },
  'jaque-perpetuo': { fen: 'k7/8/8/8/8/8/8/4q1K1 w - - 0 1', moves: PERPETUAL },
  mate: { fen: '6k1/8/6K1/8/8/8/8/R7 w - - 0 1', moves: ['Ra8#'] },
  'mate-pasillo': { fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', moves: ['Ra8#'] },
  'mate-coz': { fen: '6rk/6pp/7N/8/8/8/8/6K1 w - - 0 1', moves: ['Nf7#'] },
  'mate-pastor': { moves: seq('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#') },
  'mate-loco': { moves: seq('f3 e5 g4 Qh4#') },
  'mate-beso': { fen: '7k/8/6K1/8/8/8/1Q6/8 w - - 0 1', moves: ['Qg7#'] },
  'mate-charreteras': { fen: '3rkr2/8/8/8/8/8/Q7/4K3 w - - 0 1', moves: ['Qe6#'] },
  'mate-escalera': { fen: '6k1/R7/8/8/8/8/8/1R4K1 w - - 0 1', moves: ['Rb8#'] },
  'mate-peon': { fen: '7k/5K2/6P1/8/8/8/8/1B6 w - - 0 1', moves: ['g7#'] },
  tenedor: { fen: '1r3r1k/8/8/2N5/8/8/8/6K1 w - - 0 1', moves: ['Nd7'] },
  'ataque-doble': { fen: 'k7/7r/8/1n6/8/8/8/3Q2K1 w - - 0 1', moves: ['Qd3'] },
  tridente: { fen: '2r1r2k/5q2/8/8/2N5/8/8/6K1 w - - 0 1', moves: ['Nd6'] },
  'ataque-cuadruple': { fen: '3k4/1n5n/8/8/b6b/8/8/4Q1K1 w - - 0 1', moves: ['Qe4'] },
  'tenedor-real': { fen: '4k3/8/8/1q1N4/8/8/8/6K1 w - - 0 1', moves: ['Nc7+'] },
  'tenedor-familiar': { fen: '3q4/2r3k1/8/8/3N4/8/8/6K1 w - - 0 1', moves: ['Ne6+'] },
  'ataque-descubierto': { fen: 'k7/8/8/4n3/8/4B3/8/4R1K1 w - - 0 1', moves: ['Bd2'] },
  'clavada-absoluta': { moves: seq('e4 e5 Nf3 Nc6 d4 d6 Bb5') },
  'clavada-relativa': { moves: seq('d4 Nf6 Nf3 e6 Bg5') },
  pincho: { fen: 'q3k3/8/8/8/8/8/8/6KR w - - 0 1', moves: ['Rh8+'] },
  'rayos-x': { moves: seq('e4 e5 Bc4 Nc6 Qh5') },
  bateria: { fen: 'k7/8/8/8/8/8/5R2/3R2K1 w - - 0 1', moves: ['Rfd2'] },
  interferencia: { fen: '3r4/5N1k/8/4P3/3n4/8/8/3R2K1 w - - 0 1', moves: ['Nd6'] },
  'pieza-colgada': { fen: 'k7/8/8/3n4/8/8/8/3R2K1 w - - 0 1', moves: ['Rxd5'] },
  'ganar-calidad': { fen: '1k6/8/4p3/3r4/8/2N5/8/6K1 w - - 0 1', moves: ['Nxd5'] },
  cambio: { fen: '1k6/8/4p3/3r4/8/8/8/3R2K1 w - - 0 1', moves: ['Rxd5'] },
  sacrificio: { fen: 'r1bq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 0 8', moves: ['Bxh7+'], note: 'regalo griego' },
  'sacrificio-dama': { moves: upTo(OPERA, 'Qb8+'), note: 'Morphy, la Ópera (1858)' },
  'eliminar-defensor': { fen: 'k7/3n4/8/1B2b3/8/8/8/4R1K1 w - - 0 1', moves: ['Bxd7'] },
  'pieza-atrapada': { fen: 'r3k3/Bpp5/8/8/8/8/8/4K3 b - - 0 1', moves: ['b6'] },
  sobrecarga: { fen: 'k7/8/4q3/3n4/6b1/8/8/3R1NK1 w - - 0 1', moves: ['Nh2'] },
  desviacion: { fen: '7k/r2q4/8/8/2B5/8/8/R5K1 w - - 0 1', moves: ['Be6'] },
  atraccion: { fen: '4k3/3qp3/8/8/2B3N1/8/8/6K1 w - - 0 1', moves: ['Bf7+'] },
  molino: { moves: TORRE_LASKER, note: 'Torre – Lasker (1925)' },
  'peon-pasado': { fen: 'k7/8/8/3p4/4P3/8/8/K7 w - - 0 1', moves: ['exd5'] },
  'peon-septima': { fen: 'k7/8/3P4/8/8/8/8/K7 w - - 0 1', moves: ['d7'] },
  ahogado: { fen: '7k/5K2/8/8/8/8/8/6Q1 w - - 0 1', moves: ['Qg6'] },
  fianchetto: { moves: seq('g3 e5 Bg2') },
  'columna-abierta': { fen: 'k7/p7/8/8/8/8/P7/R5K1 w - - 0 1', moves: ['Rd1'] },
  'torre-septima': { fen: '6k1/p4ppp/8/8/8/8/8/3R2K1 w - - 0 1', moves: ['Rd7'] },
};

/** Casos extra con VARIAS tácticas a la vez (para la política de cartel). */
export const COMBOS: Record<string, TacticCase> = {
  opera: { moves: upTo(OPERA, 'Qb8+'), note: 'Ópera 16.Qb8+: sacrificio de dama, desviación y jaque' },
  // Pedidos por los agentes de cada grupo (dos tácticas del grupo en la misma jugada).
  'clavada-bateria': { fen: '2k5/r7/np3P2/p1bQ1b2/P4Q2/4P3/1p5P/2B1R1K1 w - - 0 36', moves: ['Qfc4'], note: 'Qfc4: clavada absoluta + batería' },
  'descubierto-doble': { fen: 'rnb1k1nr/p5p1/4p3/1pbp1p1p/7P/1P1P4/3BPPP1/qN1QKBNR w Kkq - 0 12', moves: ['Nc3'], note: 'Nc3: ataque descubierto + ataque doble' },
  'enroque-jaque': { fen: '5k2/8/8/8/8/8/8/4K2R w K - 0 1', moves: ['O-O'], note: 'O-O+: enroque con jaque de la torre' },
  'subpromo-jaque': { fen: '4k3/8/8/8/8/8/1p6/4K3 b - - 0 1', moves: ['b1=R'], note: 'b1=R+: subpromoción con jaque' },
  // (Mate + sacrificio de dama en una misma jugada no puede darse: tras un mate nadie acepta el
  // sacrificio. El combo de mates es mate del pasillo + coronación.)
  'mate-coronacion': { fen: '6k1/P4ppp/8/8/8/8/8/6K1 w - - 0 1', moves: ['a8=Q#'], note: 'a8=Q#: mate del pasillo al coronar' },
};

export interface ResolvedCase {
  /** Posición justo antes de la jugada que cuenta. */
  fenBefore: string;
  record: MoveRecord;
  /** Lo que detecta src/tactics en esa jugada (por intensidad). */
  events: TacticEvent[];
}

/** Juega el caso y devuelve la última jugada con sus tácticas detectadas. */
export function resolveCase(c: TacticCase): ResolvedCase {
  const steps = play(c.fen ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', c.moves);
  const last = steps[steps.length - 1];
  return { fenBefore: last.ctx.fenBefore, record: last.move, events: last.events };
}

export const CASE_IDS: readonly TacticId[] = TACTIC_IDS;
