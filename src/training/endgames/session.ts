/**
 * Un final en curso contra el motor: máquina de estados pura (la UI decide cuándo pide la respuesta).
 *
 *   player ──play(jugada)──▶ opponent ──await reply()──▶ player … ──▶ success | failed
 *
 *  - Siempre empieza el jugador (el catálogo lo garantiza).
 *  - El rival es un puerto inyectado (`EndgameOpponent`), que la UI conecta a Stockfish a tope.
 *  - El evaluador (`EndgameEvaluator`) es opcional: si está, afina el veredicto (ventaja perdida, posición
 *    perdida, conversión decisiva); si no, se usan reglas de material.
 *
 * Objetivo «gana»: éxito con mate, o tras convertir (coronar/capturar) a una posición trivialmente ganada:
 *   rival con rey solo y tú con dama o torre, o ventaja material decisiva (≥ DECISIVE_MATERIAL peones,
 *   sin peones rivales a punto de coronar) confirmada por el evaluador si lo hay (≥ DECISIVE_CP).
 *   Si la posición de partida ya cumplía eso (p. ej. el mate de dama), solo vale el mate.
 *   Fallo: tablas (ahogado, repetición, 50 jugadas, material insuficiente), recibir mate, pasarse del límite
 *   de jugadas o, con evaluador, dos evaluaciones seguidas de tablas (|eval| < DRAWISH_CP).
 * Objetivo «tablas»: éxito con cualquier tablas reglamentarias o aguantando el número de jugadas pedido.
 *   Fallo: recibir mate o, con evaluador, posición perdida (≤ −LOST_CP); sin evaluador, que el rival corone y
 *   tenga ventaja material decisiva.
 */
import { Rules } from '../../core';
import { PIECE_VALUE, opposite, uciToMove, type Color, type MoveInput, type MoveRecord, type Square } from '../../shared/types';
import type { EndgameEntry } from './types';

/** Rival: devuelve la mejor jugada en UCI («e7e8q») para el bando que mueve en `fen`. */
export interface EndgameOpponent {
  bestMove(fen: string): Promise<string>;
}

/** Evaluación desde el punto de vista del bando que mueve (convención UCI). */
export type EngineScore = { cp: number; mate?: undefined } | { mate: number; cp?: undefined };

export interface EndgameEvaluator {
  evaluate(fen: string): Promise<EngineScore>;
}

export type EndgamePhase = 'player' | 'opponent' | 'success' | 'failed';

export type EndgameEndReason =
  /** Éxito «gana». */
  | 'mate'
  | 'converted'
  /** Éxito «tablas». */
  | 'draw'
  | 'held'
  /** Fallos. */
  | 'drawn'
  | 'mated'
  | 'limit'
  | 'advantage-lost'
  | 'lost'
  | 'resigned'
  /** El rival devolvió una jugada ilegal o falló: la sesión se corta sin culpa del jugador. */
  | 'opponent-error';

export interface EndgameOutcome {
  success: boolean;
  reason: EndgameEndReason;
  /** Texto corto para la UI. */
  message: string;
}

export const DEFAULT_WIN_MOVES = 50;
export const DEFAULT_HOLD_MOVES = 25;
export const DECISIVE_MATERIAL = 8;
export const DECISIVE_CP = 500;
export const DRAWISH_CP = 60;
export const LOST_CP = 500;

const MESSAGES: Record<EndgameEndReason, string> = {
  mate: '¡Mate! Final dominado.',
  converted: '¡Convertido! La ventaja ya es decisiva.',
  draw: '¡Tablas! Defensa de manual.',
  held: '¡Aguantaste! La posición sigue siendo tablas.',
  drawn: 'Tablas… y había que ganar. Repite.',
  mated: 'Te dieron mate.',
  limit: 'Se acabaron las jugadas sin ganar. Más técnica, menos prisa.',
  'advantage-lost': 'La victoria se escapó: el motor ya lo ve tablas.',
  lost: 'La posición ya está perdida.',
  resigned: 'Abandonado. Vuelve a intentarlo.',
  'opponent-error': 'El rival no respondió. Vuelve a empezar.',
};

export type EndgamePlayResult =
  | { kind: 'played'; record: MoveRecord; outcome: EndgameOutcome | null }
  | { kind: 'illegal' }
  /** Es una coronación: falta elegir pieza. */
  | { kind: 'promotion' }
  /** No es tu turno o la sesión terminó. */
  | { kind: 'ignored' };

export interface EndgameSessionOptions {
  opponent: EndgameOpponent;
  evaluator?: EndgameEvaluator;
  /** Sobrescribe el límite del catálogo. */
  moves?: number;
  onEnd?: (outcome: EndgameOutcome) => void;
}

