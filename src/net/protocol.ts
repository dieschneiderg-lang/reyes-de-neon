/**
 * Protocolo de red (versión 1): tipos de mensaje, límites y validación en tiempo de ejecución.
 *
 * Regla de oro: NADA de lo que llega del otro extremo se usa sin pasar por `parseMessage`.
 * Lo que no encaja (forma, tipos, rangos, tamaños) se descarta devolviendo `null`; nunca lanza.
 * Lo validado se copia a un objeto nuevo, así que los campos extra o raros no viajan al resto del código.
 */
import { EMOTE_IDS, TIME_CONTROLS, isSquare, uciToMove } from '../shared/types';
import type {
  Color,
  EmoteId,
  EndReason,
  GameResult,
  PlayerInfo,
  PromotionPiece,
  Square,
  TimeControlId,
} from '../shared/types';

/**
 * Versión del protocolo. Sigue en 1 a propósito: los ritmos largos no cambian ningún mensaje, así que
 * relámpago entre versiones nuevas y antiguas sigue funcionando. Lo único que una versión antigua no
 * entiende es un ritmo largo (no conoce su id): para eso el invitado anuncia `long: true` en su `hello`
 * y el anfitrión de una sala de ritmo largo rechaza (`reject` 'version') a quien no lo anuncie. Así la
 * versión antigua ve su aviso de «versiones distintas, recarga» en vez de quedarse colgada.
 */
export const PROTOCOL_VERSION = 1;

/** Tamaño máximo de un mensaje serializado (caracteres de JSON). */
export const MAX_FRAME_CHARS = 16_000;
/** Medias jugadas máximas de una partida. Con 8 caracteres por jugada, la lista cabe en un mensaje. */
export const MAX_PLIES = 1500;
export const MAX_NAME_LENGTH = 16;
export const MAX_TROPHIES = 99_999;
/**
 * Tope absoluto de un reloj en un mensaje. El tope real (base + incrementos) lo aplica la sesión.
 * 4 h: el ritmo más largo (60 min + 30 s) pasa de 60 min en cuanto se juega rápido unas jugadas.
 */
export const MAX_CLOCK_MS = 4 * 60 * 60 * 1000;
/** Cuenta atrás máxima aceptable en un `start`. */
export const MAX_START_DELAY_MS = 60_000;
export const DEFAULT_OPPONENT_NAME = 'Rival';
export const DEFAULT_PLAYER_NAME = 'Jugador';

const END_REASONS = [
  'checkmate',
  'timeout',
  'timeout-insufficient',
  'resign',
  'abandon',
  'stalemate',
  'insufficient',
  'threefold',
  'fifty-move',
  'agreement',
] as const satisfies readonly EndReason[];
// Si alguien añade un motivo a EndReason y no lo pone arriba, esto deja de compilar.
type MissingReason = Exclude<EndReason, (typeof END_REASONS)[number]>;
const allReasonsListed: MissingReason extends never ? true : never = true;
void allReasonsListed;

/** Motivos que SIEMPRE son tablas (ganador `null`). El resto exige un ganador. */
const DRAW_REASONS: ReadonlySet<EndReason> = new Set<EndReason>([
  'timeout-insufficient',
  'stalemate',
  'insufficient',
  'threefold',
  'fifty-move',
  'agreement',
]);

/**
 * Motivos que un jugador puede DECLARAR por la red con `gameOver`: bandera y abandono.
 * El resto no se acepta por esa vía: el mate, el ahogado y las repeticiones las deduce cada lado
 * de las jugadas; rendirse y pactar tablas tienen sus propios mensajes.
 */
export const CLAIM_REASONS = ['timeout', 'timeout-insufficient', 'abandon'] as const;
export type ClaimReason = (typeof CLAIM_REASONS)[number];

export function isClaimReason(reason: EndReason): reason is ClaimReason {
  return (CLAIM_REASONS as readonly string[]).includes(reason);
}

// ── Mensajes ────────────────────────────────────────────────────────────────

