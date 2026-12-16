/**
 * Contexto de análisis de UNA jugada: los dos tableros (antes y después), quién movió,
 * qué casillas cambiaron y unos cuantos cálculos que comparten varios detectores
 * (jugadas legales del rival, si una pieza se puede capturar con ganancia…).
 */
import type { TacticEvent, TacticId, TacticIntensity, TacticLine } from '../shared/tactics';
import type { Color, GameResult, MoveRecord, Square } from '../shared/types';
import {
  KING,
  KING_GAIN,
  MV_EP,
  NO_CAPTURE,
  SQUARE_NAMES,
  VAL,
  attackersOf,
  attacksSquare,
  directTargets,
  genLegal,
  other,
  parseFen,
  seeCapture,
  seeOfMove,
  sideOf,
  sqIndex,
  typeOf,
} from './board';
import type { Board, Mv, Side } from './board';

/** Lo que el detector necesita saber de una jugada. */
export interface TacticContext {
  /** Posición ANTES de la jugada. */
  fenBefore: string;
  /** La jugada (incluye fenAfter). */
  move: MoveRecord;
  /** Jugadas anteriores de la partida, en orden (sin incluir `move`). */
  history?: MoveRecord[];
  /** Si la jugada terminó la partida. */
  result?: GameResult | null;
}

/** Una amenaza concreta: la pieza de `attacker` puede capturar la de `target` ganando `gain`. */
export interface Threat {
  attacker: number;
  target: number;
  /** Ganancia según SEE; KING_GAIN si el objetivo es el rey. */
  gain: number;
}

const PIECE_CODE: Record<string, number> = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };

function boardKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return `${parts[0]} ${parts[1]}`;
}

export class Analysis {
  readonly move: MoveRecord;
  readonly before: Board;
  readonly after: Board;
  readonly me: Side;
  readonly opp: Side;
  readonly by: Color;
  readonly from: number;
  readonly to: number;
  /** Casilla donde estaba la pieza capturada; -1 si no hubo captura. */
  readonly capSq: number;
  /** Origen y destino de la torre en un enroque; -1 si no lo es. */
  readonly rookFrom: number;
  readonly rookTo: number;
  /** Tipo de la pieza que queda en `to` (tras coronar, la nueva). */
  readonly movedType: number;
  readonly myKing: number;
  readonly oppKing: number;
  /** Piezas de quien mueve que dan jaque tras la jugada. */
  readonly checkers: number[];
  /** Historial ya validado (vacío si no encaja con fenBefore). */
  readonly history: readonly MoveRecord[];

  private legal: Mv[] | null = null;
  private readonly captureGainCache = new Map<number, number>();

  private constructor(ctx: TacticContext, before: Board, after: Board, from: number, to: number) {
    const move = ctx.move;
    this.move = move;
    this.before = before;
    this.after = after;
    this.by = move.color;
    this.me = move.color === 'w' ? 0 : 1;
    this.opp = other(this.me);
    this.from = from;
    this.to = to;
    this.movedType = typeOf(after.sq[to]);
    this.myKing = after.king[this.me];
    this.oppKing = after.king[this.opp];

    let capSq = -1;
    if (move.captured) {
      capSq = move.capturedSquare ? sqIndex(move.capturedSquare) : -1;
      if (capSq < 0) capSq = move.isEnPassant ? (to & 7) + (from >> 3) * 8 : to;
    }
    this.capSq = capSq;

    let rookFrom = -1;
    let rookTo = -1;
    if (move.castle) {
      const rank = from >> 3;
      rookFrom = move.rookMove ? sqIndex(move.rookMove.from) : rank * 8 + (move.castle === 'k' ? 7 : 0);
      rookTo = move.rookMove ? sqIndex(move.rookMove.to) : rank * 8 + (move.castle === 'k' ? 5 : 3);
    }
    this.rookFrom = rookFrom;
    this.rookTo = rookTo;

    this.checkers = attackersOf(after, this.oppKing, this.me);

    const history = ctx.history ?? [];
    const lastMove = history[history.length - 1];
    this.history = lastMove && boardKey(lastMove.fenAfter) !== boardKey(ctx.fenBefore) ? [] : history;
  }

  /** Prepara el análisis; null si los datos no cuadran (FEN roto, pieza que no está…). */
  static create(ctx: TacticContext): Analysis | null {
    const move = ctx.move;
    const from = sqIndex(move.from);
    const to = sqIndex(move.to);
    if (from < 0 || to < 0) return null;
    const before = parseFen(ctx.fenBefore);
    const after = parseFen(move.fenAfter);
    const me: Side = move.color === 'w' ? 0 : 1;
    const moved = before.sq[from];
    const landed = after.sq[to];
    if (moved === 0 || sideOf(moved) !== me || typeOf(moved) !== PIECE_CODE[move.piece]) return null;
    if (landed === 0 || sideOf(landed) !== me || after.sq[from] !== 0) return null;
    if (before.king[0] < 0 || before.king[1] < 0 || after.king[0] < 0 || after.king[1] < 0) return null;
    if (after.turn === me) return null;
    return new Analysis(ctx, before, after, from, to);
  }