function scoreToCp(s: EngineScore): number {
  if (s.mate !== undefined) return s.mate > 0 ? 100_000 - s.mate : -100_000 - s.mate;
  return s.cp;
}

/** Material sin reyes, en peones, de un bando. */
function materialOf(rules: Rules, color: Color): { total: number; types: string; pawnRanks: number[] } {
  let total = 0;
  const types: string[] = [];
  const pawnRanks: number[] = [];
  for (const [sq, p] of Object.entries(rules.position())) {
    if (!p || p.color !== color || p.type === 'k') continue;
    total += PIECE_VALUE[p.type];
    types.push(p.type);
    if (p.type === 'p') {
      const r = Number((sq as Square)[1]);
      pawnRanks.push(color === 'w' ? r : 9 - r);
    }
  }
  return { total, types: types.sort().join(''), pawnRanks };
}

/** ¿Posición trivialmente ganada para `color` por material? (Ver cabecera.) */
export function isDecisiveMaterial(rules: Rules, color: Color): boolean {
  const own = materialOf(rules, color);
  const opp = materialOf(rules, opposite(color));
  if (opp.types === '' && (own.types.includes('q') || own.types.includes('r'))) return true;
  const dangerous = opp.pawnRanks.some((r) => r >= 6);
  return own.total - opp.total >= DECISIVE_MATERIAL && !dangerous && (own.types.includes('q') || own.types.includes('r'));
}

export class EndgameSession {
  readonly entry: EndgameEntry;
  readonly playerColor: Color;
  /** Límite de jugadas propias («gana») o jugadas que hay que aguantar («tablas»). */
  readonly moveLimit: number;
  private readonly rules: Rules;
  private readonly opponent: EndgameOpponent;
  private readonly evaluator?: EndgameEvaluator;
  private readonly onEnd?: (o: EndgameOutcome) => void;
  /** Si la posición de partida ya era «decisiva por material», solo vale el mate. */
  private readonly startDecisive: boolean;
  /** Ídem para el rival (p. ej. dama contra peón defendiendo): entonces el material no decide nada. */
  private readonly oppStartDecisive: boolean;
  private _phase: EndgamePhase = 'player';
  private _outcome: EndgameOutcome | null = null;
  private _playerMoves = 0;
  private _drawishStreak = 0;
  private _hints = 0;
  /** Cambia con cada sesión terminada: una respuesta que llega tarde no toca nada. */
  private generation = 0;

  /** @throws si el FEN no es válido o no le toca al jugador. */
  constructor(entry: EndgameEntry, opts: EndgameSessionOptions) {
    this.entry = entry;
    this.rules = new Rules(entry.fen);
    if (this.rules.turn() !== entry.side) throw new Error(`Final ${entry.id}: no le toca al jugador`);
    this.playerColor = entry.side;
    this.opponent = opts.opponent;
    this.evaluator = opts.evaluator;
    this.onEnd = opts.onEnd;
    this.moveLimit = opts.moves ?? entry.moves ?? (entry.goal === 'gana' ? DEFAULT_WIN_MOVES : DEFAULT_HOLD_MOVES);
    this.startDecisive = isDecisiveMaterial(this.rules, this.playerColor);
    this.oppStartDecisive = isDecisiveMaterial(this.rules, opposite(this.playerColor));
  }

  get phase(): EndgamePhase {
    return this._phase;
  }
  get outcome(): EndgameOutcome | null {
    return this._outcome;
  }
  /** Jugadas hechas por el jugador. */
  get playerMoves(): number {
    return this._playerMoves;
  }
  /** Jugadas que quedan hasta el límite. */
  get movesLeft(): number {
    return Math.max(0, this.moveLimit - this._playerMoves);
  }
  get hintsUsed(): number {
    return this._hints;
  }

  fen(): string {
    return this.rules.fen();
  }
  turn(): Color {
    return this.rules.turn();
  }
  history(): MoveRecord[] {
    return this.rules.history();
  }
  legalMovesFrom(sq: Square): MoveInput[] {
    return this._phase === 'player' ? this.rules.legalMovesFrom(sq) : [];
  }
  needsPromotion(from: Square, to: Square): boolean {
    return this.rules.needsPromotion(from, to);
  }

  /** Pista: la primera vez, el texto; la segunda (solo en la posición inicial), la jugada clave si la hay. */
  hint(): { text: string; keyMove?: string } {
    this._hints++;
    if (this._hints >= 2 && this._playerMoves === 0 && this.entry.keyMove) return { text: this.entry.hint, keyMove: this.entry.keyMove };
    return { text: this.entry.hint };
  }