/** Saludo del invitado. `sid` identifica su asiento en la sala; `epoch`, esta ejecución de la página. */
export interface HelloMsg {
  t: 'hello';
  v: number;
  sid: string;
  epoch: string;
  name: string;
  trophies: number;
  /** Elo (opcional: las versiones antiguas no lo mandan y no pasa nada). */
  rating?: number;
  rd?: number;
  /** Entiende los ritmos largos (10+0 … 60+30). Las versiones antiguas no lo mandan. */
  long?: true;
}
export interface WelcomeMsg {
  t: 'welcome';
  v: number;
  name: string;
  trophies: number;
  tc: TimeControlId;
  rating?: number;
  rd?: number;
}
export interface RejectMsg {
  t: 'reject';
  reason: 'full' | 'version';
}
export interface ByeMsg {
  t: 'bye';
  reason: 'leave' | 'replaced';
}
/** Latido. De paso lleva un resumen del estado (partida, nº de jugadas, ¿hay resultado?). */
export interface PingMsg {
  t: 'ping';
  id: number;
  g: string | null;
  n: number;
  r: 0 | 1;
}
export interface PongMsg {
  t: 'pong';
  id: number;
}
export interface GameDescriptor {
  hostColor: Color;
  tc: TimeControlId;
  startsInMs: number;
}
export interface StartMsg extends GameDescriptor {
  t: 'start';
  g: string;
}
export interface MoveMsg {
  t: 'move';
  g: string;
  ply: number;
  from: Square;
  to: Square;
  promo?: PromotionPiece;
  /** Tiempo que le queda a quien mueve tras su jugada, incremento incluido. */
  clock: number;
}
export interface AckMsg {
  t: 'ack';
  g: string;
  ply: number;
}
export interface EmoteMsg {
  t: 'emote';
  id: EmoteId;
}
export interface ResignMsg {
  t: 'resign';
  g: string;
}
export interface DrawOfferMsg {
  t: 'drawOffer';
  g: string;
}
export interface DrawAnswerMsg {
  t: 'drawAnswer';
  g: string;
  accepted: boolean;
}
export interface GameOverMsg {
  t: 'gameOver';
  g: string;
  winner: Color | null;
  reason: ClaimReason;
}
export interface RematchOfferMsg {
  t: 'rematchOffer';
  g: string;
}
export interface RematchDeclinedMsg {
  t: 'rematchDeclined';
  g: string;
}
/** Cambio de nombre o trofeos a mitad de sesión. */
export interface MeMsg {
  t: 'me';
  name: string;
  trophies: number;
  rating?: number;
  rd?: number;
}
/** Estado completo de la partida, para resincronizar. `game` solo lo manda el anfitrión. */
export interface SyncMsg {
  t: 'sync';
  g: string | null;
  moves: string[];
  clocks: Record<Color, number>;
  running: Color | null;
  result: GameResult | null;
  /** Tengo ofrecida una revancha. */
  rematch: boolean;
  /** Tengo ofrecidas unas tablas sin contestar. */
  draw: boolean;
  /** Pido que me contestes con tu estado. */
  ask: boolean;
  game?: GameDescriptor;
}

export type NetMessage =
  | HelloMsg
  | WelcomeMsg
  | RejectMsg
  | ByeMsg
  | PingMsg
  | PongMsg
  | StartMsg
  | MoveMsg
  | AckMsg
  | EmoteMsg
  | ResignMsg
  | DrawOfferMsg
  | DrawAnswerMsg
  | GameOverMsg
  | RematchOfferMsg
  | RematchDeclinedMsg
  | MeMsg
  | SyncMsg;

/** No viaja por la red: es lo que devuelve `parseMessage` ante un saludo de otra versión del protocolo. */
export interface AlienMsg {
  t: 'alien';
  v: number;
}

export type IncomingMessage = NetMessage | AlienMsg;

// ── Saneado de datos del jugador ────────────────────────────────────────────

