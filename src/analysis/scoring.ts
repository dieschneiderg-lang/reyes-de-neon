/**
 * Cuentas del análisis: de evaluación a probabilidad de ganar, clasificación de cada jugada y
 * precisión de la partida. Lógica pura, al estilo de Lichess (mismas fórmulas, documentadas abajo).
 */
import type { Color } from '../shared/types';

/** Evaluación desde el punto de vista de BLANCAS. */
export interface Score {
  /**
   * Centipeones (positivo = mejor blancas). Un mate se representa como ±(MATE_CP − N), y una
   * posición ya mateada como ±MATE_CP (el signo dice quién gana).
   */
  cp: number;
  /** Mate en N (positivo: dan mate las blancas; negativo: las negras). 0 = posición ya mateada. null si no hay mate. */
  mate: number | null;
}

export type MoveClass = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export const MOVE_CLASSES: readonly MoveClass[] = ['best', 'good', 'inaccuracy', 'mistake', 'blunder'];

/** Nombre visible de cada clase. */
export const MOVE_CLASS_LABEL: Record<MoveClass, string> = {
  best: 'Mejor',
  good: 'Buena',
  inaccuracy: 'Imprecisión',
  mistake: 'Error',
  blunder: 'Error grave',
};

export const MATE_CP = 30_000;
/** Como Lichess: para probabilidades y pérdidas, la evaluación se recorta a ±10 peones (un mate cuenta como 10). */
export const CP_CEILING = 1_000;

/** Umbrales de pérdida de probabilidad de victoria (puntos de win%), como Lichess. */
export const WIN_LOSS_THRESHOLDS = Object.freeze({ inaccuracy: 10, mistake: 20, blunder: 30 });
/** Por debajo de esta pérdida (win%) una jugada distinta de la del motor cuenta como «mejor» (equivalente). */
export const BEST_EQUIVALENT_WIN_LOSS = 0.5;

/** Evaluación recortada a ±CP_CEILING (los mates, al tope con su signo). */
export function clampedCp(score: Score): number {
  if (score.mate !== null) {
    if (score.mate !== 0) return score.mate > 0 ? CP_CEILING : -CP_CEILING;
    return score.cp >= 0 ? CP_CEILING : -CP_CEILING;
  }
  return Math.max(-CP_CEILING, Math.min(CP_CEILING, score.cp));
}

/** Probabilidad de victoria (0–100) de BLANCAS. Sigmoide de Lichess: 50 + 50·(2/(1+e^(−0,00368208·cp)) − 1). */
export function winPercent(score: Score): number {
  const cp = clampedCp(score);
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** win% desde el punto de vista de `color`. */
export function winPercentFor(score: Score, color: Color): number {
  const w = winPercent(score);
  return color === 'w' ? w : 100 - w;
}

/**
 * Precisión de una jugada (0–100) a partir del win% del que mueve antes y después. Fórmula de Lichess:
 * 103,1668 · e^(−0,04354 · pérdida) − 3,1669, más 1 punto de margen por la incertidumbre del motor.
 */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100;
  const diff = winBefore - winAfter;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * diff) - 3.166924740191411;
  return Math.max(0, Math.min(100, raw + 1));
}

/** Clase de la jugada según la pérdida de win% del que mueve. */
export function classifyMove(winLoss: number, playedIsBest: boolean): MoveClass {
  if (winLoss >= WIN_LOSS_THRESHOLDS.blunder) return 'blunder';
  if (winLoss >= WIN_LOSS_THRESHOLDS.mistake) return 'mistake';
  if (winLoss >= WIN_LOSS_THRESHOLDS.inaccuracy) return 'inaccuracy';
  if (playedIsBest || winLoss <= BEST_EQUIVALENT_WIN_LOSS) return 'best';
  return 'good';
}

/** Centipeones que pierde el que mueve (≥ 0), con la evaluación recortada a ±10 peones. */
export function centipawnLoss(before: Score, after: Score, mover: Color): number {
  const sign = mover === 'w' ? 1 : -1;
  return Math.max(0, sign * (clampedCp(before) - clampedCp(after)));
}

function stdDev(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
}

/**
 * Precisión de partida por bando, como Lichess (`AccuracyPercent.gameAccuracy`): media de la media
 * ponderada por volatilidad (desviación típica del win% en una ventana deslizante, entre 0,5 y 12) y la
 * media armónica de las precisiones de cada jugada. Así un solo error grave pesa, pero no lo hunde todo.
 *
 * `evals[k]` es la evaluación tras k medias jugadas (evals[0] = posición inicial), y `firstMover` el
 * bando que hace la primera jugada. Devuelve null para un bando sin jugadas.
 */
export function gameAccuracy(evals: readonly Score[], firstMover: Color): Record<Color, number | null> {
  const wins = evals.map(winPercent);
  const moves = wins.length - 1;
  if (moves <= 0) return { w: null, b: null };
  const windowSize = Math.max(2, Math.min(8, Math.floor(moves / 10)));
  const windows: number[][] = [];
  const head = wins.slice(0, windowSize);
  for (let i = 0; i < Math.min(windowSize, wins.length) - 2; i++) windows.push(head);
  for (let i = 0; i + windowSize <= wins.length; i++) windows.push(wins.slice(i, i + windowSize));
  const weights = windows.map((xs) => Math.max(0.5, Math.min(12, stdDev(xs))));

  const per: Record<Color, { acc: number; weight: number }[]> = { w: [], b: [] };
  for (let i = 0; i < moves; i++) {
    const color: Color = (i % 2 === 0) === (firstMover === 'w') ? 'w' : 'b';
    const before = color === 'w' ? wins[i] : 100 - wins[i];
    const after = color === 'w' ? wins[i + 1] : 100 - wins[i + 1];
    per[color].push({ acc: moveAccuracy(before, after), weight: weights[i] ?? weights[weights.length - 1] ?? 1 });
  }
  const result: Record<Color, number | null> = { w: null, b: null };
  for (const color of ['w', 'b'] as const) {
    const xs = per[color];
    if (xs.length === 0) continue;
    const wsum = xs.reduce((a, x) => a + x.weight, 0);
    const weighted = wsum > 0 ? xs.reduce((a, x) => a + x.acc * x.weight, 0) / wsum : 0;
    // Media armónica; una precisión 0 la hundiría a 0 (como en Lichess), se evita la división por cero.
    const harmonic = xs.length / xs.reduce((a, x) => a + 1 / Math.max(x.acc, 1e-6), 0);
    result[color] = Math.round(((weighted + harmonic) / 2) * 10) / 10;
  }
  return result;
}

/** Texto corto de una evaluación: «+1,3», «−0,4», «M3», «−M2», «#» (ya mateado). */
export function formatScore(score: Score): string {
  if (score.mate !== null) {
    if (score.mate === 0) return '#';
    return score.mate > 0 ? `M${score.mate}` : `−M${-score.mate}`;
  }
  const pawns = score.cp / 100;
  const text = Math.abs(pawns).toFixed(1).replace('.', ',');
  return pawns > 0.04 ? `+${text}` : pawns < -0.04 ? `−${text}` : '0,0';
}
