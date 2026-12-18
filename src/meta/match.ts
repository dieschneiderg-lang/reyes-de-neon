/**
 * Qué le pasa al perfil cuando termina una partida: trofeos, liga, racha, desbloqueos,
 * Libro de tácticas e historial. Función pura: perfil + resultado → perfil nuevo + recompensas.
 */
import { TACTIC_IDS, isTacticId } from '../shared/tactics';
import type { TacticId } from '../shared/tactics';
import { BOT_LEVELS } from '../shared/types';
import type { BotLevel, EndReason, PlayerInfo, TimeControlId } from '../shared/types';
import { applyEloGame, botElo, MIN_RATED_PLIES, sanitizeOpponentElo } from './elo';
import type { EloChange } from './elo';
import { leagueIndexFor, LEAGUES } from './leagues';
import type { League } from './leagues';
import { masteryFor } from './mastery';
import type { Mastery } from './mastery';
import { sanitizeName } from './names';
import {
  clampDuration,
  clampPlies,
  FALLBACK_OPPONENT_NAME,
  HISTORY_LIMIT,
  isBotLevel,
  isEndReason,
  isOutcome,
  isRecord,
  isTimeControlId,
  makeSummary,
  MAX_TACTIC_COUNT,
  sanitizeSavedMoves,
} from './profile';
import type { Profile } from './profile';
import { sanitizeTrophies, trophyDelta } from './trophies';
import type { Outcome, TrophyContext } from './trophies';
import { UNLOCKS, unlockedEmotes, unlockedThemes } from './unlocks';
import type { Unlockable } from './unlocks';

export interface MatchOutcomeInput {
  mode: 'online' | 'bot';
  botLevel?: BotLevel;
  opponent: PlayerInfo;
  outcome: 'win' | 'loss' | 'draw';
  reason: EndReason;
  /** Tácticas que logró ESTE jugador en la partida (con repeticiones). */
  tactics: TacticId[];
  plies: number;
  durationMs: number;
  timeControl: TimeControlId;
  /**
   * Nivel que de verdad jugó contra ti, para el Elo (p. ej. 4 si Stockfish no cargó y el nivel 5
   * lo jugó el plan B). Sin indicar, `botLevel`.
   */
  botEloLevel?: BotLevel;
  /** Jugadas de la partida (UCI), para poder analizarla desde el historial. Opcional. */
  moves?: readonly string[];
  /** Color con el que jugaste (obligatorio para guardar las jugadas). */
  color?: 'w' | 'b';
  /** FEN inicial, solo si no es la posición de salida. */
  startFen?: string;
}

export interface MatchRewards {
  trophiesBefore: number;
  trophiesAfter: number;
  /** Variación real (ya recortada por el suelo de 0 y los topes del bot). */
  trophiesDelta: number;
  leagueBefore: League;
  leagueAfter: League;
  promoted: boolean;
  demoted: boolean;
  /** Lo desbloqueado por esta partida. */
  unlocked: Unlockable[];
  /** Racha de victorias tras la partida. */
  streak: number;
  /** Tácticas logradas por primera vez en la vida, en el orden en que salieron. */
  newTactics: TacticId[];
  /**
   * Tácticas que han subido de medalla en esta partida, con la medalla en la que quedan.
   * Incluye el estreno (bronce) de las de `newTactics`; filtra `mastery >= 2` si solo quieres plata y oro.
   */
  masteryUps: Array<{ id: TacticId; mastery: Mastery }>;
  /** Cambio de Elo; null si la partida no contó (anulada por terminar antes de la segunda jugada). */
  elo: EloChange | null;
}

/**
 * Contexto para calcular trofeos a partir de lo que llega de fuera. El nivel del bot ausente o
 * inválido se sustituye por el último elegido; los trofeos del rival se acotan a [0, MAX_TROPHIES]
 * y, si no son un número, se toma al rival por un igual.
 */
export function trophyContext(profile: Profile, input: unknown): TrophyContext {
  const data: Record<string, unknown> = isRecord(input) ? input : {};
  const opponent: Record<string, unknown> = isRecord(data.opponent) ? data.opponent : {};
  return {
    mode: data.mode === 'online' ? 'online' : 'bot',
    botLevel: isBotLevel(data.botLevel) ? data.botLevel : profile.lastBotLevel,
    opponentTrophies: sanitizeTrophies(opponent.trophies, profile.trophies),
  };
}

/** Lo que se ganaría o perdería ahora mismo contra ese rival. */
export function previewDeltas(profile: Profile, ctx: TrophyContext): { win: number; loss: number; draw: number } {
  return {
    win: trophyDelta(profile.trophies, ctx, 'win'),
    loss: trophyDelta(profile.trophies, ctx, 'loss'),
    draw: trophyDelta(profile.trophies, ctx, 'draw'),
  };
}

