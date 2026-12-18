import { describe, expect, it } from 'vitest';
import { TACTIC_IDS } from '../shared/tactics';
import { DEFAULT_NAMES } from './names';
import {
  createProfile,
  DEFAULT_SETTINGS,
  loadProfile,
  migrateProfileData,
  MIGRATIONS,
  normalizeProfile,
  parseProfileData,
  PROFILE_VERSION,
} from './profile';
import type { Migration, Profile, ProfileEnv, RawProfile } from './profile';
import { DEFAULT_STORAGE_KEY, ProfileStore } from './store';
import { fakeClock, matchInput, MemoryStorage, profileProblems, seededRandom } from './test-helpers';

const KEY = DEFAULT_STORAGE_KEY;
const env = (seed = 1): ProfileEnv => ({ now: () => 1_700_000_000_000, random: seededRandom(seed) });

function storeWith(raw: string, seed = 1): { store: ProfileStore; storage: MemoryStorage } {
  const storage = new MemoryStorage();
  storage.data.set(KEY, raw);
  return { store: new ProfileStore({ storage, now: fakeClock(), random: seededRandom(seed) }), storage };
}

/** Un perfil con de todo: partidas de los dos modos, tácticas, desbloqueos, ajustes cambiados… */
function richProfile(): Profile {
  const random = seededRandom(2024);
  const store = new ProfileStore({ storage: null, now: fakeClock(), random });
  store.setName('Dama Veloz');
  store.updateSettings({ sfxVolume: 0.35, musicVolume: 0.1, haptics: false, emotesMuted: true, reducedMotion: true, quality: 'low' });
  store.setLastChoices({ timeControl: 'bala', botLevel: 3 });
  store.markTutorialSeen();
  for (let i = 0; i < 70; i++) {
    const roll = random();
    const online = i % 3 !== 0;
    store.applyMatch(
      matchInput({
        mode: online ? 'online' : 'bot',
        botLevel: online ? undefined : ((1 + (i % 4)) as 1 | 2 | 3 | 4),
        opponent: { name: `Rival ${i}`, trophies: Math.floor(random() * 800) },
        outcome: roll < 0.7 ? 'win' : roll < 0.9 ? 'loss' : 'draw',
        reason: roll < 0.7 ? 'checkmate' : roll < 0.9 ? 'timeout' : 'threefold',
        tactics: [TACTIC_IDS[i % TACTIC_IDS.length], 'jaque', TACTIC_IDS[(i * 7) % TACTIC_IDS.length]],
        plies: 20 + i,
        durationMs: 60_000 + i * 1000,
        timeControl: (['bala', 'turbo', 'blitz'] as const)[i % 3],
      }),
    );
  }
  expect(store.equipTheme('plasma')).toBe(true);
  const profile = store.get();
  expect(profile.history).toHaveLength(30);
  expect(profile.trophies).toBeGreaterThan(350);
  expect(profileProblems(profile)).toEqual([]);
  return profile;
}

