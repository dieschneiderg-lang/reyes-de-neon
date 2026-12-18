/**
 * Utilidades compartidas por los tests de src/meta (no forman parte de la API del módulo).
 */
import { BOARD_THEME_IDS } from '../shared/themes';
import { TACTIC_IDS } from '../shared/tactics';
import { EMOTE_IDS } from '../shared/types';
import { leagueFor } from './leagues';
import type { MatchOutcomeInput } from './match';
import { sanitizeName } from './names';
import { HISTORY_LIMIT, isBotLevel, isEndReason, isOutcome, isTimeControlId, PROFILE_VERSION } from './profile';
import type { Profile } from './profile';
import type { StorageLike } from './store';
import { MAX_TROPHIES } from './trophies';
import { STARTER_EMOTES, STARTER_THEMES, UNLOCKS } from './unlocks';

/** Generador pseudoaleatorio con semilla (mulberry32): mismos tests, mismos números. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Almacenamiento en memoria que cuenta lo que se le pide. */
export class MemoryStorage implements StorageLike {
  readonly data = new Map<string, string>();
  reads = 0;
  writes = 0;
  removes = 0;

  getItem(key: string): string | null {
    this.reads++;
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.writes++;
    this.data.set(key, String(value));
  }

  removeItem(key: string): void {
    this.removes++;
    this.data.delete(key);
  }
}

/** Reloj falso: avanza un segundo cada vez que se consulta. */
export function fakeClock(start = 1_700_000_000_000): () => number {
  let t = start;
  return () => {
    t += 1000;
    return t;
  };
}

