/**
 * Entrenamiento de una línea del repertorio: el programa juega las jugadas del rival y el jugador debe
 * responder la del repertorio. Máquina de estados pura, al estilo de PuzzleSession:
 *
 *   start ──start()──▶ turn ──attempt(bien)──▶ reply ──advance()──▶ turn … ──▶ done
 *                        └─attempt(mal)──▶ se juega la correcta ──▶ reply / done
 *
 *  - Con blancas, start() no juega nada (empiezas tú); con negras, juega la 1.ª del rival.
 *  - Cada posición propia se puntúa UNA vez (primer intento) con `onPosition(fenAntes, acierto)`: conéctalo a
 *    RepertoireStore.recordPosition para la repetición espaciada.
 *  - Si juegas otra jugada que también está en tu repertorio en esa posición (otra línea), no cuenta como
 *    error: se pide la de esta línea ('alternative').
 */
import { Rules } from '../../core';
import { uciToMove, type MoveInput, type MoveRecord, type Square } from '../../shared/types';
import type { RepertoireIndex, RepertoireLine } from './repertoire';

export type DrillPhase = 'start' | 'turn' | 'reply' | 'done';

export type DrillAttempt =
  | { kind: 'correct'; played: MoveRecord; done: boolean }
  /** Fallo: se juega la correcta (en `played`) para que la veas. */
  | { kind: 'wrong'; played: MoveRecord; correct: { uci: string; san: string }; done: boolean }
  | { kind: 'alternative'; san: string }
  | { kind: 'illegal' }
  | { kind: 'promotion' }
  | { kind: 'ignored' };

export interface DrillOptions {
  /** Índice del repertorio del mismo color (para aceptar alternativas). */
  index?: RepertoireIndex;
  onPosition?: (fenBefore: string, ok: boolean) => void;
}

export class LineDrill {
  readonly line: RepertoireLine;
  private readonly rules = new Rules();
  private _phase: DrillPhase = 'start';
  private _step = 0;
  private _mistakes = 0;
  /** Posiciones ya puntuadas en esta pasada. */
  private scored = false;
  private readonly index?: RepertoireIndex;
  private readonly onPosition?: (fen: string, ok: boolean) => void;

  constructor(line: RepertoireLine, opts: DrillOptions = {}) {
    this.line = line;
    this.index = opts.index;
    this.onPosition = opts.onPosition;
    // Valida la línea entera de una vez (lanza si está rota).
    Rules.fromMoves(line.moves);
  }

  get phase(): DrillPhase {
    return this._phase;
  }
  get mistakes(): number {
    return this._mistakes;
  }
  /** Medias jugadas hechas. */
  get step(): number {
    return this._step;
  }
  get total(): number {
    return this.line.moves.length;
  }
  fen(): string {
    return this.rules.fen();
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
  /** La jugada esperada ahora (para una pista). */
  expected(): { uci: string; san: string } | null {
    const uci = this.line.moves[this._step];
    if (!uci || this._phase !== 'turn') return null;
    const rec = this.rules.clone().play(uciToMove(uci) as MoveInput);
    return rec ? { uci, san: rec.san } : null;
  }

  /** Empieza: si la línea es de negras, juega la primera del rival. */
  start(): MoveRecord | null {
    if (this._phase !== 'start') return null;
    if (this.isPlayerTurn()) {
      this._phase = 'turn';
      return null;
    }
    const rec = this.playStep();
    this._phase = this.nextPhaseAfterOpponent();
    return rec;
  }

  attempt(move: MoveInput): DrillAttempt {
    if (this._phase !== 'turn') return { kind: 'ignored' };
    if (!move.promotion && this.rules.needsPromotion(move.from, move.to)) return { kind: 'promotion' };
    if (!this.rules.isLegal(move)) return { kind: 'illegal' };
    const expectedUci = this.line.moves[this._step];
    const fenBefore = this.rules.fen();
    const probe = this.rules.clone().play(move);
    if (!probe) return { kind: 'illegal' };
    if (probe.uci === expectedUci) {
      this.score(fenBefore, true);
      const played = this.playStep();
      return { kind: 'correct', played, done: this.afterPlayerMove() };
    }
    const alt = this.index?.get(fenBefore);
    if (alt?.mine && alt.moves.has(probe.uci)) return { kind: 'alternative', san: probe.san };
    this._mistakes++;
    this.score(fenBefore, false);
    const played = this.playStep();
    return { kind: 'wrong', played, correct: { uci: played.uci, san: played.san }, done: this.afterPlayerMove() };
  }

  /** Respuesta del rival (fase reply). */
  advance(): MoveRecord | null {
    if (this._phase !== 'reply') return null;
    const rec = this.playStep();
    this._phase = this.nextPhaseAfterOpponent();
    return rec;
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  private isPlayerTurn(): boolean {
    return this.rules.turn() === this.line.color;
  }

  private score(fen: string, ok: boolean): void {
    if (this.scored) return;
    this.scored = true;
    this.onPosition?.(fen, ok);
  }

  private playStep(): MoveRecord {
    const m = uciToMove(this.line.moves[this._step]);
    const rec = m ? this.rules.play(m) : null;
    if (!rec) throw new Error(`Línea ${this.line.id}: jugada ilegal en ${this._step}`);
    this._step++;
    return rec;
  }

  /** Tras la jugada del jugador: ¿terminó? */
  private afterPlayerMove(): boolean {
    this.scored = false;
    this._phase = this._step >= this.line.moves.length ? 'done' : 'reply';
    return this._phase === 'done';
  }

  private nextPhaseAfterOpponent(): DrillPhase {
    return this._step >= this.line.moves.length ? 'done' : 'turn';
  }
}
