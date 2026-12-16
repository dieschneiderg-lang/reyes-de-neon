/**
 * Reglas del ajedrez: envoltorio tipado y fino sobre chess.js.
 *
 * Es el único sitio del juego que conoce chess.js. Lo que añade por encima:
 *   - Entradas y salidas con los tipos compartidos (`MoveInput`, `MoveRecord`, `GameResult`).
 *   - `play()` devuelve null en vez de lanzar, y exige la jugada EXACTA (la pieza de coronación
 *     es obligatoria cuando hace falta y no se admite cuando sobra).
 *   - Los empates automáticos forman parte del estado: con la partida terminada ya no hay jugadas legales.
 *   - La triple repetición se cuenta aquí (por posición FEN), así `clone()` no tiene que rejugar la partida.
 *
 * Lógica pura: sin DOM, usable en Node.
 */
import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import { PIECE_VALUE, START_FEN, isSquare, moveToUci, opposite, uciToMove } from '../shared/types';
import type { Color, GameResult, MoveInput, MoveRecord, Piece, PieceType, Position, PromotionPiece, Square } from '../shared/types';
import { listLegalMoves } from './movelist';

const PROMOTION_PIECES: readonly PromotionPiece[] = ['q', 'r', 'b', 'n'];

/** Movimiento de la torre en cada enroque. */
const ROOK_MOVES: Record<Color, Record<'k' | 'q', { from: Square; to: Square }>> = {
  w: { k: { from: 'h1', to: 'f1' }, q: { from: 'a1', to: 'd1' } },
  b: { k: { from: 'h8', to: 'f8' }, q: { from: 'a8', to: 'd8' } },
};

/**
 * Identidad de una posición a efectos de repetición: piezas, turno, enroques y captura al paso.
 * chess.js solo escribe la casilla de al paso en el FEN cuando la captura es legal de verdad,
 * que es justo lo que pide el reglamento.
 */
function repetitionKey(fen: string): string {
  return fen.split(' ', 4).join(' ');
}

/**
 * chess.js da las cuatro coronaciones de un peón como n, b, r, q. Aquí van en el orden natural de un
 * selector (q, r, b, n): quien coja «la primera» corona a dama.
 */
function orderPromotions(moves: MoveInput[]): MoveInput[] {
  const rank = (m: MoveInput): number => PROMOTION_PIECES.indexOf(m.promotion as PromotionPiece);
  let i = 0;
  while (i < moves.length) {
    const head = moves[i];
    let j = i + 1;
    if (head.promotion) {
      while (j < moves.length && moves[j].promotion && moves[j].from === head.from && moves[j].to === head.to) j++;
      const group = moves.slice(i, j).sort((a, b) => rank(a) - rank(b));
      moves.splice(i, j - i, ...group);
    }
    i = j;
  }
  return moves;
}

function sameMove(a: MoveInput, b: MoveInput): boolean {
  return a.from === b.from && a.to === b.to && (a.promotion ?? undefined) === (b.promotion ?? undefined);
}

function copyMove(move: MoveInput): MoveInput {
  const copy: MoveInput = { from: move.from, to: move.to };
  if (move.promotion) copy.promotion = move.promotion;
  return copy;
}

export class Rules {
  private readonly chess: Chess;
  private startFen: string;
  /** Jugadas hechas, en orden. Cada registro está congelado: se comparte con quien lo pida. */
  private readonly records: MoveRecord[] = [];
  private readonly capturedBy: Record<Color, PieceType[]> = { w: [], b: [] };
  /** Veces que ha aparecido cada posición (clave de `repetitionKey`). */
  private readonly seen = new Map<string, number>();

  // ── Caché de la posición actual (se rehace en `sync`) ─────────────────────
  private currentFen = '';
  private check = false;
  private legal: MoveInput[] = [];
  private outcome: GameResult | null = null;

  /** @throws si el FEN no es válido o describe una posición imposible. */
  constructor(fen: string = START_FEN) {
    try {
      this.chess = new Chess(fen);
    } catch (err) {
      throw new Error(`FEN no válido («${fen}»): ${err instanceof Error ? err.message : String(err)}`);
    }
    // Si el bando que NO mueve está en jaque, el que mueve podría capturar el rey: no es ajedrez.
    const mover = this.chess.turn();
    if (this.chess.isAttacked(this.kingSquare(opposite(mover)), mover)) {
      throw new Error(`FEN no válido («${fen}»): el bando que no mueve está en jaque`);
    }
    this.startFen = this.chess.fen();
    this.sync(this.startFen);
  }

