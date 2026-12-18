import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TacticId } from '../shared/tactics';
import { TACTIC_IDS } from '../shared/tactics';
import type { MatchRewards } from './match';
import { masteryFor } from './mastery';
import { DEFAULT_NAMES } from './names';
import { DEFAULT_SETTINGS, HISTORY_LIMIT, PROFILE_VERSION } from './profile';
import type { Profile } from './profile';
import { DEFAULT_STORAGE_KEY, ProfileStore } from './store';
import type { StorageLike } from './store';
import { fakeClock, matchInput, MemoryStorage, profileProblems, seededRandom } from './test-helpers';
import { UNLOCKS } from './unlocks';

const KEY = DEFAULT_STORAGE_KEY;

function newStore(storage: StorageLike | null = new MemoryStorage(), seed = 1): ProfileStore {
  return new ProfileStore({ storage, now: fakeClock(), random: seededRandom(seed) });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('perfil nuevo', () => {
  it('arranca con los valores por defecto y es válido', () => {
    const store = new ProfileStore({ storage: null, now: () => 1_700_000_000_000, random: seededRandom(1) });
    const p = store.get();
    expect(profileProblems(p)).toEqual([]);
    expect(p.version).toBe(PROFILE_VERSION);
    expect(DEFAULT_NAMES).toContain(p.name);
    expect(p.createdAt).toBe(1_700_000_000_000);
    expect(p.trophies).toBe(0);
    expect(p.bestTrophies).toBe(0);
    expect(p.stats).toEqual({ games: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0, onlineGames: 0, botGames: 0, mates: 0 });
    expect(p.tactics).toEqual({});
    expect(p.settings).toEqual(DEFAULT_SETTINGS);
    expect(p.lastTimeControl).toBe('turbo');
    expect(p.lastBotLevel).toBe(1);
    expect(p.history).toEqual([]);
    expect(p.tutorialSeen).toBe(false);
    expect(store.playerInfo()).toEqual({ name: p.name, trophies: 0, rating: 1500, ratingRd: 350 });
    expect(store.elo()).toEqual({ rating: 1500, rd: 350, provisional: true, games: 0, peak: 0 });
  });

  it('dos dispositivos no comparten id ni (casi nunca) nombre', () => {
    const a = new ProfileStore({ storage: null, random: seededRandom(1) }).get();
    const b = new ProfileStore({ storage: null, random: seededRandom(2) }).get();
    expect(a.id).not.toBe(b.id);
    expect(a.id).toMatch(/^p[0-9a-z]{14}$/);
    // Sin inyectar nada también funciona (Math.random y Date.now).
    const c = new ProfileStore({ storage: null }).get();
    expect(profileProblems(c)).toEqual([]);
    expect(Math.abs(c.createdAt - Date.now())).toBeLessThan(60_000);
  });

  it('se guarda en cuanto se crea, para que el nombre y el id no cambien en cada arranque', () => {
    const storage = new MemoryStorage();
    const first = newStore(storage, 1).get();
    expect(storage.writes).toBe(1);
    const second = newStore(storage, 2).get(); // otro azar: si regenerase, saldría distinto
    expect(second).toEqual(first);
    expect(storage.writes).toBe(1);
  });
});

describe('persistencia', () => {
  it('ida y vuelta: lo que se guarda es lo que se recupera', () => {
    const storage = new MemoryStorage();
    const store = newStore(storage);
    store.setName('  Dama   Veloz ');
    store.updateSettings({ sfxVolume: 0.25, haptics: false, quality: 'low' });
    store.setLastChoices({ timeControl: 'bala', botLevel: 3 });
    store.markTutorialSeen();
    for (let i = 0; i < 12; i++) {
      store.applyMatch(
        matchInput({
          outcome: i % 4 === 3 ? 'loss' : 'win',
          reason: i % 4 === 3 ? 'timeout' : 'checkmate',
          opponent: { name: `Rival ${i}`, trophies: 40 * i },
          tactics: ['jaque', 'tenedor', 'jaque', 'mate'],
        }),
      );
    }
    store.applyMatch(matchInput({ mode: 'bot', botLevel: 3, outcome: 'draw', reason: 'threefold', opponent: { name: 'Torre', trophies: 0 } }));
    expect(store.equipTheme('plasma')).toBe(true);

    const saved = store.get();
    expect(saved.name).toBe('Dama Veloz');
    expect(saved.trophies).toBeGreaterThan(150);
    expect(JSON.parse(storage.data.get(KEY)!)).toEqual(saved);

    const writes = storage.writes;
    const reloaded = newStore(storage, 99);
    expect(reloaded.get()).toEqual(saved);
    expect(profileProblems(reloaded.get())).toEqual([]);
    // Cargar un perfil sano no escribe nada.
    expect(storage.writes).toBe(writes);
    // Y sigue desde donde estaba.
    reloaded.applyMatch(matchInput({ opponent: { name: 'Otro', trophies: saved.trophies } }));
    expect(reloaded.get().stats.games).toBe(saved.stats.games + 1);
    expect(reloaded.get().trophies).toBe(saved.trophies + 30);
  });

  it('usa la clave indicada y no toca las demás', () => {
    const storage = new MemoryStorage();
    storage.setItem('otra-cosa', 'intacta');
    const store = new ProfileStore({ storage, key: 'mi-clave' });
    store.markTutorialSeen();
    expect([...storage.data.keys()].sort()).toEqual(['mi-clave', 'otra-cosa']);
    expect(storage.data.get('otra-cosa')).toBe('intacta');
    expect(new ProfileStore({ storage, key: 'mi-clave' }).get().tutorialSeen).toBe(true);
    // Una clave vacía no vale: se usa la de por defecto.
    new ProfileStore({ storage, key: '' });
    expect(storage.data.has(KEY)).toBe(true);
  });

  it('escribe en el momento, pero solo cuando algo cambia de verdad', () => {
    const storage = new MemoryStorage();
    const store = newStore(storage);
    expect(storage.writes).toBe(1); // la creación
    let notified = 0;
    store.subscribe(() => notified++);

    const step = (action: () => void, expectedWrites: number): void => {
      const before = storage.writes;
      action();
      expect(storage.writes - before).toBe(expectedWrites);
    };

    step(() => store.setName('Ana'), 1);
    step(() => store.setName('Ana'), 0);
    step(() => store.setName('  Ana  '), 0);
    step(() => store.updateSettings({ musicVolume: 0.3 }), 1);
    step(() => store.updateSettings({ musicVolume: 0.3 }), 0);
    step(() => store.updateSettings({}), 0);
    step(() => store.updateSettings({ haptics: true, quality: 'high' }), 0); // ya estaban así
    step(() => store.setLastChoices({ timeControl: 'blitz' }), 1);
    step(() => store.setLastChoices({ timeControl: 'blitz' }), 0);
    step(() => store.setLastChoices({}), 0);
    step(() => store.markTutorialSeen(), 1);
    step(() => store.markTutorialSeen(), 0);
    step(() => expect(store.equipTheme('neon')).toBe(true), 0); // ya equipado
    step(() => expect(store.equipTheme('trono')).toBe(false), 0); // bloqueado
    step(() => store.previewTrophies({ mode: 'online', opponent: { name: 'x', trophies: 10 } }), 0);
    step(() => store.get(), 0);
    step(() => store.playerInfo(), 0);
    step(() => store.applyMatch(matchInput()), 1);

    expect(notified).toBe(5);
    // Lo guardado es siempre el estado actual.
    expect(JSON.parse(storage.data.get(KEY)!)).toEqual(store.get());
  });

  it('reset deja un perfil recién estrenado, también en el almacenamiento', () => {
    const storage = new MemoryStorage();
    const store = newStore(storage);
    const oldId = store.get().id;
    store.setName('Ana');
    store.updateSettings({ sfxVolume: 0 });
    for (let i = 0; i < 8; i++) store.applyMatch(matchInput({ tactics: ['jaque'] }));
    let notified: Profile | null = null;
    store.subscribe((p) => (notified = p));

    store.reset();
    const fresh = store.get();
    expect(notified).toBe(fresh);
    expect(fresh.id).not.toBe(oldId);
    expect(fresh.name).not.toBe('Ana');
    expect(fresh.trophies).toBe(0);
    expect(fresh.bestTrophies).toBe(0);
    expect(fresh.stats.games).toBe(0);
    expect(fresh.tactics).toEqual({});
    expect(fresh.history).toEqual([]);
    expect(fresh.unlocked.themes).toEqual(['neon']);
    expect(fresh.settings).toEqual(DEFAULT_SETTINGS);
    expect(profileProblems(fresh)).toEqual([]);
    expect(storage.removes).toBe(1);
    expect(newStore(storage, 50).get()).toEqual(fresh);
  });
});

describe('suscripciones e inmutabilidad', () => {
  it('avisa con el perfil nuevo tras cada cambio y deja de avisar al desuscribirse', () => {
    const store = newStore(null);
    const seen: Profile[] = [];
    const off = store.subscribe((p) => seen.push(p));
    expect(seen).toHaveLength(0); // no llama al suscribirse
    store.setName('Ana');
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(store.get());
    expect(seen[0].name).toBe('Ana');
    store.setName('Ana'); // sin cambio, sin aviso
    expect(seen).toHaveLength(1);
    off();
    off(); // desuscribirse dos veces no rompe nada
    store.setName('Luz');
    expect(seen).toHaveLength(1);
  });

  it('un suscriptor que falla no impide guardar ni avisar a los demás', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const storage = new MemoryStorage();
    const store = newStore(storage);
    let reached = 0;
    store.subscribe(() => {
      throw new Error('suscriptor roto');
    });
    store.subscribe(() => reached++);
    expect(() => store.setName('Ana')).not.toThrow();
    expect(reached).toBe(1);
    expect(store.get().name).toBe('Ana');
    expect(JSON.parse(storage.data.get(KEY)!).name).toBe('Ana');
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('un suscriptor puede cambiar el perfil o desuscribir a otro durante el aviso', () => {
    const store = newStore(null);
    const names: string[] = [];
    let offLate: () => void = () => {};
    store.subscribe((p) => {
      if (!p.tutorialSeen) store.markTutorialSeen();
    });
    store.subscribe((p) => {
      names.push(`${p.name}:${p.tutorialSeen}`);
      offLate();
    });
    let late = 0;
    offLate = store.subscribe(() => late++);
    store.setName('Ana');
    // Todos los avisos llevan el perfil vigente (ya con el tutorial visto).
    expect(names.every((entry) => entry === 'Ana:true')).toBe(true);
    expect(store.get().tutorialSeen).toBe(true);
    expect(late).toBe(0);
  });

  it('cada cambio produce un objeto nuevo y el anterior no se toca', () => {
    const store = newStore(null);
    const p0 = store.get();
    const snapshot0 = JSON.stringify(p0);
    store.updateSettings({ sfxVolume: 0.1 });
    const p1 = store.get();
    store.applyMatch(matchInput({ tactics: ['jaque'] }));
    const p2 = store.get();
    expect(p1).not.toBe(p0);
    expect(p2).not.toBe(p1);
    expect(JSON.stringify(p0)).toBe(snapshot0);
    expect(p0.settings.sfxVolume).toBe(DEFAULT_SETTINGS.sfxVolume);
    expect(p1.stats.games).toBe(0);
    expect(p2.stats.games).toBe(1);
    // Lo que no cambia se comparte entre versiones (barato de comparar desde la UI).
    expect(p1.stats).toBe(p0.stats);
    expect(p1.history).toBe(p0.history);
    expect(p2.settings).toBe(p1.settings);
    expect(p2.unlocked.themes).toEqual(p1.unlocked.themes);
    // Sin cambios, get() devuelve siempre el mismo objeto.
    expect(store.get()).toBe(p2);
  });

  it('el perfil está congelado de arriba abajo: mutarlo por error lanza en vez de corromper', () => {
    const store = newStore(new MemoryStorage());
    store.applyMatch(matchInput({ tactics: ['jaque'] }));
    const p = store.get();
    const isDeepFrozen = (value: unknown): boolean =>
      typeof value !== 'object' || value === null || (Object.isFrozen(value) && Object.values(value).every(isDeepFrozen));
    expect(isDeepFrozen(p)).toBe(true);
    expect(() => {
      p.trophies = 9999;
    }).toThrow(TypeError);
    expect(() => p.history.push(p.history[0])).toThrow(TypeError);
    expect(() => p.unlocked.themes.push('trono')).toThrow(TypeError);
    expect(() => {
      p.settings.sfxVolume = 0;
    }).toThrow(TypeError);
    expect(store.get().trophies).toBe(30);
    // Las constantes compartidas tampoco se dejan tocar.
    expect(Object.isFrozen(DEFAULT_SETTINGS)).toBe(true);
    expect(Object.isFrozen(UNLOCKS)).toBe(true);
    expect(UNLOCKS.every((rule) => Object.isFrozen(rule) && Object.isFrozen(rule.item))).toBe(true);
  });
});

describe('nombre, ajustes y elecciones', () => {
  it('setName sanea; vacío → nombre por defecto', () => {
    const store = newStore(null);
    store.setName('  Reina\tde\nCorazones y Diamantes ');
    expect(store.get().name).toBe('Reina de Corazon');
    store.setName('Ana\u0000‮');
    expect(store.get().name).toBe('Ana');
    expect(store.playerInfo().name).toBe('Ana');
    for (const empty of ['', '    ', '​', undefined as unknown as string, 42 as unknown as string]) {
      store.setName('Ana');
      store.setName(empty);
      expect(DEFAULT_NAMES).toContain(store.get().name);
    }
  });

  it('updateSettings aplica solo lo válido y acota los volúmenes a 0–1', () => {
    const store = newStore(null);
    store.updateSettings({ sfxVolume: 0.4, musicVolume: 0, haptics: false, emotesMuted: true, reducedMotion: true, quality: 'low' });
    expect(store.get().settings).toEqual({
      sfxVolume: 0.4,
      musicVolume: 0,
      haptics: false,
      emotesMuted: true,
      reducedMotion: true,
      quality: 'low',
      boardStyle: 'arena',
      classicPalette: 'madera',
    });

    store.updateSettings({ sfxVolume: 7, musicVolume: -3 });
    expect(store.get().settings.sfxVolume).toBe(1);
    expect(store.get().settings.musicVolume).toBe(0);

    const before = store.get();
    const junk = {
      sfxVolume: Number.NaN,
      musicVolume: '0.5',
      haptics: 'sí',
      emotesMuted: 1,
      reducedMotion: null,
      quality: 'ultra',
      boardStyle: 'plano',
      classicPalette: 'neon',
      inventado: true,
    } as unknown as Partial<Profile['settings']>;
    store.updateSettings(junk);
    store.updateSettings(null as unknown as Partial<Profile['settings']>);
    store.updateSettings('x' as unknown as Partial<Profile['settings']>);
    expect(store.get()).toBe(before);
    expect(Object.keys(store.get().settings)).toHaveLength(8);

    // Un parche mixto aplica lo bueno e ignora lo malo.
    store.updateSettings({ quality: 'high', sfxVolume: Number.POSITIVE_INFINITY });
    expect(store.get().settings.quality).toBe('high');
    expect(store.get().settings.sfxVolume).toBe(1);
  });

  it('estilo de tablero: por defecto arena; se cambia, persiste y se ignora lo inválido', () => {
    const storage = new MemoryStorage();
    const store = newStore(storage);
    expect(store.get().settings.boardStyle).toBe('arena');
    expect(store.get().settings.classicPalette).toBe('madera');
    store.updateSettings({ boardStyle: 'classic', classicPalette: 'pizarra' });
    expect(newStore(storage).get().settings.boardStyle).toBe('classic');
    expect(newStore(storage).get().settings.classicPalette).toBe('pizarra');
    store.updateSettings({ boardStyle: 'ARENA' } as unknown as Partial<Profile['settings']>);
    expect(store.get().settings.boardStyle).toBe('classic');
  });

  it('equipTheme solo deja equipar lo desbloqueado', () => {
    const store = newStore(null);
    expect(store.equipTheme('plasma')).toBe(false);
    expect(store.equipTheme('trono')).toBe(false);
    expect(store.equipTheme('inventado' as never)).toBe(false);
    expect(store.equipTheme(undefined as never)).toBe(false);
    expect(store.get().equipped.theme).toBe('neon');
    while (store.get().trophies < 150) store.applyMatch(matchInput({ opponent: { name: 'x', trophies: store.get().trophies } }));
    expect(store.equipTheme('plasma')).toBe(true);
    expect(store.get().equipped.theme).toBe('plasma');
    expect(store.equipTheme('plasma')).toBe(true);
    expect(store.equipTheme('circuito')).toBe(false);
    expect(store.equipTheme('neon')).toBe(true);
    expect(store.get().equipped.theme).toBe('neon');
    // Bajar de trofeos no quita lo desbloqueado: se puede seguir equipando.
    while (store.get().trophies > 0) store.applyMatch(matchInput({ outcome: 'loss', reason: 'resign' }));
    expect(store.equipTheme('plasma')).toBe(true);
  });

  it('setLastChoices guarda lo válido e ignora lo demás', () => {
    const store = newStore(null);
    store.setLastChoices({ timeControl: 'bala', botLevel: 4 });
    expect([store.get().lastTimeControl, store.get().lastBotLevel]).toEqual(['bala', 4]);
    store.setLastChoices({ botLevel: 2 });
    expect([store.get().lastTimeControl, store.get().lastBotLevel]).toEqual(['bala', 2]);
    const before = store.get();
    store.setLastChoices({ timeControl: 'eterno' as never, botLevel: 0 as never });
    store.setLastChoices({ timeControl: 'toString' as never, botLevel: 2.5 as never });
    store.setLastChoices(null as never);
    expect(store.get()).toBe(before);
  });
});

describe('applyMatch: racha, estadísticas e historial', () => {
  it('la racha cuenta victorias seguidas: las tablas no la rompen, la derrota sí', () => {
    const store = newStore(null);
    const play = (outcome: 'win' | 'loss' | 'draw'): number =>
      store.applyMatch(matchInput({ outcome, reason: outcome === 'draw' ? 'agreement' : 'resign' })).streak;
    expect(play('win')).toBe(1);
    expect(play('win')).toBe(2);
    expect(play('draw')).toBe(2);
    expect(play('win')).toBe(3);
    expect(store.get().stats.streak).toBe(3);
    expect(play('loss')).toBe(0);
    expect(store.get().stats.bestStreak).toBe(3);
    expect(play('draw')).toBe(0);
    expect(play('win')).toBe(1);
    expect(play('win')).toBe(2);
    expect(store.get().stats.bestStreak).toBe(3);
    expect(play('win')).toBe(3);
    expect(play('win')).toBe(4);
    expect(store.get().stats.bestStreak).toBe(4);
    expect(store.get().stats.streak).toBe(4);
  });

  it('lleva la cuenta de partidas por resultado, por modo y de mates', () => {
    const store = newStore(null);
    store.applyMatch(matchInput({ outcome: 'win', reason: 'checkmate' }));
    store.applyMatch(matchInput({ outcome: 'win', reason: 'timeout' }));
    store.applyMatch(matchInput({ outcome: 'loss', reason: 'checkmate' })); // el mate me lo dieron a mí: no cuenta
    store.applyMatch(matchInput({ outcome: 'draw', reason: 'stalemate' }));
    store.applyMatch(matchInput({ mode: 'bot', botLevel: 2, outcome: 'win', reason: 'checkmate' }));
    store.applyMatch(matchInput({ mode: 'bot', botLevel: 2, outcome: 'loss', reason: 'resign' }));
    expect(store.get().stats).toEqual({ games: 6, wins: 3, losses: 2, draws: 1, streak: 0, bestStreak: 2, onlineGames: 4, botGames: 2, mates: 2 });
  });

  it('el historial guarda cada partida, la más reciente primero', () => {
    const store = new ProfileStore({ storage: null, now: fakeClock(5_000_000), random: seededRandom(1) });
    expect(store.get().createdAt).toBe(5_001_000); // el reloj falso avanza 1 s por consulta
    store.applyMatch(
      matchInput({ opponent: { name: '  Torre\nTurbia  ', trophies: 0 }, outcome: 'win', reason: 'checkmate', plies: 61, durationMs: 123_456, timeControl: 'blitz' }),
    );
    store.applyMatch(matchInput({ mode: 'bot', botLevel: 2, opponent: { name: 'Caballo', trophies: 0 }, outcome: 'loss', reason: 'timeout', plies: 30, durationMs: 60_000, timeControl: 'bala' }));
    const [latest, first] = store.get().history;
    expect(store.get().history).toHaveLength(2);
    expect(first).toEqual({
      at: 5_002_000,
      mode: 'online',
      opponentName: 'Torre Turbia',
      outcome: 'win',
      reason: 'checkmate',
      trophiesDelta: 30,
      plies: 61,
      durationMs: 123_456,
      timeControl: 'blitz',
      ratingBefore: 1500,
      ratingAfter: expect.any(Number),
      ratingDelta: expect.any(Number),
    });
    expect(first.ratingDelta).toBeGreaterThan(0);
    expect('botLevel' in first).toBe(false);
    expect(latest).toEqual({
      at: 5_003_000,
      mode: 'bot',
      botLevel: 2,
      opponentName: 'Caballo',
      outcome: 'loss',
      reason: 'timeout',
      trophiesDelta: -5,
      plies: 30,
      durationMs: 60_000,
      timeControl: 'bala',
      ratingBefore: first.ratingAfter,
      ratingAfter: expect.any(Number),
      ratingDelta: expect.any(Number),
    });
    expect(latest.ratingDelta).toBeLessThan(0);
  });

  it('el historial se limita a las últimas 30', () => {
    const storage = new MemoryStorage();
    const store = newStore(storage);
    for (let i = 1; i <= 75; i++) {
      store.applyMatch(matchInput({ plies: i, opponent: { name: `Rival ${i}`, trophies: 0 } }));
      expect(store.get().history.length).toBe(Math.min(i, HISTORY_LIMIT));
      expect(store.get().history[0].plies).toBe(i);
    }
    expect(HISTORY_LIMIT).toBe(30);
    const history = store.get().history;
    expect(history.map((m) => m.plies)).toEqual(Array.from({ length: 30 }, (_, k) => 75 - k));
    expect(history[29].opponentName).toBe('Rival 46');
    for (let i = 1; i < history.length; i++) expect(history[i - 1].at).toBeGreaterThan(history[i].at);
    expect(store.get().stats.games).toBe(75);
    // También al recargar.
    expect(newStore(storage, 2).get().history).toEqual(history);
  });

  it('un rival sin nombre válido se guarda con uno de reserva', () => {
    const store = newStore(null);
    store.applyMatch(matchInput({ opponent: { name: '\u0000​', trophies: 0 } }));
    expect(store.get().history[0].opponentName).toBe('Rival');
    store.applyMatch(matchInput({ opponent: { name: 42 as unknown as string, trophies: 0 } }));
    expect(store.get().history[0].opponentName).toBe('Rival');
    store.applyMatch(matchInput({ mode: 'bot', botLevel: 4, opponent: { name: '', trophies: 0 } }));
    expect(store.get().history[0].opponentName).toBe('Rey'); // el nombre del nivel del bot
    store.applyMatch(matchInput({ opponent: { name: 'x'.repeat(500), trophies: 0 } }));
    expect(store.get().history[0].opponentName).toBe('x'.repeat(16));
  });

  it('con datos de partida imposibles no lanza y deja el perfil válido', () => {
    const storage = new MemoryStorage();
    const store = newStore(storage);
    const junkInputs: unknown[] = [
      undefined,
      null,
      42,
      'partida',
      [],
      {},
      { mode: 'online' },
      { mode: 'marciano', outcome: 'empate', reason: 'porque sí', tactics: 'jaque', plies: -5, durationMs: Number.NaN, timeControl: 'eterno', opponent: 7 },
      { mode: 'online', outcome: 'win', reason: 'checkmate', tactics: [1, null, 'jaque', 'inventada', {}, 'constructor', '__proto__'], plies: 1e12, durationMs: 1e18, timeControl: 'bala', opponent: { name: {}, trophies: {} } },
      { mode: 'bot', botLevel: 99, outcome: 'loss', reason: 'timeout', tactics: new Array(5000).fill('mate'), plies: 3.7, durationMs: -1, timeControl: 'blitz', opponent: null },
    ];
    for (const junk of junkInputs) {
      let rewards: MatchRewards | undefined;
      expect(() => (rewards = store.applyMatch(junk as never))).not.toThrow();
      expect(profileProblems(store.get())).toEqual([]);
      expect(Number.isInteger(rewards!.trophiesDelta)).toBe(true);
      expect(JSON.parse(storage.data.get(KEY)!)).toEqual(store.get());
    }
    const p = store.get();
    expect(p.stats.games).toBe(junkInputs.length);
    // De las tácticas solo cuentan las del catálogo.
    expect(p.tactics).toEqual({ jaque: 1, mate: 5000 });
    // Lo numérico se acota.
    expect(p.history.every((m) => m.plies >= 0 && m.plies <= 9999 && m.durationMs >= 0 && m.durationMs <= 86_400_000)).toBe(true);
    // Y todo se recupera tal cual al recargar.
    expect(newStore(storage, 9).get()).toEqual(p);
  });
});

describe('applyMatch: desbloqueos', () => {
  it('cada desbloqueo salta exactamente una vez, justo en la partida que alcanza su umbral', () => {
    const store = newStore(null);
    const fired: Array<{ id: string; at: number; before: number }> = [];
    const play = (outcome: 'win' | 'loss'): void => {
      const bestBefore = store.get().bestTrophies;
      // Victorias pequeñas (+6…+24 contra el bot) y derrotas: se cruza cada umbral varias veces.
      const r = store.applyMatch(matchInput({ mode: 'bot', botLevel: 4, outcome, reason: 'resign' }));
      for (const item of r.unlocked) fired.push({ id: `${item.kind}:${item.id}`, at: store.get().bestTrophies, before: bestBefore });
      // Lo anunciado queda de verdad en el perfil.
      for (const item of r.unlocked) {
        const owned = item.kind === 'theme' ? store.get().unlocked.themes.includes(item.id) : store.get().unlocked.emotes.includes(item.id);
        expect(owned).toBe(true);
      }
      expect(profileProblems(store.get())).toEqual([]);
    };
    // Sube en dientes de sierra: 3 victorias, 4 derrotas… con el máximo histórico avanzando poco a poco,
    // y de vez en cuando una caída larga para volver a pasar por umbrales ya cruzados.
    const random = seededRandom(77);
    let guard = 0;
    while (store.get().bestTrophies < 1400 && guard++ < 20_000) {
      if (random() < 0.02) for (let i = 0; i < 40; i++) play('loss');
      play(random() < 0.6 ? 'win' : 'loss');
    }
    expect(store.get().bestTrophies).toBeGreaterThanOrEqual(1400);
    // Otra bajada hasta 0 y otra subida completa: no debe saltar nada más.
    while (store.get().trophies > 0) play('loss');
    while (store.get().trophies < 1400) play('win');

    expect(fired.map((f) => f.id)).toEqual(UNLOCKS.map((rule) => `${rule.item.kind}:${rule.item.id}`));
    fired.forEach((f, i) => {
      const threshold = UNLOCKS[i].minTrophies;
      expect(f.before).toBeLessThan(threshold);
      expect(f.at).toBeGreaterThanOrEqual(threshold);
    });
    expect(store.get().unlocked.themes).toEqual(['neon', 'plasma', 'circuito', 'solar', 'glaciar', 'trono']);
    expect(store.get().unlocked.emotes).toEqual(['risa', 'llanto', 'furia', 'pulgar', 'gg', 'uy', 'zzz', 'corona']);
  });

  it('el umbral exacto cuenta, uno menos no', () => {
    // El nivel 1 del bot da +6: 4 victorias = 24 (nada), la quinta = 30 (primer emote).
    const store = newStore(null);
    for (let i = 0; i < 4; i++) expect(store.applyMatch(matchInput({ mode: 'bot', botLevel: 1 })).unlocked).toEqual([]);
    expect(store.get().trophies).toBe(24);
    const r = store.applyMatch(matchInput({ mode: 'bot', botLevel: 1 }));
    expect(store.get().trophies).toBe(30);
    expect(r.unlocked).toEqual([{ kind: 'emote', id: 'llanto', name: 'Llanto' }]);
    expect(store.get().unlocked.emotes).toContain('llanto');
    // Perder y volver a ganar no lo repite.
    store.applyMatch(matchInput({ mode: 'bot', botLevel: 1, outcome: 'loss', reason: 'resign' }));
    expect(store.applyMatch(matchInput({ mode: 'bot', botLevel: 1 })).unlocked).toEqual([]);
  });

  it('una sola partida puede desbloquear varias cosas si salta varios umbrales', () => {
    // Perfil guardado a un paso de dos umbrales a la vez (no pasa jugando, pero el cálculo lo aguanta).
    const storage = new MemoryStorage();
    storage.setItem(KEY, JSON.stringify({ version: PROFILE_VERSION, trophies: 1090, bestTrophies: 1090 }));
    const store = newStore(storage);
    expect(store.get().unlocked.themes).toEqual(['neon', 'plasma', 'circuito', 'solar', 'glaciar']);
    const r = store.applyMatch(matchInput({ opponent: { name: 'x', trophies: 1090 } }));
    expect(r.unlocked.map((item) => item.id)).toEqual(['corona']);
    expect(store.get().unlocked.emotes).toContain('corona');
  });

  it('perder nunca desbloquea nada, ni quita nada', () => {
    const store = newStore(null);
    while (store.get().trophies < 400) store.applyMatch(matchInput({ mode: 'bot', botLevel: 4 }));
    const owned = store.get().unlocked;
    while (store.get().trophies > 0) {
      const r = store.applyMatch(matchInput({ outcome: 'loss', reason: 'timeout' }));
      expect(r.unlocked).toEqual([]);
    }
    expect(store.get().unlocked).toBe(owned);
    expect(store.get().bestTrophies).toBeGreaterThanOrEqual(400);
  });
});

describe('applyMatch: Libro de tácticas', () => {
  it('cuenta cada táctica con sus repeticiones y avisa de las nuevas', () => {
    const store = newStore(null);
    const first = store.applyMatch(matchInput({ tactics: ['jaque', 'tenedor', 'jaque', 'enroque-corto', 'jaque'] }));
    expect(store.get().tactics).toEqual({ 'enroque-corto': 1, jaque: 3, tenedor: 1 });
    expect(first.newTactics).toEqual(['jaque', 'tenedor', 'enroque-corto']); // en el orden en que salieron, sin repetir
    expect(first.masteryUps).toEqual([
      { id: 'jaque', mastery: 1 },
      { id: 'tenedor', mastery: 1 },
      { id: 'enroque-corto', mastery: 1 },
    ]);

    const second = store.applyMatch(matchInput({ outcome: 'loss', reason: 'timeout', tactics: ['jaque', 'clavada-absoluta'] }));
    expect(second.newTactics).toEqual(['clavada-absoluta']); // también cuentan si pierdes
    expect(second.masteryUps).toEqual([{ id: 'clavada-absoluta', mastery: 1 }]);
    expect(store.get().tactics).toEqual({ 'enroque-corto': 1, jaque: 4, tenedor: 1, 'clavada-absoluta': 1 });

    const third = store.applyMatch(matchInput({ tactics: [] }));
    expect(third.newTactics).toEqual([]);
    expect(third.masteryUps).toEqual([]);
  });

  it('las medallas suben en 1, 10 y 50, una sola vez cada una', () => {
    const store = newStore(null);
    const ups: Array<[number, number]> = [];
    for (let game = 1; game <= 60; game++) {
      const r = store.applyMatch(matchInput({ tactics: ['tenedor'] }));
      expect(r.newTactics).toEqual(game === 1 ? ['tenedor'] : []);
      for (const up of r.masteryUps) {
        expect(up.id).toBe('tenedor');
        ups.push([game, up.mastery]);
      }
      expect(masteryFor(store.get().tactics.tenedor ?? 0)).toBe(game >= 50 ? 3 : game >= 10 ? 2 : 1);
    }
    expect(ups).toEqual([
      [1, 1],
      [10, 2],
      [50, 3],
    ]);
    expect(store.get().tactics.tenedor).toBe(60);
  });

  it('si una partida salta varias medallas de golpe, se informa una vez con la más alta', () => {
    const store = newStore(null);
    const tenChecks = store.applyMatch(matchInput({ tactics: new Array<TacticId>(12).fill('jaque') }));
    expect(tenChecks.newTactics).toEqual(['jaque']);
    expect(tenChecks.masteryUps).toEqual([{ id: 'jaque', mastery: 2 }]);
    const many = store.applyMatch(matchInput({ tactics: new Array<TacticId>(40).fill('jaque') }));
    expect(many.newTactics).toEqual([]);
    expect(many.masteryUps).toEqual([{ id: 'jaque', mastery: 3 }]);
    expect(store.applyMatch(matchInput({ tactics: ['jaque'] })).masteryUps).toEqual([]);
  });

  it('el Libro admite las 50 tácticas y se guarda en el orden del catálogo', () => {
    const storage = new MemoryStorage();
    const store = newStore(storage);
    const shuffled = [...TACTIC_IDS].reverse();
    const r = store.applyMatch(matchInput({ tactics: shuffled }));
    expect(r.newTactics).toEqual(shuffled);
    expect(r.masteryUps).toHaveLength(50);
    expect(Object.keys(store.get().tactics)).toEqual([...TACTIC_IDS]);
    expect(Object.values(store.get().tactics).every((n) => n === 1)).toBe(true);
    const again = store.applyMatch(matchInput({ tactics: shuffled }));
    expect(again.newTactics).toEqual([]);
    expect(again.masteryUps).toEqual([]);
    expect(newStore(storage, 3).get().tactics).toEqual(store.get().tactics);
  });
});

describe('almacenamiento que falla', () => {
  const play = (store: ProfileStore): void => {
    store.setName('Ana');
    store.updateSettings({ sfxVolume: 0.2 });
    store.applyMatch(matchInput({ tactics: ['jaque'] })); // +30
    store.applyMatch(matchInput({ outcome: 'loss', reason: 'timeout', opponent: { name: 'x', trophies: 30 } })); // −20
    expect(store.equipTheme('neon')).toBe(true);
    store.setLastChoices({ botLevel: 2 });
    store.markTutorialSeen();
  };
  const expectPlayed = (store: ProfileStore): void => {
    const p = store.get();
    expect(p.name).toBe('Ana');
    expect(p.settings.sfxVolume).toBe(0.2);
    expect(p.stats.games).toBe(2);
    expect(p.trophies).toBe(10);
    expect(p.tactics).toEqual({ jaque: 1 });
    expect(p.lastBotLevel).toBe(2);
    expect(p.tutorialSeen).toBe(true);
    expect(profileProblems(p)).toEqual([]);
  };

  it('sin almacenamiento (null) funciona en memoria', () => {
    const store = newStore(null);
    play(store);
    expectPlayed(store);
    store.reset();
    expect(store.get().stats.games).toBe(0);
  });

  it('si todo lanza (modo privado, acceso denegado) funciona en memoria y no propaga nada', () => {
    const boom = (): never => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    const storage: StorageLike = { getItem: boom, setItem: boom, removeItem: boom };
    let store!: ProfileStore;
    expect(() => (store = newStore(storage))).not.toThrow();
    expect(() => play(store)).not.toThrow();
    expectPlayed(store);
    expect(() => store.reset()).not.toThrow();
    expect(store.get().stats.games).toBe(0);
  });

  it('si solo falla la escritura (cuota llena) se lee lo que había y se sigue en memoria', () => {
    const storage = new MemoryStorage();
    const seeded = newStore(storage);
    seeded.setName('Guardado');
    const original = storage.data.get(KEY)!;

    let attempts = 0;
    const full: StorageLike = {
      getItem: (key) => storage.getItem(key),
      setItem: () => {
        attempts++;
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      },
      removeItem: (key) => storage.removeItem(key),
    };
    const store = newStore(full);
    expect(store.get().name).toBe('Guardado');
    expect(attempts).toBe(0); // nada que escribir al cargar un perfil sano
    play(store);
    expectPlayed(store);
    expect(attempts).toBeGreaterThan(0);
    expect(storage.data.get(KEY)).toBe(original);
  });

  it('cuando el almacenamiento se recupera, el siguiente cambio lo guarda todo', () => {
    const storage = new MemoryStorage();
    let broken = true;
    const flaky: StorageLike = {
      getItem: (key) => storage.getItem(key),
      setItem: (key, value) => {
        if (broken) throw new Error('lleno');
        storage.setItem(key, value);
      },
      removeItem: (key) => storage.removeItem(key),
    };
    const store = newStore(flaky);
    play(store);
    expect(storage.data.has(KEY)).toBe(false);
    broken = false;
    store.updateSettings({ musicVolume: 0.9 });
    expect(JSON.parse(storage.data.get(KEY)!)).toEqual(store.get());
    expectPlayed(newStore(storage, 5));
  });

  it('un almacenamiento que «guarda» pero no conserva nada no hace retroceder el progreso', () => {
    // Siempre devuelve el perfil viejo: si el store se fiase, cada cambio partiría de ahí.
    const old = new MemoryStorage();
    newStore(old).setName('Viejo');
    const stale = old.data.get(KEY)!;
    let writes = 0;
    const amnesiac: StorageLike = { getItem: () => stale, setItem: () => void writes++, removeItem: () => {} };
    const store = newStore(amnesiac);
    expect(store.get().name).toBe('Viejo');
    play(store);
    expectPlayed(store);
    expect(writes).toBeGreaterThan(0);
  });

  it('un almacenamiento que devuelve cosas que no son texto se trata como vacío', () => {
    for (const value of [undefined, 42, {}, [], true]) {
      const weird = { getItem: () => value, setItem: () => {}, removeItem: () => {} } as unknown as StorageLike;
      const store = newStore(weird);
      expect(profileProblems(store.get())).toEqual([]);
      play(store);
      expectPlayed(store);
    }
    const hollow = {} as StorageLike; // ni siquiera tiene métodos
    const store = newStore(hollow);
    play(store);
    expectPlayed(store);
  });
});

describe('almacenamiento por defecto', () => {
  it('en Node (sin localStorage) crear un store sin opciones funciona en memoria', () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe('undefined');
    const store = new ProfileStore();
    store.applyMatch(matchInput());
    expect(store.get().trophies).toBe(30);
    expect(new ProfileStore().get().trophies).toBe(0); // nada compartido entre instancias
    expect(new ProfileStore(null as never).get().trophies).toBe(0);
  });

  it('si existe localStorage lo usa; con storage: null lo ignora', () => {
    const local = new MemoryStorage();
    vi.stubGlobal('localStorage', local);
    const store = new ProfileStore();
    store.setName('Ana');
    expect(JSON.parse(local.data.get(KEY)!).name).toBe('Ana');
    expect(new ProfileStore().get().name).toBe('Ana');

    const writes = local.writes;
    const memoryOnly = new ProfileStore({ storage: null });
    memoryOnly.setName('Luz');
    expect(local.writes).toBe(writes);
    expect(memoryOnly.get().name).toBe('Luz');
  });

  it('si leer localStorage lanza (cookies bloqueadas) o no es un Storage, se queda en memoria', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Access is denied', 'SecurityError');
      },
    });
    try {
      const store = new ProfileStore();
      store.setName('Ana');
      expect(store.get().name).toBe('Ana');
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
    for (const fake of [null, 42, 'x', {}, { getItem: () => null }]) {
      vi.stubGlobal('localStorage', fake);
      const store = new ProfileStore();
      store.setName('Ana');
      expect(store.get().name).toBe('Ana');
    }
  });
});

