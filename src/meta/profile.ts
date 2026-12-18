/**
 * El perfil del jugador: su forma, sus valores por defecto y cómo se reconstruye a partir de lo
 * que haya guardado en el teléfono (que puede venir de una versión antigua, estar a medias o
 * directamente roto). Todo son funciones puras: aquí no se toca ningún almacenamiento.
 */
import { CLASSIC_PALETTE_IDS, DEFAULT_BOARD_THEME, DEFAULT_CLASSIC_PALETTE } from '../shared/themes';
import type { BoardThemeId, ClassicPaletteId } from '../shared/themes';
import { TACTIC_IDS } from '../shared/tactics';
import type { TacticId } from '../shared/tactics';
import { DEFAULT_TIME_CONTROL, START_FEN, TIME_CONTROLS } from '../shared/types';
import type { BotLevel, Color, EmoteId, EndReason, TimeControlId } from '../shared/types';
import { normalizeElo } from './elo';
import type { EloState } from './elo';
import { randomDefaultName, sanitizeName } from './names';
import { MAX_TROPHIES, sanitizeTrophies } from './trophies';
import type { Outcome } from './trophies';
import { isBoardThemeId, isEmoteId, unlockedEmotes, unlockedThemes } from './unlocks';

// ── Forma ─────────────────────────────────────────────────────────────────────

export interface Settings {
  /** 0–1. */
  sfxVolume: number;
  /** 0–1. */
  musicVolume: number;
  haptics: boolean;
  emotesMuted: boolean;
  reducedMotion: boolean;
  quality: 'high' | 'low';
  /**
   * Cómo se dibuja el tablero: 'arena' (los guerreros animados, por defecto) o 'classic' (2D plano
   * con piezas Staunton, sin coreografías: para entrenar en serio). Los perfiles antiguos no lo
   * tienen y se quedan en 'arena'.
   */
  boardStyle: BoardStyle;
  /** Colores del tablero clásico. */
  classicPalette: ClassicPaletteId;
}

export type BoardStyle = 'arena' | 'classic';

export interface MatchSummary {
  /** Momento en que terminó (ms desde la época). */
  at: number;
  mode: 'online' | 'bot';
  botLevel?: BotLevel;
  opponentName: string;
  outcome: Outcome;
  reason: EndReason;
  trophiesDelta: number;
  plies: number;
  durationMs: number;
  timeControl: TimeControlId;
  /** Elo antes y después (redondeados) y su diferencia. Faltan en partidas sin rating o antiguas. */
  ratingBefore?: number;
  ratingAfter?: number;
  ratingDelta?: number;
  /**
   * Para el análisis de la partida: jugadas en UCI separadas por espacios («e2e4 e7e5 g1f3»), el color
   * con el que jugaste y el FEN inicial (solo si no es la posición de salida). Las partidas guardadas por
   * versiones antiguas no las tienen (y no se pueden analizar).
   */
  moves?: string;
  color?: Color;
  startFen?: string;
}

export interface Profile {
  version: number;
  id: string;
  name: string;
  createdAt: number;
  trophies: number;
  bestTrophies: number;
  /** Elo de partidas (Glicko-2). Los perfiles antiguos sin él empiezan en 1500 provisional. */
  elo: EloState;
  stats: {
    games: number;
    wins: number;
    losses: number;
    draws: number;
    /** Victorias seguidas ahora mismo (las tablas no la rompen; la derrota sí). */
    streak: number;
    bestStreak: number;
    onlineGames: number;
    botGames: number;
    /** Victorias por jaque mate. */
    mates: number;
  };
  /** Libro de tácticas: veces logradas. */
  tactics: Partial<Record<TacticId, number>>;
  unlocked: { themes: BoardThemeId[]; emotes: EmoteId[] };
  equipped: { theme: BoardThemeId };
  settings: Settings;
  lastTimeControl: TimeControlId;
  lastBotLevel: BotLevel;
  /** Últimas 30 partidas, la más reciente primero. */
  history: MatchSummary[];
  tutorialSeen: boolean;
}

/** Quién pone el reloj y el azar (inyectables para los tests). */
export interface ProfileEnv {
  now: () => number;
  random: () => number;
}

// ── Constantes ────────────────────────────────────────────────────────────────

/**
 * Versión del esquema guardado. Súbela cuando cambie la FORMA del perfil (renombrar o mover
 * campos, cambiar unidades) y añade el paso correspondiente a MIGRATIONS. Añadir un campo nuevo
 * con valor por defecto no lo necesita: `normalizeProfile` ya lo rellena.
 */