/** Aplica el resultado de una partida. No modifica `profile`: devuelve uno nuevo. */
export function resolveMatch(
  profile: Profile,
  input: MatchOutcomeInput,
  at: number,
): { profile: Profile; rewards: MatchRewards } {
  // Todo lo que llega se trata como dato de fuera (parte viene del rival, por la red): se valida
  // campo a campo y lo que no encaje se sustituye por un valor neutro. Nunca lanza.
  const data: Record<string, unknown> = isRecord(input) ? input : {};
  const ctx = trophyContext(profile, data);
  const outcome: Outcome = isOutcome(data.outcome) ? data.outcome : 'draw';
  const reason: EndReason = isEndReason(data.reason) ? data.reason : outcome === 'draw' ? 'agreement' : 'resign';
  const opponent: Record<string, unknown> = isRecord(data.opponent) ? data.opponent : {};
  const opponentName =
    sanitizeName(typeof opponent.name === 'string' ? opponent.name : '') ||
    (ctx.mode === 'bot' ? BOT_LEVELS[ctx.botLevel].name : FALLBACK_OPPONENT_NAME);

  // ── Trofeos y liga ──
  const trophiesBefore = profile.trophies;
  const trophiesDelta = trophyDelta(trophiesBefore, ctx, outcome);
  const trophiesAfter = trophiesBefore + trophiesDelta;
  const bestTrophies = Math.max(profile.bestTrophies, trophiesAfter);
  const leagueIndexBefore = leagueIndexFor(trophiesBefore);
  const leagueIndexAfter = leagueIndexFor(trophiesAfter);

  // ── Desbloqueos (por máximo histórico): lo que toca y aún no se tiene ──
  const unlocked: Unlockable[] = UNLOCKS.filter(
    (rule) =>
      bestTrophies >= rule.minTrophies &&
      !(rule.item.kind === 'theme'
        ? profile.unlocked.themes.includes(rule.item.id)
        : profile.unlocked.emotes.includes(rule.item.id)),
  ).map((rule) => rule.item);

  // ── Estadísticas y racha ──
  const before = profile.stats;
  const streak = outcome === 'win' ? before.streak + 1 : outcome === 'loss' ? 0 : before.streak;
  const stats: Profile['stats'] = {
    games: before.games + 1,
    wins: before.wins + (outcome === 'win' ? 1 : 0),
    losses: before.losses + (outcome === 'loss' ? 1 : 0),
    draws: before.draws + (outcome === 'draw' ? 1 : 0),
    streak,
    bestStreak: Math.max(before.bestStreak, streak),
    onlineGames: before.onlineGames + (ctx.mode === 'online' ? 1 : 0),
    botGames: before.botGames + (ctx.mode === 'bot' ? 1 : 0),
    mates: before.mates + (outcome === 'win' && reason === 'checkmate' ? 1 : 0),
  };

  // ── Libro de tácticas ──
  const gained = new Map<TacticId, number>();
  if (Array.isArray(data.tactics)) {
    for (const id of data.tactics) {
      if (isTacticId(id)) gained.set(id, (gained.get(id) ?? 0) + 1);
    }
  }
  const newTactics: TacticId[] = [];
  const masteryUps: MatchRewards['masteryUps'] = [];
  for (const [id, times] of gained) {
    const had = profile.tactics[id] ?? 0;
    const has = Math.min(MAX_TACTIC_COUNT, had + times);
    if (had === 0) newTactics.push(id);
    const mastery = masteryFor(has);
    if (mastery > masteryFor(had)) masteryUps.push({ id, mastery });
  }
  // Se reconstruye en el orden del catálogo para que el JSON guardado sea siempre igual.
  const tactics: Profile['tactics'] = {};
  for (const id of TACTIC_IDS) {
    const total = Math.min(MAX_TACTIC_COUNT, (profile.tactics[id] ?? 0) + (gained.get(id) ?? 0));
    if (total > 0) tactics[id] = total;
  }

  // ── Elo (Glicko-2) ──
  // Una partida que acaba antes de que ambos hayan movido (el rival se va nada más entrar, etc.)
  // no cuenta, como en Lichess. El rival: el bot con su Elo fijo, o lo que mandó por la red.
  const plies = clampPlies(data.plies);
  let elo = profile.elo;
  let eloChange: EloChange | null = null;
  if (plies >= MIN_RATED_PLIES) {
    const opponentElo =
      ctx.mode === 'bot'
        ? botElo(isBotLevel(data.botEloLevel) ? data.botEloLevel : ctx.botLevel)
        : sanitizeOpponentElo(opponent.rating, opponent.ratingRd);
    const applied = applyEloGame(profile.elo, opponentElo, outcome, at);
    elo = applied.state;
    eloChange = applied.change;
  }

  // ── Historial ──
  const summary = makeSummary({
    at,
    mode: ctx.mode,
    botLevel: ctx.mode === 'bot' ? ctx.botLevel : undefined,
    opponentName,
    outcome,
    reason,
    trophiesDelta,
    plies,
    durationMs: clampDuration(data.durationMs),
    timeControl: isTimeControlId(data.timeControl) ? data.timeControl : profile.lastTimeControl,
    ratingBefore: eloChange?.before,
    ratingAfter: eloChange?.after,
    // makeSummary valida las jugadas, el color y el FEN (lo que no encaje, no se guarda).
    moves: Array.isArray(data.moves) ? sanitizeSavedMoves(data.moves) : undefined,
    color: data.color === 'w' || data.color === 'b' ? data.color : undefined,
    startFen: typeof data.startFen === 'string' ? data.startFen : undefined,
  });

  const next: Profile = {
    ...profile,
    trophies: trophiesAfter,
    bestTrophies,
    elo,
    stats,
    tactics: gained.size > 0 ? tactics : profile.tactics,
    unlocked:
      unlocked.length > 0
        ? {
            themes: unlockedThemes(bestTrophies, profile.unlocked.themes),
            emotes: unlockedEmotes(bestTrophies, profile.unlocked.emotes),
          }
        : profile.unlocked,
    history: [summary, ...profile.history].slice(0, HISTORY_LIMIT),
  };

  return {
    profile: next,
    rewards: {
      trophiesBefore,
      trophiesAfter,
      trophiesDelta,
      leagueBefore: LEAGUES[leagueIndexBefore],
      leagueAfter: LEAGUES[leagueIndexAfter],
      promoted: leagueIndexAfter > leagueIndexBefore,
      demoted: leagueIndexAfter < leagueIndexBefore,
      unlocked,
      streak,
      newTactics,
      masteryUps,
      elo: eloChange,
    },
  };
}
