/**
 * Partida de ejemplo para la página de pruebas y para los tests de la arena: capturas de los seis
 * tipos de pieza, enroques de los dos bandos, captura al paso, coronación, jaques y mate.
 * Usa chess.js para generar MoveRecord reales (solo en dev/: la arena no conoce las reglas).
 * `node dev/stage/make-fixture.mjs` la vuelca a src/stage/play/fixtures/sample-game.json.
 */
import { Chess, type Move } from 'chess.js';
import type { MoveRecord, PieceType, PromotionPiece, Square } from '../../src/shared/types';

export const SAMPLE_SANS: readonly string[] = (
  'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 Bf5 Bc4 e6 O-O Bb4 Bd2 Bxc3 Bxc3 Qb6 Ne5 O-O Nxf7 Rxf7 ' +
  'Bxe6 Bxe6 Re1 Nc6 Rxe6 Qxb2 Bxb2 Ne4 Qf3 Rxf3 gxf3 Nxf2 Kxf2 Nxd4 Bxd4 Rd8 a4 Rxd4 a5 b5 axb6 h6 ' +
  'bxc7 Rd2+ Ke3 Rxc2 c8=Q+ Kh7 Qxc2+ g6 Re7+ Kg8 Qxg6+ Kf8 Qf7#'
).split(' ');

/** MoveRecord a partir de una jugada que chess.js acaba de aplicar (tal como lo daría `core`). */
export function recordFromMove(chess: Chess, m: Move, ply: number): MoveRecord {
  const ep = m.flags.includes('e');
  const castle = m.flags.includes('k') ? 'k' : m.flags.includes('q') ? 'q' : null;
  const rank = m.color === 'w' ? '1' : '8';
  const rec: MoveRecord = {
    from: m.from as Square,
    to: m.to as Square,
    color: m.color,
    piece: m.piece as PieceType,
    san: m.san,
    uci: m.lan,
    isEnPassant: ep,
    castle,
    isCheck: chess.inCheck(),
    isCheckmate: chess.isCheckmate(),
    fenAfter: chess.fen(),
    ply,
  };
  if (m.promotion) rec.promotion = m.promotion as PromotionPiece;
  if (m.captured) {
    rec.captured = m.captured as PieceType;
    rec.capturedSquare = (ep ? `${m.to[0]}${m.from[1]}` : m.to) as Square;
  }
  if (castle) rec.rookMove = castle === 'k' ? { from: `h${rank}` as Square, to: `f${rank}` as Square } : { from: `a${rank}` as Square, to: `d${rank}` as Square };
  return rec;
}

/** Reproduce una lista SAN y devuelve los MoveRecord. */
export function buildRecords(sans: readonly string[]): MoveRecord[] {
  const chess = new Chess();
  return sans.map((san, i) => recordFromMove(chess, chess.move(san), i + 1));
}