  /** Jugada del jugador. */
  play(move: MoveInput): EndgamePlayResult {
    if (this._phase !== 'player') return { kind: 'ignored' };
    if (!move.promotion && this.rules.needsPromotion(move.from, move.to)) return { kind: 'promotion' };
    const record = this.rules.play(move);
    if (!record) return { kind: 'illegal' };
    this._playerMoves++;
    let outcome = this.judgeRules();
    if (!outcome && this.entry.goal === 'gana' && !this.startDecisive && !this.evaluator && isDecisiveMaterial(this.rules, this.playerColor)) {
      outcome = this.finish('converted');
    }
    if (!outcome) this._phase = 'opponent';
    return { kind: 'played', record, outcome };
  }

  /**
   * Respuesta del rival (y evaluación, si hay evaluador). Devuelve la jugada del rival, o null si no tocaba
   * o si la sesión terminó/reinició mientras se esperaba.
   */
  async reply(): Promise<{ record: MoveRecord | null; outcome: EndgameOutcome | null } | null> {
    if (this._phase !== 'opponent') return null;
    const gen = this.generation;
    let uci: string;
    try {
      uci = await this.opponent.bestMove(this.rules.fen());
    } catch {
      if (gen !== this.generation || this._phase !== 'opponent') return null;
      return { record: null, outcome: this.finish('opponent-error') };
    }
    if (gen !== this.generation || this._phase !== 'opponent') return null;
    const move = uciToMove(uci);
    const record = move ? this.rules.play(move) : null;
    if (!record) return { record: null, outcome: this.finish('opponent-error') };
    let outcome = this.judgeRules();
    if (!outcome) {
      outcome = await this.judgeEval(gen);
      // Abandonada mientras se evaluaba.
      if (!outcome && gen !== this.generation) return null;
    }
    if (!outcome) outcome = this.judgeLimits();
    if (!outcome) this._phase = 'player';
    return { record, outcome };
  }

  /** Abandonar. */
  resign(): void {
    if (this._phase === 'success' || this._phase === 'failed') return;
    this.finish('resigned');
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  private finish(reason: EndgameEndReason): EndgameOutcome {
    const success = reason === 'mate' || reason === 'converted' || reason === 'draw' || reason === 'held';
    const outcome: EndgameOutcome = { success, reason, message: MESSAGES[reason] };
    this._outcome = outcome;
    this._phase = success ? 'success' : 'failed';
    this.generation++;
    this.onEnd?.(outcome);
    return outcome;
  }

  /** Final por reglas (mate, ahogado, tablas reglamentarias). */
  private judgeRules(): EndgameOutcome | null {
    const st = this.rules.status();
    if (!st.over || !st.result) return null;
    const r = st.result;
    if (r.winner === this.playerColor) return this.finish('mate');
    if (r.winner === opposite(this.playerColor)) return this.finish('mated');
    return this.finish(this.entry.goal === 'tablas' ? 'draw' : 'drawn');
  }

  /** Con el jugador al turno: evaluación (si hay evaluador) y reglas de material. */
  private async judgeEval(gen: number): Promise<EndgameOutcome | null> {
    const me = this.playerColor;
    if (!this.evaluator) {
      if (this.entry.goal === 'tablas' && !this.oppStartDecisive && isDecisiveMaterial(this.rules, opposite(me))) return this.finish('lost');
      return null;
    }
    let cp: number;
    try {
      cp = scoreToCp(await this.evaluator.evaluate(this.rules.fen()));
    } catch {
      return null; // Sin evaluación esta vez: se sigue con las reglas.
    }
    if (gen !== this.generation) return null;
    if (this.entry.goal === 'gana') {
      if (!this.startDecisive && isDecisiveMaterial(this.rules, me) && cp >= DECISIVE_CP) return this.finish('converted');
      if (cp <= -LOST_CP) return this.finish('lost');
      this._drawishStreak = Math.abs(cp) < DRAWISH_CP ? this._drawishStreak + 1 : 0;
      if (this._drawishStreak >= 2) return this.finish('advantage-lost');
      return null;
    }
    if (cp <= -LOST_CP) return this.finish('lost');
    return null;
  }

  private judgeLimits(): EndgameOutcome | null {
    if (this._playerMoves < this.moveLimit) return null;
    return this.finish(this.entry.goal === 'gana' ? 'limit' : 'held');
  }
}

/** Jugada clave del catálogo como MoveInput (o null). Útil para resaltarla en la UI tras la 2.ª pista. */
export function keyMoveInput(entry: EndgameEntry): MoveInput | null {
  if (!entry.keyMove) return null;
  const rules = new Rules(entry.fen);
  for (const m of rules.legalMoves()) {
    const rec = rules.clone().play(m);
    if (rec && rec.san.replace(/[+#]/g, '') === entry.keyMove.replace(/[+#!?]/g, '')) return m;
  }
  return null;
}
