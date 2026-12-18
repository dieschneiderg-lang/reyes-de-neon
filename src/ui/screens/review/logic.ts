/**
 * Cuentas puras del análisis de partida (sin DOM): reproducir la partida, buscar tus errores, la
 * evaluación de cada posición y la gráfica. Se prueban en Node.
 */
import { Rules } from '../../../core';
import type { MoveClass, PlyAnalysis, Score } from '../../../analysis';
import { winPercent } from '../../../analysis';
import { START_FEN, uciToMove, type Color, type MoveRecord } from '../../../shared/types';

export interface ReplayedGame {
  /** Jugadas válidas, en orden (se corta en la primera ilegal). */
  records: MoveRecord[];
  /** fens[k] = posición tras k medias jugadas (fens[0] = inicial). */
  fens: string[];
  /** UCI de las jugadas válidas (lo que se manda al análisis). */
  ucis: string[];
  startFen: string;
}

/** Reproduce la partida con las reglas. Una jugada ilegal (dato corrupto) corta ahí. */
export function replayGame(moves: readonly string[], startFen?: string): ReplayedGame {
  const start = startFen && startFen.trim() !== '' ? startFen.trim() : START_FEN;
  let rules: Rules;
  try {
    rules = new Rules(start);
  } catch {
    return { records: [], fens: [START_FEN], ucis: [], startFen: START_FEN };
  }
  const records: MoveRecord[] = [];
  const fens = [rules.fen()];
  for (const uci of moves) {
    const move = uciToMove(uci);
    const rec = move ? rules.play(move) : null;
    if (!rec) break;
    records.push(rec);
    fens.push(rec.fenAfter);
  }
  return { records, fens, ucis: records.map((r) => r.uci), startFen: start };
}

/** Clases que cuentan como «fallo» (para «Siguiente error» y «Reintentar»). */
export const MISTAKE_CLASSES: ReadonlySet<MoveClass> = new Set<MoveClass>(['inaccuracy', 'mistake', 'blunder']);

/** Símbolo de notación de cada clase («??», «?», «?!»; nada en las buenas). */
export const MOVE_CLASS_SYMBOL: Record<MoveClass, string> = {
  best: '',
  good: '',
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
};

/**
 * Siguiente fallo de `color` después de la posición `cursor` (cursor = medias jugadas ya vistas).
 * Devuelve la posición a la que saltar (la de justo después del fallo) o null si no hay más.
 */
export function nextMistake(plies: readonly PlyAnalysis[], color: Color, cursor: number): number | null {
  for (const p of plies) {
    if (p.ply > cursor && p.color === color && MISTAKE_CLASSES.has(p.classification)) return p.ply;
  }
  return null;
}

/** Evaluación de la posición tras `cursor` medias jugadas (null si aún no está analizada). */
export function scoreAt(plies: readonly PlyAnalysis[], cursor: number): Score | null {
  if (cursor <= 0) return plies[0]?.evalBefore ?? null;
  return plies[cursor - 1]?.evalAfter ?? null;
}

/** Altura de la parte blanca de la barra de evaluación (0–100). */
export function evalBarWhite(score: Score | null): number {
  if (!score) return 50;
  return Math.max(2, Math.min(98, winPercent(score)));
}

export interface GraphGeometry {
  /** Trazo de la curva (win% de blancas). */
  line: string;
  /** Área de la ventaja blanca (entre la curva y el fondo). */
  area: string;
  /** Puntos de cada jugada: x, y en la caja. */
  points: Array<{ x: number; y: number }>;
}

/**
 * Gráfica de la partida en una caja `width × height`: x = media jugada (0…N), y = win% de blancas
 * (arriba 100 %). `scores[k]` = evaluación tras k medias jugadas.
 */
export function graphGeometry(scores: ReadonlyArray<Score | null>, width: number, height: number): GraphGeometry {
  const n = Math.max(1, scores.length - 1);
  const points: Array<{ x: number; y: number }> = [];
  let last = 50;
  scores.forEach((s, k) => {
    const w = s ? winPercent(s) : last;
    last = w;
    points.push({ x: (k / n) * width, y: height - (w / 100) * height });
  });
  const r = (v: number): string => (Math.round(v * 10) / 10).toString();
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${r(p.x)} ${r(p.y)}`).join(' ');
  const area = points.length > 0 ? `${line} L${r(points[points.length - 1].x)} ${height} L${r(points[0].x)} ${height} Z` : '';
  return { line, area, points };
}

/** Media jugada más cercana a una x de la gráfica. */
export function plyFromGraphX(x: number, width: number, plies: number): number {
  if (plies <= 0 || width <= 0) return 0;
  return Math.max(0, Math.min(plies, Math.round((x / width) * plies)));
}

/** Etiqueta de una jugada en la notación de toda la vida: «12. Cf3» o «12… Cf3». */
export function moveLabel(rec: Pick<MoveRecord, 'color' | 'san' | 'fenAfter'>): string {
  const full = Number(rec.fenAfter.trim().split(/\s+/)[5]);
  const no = Number.isInteger(full) && full > 0 ? (rec.color === 'w' ? full : Math.max(1, full - 1)) : 1;
  return `${no}${rec.color === 'w' ? '.' : '…'} ${rec.san}`;
}

/** Umbral (puntos de win%) para dar por buena otra jugada en «Reintentar». Ver la pantalla. */
export const RETRY_OK_WIN_LOSS = 2;

/** ¿El intento vale? Igual que el motor, o pierde menos de RETRY_OK_WIN_LOSS de win% respecto a la mejor. */
export function retryVerdict(bestWin: number, attemptWin: number, sameAsEngine: boolean): boolean {
  return sameAsEngine || bestWin - attemptWin < RETRY_OK_WIN_LOSS;
}
