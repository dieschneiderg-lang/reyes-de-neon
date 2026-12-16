/**
 * Pruebas de propiedad: partidas aleatorias completas, con semilla fija (son deterministas).
 * chess.js se importa aquí solo como oráculo independiente para contrastar a `Rules`.
 */
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { START_FEN, moveToUci, opposite } from '../shared/types';
import type { EndReason, MoveInput, MoveRecord, Square } from '../shared/types';
import { listLegalMoves, listLegalMovesPublic, usesInternalGenerator } from './movelist';
import { isPremoveShape } from './premove';
import { Rules } from './rules';

/** Generador pseudoaleatorio pequeño y reproducible (mulberry32). */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Comprobación barata para los bucles calientes (cientos de miles de vueltas): `expect` ahí cuesta segundos. */
function must(condition: boolean, describeFailure: () => string): void {
  if (!condition) throw new Error(describeFailure());
}

function signature(moves: MoveInput[]): string {
  return moves.map(moveToUci).sort().join(' ');
}

function repetitionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

const GAMES = 200;
/** En estas partidas, además, cada jugada se contrasta con chess.js «a pelo». */
const ORACLE_GAMES = 30;
/** Margen muy amplio: la máquina de pruebas puede ir cargada. Sin carga tarda unos segundos. */
const TIMEOUT_MS = 600_000;

describe('movelist: el generador interno de chess.js', () => {
  it('está activo con la versión instalada (si falla tras actualizar chess.js, se está usando la API pública, más lenta)', () => {
    expect(usesInternalGenerator()).toBe(true);
  });

  it('da lo mismo que la API pública, también por casilla', () => {
    for (const fen of [
      START_FEN,
      'r3k2r/1P4P1/8/3pP3/8/8/8/R3K2R w KQkq d6 0 1',
      'r3k2r/8/8/8/3Pp3/8/1p4p1/R3K2R b KQkq d3 0 1',
      'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
      'R5k1/5ppp/8/8/8/8/8/4K3 b - - 0 1', // mate: ninguna
      '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', // ahogado: ninguna
    ]) {
      const chess = new Chess(fen);
      const all = listLegalMovesPublic(chess);
      expect(signature(listLegalMoves(chess)), fen).toBe(signature(all));
      for (const from of new Set(all.map((m) => m.from))) {
        expect(signature(listLegalMoves(chess, from)), `${fen} ${from}`).toBe(signature(listLegalMovesPublic(chess, from)));
      }
      expect(listLegalMoves(chess, 'e5' as Square).every((m) => m.from === 'e5')).toBe(true);
      expect(chess.fen()).toBe(new Chess(fen).fen());
    }
  });
});