describe('esquema con versión', () => {
  it('el perfil guardado lleva la versión actual', () => {
    const storage = new MemoryStorage();
    new ProfileStore({ storage });
    expect(JSON.parse(storage.data.get(KEY)!).version).toBe(PROFILE_VERSION);
    expect(createProfile(env()).version).toBe(PROFILE_VERSION);
  });

  it('no hay migraciones pendientes de escribir: una por cada versión anterior a la actual', () => {
    // Si subes PROFILE_VERSION sin añadir su paso a MIGRATIONS, esto falla.
    expect(MIGRATIONS.map((step) => step.from).sort((a, b) => a - b)).toEqual(
      Array.from({ length: PROFILE_VERSION - 1 }, (_, i) => i + 1),
    );
  });

  // ── Una versión anterior INVENTADA para probar el mecanismo ──────────────────
  // «Versión 0»: un prototipo con los campos planos y en español, las tácticas como lista
  // de ids (una entrada por vez lograda) y el sonido como un simple sí/no.
  const v0 = {
    version: 0,
    nombre: '  Ana la Brava ',
    copas: 420,
    record: 510,
    ganadas: 12,
    perdidas: 7,
    tablas: 1,
    racha: 2,
    tema: 'plasma',
    sonido: false,
    tacticas: ['jaque', 'tenedor', 'jaque', 'inventada', 'mate'],
    tutorial: true,
  };
  const fromV0: Migration = {
    from: 0,
    migrate: (old) => {
      const counts: Record<string, number> = {};
      if (Array.isArray(old.tacticas)) for (const id of old.tacticas) counts[String(id)] = (counts[String(id)] ?? 0) + 1;
      return {
        version: 1,
        name: old.nombre,
        trophies: old.copas,
        bestTrophies: old.record,
        stats: { wins: old.ganadas, losses: old.perdidas, draws: old.tablas, streak: old.racha },
        tactics: counts,
        equipped: { theme: old.tema },
        settings: old.sonido === false ? { sfxVolume: 0, musicVolume: 0 } : {},
        tutorialSeen: old.tutorial,
      };
    },
  };

  it('migra un perfil de una versión anterior (inventada) y conserva el progreso', () => {
    const p = loadProfile(JSON.stringify(v0), env(), [fromV0]);
    expect(profileProblems(p)).toEqual([]);
    expect(p.version).toBe(PROFILE_VERSION);
    expect(p.name).toBe('Ana la Brava');
    expect(p.trophies).toBe(420);
    expect(p.bestTrophies).toBe(510);
    expect(p.stats).toEqual({ games: 20, wins: 12, losses: 7, draws: 1, streak: 2, bestStreak: 2, onlineGames: 0, botGames: 0, mates: 0 });
    expect(p.tactics).toEqual({ jaque: 2, mate: 1, tenedor: 1 }); // la inventada se cae
    // Los desbloqueos se deducen del récord (510): no hacía falta migrarlos.
    expect(p.unlocked.themes).toEqual(['neon', 'plasma', 'circuito']);
    expect(p.unlocked.emotes).toEqual(['risa', 'llanto', 'furia', 'pulgar', 'gg', 'uy', 'zzz']);
    expect(p.equipped.theme).toBe('plasma');
    expect(p.settings).toEqual({ ...DEFAULT_SETTINGS, sfxVolume: 0, musicVolume: 0 });
    expect(p.tutorialSeen).toBe(true);
    // Lo que la versión vieja no tenía sale con su valor por defecto.
    expect(p.history).toEqual([]);
    expect(p.lastTimeControl).toBe('turbo');
    expect(p.id).toMatch(/^p[0-9a-z]{14}$/);
    // Y una vez migrado ya es un perfil normal: guardar → cargar no lo cambia.
    expect(loadProfile(JSON.stringify(p), env(5))).toEqual(p);
  });

  it('encadena varios saltos de versión en orden (0 → 1 → 2 → 3)', () => {
    const trail: number[] = [];
    const steps: Migration[] = [
      // Desordenados a propósito: se elige por `from`, no por posición.
      { from: 2, migrate: (d) => (trail.push(2), { ...d, version: 3, trophies: (d.trophies as number) * 10 }) },
      { from: 0, migrate: (d) => (trail.push(0), { version: 1, trophies: d.copas }) },
      { from: 1, migrate: (d) => (trail.push(1), { ...d, version: 2, trophies: (d.trophies as number) + 1 }) },
    ];
    expect(migrateProfileData({ version: 0, copas: 4 }, steps, 3)).toEqual({ version: 3, trophies: 50 });
    expect(trail).toEqual([0, 1, 2]);
    // Desde una versión intermedia solo corre lo que falta.
    trail.length = 0;
    expect(migrateProfileData({ version: 2, trophies: 7 }, steps, 3)).toEqual({ version: 3, trophies: 70 });
    expect(trail).toEqual([2]);
    // Ya al día: no se toca.
    const current = { version: 3, trophies: 9 };
    expect(migrateProfileData(current, steps, 3)).toBe(current);
  });

  it('si falta un paso, o uno falla, se queda con lo que tenía y no lanza', () => {
    const broken: Migration[] = [
      { from: 0, migrate: (d) => ({ ...d, version: 1, paso0: true }) },
      {
        from: 1,
        migrate: () => {
          throw new Error('migración rota');
        },
      },
    ];
    expect(migrateProfileData({ version: 0, trophies: 5 }, broken, 3)).toEqual({ version: 1, trophies: 5, paso0: true });
    expect(migrateProfileData({ version: 0, trophies: 5 }, [], 3)).toEqual({ version: 0, trophies: 5 });
    const notAnObject: Migration[] = [{ from: 0, migrate: () => 'ups' as unknown as RawProfile }];
    expect(migrateProfileData({ version: 0, trophies: 5 }, notAnObject, 1)).toEqual({ version: 0, trophies: 5 });
    // Aun con la migración rota, lo que encaja en el esquema actual se rescata.
    const p = loadProfile(JSON.stringify({ version: 0, trophies: 5, name: 'Ana' }), env(), broken);
    expect([p.trophies, p.name, p.version]).toEqual([5, 'Ana', PROFILE_VERSION]);
    expect(profileProblems(p)).toEqual([]);
  });

  it('versiones raras: sin versión, futura, negativa o que no es un entero → se valida como la actual', () => {
    for (const version of [undefined, null, 'dos', 1.5, -3, 0, 999, Number.MAX_SAFE_INTEGER, {}, []]) {
      const raw = JSON.stringify({ version, trophies: 77, name: 'Ana', tutorialSeen: true });
      const { store, storage } = storeWith(raw);
      const p = store.get();
      expect(profileProblems(p)).toEqual([]);
      expect([p.version, p.trophies, p.name, p.tutorialSeen]).toEqual([PROFILE_VERSION, 77, 'Ana', true]);
      // Se reescribe ya normalizado y con la versión actual.
      expect(JSON.parse(storage.data.get(KEY)!)).toEqual(p);
    }
    // Un número de versión disparatado no deja el bucle de migración dando vueltas.
    expect(migrateProfileData({ version: -1e15 }, [fromV0], 1)).toEqual({ version: -1e15 });
  });
});

