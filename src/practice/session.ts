/**
 * Un ejercicio en curso: máquina de estados pura (sin DOM ni tiempos; la UI decide cuándo avanza).
 *
 *   start ──start()──▶ turn ──attempt(bien)──▶ reply ──advance()──▶ turn … ──▶ done
 *                        │  └─attempt(mal)──▶ turn (sigue, pero ya cuenta como fallo)
 *                        └──reveal()──▶ solution ──advance()…──▶ done
 *
 *  - La 1.ª jugada de la lista la hace el rival (start). El jugador lleva el otro color.
 *  - Vale la jugada de la solución o, como en Lichess, cualquier jaque mate.
 *  - El veredicto (para el rating) se decide UNA vez: derrota en el primer error, pista o solución;
 *    victoria si se termina limpio. Se avisa con `onVerdict`.
 */
import { Rules } from '../core';
import { moveToUci, opposite, uciToMove, type Color, type GameResult, type MoveInput, type MoveRecord, type Square } from '../shared/types';
import type { Puzzle } from './data';

export type SessionPhase = 'start' | 'turn' | 'reply' | 'solution' | 'done';

/** Cómo terminó: limpio (a la primera), resuelto con errores o pistas, o viendo la solución. */
export type SessionOutcome = 'clean' | 'solved' | 'revealed';

export interface PlayedMove {
  record: MoveRecord;
  fenBefore: string;
  /** Jugadas anteriores a esta (para el detector de tácticas). */
  history: MoveRecord[];
  result: GameResult | null;
}

export type AttemptResult =
  | { kind: 'correct'; played: PlayedMove; done: boolean }
  | { kind: 'wrong' }
  | { kind: 'illegal' }
  /** Es una coronación: falta elegir pieza. */
  | { kind: 'promotion' }
  /** No es momento de jugar (turno del rival, ejercicio terminado…). */
  | { kind: 'ignored' };

export type Hint = { level: 1; from: Square } | { level: 2; move: MoveInput };

export interface SessionOptions {
  onVerdict?: (win: boolean) => void;
}

export class PuzzleSession {
  readonly puzzle: Puzzle;
  readonly playerColor: Color;
  private readonly rules: Rules;
  private _phase: SessionPhase = 'start';
  /** Índice en `puzzle.moves` de la siguiente jugada esperada. */
  private _step = 0;
  private _mistakes = 0;
  private _hintLevel = 0;
  private _revealed = false;
  private _verdict: boolean | null = null;
  private readonly onVerdict?: (win: boolean) => void;

  /** @throws si el FEN del ejercicio no es válido. */
  constructor(puzzle: Puzzle, opts: SessionOptions = {}) {
    this.puzzle = puzzle;
    this.rules = new Rules(puzzle.fen);
    this.playerColor = opposite(this.rules.turn());
    this.onVerdict = opts.onVerdict;
  }

  get phase(): SessionPhase {
    return this._phase;
  }
  get step(): number {
    return this._step;
  }
  get mistakes(): number {
    return this._mistakes;
  }
  get hintLevel(): number {
    return this._hintLevel;
  }
  get revealed(): boolean {
    return this._revealed;
  }
  /** null mientras no se ha decidido; true = resuelto a la primera. */
  get verdict(): boolean | null {
    return this._verdict;
  }
  get outcome(): SessionOutcome | null {
    if (this._phase !== 'done') return null;
    if (this._revealed) return 'revealed';
    return this._verdict === true ? 'clean' : 'solved';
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
    return this._phase === 'turn' ? this.rules.legalMovesFrom(sq) : [];
  }
  needsPromotion(from: Square, to: Square): boolean {
    return this.rules.needsPromotion(from, to);
  }
  /** La jugada que se espera ahora (la de la lista), o null. */
  expected(): MoveInput | null {
    const uci = this.puzzle.moves[this._step];
    return uci ? uciToMove(uci) : null;
  }

  /** Juega la jugada inicial del rival. */
  start(): PlayedMove {
    if (this._phase !== 'start') throw new Error('El ejercicio ya ha empezado');
    const played = this.playExpected();
    this._phase = 'turn';
    return played;
  }

  /** Intento del jugador. */
  attempt(move: MoveInput): AttemptResult {
    if (this._phase !== 'turn') return { kind: 'ignored' };
    if (!move.promotion && this.rules.needsPromotion(move.from, move.to)) return { kind: 'promotion' };
    if (!this.rules.isLegal(move)) return { kind: 'illegal' };
    const uci = moveToUci(move);
    const expected = this.puzzle.moves[this._step];
    let mates = false;
    if (uci !== expected) {
      const probe = this.rules.clone();
      mates = probe.play(move)?.isCheckmate === true;
      if (!mates) {
        this._mistakes++;
        this.decide(false);
        return { kind: 'wrong' };
      }
    }
    const played = this.playMove(move);
    if (mates || this._step >= this.puzzle.moves.length) {
      this.finish();
      return { kind: 'correct', played, done: true };
    }
    this._phase = 'reply';
    return { kind: 'correct', played, done: false };
  }

  /** Respuesta del rival (fase reply) o siguiente jugada de la solución (fase solution). */
  advance(): PlayedMove | null {
    if (this._phase === 'reply') {
      const played = this.playExpected();
      this._phase = this._step >= this.puzzle.moves.length ? 'done' : 'turn';
      if (this._phase === 'done') this.finish();
      return played;
    }
    if (this._phase === 'solution') {
      const played = this.playExpected();
      if (this._step >= this.puzzle.moves.length) this._phase = 'done';
      return played;
    }
    return null;
  }

  /** Pista: la 1.ª dice qué pieza mover; la 2.ª, la jugada entera. Cuenta como fallo. */
  hint(): Hint | null {
    if (this._phase !== 'turn') return null;
    const move = this.expected();
    if (!move) return null;
    this._hintLevel = Math.min(2, this._hintLevel + 1);
    this.decide(false);
    return this._hintLevel === 1 ? { level: 1, from: move.from } : { level: 2, move };
  }

  /** Muestra la solución: el resto de jugadas se reproducen con `advance()`. Cuenta como fallo. */
  reveal(): void {
    if (this._phase === 'done' || this._phase === 'solution') return;
    if (this._phase === 'start') this.start();
    this._revealed = true;
    this.decide(false);
    this._phase = this._step >= this.puzzle.moves.length ? 'done' : 'solution';
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  private finish(): void {
    this._phase = 'done';
    this.decide(true);
  }

  private decide(win: boolean): void {
    if (this._verdict !== null) return;
    this._verdict = win;
    this.onVerdict?.(win);
  }

  private playExpected(): PlayedMove {
    const move = this.expected();
    if (!move) throw new Error(`Ejercicio ${this.puzzle.id}: no quedan jugadas`);
    return this.playMove(move);
  }

  private playMove(move: MoveInput): PlayedMove {
    const fenBefore = this.rules.fen();
    const history = this.rules.history();
    const record = this.rules.play(move);
    if (!record) throw new Error(`Ejercicio ${this.puzzle.id}: jugada ilegal ${moveToUci(move)}`);
    this._step++;
    return { record, fenBefore, history, result: this.rules.status().result };
  }
}