export const PROFILE_VERSION = 1;

export const HISTORY_LIMIT = 30;
/** Tope de medias jugadas que se guardan por partida para el análisis (una partida normal tiene < 200). */
export const SAVED_MOVES_LIMIT = 600;

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  sfxVolume: 0.8,
  musicVolume: 0.5,
  haptics: true,
  emotesMuted: false,
  reducedMotion: false,
  quality: 'high',
  boardStyle: 'arena',
  classicPalette: DEFAULT_CLASSIC_PALETTE,
});

/** El nivel 1 «regala piezas»: es el rival adecuado para la primera partida de alguien nuevo. */
export const DEFAULT_BOT_LEVEL: BotLevel = 1;

/** Topes de cordura para contadores que solo deberían crecer de uno en uno. */
const MAX_COUNT = 1_000_000;
const MAX_PLIES = 9_999;
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
/** La fecha más lejana que admite Date. */
const MAX_TIMESTAMP = 8_640_000_000_000_000;
/** No se miran más entradas que estas de un historial guardado (nunca debería haber más de 30). */
const HISTORY_SCAN_LIMIT = 200;

// ── Validadores pequeños ──────────────────────────────────────────────────────

export type RawProfile = Record<string, unknown>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** Entero dentro de [min, max]; lo que no sea un número finito → `fallback`. */
function int(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function isTimeControlId(value: unknown): value is TimeControlId {
  return typeof value === 'string' && hasOwn(TIME_CONTROLS, value);
}

export function isBotLevel(value: unknown): value is BotLevel {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10;
}

export function isOutcome(value: unknown): value is Outcome {
  return value === 'win' || value === 'loss' || value === 'draw';
}

// Como objeto y no como lista para que añadir un motivo en shared/types obligue a añadirlo aquí.
const END_REASONS: Record<EndReason, true> = {
  checkmate: true,
  timeout: true,
  'timeout-insufficient': true,
  resign: true,
  abandon: true,
  stalemate: true,
  insufficient: true,
  threefold: true,
  'fifty-move': true,
  agreement: true,
};

export function isEndReason(value: unknown): value is EndReason {
  return typeof value === 'string' && hasOwn(END_REASONS, value);
}

export function clampPlies(value: unknown): number {
  return int(value, 0, MAX_PLIES, 0);
}

export function clampDuration(value: unknown): number {
  return int(value, 0, MAX_DURATION_MS, 0);
}

/** Hora actual como entero positivo; si el reloj inyectado devuelve basura, la del sistema. */
export function timestamp(env: ProfileEnv): number {
  const t = int(env.now(), 0, MAX_TIMESTAMP, 0);
  return t > 0 ? t : Date.now();
}

// ── Piezas del perfil ─────────────────────────────────────────────────────────

const ID_PATTERN = /^[A-Za-z0-9_-]{6,40}$/;
const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Identificador opaco del dispositivo/jugador. No es secreto ni global: solo distingue perfiles. */
export function randomId(random: () => number): string {
  let id = 'p';
  for (let i = 0; i < 14; i++) {
    const roll = random();
    const unit = typeof roll === 'number' && roll >= 0 && roll < 1 ? roll : 0;
    id += ID_ALPHABET[Math.floor(unit * ID_ALPHABET.length)];
  }
  return id;
}

/**
 * Aplica sobre `base` los campos VÁLIDOS de `patch`; los que falten o tengan un tipo incorrecto
 * se quedan como estaban. Si nada cambia devuelve el mismo objeto `base`.
 */
export function mergeSettings(base: Settings, patch: unknown): Settings {
  if (!isRecord(patch)) return base;
  const volume = (value: unknown, current: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : current;
  const flag = (value: unknown, current: boolean): boolean => (typeof value === 'boolean' ? value : current);
  const next: Settings = {
    sfxVolume: volume(patch.sfxVolume, base.sfxVolume),
    musicVolume: volume(patch.musicVolume, base.musicVolume),
    haptics: flag(patch.haptics, base.haptics),
    emotesMuted: flag(patch.emotesMuted, base.emotesMuted),
    reducedMotion: flag(patch.reducedMotion, base.reducedMotion),
    quality: patch.quality === 'high' || patch.quality === 'low' ? patch.quality : base.quality,
    boardStyle: patch.boardStyle === 'arena' || patch.boardStyle === 'classic' ? patch.boardStyle : base.boardStyle,
    classicPalette: isClassicPaletteId(patch.classicPalette) ? patch.classicPalette : base.classicPalette,
  };
  const unchanged =
    next.sfxVolume === base.sfxVolume &&
    next.musicVolume === base.musicVolume &&
    next.haptics === base.haptics &&
    next.emotesMuted === base.emotesMuted &&
    next.reducedMotion === base.reducedMotion &&
    next.quality === base.quality &&
    next.boardStyle === base.boardStyle &&
    next.classicPalette === base.classicPalette;
  return unchanged ? base : next;
}

function isClassicPaletteId(value: unknown): value is ClassicPaletteId {
  return typeof value === 'string' && (CLASSIC_PALETTE_IDS as readonly string[]).includes(value);
}

/** Construye un resumen de partida con las claves siempre en el mismo orden (JSON estable). */
export function makeSummary(fields: MatchSummary): MatchSummary {
  const { at, mode, botLevel, opponentName, outcome, reason, trophiesDelta, plies, durationMs, timeControl } = fields;
  const rest = { opponentName, outcome, reason, trophiesDelta, plies, durationMs, timeControl };
  // `botLevel` solo existe en partidas contra el bot (y no se guarda como `undefined`).
  const summary: MatchSummary =
    mode === 'bot' && botLevel !== undefined ? { at, mode, botLevel, ...rest } : { at, mode, ...rest };
  // El Elo va entero o no va (partidas sin rating o guardadas por versiones antiguas).
  const { ratingBefore, ratingAfter } = fields;
  if (isRatingValue(ratingBefore) && isRatingValue(ratingAfter)) {
    summary.ratingBefore = Math.round(ratingBefore);
    summary.ratingAfter = Math.round(ratingAfter);
    summary.ratingDelta = summary.ratingAfter - summary.ratingBefore;
  }
  // Las jugadas van con su color (sin él no se sabe desde qué lado mirar la partida).
  const moves = sanitizeSavedMoves(fields.moves);
  if (moves !== undefined && (fields.color === 'w' || fields.color === 'b')) {
    summary.moves = moves;
    summary.color = fields.color;
    const startFen = sanitizeStartFen(fields.startFen);
    if (startFen !== undefined) summary.startFen = startFen;
  }
  return summary;
}

const UCI_TOKEN = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const FEN_SHAPE = /^[pnbrqkPNBRQK1-8]+(?:\/[pnbrqkPNBRQK1-8]+){7} [wb] (?:-|[KQkq]{1,4}) (?:-|[a-h][36]) \d{1,3} \d{1,4}$/;

/**
 * Jugadas guardadas: texto o lista de UCI. Todas deben tener forma UCI (la legalidad la comprueba quien
 * las reproduce) y no pasar de SAVED_MOVES_LIMIT. Si algo no encaja, no se guardan (undefined).
 */
export function sanitizeSavedMoves(value: unknown): string | undefined {
  let list: unknown[];
  if (typeof value === 'string') {
    if (value.length > SAVED_MOVES_LIMIT * 6) return undefined;
    list = value.trim() === '' ? [] : value.trim().split(/\s+/);
  } else if (Array.isArray(value)) {
    list = value;
  } else {
    return undefined;
  }
  if (list.length === 0 || list.length > SAVED_MOVES_LIMIT) return undefined;
  for (const m of list) if (typeof m !== 'string' || !UCI_TOKEN.test(m)) return undefined;
  return list.join(' ');
}

/** FEN inicial guardado: con forma de FEN y distinto de la posición de salida; si no, undefined. */
export function sanitizeStartFen(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 100) return undefined;
  const fen = value.trim();
  if (!FEN_SHAPE.test(fen) || fen === START_FEN) return undefined;
  return fen;
}

function isRatingValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10_000;
}