describe('datos corruptos', () => {
  it('si lo guardado no es un objeto JSON, se empieza de cero sin lanzar', () => {
    const garbage = ['', ' ', 'null', 'undefined', 'true', '42', '"hola"', '[]', '[1,2,3]', '{', '{"name":', '{"a":1}}', 'NaN', '<html>', '\u0000\u0001', '{"name":"Ana"', "{'name':'Ana'}"];
    for (const raw of garbage) {
      expect(parseProfileData(raw)).toBeNull();
      const { store, storage } = storeWith(raw);
      const p = store.get();
      expect(profileProblems(p)).toEqual([]);
      expect(p.trophies).toBe(0);
      expect(DEFAULT_NAMES).toContain(p.name);
      // Queda reparado en el almacenamiento.
      expect(JSON.parse(storage.data.get(KEY)!)).toEqual(p);
      store.applyMatch(matchInput());
      expect(store.get().trophies).toBe(30);
    }
    for (const notText of [undefined, null, 42, {}, []]) expect(parseProfileData(notText)).toBeNull();
  });

  it('un JSON con anidamiento absurdo tampoco lo tumba', () => {
    const deep = `${'['.repeat(200_000)}${']'.repeat(200_000)}`;
    expect(() => storeWith(deep)).not.toThrow();
    const nested = `{"stats":${'{"a":'.repeat(50_000)}1${'}'.repeat(50_000)}}`;
    expect(() => storeWith(nested)).not.toThrow();
    expect(profileProblems(storeWith(nested).store.get())).toEqual([]);
  });

  it('un perfil anterior al estilo de tablero conserva sus ajustes y entra en modo arena', () => {
    const rich = richProfile();
    const old = JSON.parse(JSON.stringify(rich)) as RawProfile;
    const oldSettings = old.settings as Record<string, unknown>;
    delete oldSettings.boardStyle;
    delete oldSettings.classicPalette;
    const p = loadProfile(JSON.stringify(old), env());
    expect(profileProblems(p)).toEqual([]);
    expect(p.settings).toEqual({ ...rich.settings, boardStyle: 'arena', classicPalette: 'madera' });
    expect(p.trophies).toBe(rich.trophies);
    // Y uno que ya lo tenía en clásico lo mantiene; un valor basura vuelve al de por defecto.
    oldSettings.boardStyle = 'classic';
    oldSettings.classicPalette = 'pizarra';
    expect(loadProfile(JSON.stringify(old), env()).settings.boardStyle).toBe('classic');
    expect(loadProfile(JSON.stringify(old), env()).settings.classicPalette).toBe('pizarra');
    oldSettings.boardStyle = 42;
    oldSettings.classicPalette = 'neon';
    expect(loadProfile(JSON.stringify(old), env()).settings.boardStyle).toBe('arena');
    expect(loadProfile(JSON.stringify(old), env()).settings.classicPalette).toBe('madera');
  });

  it('un objeto vacío es un perfil nuevo', () => {
    const p = loadProfile('{}', env());
    expect(profileProblems(p)).toEqual([]);
    expect(p).toEqual(createProfile(env()));
  });

  it('campos de tipo incorrecto: se recupera lo recuperable y lo demás vuelve al valor por defecto', () => {
    const raw = JSON.stringify({
      version: PROFILE_VERSION,
      id: 12345, // mal → se regenera
      name: ['no', 'es', 'texto'], // mal → nombre por defecto
      createdAt: 'ayer', // mal → ahora
      trophies: 640, // bien
      bestTrophies: 'muchos', // mal → al menos los actuales
      stats: { games: 50, wins: 30, losses: '15', draws: 5, streak: 4, bestStreak: null, onlineGames: 40, botGames: 10, mates: 12 },
      tactics: { jaque: 14, tenedor: '3', mate: -2, 'clavada-absoluta': 2.6, inventada: 9, pincho: 1e12, bateria: null },
      unlocked: { themes: ['plasma', 'inventado', 7, 'plasma'], emotes: 'todos' },
      equipped: { theme: 'solar' }, // desbloqueado por récord → se respeta
      settings: { sfxVolume: 0.3, musicVolume: 'alto', haptics: false, emotesMuted: 'no', reducedMotion: true, quality: 'ultra', extra: 1 },
      lastTimeControl: 'blitz',
      lastBotLevel: 17,
      history: [
        { at: 1000, mode: 'online', opponentName: 'Bueno', outcome: 'win', reason: 'checkmate', trophiesDelta: 30, plies: 40, durationMs: 90_000, timeControl: 'turbo' },
        'basura',
        null,
        { at: 900, mode: 'online', opponentName: 'Sin resultado', reason: 'checkmate', timeControl: 'turbo' },
        { at: 800, mode: 'bot', botLevel: 19, opponentName: '\u0000', outcome: 'loss', reason: 'timeout', trophiesDelta: 'x', plies: -4, durationMs: 1e15, timeControl: 'bala' },
        { at: 'nunca', mode: 'bot', outcome: 'win', reason: 'checkmate', timeControl: 'bala' },
        { at: 700, mode: 'bot', outcome: 'win', reason: 'porque sí', timeControl: 'bala' },
        { at: 600, mode: 'bot', outcome: 'win', reason: 'checkmate', timeControl: 'eterno' },
      ],
      tutorialSeen: 'sí',
      sobra: { cualquier: 'cosa' },
    });
    const { store, storage } = storeWith(raw);
    const p = store.get();
    expect(profileProblems(p)).toEqual([]);

    expect(p.id).toMatch(/^p[0-9a-z]{14}$/);
    expect(DEFAULT_NAMES).toContain(p.name);
    expect(p.createdAt).toBeGreaterThan(1_700_000_000_000);
    expect(p.trophies).toBe(640);
    expect(p.bestTrophies).toBe(640);
    expect(p.stats).toEqual({ games: 50, wins: 30, losses: 0, draws: 5, streak: 4, bestStreak: 4, onlineGames: 40, botGames: 10, mates: 12 });
    expect(p.tactics).toEqual({ pincho: 1_000_000, 'clavada-absoluta': 3, jaque: 14 });
    // Temas: los iniciales + los ganados con 640 de récord; emotes igual (la lista guardada era basura).
    expect(p.unlocked.themes).toEqual(['neon', 'plasma', 'circuito', 'solar']);
    expect(p.unlocked.emotes).toEqual(['risa', 'llanto', 'furia', 'pulgar', 'gg', 'uy', 'zzz']);
    expect(p.equipped.theme).toBe('solar');
    expect(p.settings).toEqual({ ...DEFAULT_SETTINGS, sfxVolume: 0.3, haptics: false, reducedMotion: true });
    expect(p.lastTimeControl).toBe('blitz');
    expect(p.lastBotLevel).toBe(1);
    expect(p.history).toEqual([
      { at: 1000, mode: 'online', opponentName: 'Bueno', outcome: 'win', reason: 'checkmate', trophiesDelta: 30, plies: 40, durationMs: 90_000, timeControl: 'turbo' },
      { at: 800, mode: 'bot', opponentName: 'Rival', outcome: 'loss', reason: 'timeout', trophiesDelta: 0, plies: 0, durationMs: 86_400_000, timeControl: 'bala' },
    ]);
    expect(p.tutorialSeen).toBe(false);
    expect('sobra' in p).toBe(false);
    expect(JSON.parse(storage.data.get(KEY)!)).toEqual(p);
  });

  it('números fuera de rango: se acotan en vez de tirarlos', () => {
    // 1e999 es JSON válido y se lee como Infinity.
    const raw = `{"trophies":-50,"bestTrophies":1e999,"stats":{"wins":3.7,"losses":-2,"draws":1e999,"games":2,"streak":99,"bestStreak":1,"mates":50},"createdAt":-5,"settings":{"sfxVolume":9,"musicVolume":-1e999},"lastBotLevel":2.0}`;
    const p = loadProfile(raw, env());
    expect(profileProblems(p)).toEqual([]);
    expect(p.trophies).toBe(0);
    expect(p.bestTrophies).toBe(0); // Infinity no es un récord creíble
    expect(p.stats).toEqual({ games: 4, wins: 4, losses: 0, draws: 0, streak: 4, bestStreak: 4, onlineGames: 0, botGames: 0, mates: 4 });
    expect(p.createdAt).toBe(1_700_000_000_000);
    expect(p.settings.sfxVolume).toBe(1);
    expect(p.settings.musicVolume).toBe(DEFAULT_SETTINGS.musicVolume);
    expect(p.lastBotLevel).toBe(2);
    expect(loadProfile('{"trophies":123456789,"bestTrophies":5}', env()).bestTrophies).toBe(99_999);
  });

  it('un tema equipado que no está desbloqueado vuelve al neon; uno guardado como desbloqueado se respeta', () => {
    expect(loadProfile('{"trophies":0,"equipped":{"theme":"trono"}}', env()).equipped.theme).toBe('neon');
    const kept = loadProfile('{"trophies":0,"unlocked":{"themes":["trono"],"emotes":["corona","corona"]},"equipped":{"theme":"trono"}}', env());
    expect(kept.equipped.theme).toBe('trono');
    expect(kept.unlocked.themes).toEqual(['neon', 'trono']);
    expect(kept.unlocked.emotes).toEqual(['risa', 'pulgar', 'gg', 'uy', 'corona']);
    expect(profileProblems(kept)).toEqual([]);
  });

  it('un historial desmesurado se recorta a 30 sin atascarse', () => {
    const entry = { at: 5, mode: 'online', opponentName: 'x', outcome: 'win', reason: 'resign', trophiesDelta: 30, plies: 1, durationMs: 1, timeControl: 'bala' };
    const raw = JSON.stringify({ history: Array.from({ length: 50_000 }, (_, i) => ({ ...entry, at: 50_000 - i })) });
    const p = loadProfile(raw, env());
    expect(p.history).toHaveLength(30);
    expect(p.history[0].at).toBe(50_000);
    expect(p.history[29].at).toBe(49_971);
  });

  it('claves con trampa (__proto__, constructor) no contaminan nada', () => {
    const raw = '{"__proto__":{"trophies":999,"polluted":true},"constructor":{"prototype":{"polluted":true}},"tactics":{"__proto__":{"jaque":5},"constructor":3,"toString":4,"jaque":2},"lastTimeControl":"constructor","stats":{"__proto__":{"wins":9}}}';
    const p = loadProfile(raw, env());
    expect(profileProblems(p)).toEqual([]);
    expect(p.trophies).toBe(0);
    expect(p.tactics).toEqual({ jaque: 2 });
    expect(p.lastTimeControl).toBe('turbo');
    expect(p.stats.wins).toBe(0);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(p)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(p.tactics)).toBe(Object.prototype);
  });
});

