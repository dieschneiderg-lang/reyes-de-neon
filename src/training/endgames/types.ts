/**
 * Tipos del catálogo de finales teóricos. Sin dependencias (lo importa también el script de validación,
 * que corre en Node con eliminación de tipos).
 */

export type EndgameGoal = 'gana' | 'tablas';

export type EndgameThemeId =
  | 'mates'
  | 'peones'
  | 'torres'
  | 'torre-peon'
  | 'dama-peon'
  | 'menores'
  | 'fortalezas';

export type EndgameDifficulty = 1 | 2 | 3 | 4 | 5;

export interface EndgameEntry {
  /** Id estable (no cambiar: el progreso se guarda con él). */
  id: string;
  theme: EndgameThemeId;
  /** Posición inicial. Siempre mueve el jugador. */
  fen: string;
  /** Bando del jugador ('w' | 'b'); coincide con el turno del FEN. */
  side: 'w' | 'b';
  goal: EndgameGoal;
  title: string;
  /** La idea, en 2–4 frases. */
  idea: string;
  /** Pista corta (sin dar la jugada exacta). */
  hint: string;
  difficulty: EndgameDifficulty;
  /** Primera jugada clave en SAN, si hay una sola clara (validada con el motor). */
  keyMove?: string;
  /**
   * Límite de jugadas propias para cumplir el objetivo. «gana»: hay que lograrlo antes; «tablas»: basta con
   * aguantar ese número de jugadas sin que la evaluación se hunda. Si falta, se usa el de la sesión.
   */
  moves?: number;
}