describe('dos ventanas con el mismo almacenamiento', () => {
  it('no se pisan el progreso: cada cambio parte de lo último guardado', () => {
    const storage = new MemoryStorage();
    const tabA = newStore(storage, 1);
    const tabB = newStore(storage, 2);
    expect(tabB.get()).toEqual(tabA.get()); // misma identidad: B cargó lo que creó A

    tabA.applyMatch(matchInput({ tactics: ['jaque'] })); // +30 en A
    let seenByB: Profile | null = null;
    tabB.subscribe((p) => (seenByB = p));
    tabB.updateSettings({ haptics: false }); // B no sabía nada de esa partida

    expect(tabB.get().trophies).toBe(30);
    expect(tabB.get().stats.games).toBe(1);
    expect(tabB.get().settings.haptics).toBe(false);
    expect(seenByB).toBe(tabB.get());

    tabB.applyMatch(matchInput({ opponent: { name: 'x', trophies: 30 } })); // +30 en B
    const r = tabA.applyMatch(matchInput({ opponent: { name: 'x', trophies: 60 } })); // A parte de 60, no de 30
    expect(r.trophiesBefore).toBe(60);
    expect(tabA.get().trophies).toBe(90);
    expect(tabA.get().stats.games).toBe(3);
    expect(tabA.get().settings.haptics).toBe(false);
    expect(tabA.get().tactics).toEqual({ jaque: 1 });
    expect(JSON.parse(storage.data.get(KEY)!)).toEqual(tabA.get());
  });

  it('un cambio «vacío» también pone al día a la ventana atrasada y avisa', () => {
    const storage = new MemoryStorage();
    const tabA = newStore(storage, 1);
    const tabB = newStore(storage, 2);
    tabA.setName('Ana');
    let notified = 0;
    tabB.subscribe(() => notified++);
    const writes = storage.writes;
    tabB.setName('Ana'); // para B sería un cambio, pero ya está guardado así
    expect(tabB.get().name).toBe('Ana');
    expect(notified).toBe(1);
    expect(storage.writes).toBe(writes); // nada nuevo que escribir
  });

  it('si la otra ventana reinicia, esta lo adopta en su siguiente cambio', () => {
    const storage = new MemoryStorage();
    const tabA = newStore(storage, 1);
    const tabB = newStore(storage, 2);
    for (let i = 0; i < 5; i++) tabA.applyMatch(matchInput());
    tabB.reset();
    tabA.markTutorialSeen();
    expect(tabA.get().id).toBe(tabB.get().id);
    expect(tabA.get().trophies).toBe(0);
    expect(tabA.get().tutorialSeen).toBe(true);
  });

  it('si lo guardado por fuera es basura o se ha borrado, manda lo que hay en memoria', () => {
    const storage = new MemoryStorage();
    const store = newStore(storage);
    store.applyMatch(matchInput());
    for (const garbage of ['{no es json', '[]', 'null', '"texto"', '']) {
      storage.data.set(KEY, garbage);
      store.applyMatch(matchInput());
      expect(JSON.parse(storage.data.get(KEY)!)).toEqual(store.get());
    }
    storage.data.delete(KEY);
    store.applyMatch(matchInput());
    expect(store.get().stats.games).toBe(7);
    expect(JSON.parse(storage.data.get(KEY)!)).toEqual(store.get());
  });
});