/** Nombre con el que se guarda a un rival que no trae uno válido. */
export const FALLBACK_OPPONENT_NAME = 'Rival';

function normalizeSummary(value: unknown): MatchSummary | null {
  if (!isRecord(value)) return null;
  // Sin estos datos la entrada no significa nada: se descarta entera.
  if (value.mode !== 'online' && value.mode !== 'bot') return null;
  if (!isOutcome(value.outcome) || !isEndReason(value.reason) || !isTimeControlId(value.timeControl)) return null;
  if (typeof value.at !== 'number' || !Number.isFinite(value.at) || value.at < 0) return null;
  return makeSummary({
    at: int(value.at, 0, MAX_TIMESTAMP, 0),
    mode: value.mode,
    botLevel: value.mode === 'bot' && isBotLevel(value.botLevel) ? value.botLevel : undefined,
    opponentName: sanitizeName(typeof value.opponentName === 'string' ? value.opponentName : '') || FALLBACK_OPPONENT_NAME,
    outcome: value.outcome,
    reason: value.reason,
    trophiesDelta: int(value.trophiesDelta, -MAX_TROPHIES, MAX_TROPHIES, 0),
    plies: clampPlies(value.plies),
    durationMs: clampDuration(value.durationMs),
    timeControl: value.timeControl,
    ratingBefore: isRatingValue(value.ratingBefore) ? value.ratingBefore : undefined,
    ratingAfter: isRatingValue(value.ratingAfter) ? value.ratingAfter : undefined,
    moves: typeof value.moves === 'string' ? value.moves : undefined,
    color: value.color === 'w' || value.color === 'b' ? value.color : undefined,
    startFen: typeof value.startFen === 'string' ? value.startFen : undefined,
  });
}