  /**
   * Reconstruye una partida a partir de sus jugadas en UCI.
   * @throws si alguna jugada es ilegal (o llega después de que la partida haya terminado).
   */
  static fromMoves(ucis: readonly string[], startFen: string = START_FEN): Rules {
    const rules = new Rules(startFen);
    for (let i = 0; i < ucis.length; i++) {
      const move = uciToMove(ucis[i]);
      if (!move || !rules.play(move)) {
        throw new Error(`Jugada ilegal en la posición ${i + 1} de la lista: «${ucis[i]}»`);
      }
    }
    return rules;
  }

  // ── Consultas ─────────────────────────────────────────────────────────────

  fen(): string {
    return this.currentFen;
  }

  turn(): Color {
    return this.chess.turn();
  }

  /** Medias jugadas hechas desde la posición inicial de ESTA partida. */
  ply(): number {
    return this.records.length;
  }

  position(): Position {
    const out: Position = {};
    for (const row of this.chess.board()) {
      for (const cell of row) {
        if (cell) out[cell.square] = { color: cell.color, type: cell.type };
      }
    }
    return out;
  }

  pieceAt(sq: Square): Piece | undefined {
    if (!isSquare(sq)) return undefined;
    const piece = this.chess.get(sq);
    return piece ? { color: piece.color, type: piece.type } : undefined;
  }

  /** Jugadas legales del bando que mueve. Las coronaciones aparecen una vez por pieza (q, r, b, n). Vacío si la partida terminó. */
  legalMoves(): MoveInput[] {
    return this.legal.map(copyMove);
  }

  legalMovesFrom(sq: Square): MoveInput[] {
    return this.legal.filter((m) => m.from === sq).map(copyMove);
  }

  isLegal(move: MoveInput): boolean {
    return this.find(move) !== null;
  }

  /** true si mover de `from` a `to` es una coronación legal ahora mismo (hay que elegir pieza). */
  needsPromotion(from: Square, to: Square): boolean {
    return this.legal.some((m) => m.from === from && m.to === to && m.promotion !== undefined);
  }

  inCheck(): boolean {
    return this.check;
  }

  kingSquare(color: Color): Square {
    const square = this.chess.findPiece({ type: 'k', color })[0];
    // chess.js no admite un FEN sin los dos reyes, así que esto solo saltaría con un tablero corrupto.
    if (!square) throw new Error(`No hay rey ${color === 'w' ? 'blanco' : 'negro'} en el tablero`);
    return square;
  }

  /**
   * Estado de la partida según las reglas. Los empates son automáticos: ahogado, material insuficiente,
   * triple repetición y 50 jugadas terminan la partida en cuanto se producen. El mate manda sobre todo lo demás.
   */
  status(): { over: boolean; result: GameResult | null } {
    return { over: this.outcome !== null, result: this.outcome ? { ...this.outcome } : null };
  }

  /**
   * ¿Puede `color` llegar a dar mate con lo que tiene? Se usa al caer la bandera del rival.
   * false con rey solo, rey + un caballo, o rey + alfiles que pisan todos casillas del mismo color.
   * (Dos caballos cuentan como material de mate: no se puede forzar, pero el mate existe.)
   */
  hasMatingMaterial(color: Color): boolean {
    let knights = 0;
    let lightBishops = 0;
    let darkBishops = 0;
    for (const row of this.chess.board()) {
      for (const cell of row) {
        if (!cell || cell.color !== color) continue;
        switch (cell.type) {
          case 'p':
          case 'r':
          case 'q':
            return true;
          case 'n':
            knights++;
            break;
          case 'b': {
            const file = cell.square.charCodeAt(0) - 97;
            const rank = cell.square.charCodeAt(1) - 49;
            // a1 (0 + 0) es oscura.
            if ((file + rank) % 2 === 0) darkBishops++;
            else lightBishops++;
            break;
          }
          default:
            break;
        }
      }
    }
    if (knights === 0) return lightBishops > 0 && darkBishops > 0;
    if (knights === 1) return lightBishops + darkBishops > 0;
    return true;
  }

  history(): MoveRecord[] {
    return this.records.slice();
  }

  ucis(): string[] {
    return this.records.map((r) => r.uci);
  }

  /** Piezas capturadas POR cada bando durante esta partida, en orden. */
  captured(): Record<Color, PieceType[]> {
    return { w: this.capturedBy.w.slice(), b: this.capturedBy.b.slice() };
  }