// ── Fuzz ──────────────────────────────────────────────────────────────────────

const KEY_POOL = [
  'version', 'id', 'name', 'createdAt', 'trophies', 'bestTrophies', 'stats', 'games', 'wins', 'losses', 'draws', 'streak',
  'bestStreak', 'onlineGames', 'botGames', 'mates', 'tactics', 'unlocked', 'themes', 'emotes', 'equipped', 'theme', 'settings',
  'sfxVolume', 'musicVolume', 'haptics', 'emotesMuted', 'reducedMotion', 'quality', 'boardStyle', 'classicPalette', 'lastTimeControl', 'lastBotLevel', 'history',
  'tutorialSeen', 'at', 'mode', 'botLevel', 'opponentName', 'outcome', 'reason', 'trophiesDelta', 'plies', 'durationMs',
  'timeControl', 'jaque', 'mate', 'tenedor', '__proto__', 'constructor', 'toString', 'length', '', '0',
];
const STRING_POOL = [
  '', ' ', 'neon', 'plasma', 'trono', 'risa', 'corona', 'jaque', 'mate', 'online', 'bot', 'win', 'loss', 'draw', 'checkmate',
  'timeout', 'turbo', 'bala', 'blitz', 'high', 'low', 'arena', 'classic', 'madera', 'pizarra', 'Ana', 'p0123456789abcd', '\u0000', '‮', '👑', '__proto__', '1',
  'true', 'null', 'NaN', 'x'.repeat(300), '\uD800',
];
const NUMBER_POOL = [
  0, 1, -1, 2, 3, 4, 5, 29, 30, 150, 1300, 99_999, 100_000, 1e9, -1e9, 0.5, 1.5, -0.5, 1e308, -1e308, 5e-324,
  Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, 1_700_000_000_000,
];