function normalizeHistory(value: unknown): MatchSummary[] {
  if (!Array.isArray(value)) return [];
  const history: MatchSummary[] = [];
  const scan = Math.min(value.length, HISTORY_SCAN_LIMIT);
  for (let i = 0; i < scan && history.length < HISTORY_LIMIT; i++) {
    const summary = normalizeSummary(value[i]);
    if (summary) history.push(summary);
  }
  return history;
}

function normalizeStats(value: unknown): Profile['stats'] {
  const raw = isRecord(value) ? value : {};
  const count = (v: unknown): number => int(v, 0, MAX_COUNT, 0);
  const wins = count(raw.wins);
  const losses = count(raw.losses);
  const draws = count(raw.draws);
  // Si falta alguno de los tres se conserva el total guardado; nunca menos que su suma.
  const games = Math.max(int(raw.games, 0, 3 * MAX_COUNT, 0), wins + losses + draws);
  const streak = Math.min(count(raw.streak), wins);
  const bestStreak = Math.min(Math.max(count(raw.bestStreak), streak), wins);
  const onlineGames = Math.min(int(raw.onlineGames, 0, 3 * MAX_COUNT, 0), games);
  const botGames = Math.min(int(raw.botGames, 0, 3 * MAX_COUNT, 0), games - onlineGames);
  return {
    games,
    wins,
    losses,
    draws,
    streak,
    bestStreak,
    onlineGames,
    botGames,
    mates: Math.min(count(raw.mates), wins),
  };
}

/** Tope de veces contadas por táctica. */
export const MAX_TACTIC_COUNT = MAX_COUNT;

function normalizeTactics(value: unknown): Partial<Record<TacticId, number>> {
  const tactics: Partial<Record<TacticId, number>> = {};
  if (!isRecord(value)) return tactics;
  // Se recorre el catálogo (no las claves guardadas): orden canónico y fuera lo desconocido.
  for (const id of TACTIC_IDS) {
    if (!hasOwn(value, id)) continue;
    const times = int(value[id], 0, MAX_TACTIC_COUNT, 0);
    if (times > 0) tactics[id] = times;
  }
  return tactics;
}

// ── Crear y reconstruir ───────────────────────────────────────────────────────

/** Un perfil recién estrenado. */
export function createProfile(env: ProfileEnv): Profile {
  return normalizeProfile({}, env);
}

/**
 * Reconstruye un perfil válido a partir de datos de cualquier pinta: conserva cada campo que
 * tenga sentido y pone el valor por defecto en los que falten o vengan con un tipo incorrecto.
 * El resultado siempre tiene las claves en el mismo orden, así que guardar → cargar → guardar
 * produce exactamente el mismo JSON.
 */