describe('propiedad: partidas aleatorias completas', () => {
  it(
    `${GAMES} partidas hasta el final: sin excepciones, historial coherente y fromMoves(ucis) reproduce la posición`,
    () => {
      const random = prng(20261216);
      const reasons: Partial<Record<EndReason, number>> = {};
      let totalPlies = 0;
      let longest = 0;

      for (let game = 0; game < GAMES; game++) {
        const rules = new Rules();
        const oracle = game < ORACLE_GAMES ? new Chess() : null;
        const fens: string[] = [rules.fen()];
        let expectedTurn = rules.turn();
        let previous: MoveRecord | null = null;

        while (!rules.status().over) {
          const legal = rules.legalMoves();
          must(legal.length > 0, () => `sin jugadas legales y sin final en ${rules.fen()}`);

          // Todo lo legal tiene «forma» de premove: el filtro geométrico nunca descarta una jugada jugable.
          for (const m of legal) {
            const piece = rules.pieceAt(m.from);
            must(
              piece !== undefined && piece.color === expectedTurn && isPremoveShape(piece, m.from, m.to),
              () => `jugada legal con forma imposible: ${moveToUci(m)} en ${rules.fen()}`,
            );
          }

          if (oracle && rules.ply() % 5 === 0) {
            expect(signature(legal)).toBe(signature(listLegalMovesPublic(oracle)));
          }
          if (rules.ply() % 16 === 0) {
            // Las listas por casilla suman exactamente la lista completa.
            const bySquare = [...new Set(legal.map((m) => m.from))].flatMap((sq) => rules.legalMovesFrom(sq));
            expect(signature(bySquare)).toBe(signature(legal));
            // Y el FEN sobrevive a un viaje de ida y vuelta.
            expect(new Rules(rules.fen()).fen()).toBe(rules.fen());
          }

          const move = legal[Math.floor(random() * legal.length)];
          const fenBefore = rules.fen();
          const needs = rules.needsPromotion(move.from, move.to);
          const mover = rules.pieceAt(move.from);
          const record = rules.play(move);
          if (!record) throw new Error(`play() rechazó una jugada legal: ${moveToUci(move)} en ${fenBefore}`);
          const at = (): string => `${record.san} (${record.uci}) desde ${fenBefore}`;

          // El registro, entero y coherente.
          must(record.ply === rules.ply(), () => `ply: ${at()}`);
          must(record.color === expectedTurn, () => `color: ${at()}`);
          must(record.uci === moveToUci(move) && moveToUci(record) === record.uci, () => `uci: ${at()}`);
          must(record.fenAfter === rules.fen(), () => `fenAfter: ${at()}`);
          must(record.piece === mover?.type, () => `piece: ${at()}`);
          must((record.promotion !== undefined) === needs, () => `promotion: ${at()}`);
          must(record.isCheck === rules.inCheck(), () => `isCheck: ${at()}`);
          must(record.san.endsWith('#') === record.isCheckmate, () => `san y mate: ${at()}`);
          must(record.san.endsWith('+') === (record.isCheck && !record.isCheckmate), () => `san y jaque: ${at()}`);
          must((record.captured !== undefined) === (record.capturedSquare !== undefined), () => `captura: ${at()}`);
          must(record.san.includes('x') === (record.captured !== undefined), () => `san y captura: ${at()}`);
          must((record.castle !== null) === (record.rookMove !== undefined), () => `enroque: ${at()}`);
          must(record.san.startsWith('O-O') === (record.castle !== null), () => `san y enroque: ${at()}`);
          if (record.isEnPassant) {
            must(record.captured === 'p' && record.piece === 'p', () => `al paso, piezas: ${at()}`);
            must(record.capturedSquare === `${record.to[0]}${record.from[1]}`, () => `al paso, casilla: ${at()}`);
            must(record.capturedSquare !== record.to, () => `al paso, destino: ${at()}`);
            must(rules.pieceAt(record.capturedSquare as Square) === undefined, () => `al paso, peón sin retirar: ${at()}`);
          } else if (record.captured) {
            must(record.capturedSquare === record.to, () => `casilla de captura: ${at()}`);
          }
          if (record.rookMove) {
            const rook = rules.pieceAt(record.rookMove.to);
            must(rook?.type === 'r' && rook.color === record.color, () => `torre del enroque: ${at()}`);
            must(rules.pieceAt(record.rookMove.from) === undefined, () => `torre sin mover: ${at()}`);
          }
          const landed = rules.pieceAt(record.to);
          must(landed?.color === record.color && landed.type === (record.promotion ?? record.piece), () => `pieza en destino: ${at()}`);
          must(previous === null || previous.fenAfter === fenBefore, () => `cadena de FEN: ${at()}`);
          expectedTurn = opposite(expectedTurn);
          must(rules.turn() === expectedTurn, () => `turno: ${at()}`);
          previous = record;
          fens.push(record.fenAfter);

          if (oracle) {
            oracle.move(move);
            must(oracle.fen() === rules.fen(), () => `FEN distinto al de chess.js: ${at()}`);
            // chess.js cuenta las repeticiones con un criterio algo más estricto para la captura al paso,
            // así que nunca puede dar la partida por terminada antes que Rules.
            must(rules.status().over || !oracle.isGameOver(), () => `chess.js ve un final que Rules no: ${at()}`);
          }
        }

        // Fin de partida.
        const { result } = rules.status();
        if (!result) throw new Error('status().over sin resultado');
        reasons[result.reason] = (reasons[result.reason] ?? 0) + 1;
        expect(rules.legalMoves()).toEqual([]);
        expect(rules.play({ from: 'e2', to: 'e4' })).toBeNull();

        const history = rules.history();
        const ucis = rules.ucis();
        expect(history.length).toBe(rules.ply());
        expect(ucis).toEqual(history.map((r) => r.uci));
        expect(history.map((r) => r.ply)).toEqual(history.map((_, i) => i + 1));
        expect(history[history.length - 1].isCheckmate).toBe(result.reason === 'checkmate');
        expect(history.slice(0, -1).some((r) => r.isCheckmate)).toBe(false);

        // Las capturas del historial cuadran con captured() y con el material que queda en el tablero.
        const captured = rules.captured();
        expect(captured.w).toEqual(history.filter((r) => r.color === 'w' && r.captured).map((r) => r.captured));
        expect(captured.b).toEqual(history.filter((r) => r.color === 'b' && r.captured).map((r) => r.captured));
        expect(Object.keys(rules.position()).length).toBe(32 - captured.w.length - captured.b.length);

        // La partida se reconstruye desde sus jugadas, y también clonándola.
        const replayed = Rules.fromMoves(ucis);
        expect(replayed.fen()).toBe(rules.fen());
        expect(replayed.status()).toEqual(rules.status());
        expect(replayed.captured()).toEqual(captured);
        expect(replayed.materialBalance()).toBe(rules.materialBalance());
        expect(replayed.history()).toEqual(history);
        const clone = rules.clone();
        expect(clone.fen()).toBe(rules.fen());
        expect(clone.status()).toEqual(rules.status());
        expect(clone.ucis()).toEqual(ucis);

        // El motivo del final, contrastado por una vía independiente.
        switch (result.reason) {
          case 'checkmate':
            expect(result.winner).toBe(opposite(rules.turn()));
            expect(rules.inCheck()).toBe(true);
            if (oracle) expect(oracle.isCheckmate()).toBe(true);
            break;
          case 'stalemate':
            expect(result.winner).toBeNull();
            expect(rules.inCheck()).toBe(false);
            if (oracle) expect(oracle.isStalemate()).toBe(true);
            break;
          case 'insufficient':
            expect(result.winner).toBeNull();
            expect(rules.hasMatingMaterial('w') && rules.hasMatingMaterial('b')).toBe(false);
            if (oracle) expect(oracle.isInsufficientMaterial()).toBe(true);
            break;
          case 'threefold': {
            expect(result.winner).toBeNull();
            const key = repetitionKey(rules.fen());
            expect(fens.filter((f) => repetitionKey(f) === key).length).toBe(3);
            break;
          }
          case 'fifty-move':
            expect(result.winner).toBeNull();
            expect(Number(rules.fen().split(' ')[4])).toBe(100);
            if (oracle) expect(oracle.isDrawByFiftyMoves()).toBe(true);
            break;
          default:
            throw new Error(`Motivo de final inesperado en una partida sin reloj: ${result.reason}`);
        }

        totalPlies += rules.ply();
        longest = Math.max(longest, rules.ply());
      }

      // Con 200 partidas al azar salen todos los finales por reglas (la semilla es fija: esto no baila).
      expect(Object.values(reasons).reduce((a, b) => a + (b ?? 0), 0)).toBe(GAMES);
      for (const reason of ['checkmate', 'stalemate', 'insufficient', 'threefold', 'fifty-move'] as const) {
        expect(reasons[reason] ?? 0, `ninguna partida acabó por ${reason}`).toBeGreaterThan(0);
      }
      console.info(`[propiedad] ${GAMES} partidas, ${totalPlies} medias jugadas (la más larga, ${longest}):`, reasons);
    },
    TIMEOUT_MS,
  );
});
