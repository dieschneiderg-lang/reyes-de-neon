import { describe, expect, it } from 'vitest';
import { START_FEN } from '../shared/types';
import type { MoveInput, MoveRecord, Square } from '../shared/types';
import { Rules } from './rules';

/** Juega una lista de jugadas UCI y devuelve el último registro. Falla si alguna es ilegal. */
function playAll(rules: Rules, ucis: string[]): MoveRecord {
  let last: MoveRecord | null = null;
  for (const uci of ucis) {
    const move: MoveInput = { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square };
    if (uci.length === 5) move.promotion = uci[4] as MoveInput['promotion'];
    last = rules.play(move);
    expect(last, `la jugada ${uci} debería ser legal`).not.toBeNull();
  }
  return last as MoveRecord;
}

const CASTLE_FEN = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
const PROMO_FEN = '4k3/P6p/8/8/8/8/7P/4K3 w - - 0 1';

describe('Rules: posición y consultas básicas', () => {
  it('arranca en la posición inicial', () => {
    const r = new Rules();
    expect(r.fen()).toBe(START_FEN);
    expect(r.turn()).toBe('w');
    expect(r.ply()).toBe(0);
    expect(r.history()).toEqual([]);
    expect(r.ucis()).toEqual([]);
    expect(r.inCheck()).toBe(false);
    expect(r.status()).toEqual({ over: false, result: null });
    expect(r.legalMoves()).toHaveLength(20);
    expect(Object.keys(r.position())).toHaveLength(32);
    expect(r.position().e1).toEqual({ color: 'w', type: 'k' });
    expect(r.position().d8).toEqual({ color: 'b', type: 'q' });
    expect(r.position().e4).toBeUndefined();
    expect(r.pieceAt('g8')).toEqual({ color: 'b', type: 'n' });
    expect(r.pieceAt('e4')).toBeUndefined();
    expect(r.kingSquare('w')).toBe('e1');
    expect(r.kingSquare('b')).toBe('e8');
    expect(r.materialBalance()).toBe(0);
    expect(r.captured()).toEqual({ w: [], b: [] });
  });

  it('lista las jugadas legales por casilla, solo del bando que mueve', () => {
    const r = new Rules();
    expect(r.legalMovesFrom('g1')).toEqual([
      { from: 'g1', to: 'f3' },
      { from: 'g1', to: 'h3' },
    ]);
    expect(r.legalMovesFrom('e2')).toEqual([
      { from: 'e2', to: 'e3' },
      { from: 'e2', to: 'e4' },
    ]);
    expect(r.legalMovesFrom('e1')).toEqual([]); // rey encerrado
    expect(r.legalMovesFrom('e7')).toEqual([]); // no es su turno
    expect(r.legalMovesFrom('e4')).toEqual([]); // casilla vacía
    expect(r.isLegal({ from: 'e2', to: 'e4' })).toBe(true);
    expect(r.isLegal({ from: 'e2', to: 'e5' })).toBe(false);
    expect(r.isLegal({ from: 'e7', to: 'e5' })).toBe(false);
  });

  it('las listas que devuelve son copias: tocarlas no estropea nada', () => {
    const r = new Rules();
    const moves = r.legalMoves();
    moves.length = 0;
    r.legalMovesFrom('e2')[0].to = 'h8';
    r.position().e2 = { color: 'b', type: 'q' };
    r.captured().w.push('q');
    r.history().push({} as MoveRecord);
    expect(r.legalMoves()).toHaveLength(20);
    expect(r.legalMovesFrom('e2')[0]).toEqual({ from: 'e2', to: 'e3' });
    expect(r.pieceAt('e2')).toEqual({ color: 'w', type: 'p' });
    expect(r.captured().w).toEqual([]);
    expect(r.history()).toEqual([]);
  });

  it('rechaza sin romper las jugadas ilegales o mal formadas', () => {
    const r = new Rules();
    expect(r.play({ from: 'e2', to: 'e5' })).toBeNull();
    expect(r.play({ from: 'e7', to: 'e5' })).toBeNull();
    expect(r.play({ from: 'e4', to: 'e5' })).toBeNull();
    expect(r.play({ from: 'z9', to: 'e4' } as unknown as MoveInput)).toBeNull();
    expect(r.play({ from: 'e2' } as unknown as MoveInput)).toBeNull();
    expect(r.play(null as unknown as MoveInput)).toBeNull();
    // Una pieza de coronación que sobra hace ilegal la jugada: se exige la jugada exacta.
    expect(r.play({ from: 'e2', to: 'e4', promotion: 'q' })).toBeNull();
    expect(r.play({ from: 'e2', to: 'e4', promotion: 'k' } as unknown as MoveInput)).toBeNull();
    expect(r.fen()).toBe(START_FEN);
    expect(r.ply()).toBe(0);
  });

  it('lanza con un FEN no válido o imposible', () => {
    expect(() => new Rules('esto no es un fen')).toThrow(/FEN no válido/);
    expect(() => new Rules('8/8/8/8/8/8/8/4K3 w - - 0 1')).toThrow(/FEN no válido/); // falta un rey
    // Mueven blancas y el rey negro ya está en jaque: posición imposible.
    expect(() => new Rules('4k3/8/8/8/8/8/8/4R1K1 w - - 0 1')).toThrow(/no mueve está en jaque/);
  });
});