export function matchInput(overrides: Partial<MatchOutcomeInput> = {}): MatchOutcomeInput {
  return {
    mode: 'online',
    opponent: { name: 'Rival de prueba', trophies: 0 },
    outcome: 'win',
    reason: 'checkmate',
    tactics: [],
    plies: 40,
    durationMs: 95_000,
    timeControl: 'turbo',
    ...overrides,
  };
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/**
 * Revisa TODAS las invariantes de un perfil. Devuelve la lista de problemas (vacía = perfil válido).
 * Se usa sobre todo en el fuzz: cualquier dato de entrada debe acabar en un perfil sin problemas.
 */
export function profileProblems(profile: Profile): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, message: string): void => {
    if (!ok) problems.push(message);
  };
  const p = profile;

  check(p.version === PROFILE_VERSION, 'version');
  check(typeof p.id === 'string' && /^[A-Za-z0-9_-]{6,40}$/.test(p.id), 'id');
  check(typeof p.name === 'string' && p.name.length > 0 && sanitizeName(p.name) === p.name, `name: ${JSON.stringify(p.name)}`);
  check(isCount(p.createdAt) && p.createdAt > 0, 'createdAt');
  check(isCount(p.trophies) && p.trophies <= MAX_TROPHIES, 'trophies');
  check(isCount(p.bestTrophies) && p.bestTrophies <= MAX_TROPHIES && p.bestTrophies >= p.trophies, 'bestTrophies');

  const e = p.elo;
  check(Number.isFinite(e.rating) && e.rating >= 100 && e.rating <= 4000, 'elo.rating');
  check(Number.isFinite(e.rd) && e.rd >= 45 && e.rd <= 350, 'elo.rd');
  check(Number.isFinite(e.vol) && e.vol > 0 && e.vol <= 0.2, 'elo.vol');
  check(isCount(e.games) && isCount(e.peak) && e.peak <= 4000 && isCount(e.lastAt), 'elo: contadores');
  check(Object.keys(e).length === 6, 'elo: claves de más');

  const s = p.stats;
  for (const key of ['games', 'wins', 'losses', 'draws', 'streak', 'bestStreak', 'onlineGames', 'botGames', 'mates'] as const) {
    check(isCount(s[key]), `stats.${key}`);
  }
  check(s.games >= s.wins + s.losses + s.draws, 'stats: games < wins + losses + draws');
  check(s.onlineGames + s.botGames <= s.games, 'stats: online + bot > games');
  check(s.streak <= s.bestStreak && s.bestStreak <= s.wins, 'stats: rachas incoherentes');
  check(s.mates <= s.wins, 'stats: mates > wins');
  check(Object.keys(s).length === 9, 'stats: claves de más');

  const tacticKeys = Object.keys(p.tactics);
  check(tacticKeys.every((id) => (TACTIC_IDS as readonly string[]).includes(id)), 'tactics: id desconocido');
  check(Object.values(p.tactics).every((n) => isCount(n) && n > 0), 'tactics: contador inválido');
  check(
    tacticKeys.join() === TACTIC_IDS.filter((id) => tacticKeys.includes(id)).join(),
    'tactics: orden no canónico',
  );

  const { themes, emotes } = p.unlocked;
  check(Array.isArray(themes) && themes.join() === BOARD_THEME_IDS.filter((id) => themes.includes(id)).join(), 'unlocked.themes');
  check(Array.isArray(emotes) && emotes.join() === EMOTE_IDS.filter((id) => emotes.includes(id)).join(), 'unlocked.emotes');
  check(STARTER_THEMES.every((id) => themes.includes(id)), 'faltan temas iniciales');
  check(STARTER_EMOTES.every((id) => emotes.includes(id)), 'faltan emotes iniciales');
  for (const rule of UNLOCKS) {
    if (p.bestTrophies < rule.minTrophies) continue;
    const owned = rule.item.kind === 'theme' ? themes.includes(rule.item.id) : emotes.includes(rule.item.id);
    check(owned, `falta el desbloqueo ganado ${rule.item.id}`);
  }
  check(themes.includes(p.equipped.theme), 'equipped.theme no desbloqueado');

  const st = p.settings;
  check(typeof st.sfxVolume === 'number' && st.sfxVolume >= 0 && st.sfxVolume <= 1, 'settings.sfxVolume');
  check(typeof st.musicVolume === 'number' && st.musicVolume >= 0 && st.musicVolume <= 1, 'settings.musicVolume');
  check(typeof st.haptics === 'boolean', 'settings.haptics');
  check(typeof st.emotesMuted === 'boolean', 'settings.emotesMuted');
  check(typeof st.reducedMotion === 'boolean', 'settings.reducedMotion');
  check(st.quality === 'high' || st.quality === 'low', 'settings.quality');
  check(st.boardStyle === 'arena' || st.boardStyle === 'classic', 'settings.boardStyle');
  check(st.classicPalette === 'madera' || st.classicPalette === 'pizarra', 'settings.classicPalette');
  check(Object.keys(st).length === 8, 'settings: claves de más');

  check(isTimeControlId(p.lastTimeControl), 'lastTimeControl');
  check(isBotLevel(p.lastBotLevel), 'lastBotLevel');
  check(typeof p.tutorialSeen === 'boolean', 'tutorialSeen');

  check(Array.isArray(p.history) && p.history.length <= HISTORY_LIMIT, 'history: longitud');
  p.history.forEach((m, i) => {
    const where = `history[${i}]`;
    check(isCount(m.at), `${where}.at`);
    check(m.mode === 'online' || m.mode === 'bot', `${where}.mode`);
    check(m.mode === 'bot' ? m.botLevel === undefined || isBotLevel(m.botLevel) : !('botLevel' in m), `${where}.botLevel`);
    check(typeof m.opponentName === 'string' && m.opponentName.length > 0 && sanitizeName(m.opponentName) === m.opponentName, `${where}.opponentName`);
    check(isOutcome(m.outcome), `${where}.outcome`);
    check(isEndReason(m.reason), `${where}.reason`);
    check(Number.isInteger(m.trophiesDelta) && Math.abs(m.trophiesDelta) <= MAX_TROPHIES, `${where}.trophiesDelta`);
    check(isCount(m.plies), `${where}.plies`);
    check(isCount(m.durationMs), `${where}.durationMs`);
    check(isTimeControlId(m.timeControl), `${where}.timeControl`);
    const hasElo = 'ratingBefore' in m || 'ratingAfter' in m || 'ratingDelta' in m;
    if (hasElo) {
      check(
        Number.isInteger(m.ratingBefore) &&
          Number.isInteger(m.ratingAfter) &&
          m.ratingDelta === (m.ratingAfter as number) - (m.ratingBefore as number),
        `${where}: Elo incoherente`,
      );
    }
  });

  check(Object.keys(p).length === 16, 'perfil: claves de más o de menos');
  // La liga siempre se puede calcular.
  check(typeof leagueFor(p.trophies).name === 'string', 'liga');
  return problems;
}