function randomJson(random: () => number, depth: number): unknown {
  const pick = <T,>(pool: readonly T[]): T => pool[Math.floor(random() * pool.length)];
  const roll = random();
  if (depth <= 0 || roll < 0.55) {
    const kind = random();
    if (kind < 0.1) return null;
    if (kind < 0.2) return random() < 0.5;
    if (kind < 0.55) return random() < 0.7 ? pick(NUMBER_POOL) : (random() - 0.5) * 10 ** Math.floor(random() * 12);
    return pick(STRING_POOL);
  }
  if (roll < 0.75) {
    const length = random() < 0.05 ? 80 : Math.floor(random() * 6);
    return Array.from({ length }, () => randomJson(random, depth - 1));
  }
  const object: Record<string, unknown> = {};
  const size = Math.floor(random() * 10);
  for (let i = 0; i < size; i++) {
    // defineProperty para que '__proto__' sea una clave más (como hace JSON.parse) y no cambie el prototipo.
    Object.defineProperty(object, pick(KEY_POOL), { value: randomJson(random, depth - 1), enumerable: true, writable: true, configurable: true });
  }
  return object;
}

/** Comprobaciones que debe pasar CUALQUIER texto guardado. */
function expectSurvives(raw: string, seed: number): Profile {
  // Directo, sin el «por si acaso» del constructor del store: aquí un throw se ve.
  const profile = loadProfile(raw, env(seed));
  const problems = profileProblems(profile);
  if (problems.length > 0) throw new Error(`perfil inválido (${problems.join('; ')}) a partir de: ${raw.slice(0, 300)}`);
  // Canónico: guardar → cargar da exactamente lo mismo (así no se reescribe en cada arranque).
  const json = JSON.stringify(profile);
  const again = loadProfile(json, env(seed + 1));
  expect(JSON.stringify(again)).toBe(json);
  return profile;
}

