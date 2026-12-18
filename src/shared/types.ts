/**
 * Tipos compartidos por TODOS los módulos (core, engine, net, meta, audio, ui).
 * Este archivo es el contrato común: no depende de ninguna librería.
 */

export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

export type FileChar = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
export type RankChar = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
/** Casilla en notación algebraica: 'a1' … 'h8'. */
export type Square = `${FileChar}${RankChar}`;

export const FILES: readonly FileChar[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
export const RANKS: readonly RankChar[] = ['1', '2', '3', '4', '5', '6', '7', '8'];

export interface Piece {
  color: Color;
  type: PieceType;
}

/** Mapa casilla → pieza. Las casillas vacías no aparecen. */
export type Position = Partial<Record<Square, Piece>>;

/** Lo mínimo para describir una jugada (lo que viaja por la red y lo que devuelve el bot). */
export interface MoveInput {
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
}

/** Jugada ya validada y aplicada, con todo lo que la UI y el audio necesitan para reaccionar. */
export interface MoveRecord extends MoveInput {
  /** Bando que movió. */
  color: Color;
  /** Pieza que se movió (antes de coronar). */
  piece: PieceType;
  /** Notación SAN: 'Nf3', 'exd5', 'O-O', 'e8=Q#'. */
  san: string;
  /** Notación UCI: 'e2e4', 'e7e8q'. */
  uci: string;
  /** Tipo de pieza capturada, si hubo captura. */
  captured?: PieceType;
  /** Casilla donde estaba la pieza capturada (distinta de `to` solo al paso). */
  capturedSquare?: Square;
  isEnPassant: boolean;
  /** 'k' = enroque corto, 'q' = enroque largo. */
  castle: 'k' | 'q' | null;
  /** Movimiento de la torre en un enroque. */
  rookMove?: { from: Square; to: Square };
  /** La jugada deja en jaque al rival. */
  isCheck: boolean;
  isCheckmate: boolean;
  /** FEN de la posición resultante. */
  fenAfter: string;
  /** Número de medio-movimiento, empezando en 1. */
  ply: number;
}

export type TimeControlId = 'bala' | 'turbo' | 'blitz' | 'rapida' | 'rapida15' | 'clasica' | 'torneo';

/** Familia de ritmo: relámpago (1–3 min, la esencia del juego) o largo (para entrenar en serio). */
export type TimeControlPace = 'flash' | 'long';

export interface TimeControl {
  id: TimeControlId;
  /** Nombre visible. */
  name: string;
  /** Frase corta visible. */
  tagline: string;
  /** Tiempo inicial por jugador, en ms. */
  baseMs: number;
  /** Incremento por jugada, en ms. */
  incMs: number;
  pace: TimeControlPace;
}

export const TIME_CONTROLS: Record<TimeControlId, TimeControl> = {
  bala: { id: 'bala', name: 'Bala', tagline: '1 min · puro reflejo', baseMs: 60_000, incMs: 0, pace: 'flash' },
  turbo: { id: 'turbo', name: 'Turbo', tagline: '2 min + 1 s', baseMs: 120_000, incMs: 1_000, pace: 'flash' },
  blitz: { id: 'blitz', name: 'Blitz', tagline: '3 min + 2 s', baseMs: 180_000, incMs: 2_000, pace: 'flash' },
  rapida: { id: 'rapida', name: 'Rápida', tagline: '10 min', baseMs: 600_000, incMs: 0, pace: 'long' },
  rapida15: { id: 'rapida15', name: 'Rápida+', tagline: '15 min + 10 s', baseMs: 900_000, incMs: 10_000, pace: 'long' },
  clasica: { id: 'clasica', name: 'Clásica', tagline: '30 min', baseMs: 1_800_000, incMs: 0, pace: 'long' },
  torneo: { id: 'torneo', name: 'Torneo', tagline: '60 min + 30 s', baseMs: 3_600_000, incMs: 30_000, pace: 'long' },
};

/** Ritmos relámpago (los de siempre) y largos (entrenamiento), en orden de duración. */
export const FLASH_TIME_CONTROLS: readonly TimeControlId[] = ['bala', 'turbo', 'blitz'];
export const LONG_TIME_CONTROLS: readonly TimeControlId[] = ['rapida', 'rapida15', 'clasica', 'torneo'];

export const DEFAULT_TIME_CONTROL: TimeControlId = 'turbo';

/** Por debajo de este tiempo (ms) el reloj de un jugador entra en «frenesí». */
export const FRENZY_MS = 20_000;

export type EndReason =
  | 'checkmate'
  | 'timeout'
  /** Se acabó el tiempo pero el rival no tiene material para dar mate: tablas. */
  | 'timeout-insufficient'
  | 'resign'
  | 'abandon'
  | 'stalemate'
  | 'insufficient'
  | 'threefold'
  | 'fifty-move'
  | 'agreement';

export interface GameResult {
  /** null = tablas. */
  winner: Color | null;
  reason: EndReason;
}

/**
 * Niveles del bot. 1–4: motor propio. 5: Stockfish a tope (con el nivel 4 de plan B). 6–10: Stockfish
 * con la fuerza limitada por Elo (`UCI_Elo`), para el hueco entre el Caballo (~1500) y la Torre (~2650).
 * El número es un identificador estable (se guarda en el perfil): el orden de dificultad lo da el Elo.
 */
export type BotLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export const BOT_LEVEL_IDS: readonly BotLevel[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export interface BotLevelInfo {
  level: BotLevel;
  name: string;
  blurb: string;
}

export const BOT_LEVELS: Record<BotLevel, BotLevelInfo> = {
  1: { level: 1, name: 'Peón', blurb: 'Regala piezas. Ideal para empezar.' },
  2: { level: 2, name: 'Caballo', blurb: 'Juega decente, pero se le escapan cosas.' },
  3: { level: 3, name: 'Torre', blurb: 'Castiga los errores. Rival serio.' },
  4: { level: 4, name: 'Rey', blurb: 'A tope. Sin piedad.' },
  5: { level: 5, name: 'Oráculo', blurb: 'Stockfish. Imbatible.' },
  6: { level: 6, name: 'Escudero', blurb: 'Jugador de club que empieza: sólido, pero perdona.' },
  7: { level: 7, name: 'Centinela', blurb: 'Nivel de club medio. No regala nada gratis.' },
  8: { level: 8, name: 'Capitán', blurb: 'Fuerte de club: castiga los descuidos.' },
  9: { level: 9, name: 'Comandante', blurb: 'Candidato a maestro. Juega con plan.' },
  10: { level: 10, name: 'Mariscal', blurb: 'Nivel maestro. Prepárate para sufrir.' },
};

/** Cómo se presenta un jugador ante el rival. */
export interface PlayerInfo {
  name: string;
  trophies: number;
  /**
   * Elo de partidas (Glicko-2) y su desviación. Opcionales: las versiones antiguas no los mandan
   * (se trata a ese rival como 1500 con RD 350). Lo que llega por la red viene ya acotado.
   */
  rating?: number;
  ratingRd?: number;
}

export const EMOTE_IDS = ['risa', 'llanto', 'furia', 'pulgar', 'gg', 'uy', 'zzz', 'corona'] as const;
export type EmoteId = (typeof EMOTE_IDS)[number];

export function opposite(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

export function isSquare(value: unknown): value is Square {
  return typeof value === 'string' && /^[a-h][1-8]$/.test(value);
}

export function moveToUci(move: MoveInput): string {
  return move.from + move.to + (move.promotion ?? '');
}

export function uciToMove(uci: string): MoveInput | null {
  const m = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci);
  if (!m) return null;
  const move: MoveInput = { from: m[1] as Square, to: m[2] as Square };
  if (m[3]) move.promotion = m[3] as PromotionPiece;
  return move;
}

/** Valor material clásico, en peones. El rey vale 0 a efectos de ventaja material. */
export const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