export function normalizeProfile(data: RawProfile, env: ProfileEnv): Profile {
  const trophies = sanitizeTrophies(data.trophies, 0);
  const bestTrophies = Math.max(trophies, sanitizeTrophies(data.bestTrophies, 0));

  // Lo ganado por trofeos se concede siempre; lo que ya se tenía (aunque hoy pida más) se respeta.
  const unlocked = isRecord(data.unlocked) ? data.unlocked : {};
  const ownedThemes = Array.isArray(unlocked.themes) ? unlocked.themes.filter(isBoardThemeId) : [];
  const ownedEmotes = Array.isArray(unlocked.emotes) ? unlocked.emotes.filter(isEmoteId) : [];
  const themes = unlockedThemes(bestTrophies, ownedThemes);
  const emotes = unlockedEmotes(bestTrophies, ownedEmotes);

  const equipped = isRecord(data.equipped) ? data.equipped.theme : undefined;
  // Se redondea ANTES de decidir si vale: 0,4 ms «desde 1970» no es una fecha de creación.
  const createdAt = int(data.createdAt, 0, MAX_TIMESTAMP, 0);

  return {
    version: PROFILE_VERSION,
    id: typeof data.id === 'string' && ID_PATTERN.test(data.id) ? data.id : randomId(env.random),
    name: sanitizeName(typeof data.name === 'string' ? data.name : '') || randomDefaultName(env.random),
    createdAt: createdAt > 0 ? createdAt : timestamp(env),
    trophies,
    bestTrophies,
    elo: normalizeElo(data.elo),
    stats: normalizeStats(data.stats),
    tactics: normalizeTactics(data.tactics),
    unlocked: { themes, emotes },
    equipped: { theme: isBoardThemeId(equipped) && themes.includes(equipped) ? equipped : DEFAULT_BOARD_THEME },
    settings: mergeSettings({ ...DEFAULT_SETTINGS }, data.settings),
    lastTimeControl: isTimeControlId(data.lastTimeControl) ? data.lastTimeControl : DEFAULT_TIME_CONTROL,
    lastBotLevel: isBotLevel(data.lastBotLevel) ? data.lastBotLevel : DEFAULT_BOT_LEVEL,
    history: normalizeHistory(data.history),
    tutorialSeen: data.tutorialSeen === true,
  };
}

// ── Migraciones ───────────────────────────────────────────────────────────────

/** Convierte los datos guardados con la versión `from` a la forma de la versión `from + 1`. */
export interface Migration {
  from: number;
  migrate: (data: RawProfile) => RawProfile;
}

/**
 * Pasos de migración, uno por cada salto de versión. La versión 1 es el primer esquema público,
 * así que todavía no hay ninguno. Para añadir uno: sube PROFILE_VERSION a N+1 y añade aquí
 * `{ from: N, migrate }`. Cada paso recibe los datos TAL CUAL estaban guardados (sin validar) y
 * solo tiene que recolocarlos; de validar y rellenar se encarga después `normalizeProfile`.
 */
export const MIGRATIONS: readonly Migration[] = Object.freeze([]);

/**
 * Lleva los datos desde su versión hasta `target` encadenando pasos. Si falta un paso, o uno
 * falla, se queda donde estaba: `normalizeProfile` rescatará lo que encaje.
 * Sin campo `version` válido se asume la versión actual (y se valida como tal).
 */
export function migrateProfileData(
  data: RawProfile,
  steps: readonly Migration[] = MIGRATIONS,
  target: number = PROFILE_VERSION,
): RawProfile {
  let version = typeof data.version === 'number' && Number.isInteger(data.version) ? data.version : target;
  let current = data;
  while (version < target) {
    const step = steps.find((candidate) => candidate.from === version);
    if (!step) break;
    try {
      const migrated: unknown = step.migrate(current);
      if (!isRecord(migrated)) break;
      current = migrated;
    } catch {
      break;
    }
    version++;
  }
  return current;
}

/** Interpreta el texto guardado. null si no es JSON o no es un objeto. Nunca lanza. */
export function parseProfileData(raw: unknown): RawProfile | null {
  if (typeof raw !== 'string' || raw === '') return null;
  try {
    const data: unknown = JSON.parse(raw);
    return isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * De texto guardado a perfil válido: interpreta, migra y normaliza. Si no hay nada guardado o
 * no hay por dónde cogerlo, devuelve un perfil nuevo.
 */
export function loadProfile(raw: unknown, env: ProfileEnv, steps: readonly Migration[] = MIGRATIONS): Profile {
  const data = parseProfileData(raw);
  return data ? profileFromData(data, env, steps) : createProfile(env);
}

/** De datos ya interpretados (un objeto cualquiera) a perfil válido: migra y normaliza. */
export function profileFromData(data: RawProfile, env: ProfileEnv, steps: readonly Migration[] = MIGRATIONS): Profile {
  return normalizeProfile(migrateProfileData(data, steps), env);
}