// Caracteres de control (C0, DEL, C1), marcas de dirección y de formato invisibles. Se conserva
// U+200D (ZWJ) porque forma parte de muchos emojis compuestos.
const INVISIBLE_RE = /[\u0000-\u001F\u007F-\u009F­؜​‌‎‏‪-‮⁠-⁩﻿￹-￻]/g;
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Nombre listo para mostrar: sin caracteres de control, espacios colapsados, máx. 16 caracteres. */
export function sanitizeName(raw: unknown, fallback: string = DEFAULT_OPPONENT_NAME): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .slice(0, 256)
    .replace(LONE_SURROGATE_RE, '')
    .replace(INVISIBLE_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Se corta por puntos de código, no por unidades UTF-16: así no se parte un emoji por la mitad.
  const cut = Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join('').replace(/‍+$/, '').trim();
  return cut.length > 0 ? cut : fallback;
}

/** Trofeos como entero dentro de [0, 99 999], o `null` si no es un número utilizable. */
export function sanitizeTrophies(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  return Math.min(MAX_TROPHIES, Math.max(0, Math.round(raw)));
}

/** Límites del Elo que se acepta (y se manda): rating 100–4000, RD 30–350. */
export const MIN_RATING = 100;
export const MAX_RATING = 4000;
export const MIN_RATING_RD = 30;
export const MAX_RATING_RD = 350;

/**
 * Elo saneado: número finito saturado a los límites (redondeado). Sin rating utilizable → `{}`
 * (el rival se tratará como un desconocido); con rating pero sin RD válido → RD máximo.
 */
export function sanitizeElo(rating: unknown, rd: unknown): { rating?: number; rd?: number } {
  if (typeof rating !== 'number' || !Number.isFinite(rating)) return {};
  const r = Math.min(MAX_RATING, Math.max(MIN_RATING, Math.round(rating)));
  const d =
    typeof rd === 'number' && Number.isFinite(rd) ? Math.min(MAX_RATING_RD, Math.max(MIN_RATING_RD, Math.round(rd))) : MAX_RATING_RD;
  return { rating: r, rd: d };
}

/** Sanea los datos del jugador LOCAL antes de enviarlos (la UI también puede equivocarse). */
export function cleanPlayerInfo(me: PlayerInfo | null | undefined): PlayerInfo {
  const info: PlayerInfo = {
    name: sanitizeName(me?.name, DEFAULT_PLAYER_NAME),
    trophies: sanitizeTrophies(me?.trophies) ?? 0,
  };
  const elo = sanitizeElo(me?.rating, me?.ratingRd);
  if (elo.rating !== undefined) {
    info.rating = elo.rating;
    info.ratingRd = elo.rd;
  }
  return info;
}

/** De los campos de un mensaje a PlayerInfo (el Elo solo si vino). */
export function playerInfoOf(msg: { name: string; trophies: number; rating?: number; rd?: number }): PlayerInfo {
  const info: PlayerInfo = { name: msg.name, trophies: msg.trophies };
  if (msg.rating !== undefined) {
    info.rating = msg.rating;
    info.ratingRd = msg.rd ?? MAX_RATING_RD;
  }
  return info;
}

/** Campos de Elo para un mensaje saliente (ninguno si no hay Elo). */
export function eloFields(info: PlayerInfo): { rating?: number; rd?: number } {
  return sanitizeElo(info.rating, info.ratingRd);
}

// ── Validadores básicos ─────────────────────────────────────────────────────

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Identificador opaco: sesión, época o partida. */
export function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(value);
}

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isNumberIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function isColor(value: unknown): value is Color {
  return value === 'w' || value === 'b';
}

function isPromotion(value: unknown): value is PromotionPiece {
  return value === 'q' || value === 'r' || value === 'b' || value === 'n';
}

export function isTimeControlId(value: unknown): value is TimeControlId {
  // hasOwnProperty y no `in`: 'constructor' o 'toString' no son controles de tiempo.
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TIME_CONTROLS, value);
}

export function isEmoteId(value: unknown): value is EmoteId {
  return typeof value === 'string' && (EMOTE_IDS as readonly string[]).includes(value);
}

function isEndReason(value: unknown): value is EndReason {
  return typeof value === 'string' && (END_REASONS as readonly string[]).includes(value);
}