describe('Rules: MoveRecord de cada jugada especial', () => {
  it('jugada normal y captura normal', () => {
    const r = new Rules();
    expect(r.play({ from: 'e2', to: 'e4' })).toEqual({
      from: 'e2',
      to: 'e4',
      color: 'w',
      piece: 'p',
      san: 'e4',
      uci: 'e2e4',
      isEnPassant: false,
      castle: null,
      isCheck: false,
      isCheckmate: false,
      fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      ply: 1,
    });
    r.play({ from: 'd7', to: 'd5' });
    expect(r.play({ from: 'e4', to: 'd5' })).toEqual({
      from: 'e4',
      to: 'd5',
      color: 'w',
      piece: 'p',
      san: 'exd5',
      uci: 'e4d5',
      captured: 'p',
      capturedSquare: 'd5',
      isEnPassant: false,
      castle: null,
      isCheck: false,
      isCheckmate: false,
      fenAfter: 'rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2',
      ply: 3,
    });
  });

  it('enroque corto blanco y largo negro, con el movimiento de la torre', () => {
    const r = new Rules(CASTLE_FEN);
    expect(r.play({ from: 'e1', to: 'g1' })).toEqual({
      from: 'e1',
      to: 'g1',
      color: 'w',
      piece: 'k',
      san: 'O-O',
      uci: 'e1g1',
      isEnPassant: false,
      castle: 'k',
      rookMove: { from: 'h1', to: 'f1' },
      isCheck: false,
      isCheckmate: false,
      fenAfter: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R4RK1 b kq - 1 1',
      ply: 1,
    });
    expect(r.play({ from: 'e8', to: 'c8' })).toEqual({
      from: 'e8',
      to: 'c8',
      color: 'b',
      piece: 'k',
      san: 'O-O-O',
      uci: 'e8c8',
      isEnPassant: false,
      castle: 'q',
      rookMove: { from: 'a8', to: 'd8' },
      isCheck: false,
      isCheckmate: false,
      fenAfter: '2kr3r/pppppppp/8/8/8/8/PPPPPPPP/R4RK1 w - - 2 2',
      ply: 2,
    });
    expect(r.pieceAt('f1')).toEqual({ color: 'w', type: 'r' });
    expect(r.pieceAt('h1')).toBeUndefined();
    expect(r.pieceAt('d8')).toEqual({ color: 'b', type: 'r' });
    expect(r.kingSquare('w')).toBe('g1');
    expect(r.kingSquare('b')).toBe('c8');
  });

  it('enroque largo blanco y corto negro, con el movimiento de la torre', () => {
    const r = new Rules(CASTLE_FEN);
    expect(r.play({ from: 'e1', to: 'c1' })).toEqual({
      from: 'e1',
      to: 'c1',
      color: 'w',
      piece: 'k',
      san: 'O-O-O',
      uci: 'e1c1',
      isEnPassant: false,
      castle: 'q',
      rookMove: { from: 'a1', to: 'd1' },
      isCheck: false,
      isCheckmate: false,
      fenAfter: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/2KR3R b kq - 1 1',
      ply: 1,
    });
    expect(r.play({ from: 'e8', to: 'g8' })).toEqual({
      from: 'e8',
      to: 'g8',
      color: 'b',
      piece: 'k',
      san: 'O-O',
      uci: 'e8g8',
      isEnPassant: false,
      castle: 'k',
      rookMove: { from: 'h8', to: 'f8' },
      isCheck: false,
      isCheckmate: false,
      fenAfter: 'r4rk1/pppppppp/8/8/8/8/PPPPPPPP/2KR3R w - - 2 2',
      ply: 2,
    });
  });

  it('un enroque que da jaque lo marca', () => {
    // Al enrocar largo, la torre aparece en d1 y da jaque al rey de d8.
    const r = new Rules('3k4/8/8/8/8/8/8/R3K3 w Q - 0 1');
    const rec = r.play({ from: 'e1', to: 'c1' });
    expect(rec?.san).toBe('O-O-O+');
    expect(rec?.castle).toBe('q');
    expect(rec?.isCheck).toBe(true);
    expect(rec?.isCheckmate).toBe(false);
  });

  it('mover una torre no es enrocar: sin castle ni rookMove', () => {
    const r = new Rules(CASTLE_FEN);
    const rec = r.play({ from: 'h1', to: 'g1' });
    expect(rec?.castle).toBeNull();
    expect(rec).not.toHaveProperty('rookMove');
    // Y con la torre movida ya no se puede enrocar corto.
    r.play({ from: 'a7', to: 'a6' });
    r.play({ from: 'g1', to: 'h1' });
    r.play({ from: 'a6', to: 'a5' });
    expect(r.isLegal({ from: 'e1', to: 'g1' })).toBe(false);
    expect(r.isLegal({ from: 'e1', to: 'c1' })).toBe(true);
  });

  it('captura al paso de blancas: la pieza capturada no está en la casilla de destino', () => {
    const r = new Rules();
    playAll(r, ['e2e4', 'a7a6', 'e4e5', 'd7d5']);
    expect(r.fen()).toBe('rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3');
    expect(r.play({ from: 'e5', to: 'd6' })).toEqual({
      from: 'e5',
      to: 'd6',
      color: 'w',
      piece: 'p',
      san: 'exd6',
      uci: 'e5d6',
      captured: 'p',
      capturedSquare: 'd5',
      isEnPassant: true,
      castle: null,
      isCheck: false,
      isCheckmate: false,
      fenAfter: 'rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3',
      ply: 5,
    });
    expect(r.pieceAt('d5')).toBeUndefined();
    expect(r.pieceAt('d6')).toEqual({ color: 'w', type: 'p' });
    expect(r.captured()).toEqual({ w: ['p'], b: [] });
  });

  it('captura al paso de negras', () => {
    const r = new Rules();
    playAll(r, ['a2a3', 'e7e5', 'a3a4', 'e5e4', 'd2d4']);
    expect(r.play({ from: 'e4', to: 'd3' })).toEqual({
      from: 'e4',
      to: 'd3',
      color: 'b',
      piece: 'p',
      san: 'exd3',
      uci: 'e4d3',
      captured: 'p',
      capturedSquare: 'd4',
      isEnPassant: true,
      castle: null,
      isCheck: false,
      isCheckmate: false,
      fenAfter: 'rnbqkbnr/pppp1ppp/8/8/P7/3p4/1PP1PPPP/RNBQKBNR w KQkq - 0 4',
      ply: 6,
    });
    expect(r.pieceAt('d4')).toBeUndefined();
  });

  it('al paso solo vale en la jugada inmediata', () => {
    const r = new Rules();
    playAll(r, ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'h2h3', 'h7h6']);
    expect(r.isLegal({ from: 'e5', to: 'd6' })).toBe(false);
  });

  it('coronación a dama (con jaque)', () => {
    const r = new Rules(PROMO_FEN);
    expect(r.play({ from: 'a7', to: 'a8', promotion: 'q' })).toEqual({
      from: 'a7',
      to: 'a8',
      promotion: 'q',
      color: 'w',
      piece: 'p', // la pieza ANTES de coronar
      san: 'a8=Q+',
      uci: 'a7a8q',
      isEnPassant: false,
      castle: null,
      isCheck: true,
      isCheckmate: false,
      fenAfter: 'Q3k3/7p/8/8/8/8/7P/4K3 b - - 0 1',
      ply: 1,
    });
    expect(r.pieceAt('a8')).toEqual({ color: 'w', type: 'q' });
    expect(r.materialBalance()).toBe(9);
  });

  it('subpromoción a caballo, alfil y torre', () => {
    const knight = new Rules(PROMO_FEN).play({ from: 'a7', to: 'a8', promotion: 'n' });
    expect(knight).toEqual({
      from: 'a7',
      to: 'a8',
      promotion: 'n',
      color: 'w',
      piece: 'p',
      san: 'a8=N',
      uci: 'a7a8n',
      isEnPassant: false,
      castle: null,
      isCheck: false,
      isCheckmate: false,
      fenAfter: 'N3k3/7p/8/8/8/8/7P/4K3 b - - 0 1',
      ply: 1,
    });
    const bishop = new Rules(PROMO_FEN).play({ from: 'a7', to: 'a8', promotion: 'b' });
    expect(bishop?.san).toBe('a8=B');
    expect(bishop?.uci).toBe('a7a8b');
    expect(bishop?.isCheck).toBe(false);
    const rook = new Rules(PROMO_FEN).play({ from: 'a7', to: 'a8', promotion: 'r' });
    expect(rook?.san).toBe('a8=R+');
    expect(rook?.uci).toBe('a7a8r');
    expect(rook?.isCheck).toBe(true);
    expect(rook?.fenAfter).toBe('R3k3/7p/8/8/8/8/7P/4K3 b - - 0 1');
  });

  it('coronación con captura, a dama y con subpromoción', () => {
    const fen = '1r2k3/P6p/8/8/8/8/7P/4K3 w - - 0 1';
    expect(new Rules(fen).play({ from: 'a7', to: 'b8', promotion: 'r' })).toEqual({
      from: 'a7',
      to: 'b8',
      promotion: 'r',
      color: 'w',
      piece: 'p',
      san: 'axb8=R+',
      uci: 'a7b8r',
      captured: 'r',
      capturedSquare: 'b8',
      isEnPassant: false,
      castle: null,
      isCheck: true,
      isCheckmate: false,
      fenAfter: '1R2k3/7p/8/8/8/8/7P/4K3 b - - 0 1',
      ply: 1,
    });
    const r = new Rules(fen);
    const queen = r.play({ from: 'a7', to: 'b8', promotion: 'q' });
    expect(queen?.san).toBe('axb8=Q+');
    expect(queen?.captured).toBe('r');
    expect(r.captured()).toEqual({ w: ['r'], b: [] });
    // 9 (dama nueva) − 0 = material: blancas D+P, negras P.
    expect(r.materialBalance()).toBe(9);
  });

  it('coronaciones de negras, con y sin captura', () => {
    const quiet = new Rules('4k3/7p/8/8/8/8/p6P/4K3 b - - 0 1').play({ from: 'a2', to: 'a1', promotion: 'q' });
    expect(quiet).toEqual({
      from: 'a2',
      to: 'a1',
      promotion: 'q',
      color: 'b',
      piece: 'p',
      san: 'a1=Q+',
      uci: 'a2a1q',
      isEnPassant: false,
      castle: null,
      isCheck: true,
      isCheckmate: false,
      fenAfter: '4k3/7p/8/8/8/8/7P/q3K3 w - - 0 2',
      ply: 1,
    });
    const capture = new Rules('4k3/7p/8/8/8/8/p6P/1N2K3 b - - 0 1').play({ from: 'a2', to: 'b1', promotion: 'n' });
    expect(capture).toEqual({
      from: 'a2',
      to: 'b1',
      promotion: 'n',
      color: 'b',
      piece: 'p',
      san: 'axb1=N',
      uci: 'a2b1n',
      captured: 'n',
      capturedSquare: 'b1',
      isEnPassant: false,
      castle: null,
      isCheck: false,
      isCheckmate: false,
      fenAfter: '4k3/7p/8/8/8/8/7P/1n2K3 w - - 0 2',
      ply: 1,
    });
  });

  it('coronar dando mate, también con subpromoción', () => {
    const fen = '7k/4P1pp/8/8/8/8/8/4K3 w - - 0 1';
    const queen = new Rules(fen);
    const q = queen.play({ from: 'e7', to: 'e8', promotion: 'q' });
    expect(q?.san).toBe('e8=Q#');
    expect(q?.isCheck).toBe(true);
    expect(q?.isCheckmate).toBe(true);
    expect(queen.status()).toEqual({ over: true, result: { winner: 'w', reason: 'checkmate' } });
    const rook = new Rules(fen).play({ from: 'e7', to: 'e8', promotion: 'r' });
    expect(rook?.san).toBe('e8=R#');
    expect(rook?.isCheckmate).toBe(true);
    const knight = new Rules(fen).play({ from: 'e7', to: 'e8', promotion: 'n' });
    expect(knight?.san).toBe('e8=N');
    expect(knight?.isCheckmate).toBe(false);
  });

  it('jaque sin mate', () => {
    const r = new Rules();
    const rec = playAll(r, ['e2e4', 'f7f5', 'd1h5']);
    expect(rec).toEqual({
      from: 'd1',
      to: 'h5',
      color: 'w',
      piece: 'q',
      san: 'Qh5+',
      uci: 'd1h5',
      isEnPassant: false,
      castle: null,
      isCheck: true,
      isCheckmate: false,
      fenAfter: 'rnbqkbnr/ppppp1pp/8/5p1Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2',
      ply: 3,
    });
    expect(r.inCheck()).toBe(true);
    expect(r.turn()).toBe('b');
    expect(r.kingSquare('b')).toBe('e8');
    // En jaque solo vale lo que lo resuelve: aquí, tapar con g6.
    expect(r.legalMoves()).toEqual([{ from: 'g7', to: 'g6' }]);
    expect(r.status().over).toBe(false);
  });

  it('jaque mate', () => {
    const r = new Rules();
    const rec = playAll(r, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(rec).toEqual({
      from: 'd8',
      to: 'h4',
      color: 'b',
      piece: 'q',
      san: 'Qh4#',
      uci: 'd8h4',
      isEnPassant: false,
      castle: null,
      isCheck: true,
      isCheckmate: true,
      fenAfter: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3',
      ply: 4,
    });
    expect(r.inCheck()).toBe(true);
    expect(r.status()).toEqual({ over: true, result: { winner: 'b', reason: 'checkmate' } });
    expect(r.legalMoves()).toEqual([]);
    expect(r.play({ from: 'a2', to: 'a3' })).toBeNull();
  });

  it('los registros son inmutables y son los mismos objetos que guarda el historial', () => {
    const r = new Rules(CASTLE_FEN);
    const rec = r.play({ from: 'e1', to: 'g1' }) as MoveRecord;
    expect(Object.isFrozen(rec)).toBe(true);
    expect(Object.isFrozen(rec.rookMove)).toBe(true);
    expect(r.history()[0]).toBe(rec);
    expect(() => {
      (rec as { san: string }).san = 'trampa';
    }).toThrow(TypeError);
    expect(r.history()[0].san).toBe('O-O');
  });
});