  name(s: number): Square {
    return SQUARE_NAMES[s];
  }

  /** Jugadas legales del rival en la posición resultante. */
  legalAfter(): Mv[] {
    if (this.legal === null) this.legal = genLegal(this.after);
    return this.legal;
  }

  /** Capturas legales del rival sobre la pieza que está en `s`. */
  oppCapturesOn(s: number): Mv[] {
    const out: Mv[] = [];
    const moves = this.legalAfter();
    for (let i = 0; i < moves.length; i++) {
      const mv = moves[i];
      if (mv.captured === 0) continue;
      const victim = mv.kind === MV_EP ? mv.to + (this.opp === 0 ? -8 : 8) : mv.to;
      if (victim === s) out.push(mv);
    }
    return out;
  }

  /**
   * Lo que gana el rival con su mejor captura LEGAL sobre la pieza de `s` (SEE completo).
   * NO_CAPTURE si no puede capturarla. > 0 significa «esa pieza se pierde sin más».
   */
  oppCaptureGain(s: number): number {
    const cached = this.captureGainCache.get(s);
    if (cached !== undefined) return cached;
    let best = NO_CAPTURE;
    const caps = this.oppCapturesOn(s);
    for (let i = 0; i < caps.length; i++) {
      const g = seeOfMove(this.after, caps[i]);
      if (g > best) best = g;
    }
    this.captureGainCache.set(s, best);
    return best;
  }

  /**
   * Casilla que ocupaba ANTES la pieza que ahora está en `s`.
   * -1 si esa pieza no existía como tal (acaba de coronar).
   */
  prevSquare(s: number): number {
    if (s === this.to) return this.move.promotion ? -1 : this.from;
    if (s === this.rookTo) return this.rookFrom;
    return s;
  }

  /** Amenazas reales de la pieza de `s` en el tablero `b` (rey incluido), sin ordenar. */
  realThreatsFrom(b: Board, s: number): Threat[] {
    const out: Threat[] = [];
    const targets = directTargets(b, s);
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (typeOf(b.sq[t]) === KING) {
        out.push({ attacker: s, target: t, gain: KING_GAIN });
        continue;
      }
      const g = seeCapture(b, s, t);
      if (g > 0) out.push({ attacker: s, target: t, gain: g });
    }
    return out;
  }

  /** ¿La pieza movida ya amenazaba de verdad a `target` desde su casilla de origen? */
  wasThreatBefore(target: number): boolean {
    const b = this.before;
    if (b.sq[target] !== this.after.sq[target]) return false;
    if (!attacksSquare(b, this.from, target)) return false;
    return seeCapture(b, this.from, target) > 0;
  }

  /** Crea un evento con las casillas ya traducidas a notación algebraica. */
  event(
    id: TacticId,
    intensity: number,
    fields: {
      actor?: number;
      targets?: number[];
      through?: number[];
      partner?: number;
      lines?: Array<[number, number]>;
      by?: Color;
    } = {},
  ): TacticEvent {
    const ev: TacticEvent = {
      id,
      by: fields.by ?? this.by,
      targets: (fields.targets ?? []).map((s) => SQUARE_NAMES[s]),
      intensity: clampIntensity(intensity),
    };
    if (fields.actor !== undefined && fields.actor >= 0) ev.actor = SQUARE_NAMES[fields.actor];
    if (fields.through && fields.through.length > 0) ev.through = fields.through.map((s) => SQUARE_NAMES[s]);
    if (fields.partner !== undefined && fields.partner >= 0) ev.partner = SQUARE_NAMES[fields.partner];
    if (fields.lines && fields.lines.length > 0) {
      ev.lines = fields.lines.map(([a, b]): TacticLine => ({ from: SQUARE_NAMES[a], to: SQUARE_NAMES[b] }));
    }
    return ev;
  }

  /** Ordena casillas de piezas de más a menos valiosa (el rey primero). */
  byValue(squares: number[]): number[] {
    const sq = this.after.sq;
    return squares.slice().sort((x, y) => VAL[sq[y] & 7] - VAL[sq[x] & 7]);
  }
}

export function clampIntensity(n: number): TacticIntensity {
  const v = Math.round(n);
  return (v < 1 ? 1 : v > 5 ? 5 : v) as TacticIntensity;
}
