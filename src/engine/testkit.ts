/** Utilidades compartidas por los tests: partidas motor contra motor validadas con chess.js. */
import { Chess } from 'chess.js';
import type { BotLevel } from '../shared/types';
import { searchPosition } from './index';

export type EndReason = 'mate' | 'ahogado' | 'repetición' | '50 jugadas' | 'material' | 'tablas' | 'límite';

export interface GameResult {
  /** 'w' | 'b' | null (tablas o sin terminar). */
  winner: 'w' | 'b' | null;
  reason: EndReason;
  plies: number;
  moves: string[];
}

export interface PlayOptions {
  white: BotLevel;
  black: BotLevel;
  seed: number;
  /** Nodos por jugada, por nivel (determinista: no interviene el reloj). */
  nodes: Partial<Record<BotLevel, number>>;
  maxPlies?: number;
  /** Posición inicial distinta de la estándar. */
  startFen?: string;
  /** Jugadas iniciales forzadas (UCI), para variar partidas deterministas. */
  opening?: string[];
  /** Si es true no se usa el libro (el sesgo de variedad sigue activo). */
  useBook?: boolean;
}

function endReason(c: Chess): EndReason {
  if (c.isCheckmate()) return 'mate';
  if (c.isStalemate()) return 'ahogado';
  if (c.isThreefoldRepetition()) return 'repetición';
  if (c.isDrawByFiftyMoves()) return '50 jugadas';
  if (c.isInsufficientMaterial()) return 'material';
  return 'tablas';
}

/** Juega una partida completa. Lanza si el motor devuelve una jugada ilegal (chess.js la rechaza). */
export function playGame(o: PlayOptions): GameResult {
  const c = o.startFen ? new Chess(o.startFen) : new Chess();
  const moves: string[] = [];
  const maxPlies = o.maxPlies ?? 400;
  for (const uci of o.opening ?? []) {
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    moves.push(uci);
  }
  while (!c.isGameOver() && moves.length < maxPlies) {
    const level = c.turn() === 'w' ? o.white : o.black;
    const r = searchPosition(
      { moves, startFen: o.startFen, level, clockMs: 60_000, incMs: 0 },
      { maxNodes: o.nodes[level] ?? 3000, seed: o.seed * 1009 + moves.length, useBook: o.useBook },
    );
    // chess.js lanza si la jugada no es legal.
    c.move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] });
    moves.push(r.uci);
  }
  if (!c.isGameOver()) return { winner: null, reason: 'límite', plies: moves.length, moves };
  return { winner: c.isCheckmate() ? (c.turn() === 'w' ? 'b' : 'w') : null, reason: endReason(c), plies: moves.length, moves };
}