/** ¿Es un resultado coherente? (las tablas no tienen ganador; lo demás, sí). */
export function isCoherentResult(result: GameResult): boolean {
  if (!isEndReason(result.reason)) return false;
  if (DRAW_REASONS.has(result.reason)) return result.winner === null;
  return isColor(result.winner);
}

/** `undefined` = inválido; `null` = sin resultado; si no, el resultado copiado y coherente. */
export function parseResult(value: unknown): GameResult | null | undefined {
  if (value === null) return null;
  if (!isDict(value)) return undefined;
  const { winner, reason } = value;
  if (!isEndReason(reason)) return undefined;
  if (winner !== null && !isColor(winner)) return undefined;
  const result: GameResult = { winner, reason };
  return isCoherentResult(result) ? result : undefined;
}

function parseClocks(value: unknown): Record<Color, number> | null {
  if (!isDict(value)) return null;
  const { w, b } = value;
  if (!isNumberIn(w, 0, MAX_CLOCK_MS) || !isNumberIn(b, 0, MAX_CLOCK_MS)) return null;
  return { w: Math.round(w), b: Math.round(b) };
}

function parseMoveList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_PLIES) return null;
  const moves: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.length > 5 || uciToMove(item) === null) return null;
    moves.push(item);
  }
  return moves;
}

function parseDescriptor(value: Dict): GameDescriptor | null {
  const { hostColor, tc, startsInMs } = value;
  if (!isColor(hostColor) || !isTimeControlId(tc) || !isNumberIn(startsInMs, 0, MAX_START_DELAY_MS)) return null;
  return { hostColor, tc, startsInMs: Math.round(startsInMs) };
}

// ── Validación de mensajes ──────────────────────────────────────────────────

/**
 * Valida un mensaje entrante ya deserializado. Devuelve una copia saneada o `null`.
 * Un `hello`/`welcome` bien formado pero de otra versión devuelve `{ t: 'alien', v }`.
 */
export function parseMessage(value: unknown): IncomingMessage | null {
  try {
    return parseUnsafe(value);
  } catch {
    // Getters hostiles, proxies… Nada de eso debería llegar de un JSON, pero no nos jugamos la partida.
    return null;
  }
}

