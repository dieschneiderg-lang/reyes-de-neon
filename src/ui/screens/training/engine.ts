// Stockfish para los finales: rival a máxima fuerza y evaluador rápido, sobre un único Analyzer (un worker
// propio). La sesión del final pide primero la jugada y después la evaluación, nunca a la vez.
import { signal } from '@preact/signals';
import { Analyzer, type Score } from '../../../analysis';
import type { EndgameEvaluator, EndgameOpponent, EngineScore } from '../../../training/endgames';
import { movePort } from './state';

/** Tiempo del rival por jugada (sin límite de Elo: juega a tope). */
export const OPPONENT_MS = 1000;
/** Tiempo de la evaluación que juzga la defensa o la conversión. */
export const EVAL_MS = 300;

export type EngineStatus = 'loading' | 'ready' | 'error';

function sideToMove(fen: string): 'w' | 'b' {
  return fen.split(' ')[1] === 'b' ? 'b' : 'w';
}

/** Score del analizador (desde blancas) → puntuación UCI desde el bando que mueve. */
export function toEngineScore(score: Score, fen: string): EngineScore {
  const sign = sideToMove(fen) === 'w' ? 1 : -1;
  if (score.mate !== null) return { mate: score.mate * sign };
  return { cp: score.cp * sign };
}

export class TrainingEngine implements EndgameOpponent, EndgameEvaluator {
  readonly status = signal<EngineStatus>('loading');
  /** true mientras el motor busca la jugada del rival. */
  readonly thinking = signal(false);
  private readonly analyzer = new Analyzer({ rules: movePort });
  private disposed = false;

  /** Carga el motor. Resuelve true si está listo. */
  async preload(): Promise<boolean> {
    this.status.value = 'loading';
    try {
      await this.analyzer.preload();
      if (!this.disposed) this.status.value = 'ready';
      return true;
    } catch (err) {
      console.warn('[training] Stockfish no carga', err);
      if (!this.disposed) this.status.value = 'error';
      return false;
    }
  }

  async bestMove(fen: string): Promise<string> {
    this.thinking.value = true;
    try {
      const watch = this.analyzer.watchPosition({ startFen: fen }, { multiPv: 1, movetimeMs: OPPONENT_MS, onUpdate: () => undefined });
      const u = await watch.done;
      const best = u?.lines[0]?.pv.uci[0];
      if (!best) throw new Error('Stockfish no devolvió jugada');
      return best;
    } finally {
      this.thinking.value = false;
    }
  }

  async evaluate(fen: string): Promise<EngineScore> {
    const watch = this.analyzer.watchPosition({ startFen: fen }, { multiPv: 1, movetimeMs: EVAL_MS, onUpdate: () => undefined });
    const u = await watch.done;
    const score = u?.lines[0]?.score;
    if (!score) throw new Error('Stockfish no evaluó la posición');
    return toEngineScore(score, fen);
  }

  /** Para lo que esté pensando (la respuesta que llegue tarde se ignora en la sesión). */
  cancel(): void {
    this.analyzer.cancel();
    this.thinking.value = false;
  }

  dispose(): void {
    this.disposed = true;
    this.analyzer.dispose();
  }
}