describe('Rules: needsPromotion', () => {
  it('true solo para un peón que llega a la última fila con jugada legal', () => {
    const r = new Rules('1r2k3/P6p/8/8/8/8/7P/4K3 w - - 0 1');
    expect(r.needsPromotion('a7', 'a8')).toBe(true);
    expect(r.needsPromotion('a7', 'b8')).toBe(true); // capturando
    expect(r.needsPromotion('a7', 'c8')).toBe(false); // un peón no llega ahí
    expect(r.needsPromotion('h2', 'h3')).toBe(false); // peón que no corona
    expect(r.needsPromotion('e1', 'e2')).toBe(false); // no es un peón
    expect(r.needsPromotion('h7', 'h8')).toBe(false); // peón negro, y no le toca
  });

  it('false si el peón está bloqueado o no es el turno de ese bando', () => {
    const blocked = new Rules('r3k3/P6p/8/8/8/8/7P/4K3 w - - 0 1');
    expect(blocked.needsPromotion('a7', 'a8')).toBe(false);
    const notMyTurn = new Rules('4k3/P6p/8/8/8/8/7P/4K3 b - - 0 1');
    expect(notMyTurn.needsPromotion('a7', 'a8')).toBe(false);
  });

  it('las coronaciones aparecen una vez por pieza, y sin pieza la jugada no vale', () => {
    const r = new Rules('1r2k3/P6p/8/8/8/8/7P/4K3 w - - 0 1');
    expect(r.legalMovesFrom('a7')).toEqual([
      { from: 'a7', to: 'a8', promotion: 'q' },
      { from: 'a7', to: 'a8', promotion: 'r' },
      { from: 'a7', to: 'a8', promotion: 'b' },
      { from: 'a7', to: 'a8', promotion: 'n' },
      { from: 'a7', to: 'b8', promotion: 'q' },
      { from: 'a7', to: 'b8', promotion: 'r' },
      { from: 'a7', to: 'b8', promotion: 'b' },
      { from: 'a7', to: 'b8', promotion: 'n' },
    ]);
    expect(r.isLegal({ from: 'a7', to: 'a8' })).toBe(false);
    expect(r.play({ from: 'a7', to: 'a8' })).toBeNull();
    expect(r.play({ from: 'a7', to: 'a8', promotion: 'k' } as unknown as MoveInput)).toBeNull();
    expect(r.ply()).toBe(0);
  });
});