function parseUnsafe(value: unknown): IncomingMessage | null {
  if (!isDict(value)) return null;
  const m = value;
  switch (m.t) {
    case 'hello': {
      if (!isInt(m.v, 0, 1_000_000)) return null;
      if (m.v !== PROTOCOL_VERSION) return { t: 'alien', v: m.v };
      const trophies = sanitizeTrophies(m.trophies);
      if (!isToken(m.sid) || !isToken(m.epoch) || typeof m.name !== 'string' || trophies === null) return null;
      return {
        t: 'hello',
        v: m.v,
        sid: m.sid,
        epoch: m.epoch,
        name: sanitizeName(m.name),
        trophies,
        ...sanitizeElo(m.rating, m.rd),
        ...(m.long === true ? { long: true as const } : {}),
      };
    }
    case 'welcome': {
      if (!isInt(m.v, 0, 1_000_000)) return null;
      if (m.v !== PROTOCOL_VERSION) return { t: 'alien', v: m.v };
      const trophies = sanitizeTrophies(m.trophies);
      if (typeof m.name !== 'string' || trophies === null || !isTimeControlId(m.tc)) return null;
      return { t: 'welcome', v: m.v, name: sanitizeName(m.name), trophies, tc: m.tc, ...sanitizeElo(m.rating, m.rd) };
    }
    case 'reject':
      if (m.reason !== 'full' && m.reason !== 'version') return null;
      return { t: 'reject', reason: m.reason };
    case 'bye':
      if (m.reason !== 'leave' && m.reason !== 'replaced') return null;
      return { t: 'bye', reason: m.reason };
    case 'ping': {
      if (!isInt(m.id, 0, Number.MAX_SAFE_INTEGER)) return null;
      if (m.g !== null && !isToken(m.g)) return null;
      if (!isInt(m.n, 0, MAX_PLIES) || (m.r !== 0 && m.r !== 1)) return null;
      return { t: 'ping', id: m.id, g: m.g, n: m.n, r: m.r };
    }
    case 'pong':
      if (!isInt(m.id, 0, Number.MAX_SAFE_INTEGER)) return null;
      return { t: 'pong', id: m.id };
    case 'start': {
      const descriptor = parseDescriptor(m);
      if (!isToken(m.g) || !descriptor) return null;
      return { t: 'start', g: m.g, ...descriptor };
    }
    case 'move': {
      if (!isToken(m.g) || !isInt(m.ply, 1, MAX_PLIES)) return null;
      if (!isSquare(m.from) || !isSquare(m.to) || m.from === m.to) return null;
      if (!isNumberIn(m.clock, 0, MAX_CLOCK_MS)) return null;
      const move: MoveMsg = { t: 'move', g: m.g, ply: m.ply, from: m.from, to: m.to, clock: Math.round(m.clock) };
      if (m.promo !== undefined && m.promo !== null) {
        if (!isPromotion(m.promo)) return null;
        move.promo = m.promo;
      }
      return move;
    }
    case 'ack':
      if (!isToken(m.g) || !isInt(m.ply, 1, MAX_PLIES)) return null;
      return { t: 'ack', g: m.g, ply: m.ply };
    case 'emote':
      if (!isEmoteId(m.id)) return null;
      return { t: 'emote', id: m.id };
    case 'resign':
    case 'drawOffer':
    case 'rematchOffer':
    case 'rematchDeclined':
      if (!isToken(m.g)) return null;
      return { t: m.t, g: m.g };
    case 'drawAnswer':
      if (!isToken(m.g) || typeof m.accepted !== 'boolean') return null;
      return { t: 'drawAnswer', g: m.g, accepted: m.accepted };
    case 'gameOver': {
      if (!isToken(m.g)) return null;
      const result = parseResult({ winner: m.winner, reason: m.reason });
      if (!result || !isClaimReason(result.reason)) return null;
      return { t: 'gameOver', g: m.g, winner: result.winner, reason: result.reason };
    }
    case 'me': {
      const trophies = sanitizeTrophies(m.trophies);
      if (typeof m.name !== 'string' || trophies === null) return null;
      return { t: 'me', name: sanitizeName(m.name), trophies, ...sanitizeElo(m.rating, m.rd) };
    }
    case 'sync': {
      if (m.g !== null && !isToken(m.g)) return null;
      const moves = parseMoveList(m.moves);
      const clocks = parseClocks(m.clocks);
      const result = parseResult(m.result);
      if (!moves || !clocks || result === undefined) return null;
      if (m.running !== null && !isColor(m.running)) return null;
      if (typeof m.rematch !== 'boolean' || typeof m.draw !== 'boolean' || typeof m.ask !== 'boolean') return null;
      const sync: SyncMsg = {
        t: 'sync',
        g: m.g,
        moves,
        clocks,
        running: m.running,
        result,
        rematch: m.rematch,
        draw: m.draw,
        ask: m.ask,
      };
      if (m.game !== undefined && m.game !== null) {
        if (!isDict(m.game)) return null;
        const descriptor = parseDescriptor(m.game);
        if (!descriptor) return null;
        sync.game = descriptor;
      }
      return sync;
    }
    default:
      return null;
  }
}

// ── Serialización ───────────────────────────────────────────────────────────

/** Serializa un mensaje. `null` si no se puede o si se pasa del tamaño máximo. */
export function encodeFrame(message: NetMessage): string | null {
  try {
    const frame = JSON.stringify(message);
    return typeof frame === 'string' && frame.length <= MAX_FRAME_CHARS ? frame : null;
  } catch {
    return null;
  }
}

/**
 * Deserializa lo que llega por el canal. Solo acepta texto JSON de tamaño acotado; cualquier otra
 * cosa (binario, texto enorme, JSON roto) devuelve `undefined`. El resultado aún hay que validarlo.
 */
export function decodeFrame(raw: unknown): unknown {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_FRAME_CHARS) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