describe('historial con jugadas (para el análisis)', () => {
  it('guarda jugadas, color y FEN inicial; sobrevive a guardar y recargar', () => {
    const storage = new MemoryStorage();
    const store = new ProfileStore({ storage });
    const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    store.applyMatch(matchInput({ moves: ['e2e4', 'e7e5', 'g1f3'], color: 'b', timeControl: 'torneo' }));
    store.applyMatch(matchInput({ moves: ['e2e4'], color: 'w', startFen: fen }));
    const [last, first] = store.get().history;
    expect(first.moves).toBe('e2e4 e7e5 g1f3');
    expect(first.color).toBe('b');
    expect(first.startFen).toBeUndefined();
    expect(first.timeControl).toBe('torneo');
    expect(last.startFen).toBe(fen);
    const reloaded = new ProfileStore({ storage });
    expect(reloaded.get().history[1]).toEqual(first);
    expect(profileProblems(reloaded.get())).toEqual([]);
  });

  it('jugadas mal formadas, sin color o demasiadas no se guardan (la partida sí)', () => {
    const store = new ProfileStore({ storage: null });
    store.applyMatch(matchInput({ moves: ['e2e4', 'zz'], color: 'w' }));
    store.applyMatch(matchInput({ moves: ['e2e4'] }));
    store.applyMatch(matchInput({ moves: Array.from({ length: 700 }, () => 'e2e4'), color: 'w' }));
    store.applyMatch(matchInput({ moves: [], color: 'w' }));
    for (const h of store.get().history) {
      expect(h.moves).toBeUndefined();
      expect(h.color).toBeUndefined();
    }
    expect(store.get().history).toHaveLength(4);
  });

  it('un historial antiguo (sin jugadas) o con basura se carga sin romper', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      DEFAULT_STORAGE_KEY,
      JSON.stringify({
        version: PROFILE_VERSION,
        history: [
          { at: 1000, mode: 'bot', botLevel: 7, opponentName: 'Centinela', outcome: 'loss', reason: 'resign', trophiesDelta: -5, plies: 3, durationMs: 1, timeControl: 'rapida15', moves: 'e2e4 e7e5 d1h5', color: 'w', startFen: 'basura' },
          { at: 900, mode: 'online', opponentName: 'Viejo', outcome: 'win', reason: 'checkmate', trophiesDelta: 30, plies: 40, durationMs: 9, timeControl: 'turbo' },
          { at: 800, mode: 'online', opponentName: 'Raro', outcome: 'win', reason: 'checkmate', trophiesDelta: 30, plies: 40, durationMs: 9, timeControl: 'turbo', moves: { a: 1 }, color: 'x' },
        ],
      }),
    );
    const h = new ProfileStore({ storage }).get().history;
    expect(h).toHaveLength(3);
    expect(h[0]).toMatchObject({ botLevel: 7, moves: 'e2e4 e7e5 d1h5', color: 'w' });
    expect(h[0].startFen).toBeUndefined();
    expect(h[1].moves).toBeUndefined();
    expect(h[2].moves).toBeUndefined();
  });

  it('bots intermedios (6–10): Elo nominal, trofeos entre el Caballo y la Torre', () => {
    const store = new ProfileStore({ storage: null });
    const win = (level: 2 | 3 | 6 | 7 | 8 | 9 | 10): number =>
      store.previewTrophies({ mode: 'bot', botLevel: level, opponent: { name: '', trophies: 0 } }).win;
    expect(win(6)).toBeLessThanOrEqual(win(2));
    expect(win(2)).toBeLessThanOrEqual(win(7));
    for (const [a, b] of [[7, 8], [8, 9], [9, 10]] as const) expect(win(a)).toBeLessThanOrEqual(win(b));
    expect(win(10)).toBeLessThan(win(3));
    store.applyMatch(matchInput({ mode: 'bot', botLevel: 8, outcome: 'win' }));
    expect(store.get().history[0].botLevel).toBe(8);
    expect(store.get().lastBotLevel).toBeDefined();
  });
});