  /** Ventaja material sobre el tablero: blancas − negras, en peones. */
  materialBalance(): number {
    let balance = 0;
    for (const row of this.chess.board()) {
      for (const cell of row) {
        if (cell) balance += cell.color === 'w' ? PIECE_VALUE[cell.type] : -PIECE_VALUE[cell.type];
      }
    }
    return balance;
  }

  // ── Jugar ─────────────────────────────────────────────────────────────────

  /**
   * Aplica una jugada del bando que mueve. Devuelve null (sin cambiar nada) si es ilegal:
   * también si falta la pieza de coronación cuando hace falta, o si sobra.
   */
  play(move: MoveInput): MoveRecord | null {
    const wanted = this.find(move);
    if (!wanted) return null;
    let made: Move;
    try {
      made = this.chess.move(wanted);
    } catch {
      // No debería ocurrir: `wanted` sale de la lista de jugadas legales.
      return null;
    }

    const color = made.color;
    const castle: 'k' | 'q' | null = made.isKingsideCastle() ? 'k' : made.isQueensideCastle() ? 'q' : null;
    const record: MoveRecord = {
      from: wanted.from,
      to: wanted.to,
      color,
      piece: made.piece,
      san: made.san,
      uci: moveToUci(wanted),
      isEnPassant: made.isEnPassant(),
      castle,
      isCheck: false,
      isCheckmate: false,
      fenAfter: made.after,
      ply: this.records.length + 1,
    };
    if (wanted.promotion) record.promotion = wanted.promotion;
    if (made.captured) {
      record.captured = made.captured;
      // Al paso, el peón capturado no está en la casilla de destino: está en su columna, en la fila de salida.
      record.capturedSquare = record.isEnPassant ? ((wanted.to[0] + wanted.from[1]) as Square) : wanted.to;
      this.capturedBy[color].push(made.captured);
    }
    if (castle) record.rookMove = { ...ROOK_MOVES[color][castle] };

    this.sync(made.after);
    record.isCheck = this.check;
    record.isCheckmate = this.outcome?.reason === 'checkmate';

    if (record.rookMove) Object.freeze(record.rookMove);
    this.records.push(Object.freeze(record));
    return record;
  }

  /** Copia independiente, con su historial y su recuento de repeticiones. No rejuega la partida. */
  clone(): Rules {
    const copy = new Rules(this.currentFen);
    copy.startFen = this.startFen;
    copy.records.push(...this.records);
    copy.capturedBy.w.push(...this.capturedBy.w);
    copy.capturedBy.b.push(...this.capturedBy.b);
    copy.seen.clear();
    for (const [key, count] of this.seen) copy.seen.set(key, count);
    // La copia se ha juzgado sin historial: lo único que puede faltarle es un final por triple repetición.
    if (this.outcome) {
      copy.outcome = { ...this.outcome };
      copy.legal = [];
    }
    return copy;
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  /** La entrada de la lista legal que coincide exactamente con `move`, o null. */
  private find(move: MoveInput): MoveInput | null {
    if (!move || !isSquare(move.from) || !isSquare(move.to)) return null;
    const promotion = move.promotion ?? undefined;
    if (promotion !== undefined && !PROMOTION_PIECES.includes(promotion)) return null;
    for (const candidate of this.legal) {
      if (sameMove(candidate, move)) return candidate;
    }
    return null;
  }

  /** Rehace la caché tras cargar una posición o jugar, y anota la posición para la triple repetición. */
  private sync(fen: string): void {
    this.currentFen = fen;
    const key = repetitionKey(fen);
    this.seen.set(key, (this.seen.get(key) ?? 0) + 1);
    this.check = this.chess.isCheck();
    const moves = orderPromotions(listLegalMoves(this.chess));
    this.outcome = this.judge(moves.length === 0, key);
    this.legal = this.outcome ? [] : moves;
  }

  private judge(stuck: boolean, key: string): GameResult | null {
    if (stuck) {
      return this.check
        ? { winner: opposite(this.chess.turn()), reason: 'checkmate' }
        : { winner: null, reason: 'stalemate' };
    }
    if (this.chess.isInsufficientMaterial()) return { winner: null, reason: 'insufficient' };
    if ((this.seen.get(key) ?? 0) >= 3) return { winner: null, reason: 'threefold' };
    if (this.chess.isDrawByFiftyMoves()) return { winner: null, reason: 'fifty-move' };
    return null;
  }
}