describe('Rules: fromMoves, historial y clone', () => {
  it('reconstruye una partida desde sus jugadas UCI', () => {
    const r = Rules.fromMoves(['e2e4', 'e7e5', 'g1f3']);
    expect(r.fen()).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2');
    expect(r.ply()).toBe(3);
    expect(r.ucis()).toEqual(['e2e4', 'e7e5', 'g1f3']);
    expect(r.history().map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3']);
    expect(r.history().map((m) => m.ply)).toEqual([1, 2, 3]);
    expect(r.history().map((m) => m.color)).toEqual(['w', 'b', 'w']);
  });

  it('admite una posición inicial distinta y coronaciones en UCI', () => {
    const r = Rules.fromMoves(['a7a8n', 'e8d8'], PROMO_FEN);
    expect(r.fen()).toBe('N2k4/7p/8/8/8/8/7P/4K3 w - - 1 2');
    expect(r.history()[0].promotion).toBe('n');
    expect(r.ply()).toBe(2);
  });

  it('lanza si alguna jugada es ilegal o no es UCI', () => {
    expect(() => Rules.fromMoves(['e2e4', 'e2e4'])).toThrow(/posición 2.*e2e4/);
    expect(() => Rules.fromMoves(['e2e4', 'e7e5', 'patata'])).toThrow(/posición 3.*patata/);
    expect(() => Rules.fromMoves(['a7a8'], PROMO_FEN)).toThrow(/posición 1/); // falta la pieza
    // No se puede seguir jugando después del mate.
    expect(() => Rules.fromMoves(['f2f3', 'e7e5', 'g2g4', 'd8h4', 'a2a3'])).toThrow(/posición 5/);
  });

  it('captured y materialBalance siguen la partida', () => {
    const r = new Rules();
    playAll(r, ['e2e4', 'd7d5', 'e4d5', 'd8d5']);
    expect(r.captured()).toEqual({ w: ['p'], b: ['p'] });
    expect(r.materialBalance()).toBe(0);
    playAll(r, ['b1c3', 'd5a2']);
    expect(r.captured()).toEqual({ w: ['p'], b: ['p', 'p'] });
    expect(r.materialBalance()).toBe(-1);
    playAll(r, ['a1a2']);
    expect(r.captured()).toEqual({ w: ['p', 'q'], b: ['p', 'p'] });
    expect(r.materialBalance()).toBe(8);
    expect(r.pieceAt('a2')).toEqual({ color: 'w', type: 'r' });
    expect(r.pieceAt('a1')).toBeUndefined();
  });

  it('clone es independiente y conserva historial, capturas y repeticiones', () => {
    const r = new Rules();
    playAll(r, ['e2e4', 'd7d5', 'e4d5']);
    const c = r.clone();
    expect(c.fen()).toBe(r.fen());
    expect(c.history()).toEqual(r.history());
    expect(c.ucis()).toEqual(['e2e4', 'd7d5', 'e4d5']);
    expect(c.captured()).toEqual({ w: ['p'], b: [] });
    expect(c.ply()).toBe(3);
    c.play({ from: 'd8', to: 'd5' });
    expect(c.ply()).toBe(4);
    expect(c.history()[3].ply).toBe(4);
    expect(r.ply()).toBe(3);
    expect(r.pieceAt('d8')).toEqual({ color: 'b', type: 'q' });
    expect(r.captured()).toEqual({ w: ['p'], b: [] });
    expect(Rules.fromMoves(c.ucis()).fen()).toBe(c.fen());
  });

  it('clone arrastra el recuento de repeticiones', () => {
    const r = new Rules();
    // La posición inicial ya se ha visto dos veces.
    playAll(r, ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1']);
    expect(r.status().over).toBe(false);
    const c = r.clone();
    expect(c.status().over).toBe(false);
    c.play({ from: 'f6', to: 'g8' });
    expect(c.status()).toEqual({ over: true, result: { winner: null, reason: 'threefold' } });
    expect(r.status().over).toBe(false);
    // Y el clon de una partida terminada sigue terminada.
    expect(c.clone().status()).toEqual({ over: true, result: { winner: null, reason: 'threefold' } });
    expect(c.clone().legalMoves()).toEqual([]);
  });
});

describe('Rules: finales', () => {
  it('jaque mate', () => {
    const r = new Rules('R5k1/5ppp/8/8/8/8/8/4K3 b - - 0 1');
    expect(r.status()).toEqual({ over: true, result: { winner: 'w', reason: 'checkmate' } });
    expect(r.inCheck()).toBe(true);
    expect(r.legalMoves()).toEqual([]);
  });

  it('ahogado', () => {
    const r = new Rules('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    expect(r.status()).toEqual({ over: true, result: { winner: null, reason: 'stalemate' } });
    expect(r.inCheck()).toBe(false);
    expect(r.legalMoves()).toEqual([]);
  });

  it('ahogado al que se llega jugando', () => {
    const r = new Rules('7k/8/6K1/8/8/8/5Q2/8 w - - 0 1');
    const rec = r.play({ from: 'f2', to: 'f7' });
    expect(rec?.isCheck).toBe(false);
    expect(rec?.isCheckmate).toBe(false);
    expect(r.status()).toEqual({ over: true, result: { winner: null, reason: 'stalemate' } });
  });

  it('material insuficiente', () => {
    for (const fen of [
      '8/8/4k3/8/8/8/4K3/8 w - - 0 1', // rey contra rey
      '8/8/4k3/8/8/2B5/4K3/8 w - - 0 1', // rey y alfil contra rey
      '8/8/4k3/8/8/2N5/4K3/8 b - - 0 1', // rey y caballo contra rey
      '8/8/3bk3/8/8/2B5/4K3/8 w - - 0 1', // alfiles del mismo color (c3 y d6, oscuras)
    ]) {
      const r = new Rules(fen);
      expect(r.status(), fen).toEqual({ over: true, result: { winner: null, reason: 'insufficient' } });
      expect(r.legalMoves(), fen).toEqual([]);
    }
    // Con alfiles de distinto color o con dos caballos todavía hay partida.
    expect(new Rules('8/8/4k3/5b2/8/2B5/4K3/8 w - - 0 1').status().over).toBe(false);
    expect(new Rules('8/8/4k3/8/8/2NN4/4K3/8 w - - 0 1').status().over).toBe(false);
  });

  it('material insuficiente al que se llega capturando', () => {
    const r = new Rules('8/8/8/4k3/8/8/4p3/4K3 w - - 0 1');
    expect(r.status().over).toBe(false);
    const rec = r.play({ from: 'e1', to: 'e2' });
    expect(rec?.captured).toBe('p');
    expect(r.status()).toEqual({ over: true, result: { winner: null, reason: 'insufficient' } });
  });

  it('triple repetición', () => {
    const r = new Rules();
    playAll(r, ['g1f3', 'g8f6', 'f3g1', 'f6g8']); // segunda vez
    expect(r.status().over).toBe(false);
    playAll(r, ['g1f3', 'g8f6', 'f3g1']);
    expect(r.status().over).toBe(false);
    playAll(r, ['f6g8']); // tercera vez
    expect(r.status()).toEqual({ over: true, result: { winner: null, reason: 'threefold' } });
    expect(r.fen()).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 8 5');
    expect(r.legalMoves()).toEqual([]);
    expect(r.play({ from: 'e2', to: 'e4' })).toBeNull();
  });

  it('la misma colocación con otros derechos de enroque NO es la misma posición', () => {
    const r = new Rules(CASTLE_FEN);
    const lap = ['h1g1', 'h8g8', 'g1h1', 'g8h8'];
    // Tras cada vuelta las piezas vuelven a su sitio, pero desde la primera ya no se puede enrocar corto:
    // la posición inicial (con todos los enroques) solo se ha visto una vez, no tres.
    playAll(r, lap);
    expect(r.fen()).toBe('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w Qq - 4 3');
    playAll(r, lap);
    expect(r.ply()).toBe(8);
    expect(r.status().over).toBe(false);
    // La primera posición que sí se repite tres veces (torres en g1 y g8, sin enroque corto) llega en la jugada 10.
    playAll(r, ['h1g1']);
    expect(r.status().over).toBe(false);
    playAll(r, ['h8g8']);
    expect(r.status()).toEqual({ over: true, result: { winner: null, reason: 'threefold' } });
    expect(r.ply()).toBe(10);
  });

  it('regla de las 50 jugadas', () => {
    const r = new Rules('8/8/4k3/8/8/8/R3K3/8 w - - 99 80');
    expect(r.status().over).toBe(false);
    r.play({ from: 'a2', to: 'a3' });
    expect(r.fen()).toBe('8/8/4k3/8/8/R7/4K3/8 b - - 100 80');
    expect(r.status()).toEqual({ over: true, result: { winner: null, reason: 'fifty-move' } });
    expect(r.legalMoves()).toEqual([]);
    // Un FEN que ya llega con el contador cumplido está terminado de entrada.
    expect(new Rules('8/8/4k3/8/8/R7/4K3/8 b - - 100 80').status().result?.reason).toBe('fifty-move');
  });

  it('un avance de peón pone a cero el contador de las 50 jugadas', () => {
    const r = new Rules('8/8/4k3/8/8/8/R3K2P/8 w - - 99 80');
    r.play({ from: 'h2', to: 'h3' });
    expect(r.status().over).toBe(false);
    expect(r.fen()).toBe('8/8/4k3/8/8/7P/R3K3/8 b - - 0 80');
  });

  it('el mate manda sobre las 50 jugadas', () => {
    const r = new Rules('7k/8/6K1/8/8/8/8/R7 w - - 99 80');
    const rec = r.play({ from: 'a1', to: 'a8' });
    expect(rec?.san).toBe('Ra8#');
    expect(r.status()).toEqual({ over: true, result: { winner: 'w', reason: 'checkmate' } });
  });

  it('status devuelve copias', () => {
    const r = new Rules('R5k1/5ppp/8/8/8/8/8/4K3 b - - 0 1');
    const s = r.status();
    (s.result as { winner: string | null }).winner = null;
    expect(r.status().result).toEqual({ winner: 'w', reason: 'checkmate' });
  });
});

describe('Rules: hasMatingMaterial', () => {
  const cases: Array<[string, string, boolean, boolean]> = [
    ['rey contra rey', '4k3/8/8/8/8/8/8/4K3 w - - 0 1', false, false],
    ['rey y caballo', '4k3/8/8/8/8/8/8/4KN2 w - - 0 1', false, false],
    ['rey y alfil', '4k3/8/8/8/8/8/8/4KB2 w - - 0 1', false, false],
    ['rey y dos caballos', '4k3/8/8/8/8/8/8/3NKN2 w - - 0 1', true, false],
    ['rey, alfil y caballo', '4k3/8/8/8/8/8/8/3BKN2 w - - 0 1', true, false],
    ['dos alfiles de distinto color', '4k3/8/8/8/8/8/8/2B1KB2 w - - 0 1', true, false],
    ['dos alfiles del mismo color', '4k3/8/8/8/8/4B3/8/2B1K3 w - - 0 1', false, false],
    ['tres alfiles del mismo color', '4k3/8/8/6B1/8/4B3/8/2B1K3 w - - 0 1', false, false],
    ['rey y peón', '4k3/8/8/8/8/8/P7/4K3 w - - 0 1', true, false],
    ['rey y torre', '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', true, false],
    ['rey y dama', '4k3/8/8/8/8/8/8/3QK3 w - - 0 1', true, false],
    ['negras con caballo, blancas con torre', '4k1n1/8/8/8/8/8/8/R3K3 w - - 0 1', true, false],
    ['negras con alfil, blancas solas', '4kb2/8/8/8/8/8/8/4K3 w - - 0 1', false, false],
    ['negras con peón, blancas con caballo', '4k3/p7/8/8/8/8/8/4KN2 w - - 0 1', false, true],
    ['negras con dama', '3qk3/8/8/8/8/8/8/4K3 w - - 0 1', false, true],
    ['negras con dos alfiles de distinto color', '2b1kb2/8/8/8/8/8/8/4K3 w - - 0 1', false, true],
    ['posición inicial', START_FEN, true, true],
  ];
  for (const [name, fen, white, black] of cases) {
    it(name, () => {
      const r = new Rules(fen);
      expect(r.hasMatingMaterial('w')).toBe(white);
      expect(r.hasMatingMaterial('b')).toBe(black);
    });
  }
});