describe('fuzz: cualquier cosa guardada acaba en un perfil válido', () => {
  it('JSON aleatorio (4000 casos)', () => {
    const random = seededRandom(20_260_101);
    for (let i = 0; i < 4000; i++) {
      const value = randomJson(random, 4);
      // La mitad, forzados a ser objetos con pinta de perfil en el primer nivel.
      const data = i % 2 === 0 ? value : { ...(randomJson(random, 0) === null ? {} : (createProfile(env(i)) as object)), ...(typeof value === 'object' ? value : { trophies: value }) };
      const raw = JSON.stringify(data) ?? 'null';
      const profile = expectSurvives(raw, i);

      if (i % 8 === 0) {
        // Y con ese perfil se puede seguir jugando y guardando con normalidad.
        const { store, storage } = storeWith(raw, i);
        expect(JSON.parse(storage.data.get(KEY)!)).toEqual(store.get());
        const before = store.get().stats.games;
        const rewards = store.applyMatch(matchInput({ outcome: random() < 0.5 ? 'win' : 'loss', tactics: ['jaque'], opponent: { name: 'x', trophies: profile.trophies } }));
        expect(store.get().stats.games).toBe(before + 1);
        expect(rewards.trophiesAfter).toBe(store.get().trophies);
        expect(profileProblems(store.get())).toEqual([]);
        const writes = storage.writes;
        const reloaded = new ProfileStore({ storage, random: seededRandom(i + 1) });
        expect(reloaded.get()).toEqual(store.get());
        expect(storage.writes).toBe(writes);
      }
    }
  });

  it('perfil real con campos estropeados al azar (6000 casos): lo que no se tocó se conserva', () => {
    const base = richProfile();
    const baseJson = JSON.stringify(base);
    const random = seededRandom(42);
    const pick = <T,>(pool: readonly T[]): T => pool[Math.floor(random() * pool.length)];
    const independent = ['id', 'name', 'createdAt', 'trophies', 'stats', 'tactics', 'settings', 'lastTimeControl', 'lastBotLevel', 'history', 'tutorialSeen'] as const;
    let preservedChecks = 0;

    for (let i = 0; i < 6000; i++) {
      const data = JSON.parse(baseJson) as Record<string, unknown>;
      const touched = new Set<string>();
      const mutations = 1 + Math.floor(random() * 4);
      for (let m = 0; m < mutations; m++) {
        // Baja por el árbol hasta un punto al azar y lo estropea.
        const top = pick(Object.keys(data));
        touched.add(top);
        let parent: Record<string, unknown> | unknown[] = data;
        let key: string | number = top;
        while (random() < 0.6) {
          const child: unknown = (parent as Record<string | number, unknown>)[key];
          if (typeof child !== 'object' || child === null) break;
          const keys: Array<string | number> = Array.isArray(child) ? child.map((_, index) => index) : Object.keys(child);
          if (keys.length === 0) break;
          parent = child as Record<string, unknown> | unknown[];
          key = pick(keys);
        }
        const slot = parent as Record<string | number, unknown>;
        const action = random();
        if (action < 0.55) slot[key] = randomJson(random, 3);
        else if (action < 0.7) delete slot[key];
        else if (action < 0.8) slot[key] = pick(NUMBER_POOL);
        else if (action < 0.9) slot[key] = pick(STRING_POOL);
        else if (Array.isArray(slot[key])) (slot[key] as unknown[]).push(randomJson(random, 2), ...(slot[key] as unknown[]));
        else slot[key] = [slot[key], slot[key]];
      }

      const profile = expectSurvives(JSON.stringify(data), i);
      for (const field of independent) {
        if (touched.has(field)) continue;
        expect(profile[field]).toEqual(base[field]);
        preservedChecks++;
      }
      if (!touched.has('trophies') && !touched.has('bestTrophies')) expect(profile.bestTrophies).toBe(base.bestTrophies);
      if (!touched.has('unlocked')) {
        // El récord solo puede haber subido: nunca se pierde nada de lo que ya se tenía.
        for (const id of base.unlocked.themes) expect(profile.unlocked.themes).toContain(id);
        for (const id of base.unlocked.emotes) expect(profile.unlocked.emotes).toContain(id);
        if (!touched.has('equipped')) expect(profile.equipped).toEqual(base.equipped);
      }
    }
    expect(preservedChecks).toBeGreaterThan(40_000);
  });

  it('texto guardado dañado: truncado, con caracteres cambiados o con números imposibles (3000 casos)', () => {
    const baseJson = JSON.stringify(richProfile());
    const random = seededRandom(7);
    let parsedAnyway = 0;
    for (let i = 0; i < 3000; i++) {
      let raw = baseJson;
      const kind = i % 6;
      if (kind === 0) {
        raw = raw.slice(0, Math.floor(random() * raw.length));
      } else if (kind === 1) {
        // Cambia unos cuantos caracteres por otros cualesquiera.
        const chars = raw.split('');
        for (let k = 0; k < 1 + Math.floor(random() * 5); k++) {
          chars[Math.floor(random() * chars.length)] = String.fromCharCode(32 + Math.floor(random() * 95));
        }
        raw = chars.join('');
      } else if (kind === 2) {
        // Sustituye números por valores que JSON acepta pero no caben (Infinity al leerlos) o absurdos.
        raw = raw.replace(/-?\d+(\.\d+)?/g, (match) => (random() < 0.08 ? ['1e999', '-1e999', '1e400', '-0', '9'.repeat(40), '0.000001'][Math.floor(random() * 6)] : match));
      } else if (kind === 3) {
        // Cambia el tipo de valores sueltos.
        raw = raw.replace(/:(true|false|"[^"]*"|-?\d+)/g, (match) => (random() < 0.06 ? `:${['null', 'true', '[]', '{}', '"x"', '-7', '1e999'][Math.floor(random() * 7)]}` : match));
      } else if (kind === 4) {
        const cut = Math.floor(random() * raw.length);
        raw = raw.slice(0, cut) + raw.slice(cut + 1 + Math.floor(random() * 40));
      } else {
        raw = [`[${raw}]`, JSON.stringify(raw), `﻿${raw}`, `${raw}${raw}`, raw.toUpperCase(), ` ${raw}\n`][Math.floor(random() * 6)];
      }
      const profile = expectSurvives(raw, i);
      if (parseProfileData(raw)) parsedAnyway++;
      // Igual por el camino real (store + almacenamiento): arranca y queda guardado ya reparado.
      if (i % 5 === 0) {
        const { store, storage } = storeWith(raw, i);
        expect(profileProblems(store.get())).toEqual([]);
        expect(storage.data.get(KEY)).toBe(JSON.stringify(store.get()));
      }
      expect(profile.version).toBe(PROFILE_VERSION);
    }
    // El fuzz sirve si una buena parte sigue siendo JSON legible con datos estropeados dentro.
    expect(parsedAnyway).toBeGreaterThan(600);
  });

  it('normalizeProfile es idempotente y no modifica lo que recibe', () => {
    const random = seededRandom(99);
    for (let i = 0; i < 1500; i++) {
      const value = randomJson(random, 4);
      const data = (typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}) as RawProfile;
      const snapshot = JSON.stringify(data);
      const once = normalizeProfile(data, env(i));
      expect(JSON.stringify(data)).toBe(snapshot);
      const twice = normalizeProfile(once as unknown as RawProfile, env(i + 1));
      expect(twice).toEqual(once);
      expect(twice).not.toBe(once);
    }
  });
});
