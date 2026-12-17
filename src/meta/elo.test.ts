import { describe, expect, it } from 'vitest';
import { BOT_ELO, BOT_RD, MIN_RATED_PLIES } from './elo';
import { rateGame } from './glicko';
import { ProfileStore } from './store';
import { fakeClock, matchInput, MemoryStorage, profileProblems, seededRandom } from './test-helpers';

function newStore(storage = new MemoryStorage()): ProfileStore {
  return new ProfileStore({ storage, now: fakeClock(), random: seededRandom(7) });
}

describe('Elo en el perfil', () => {
  it('un perfil guardado por una versión sin Elo arranca en 1500 provisional y conserva lo demás', () => {
    const storage = new MemoryStorage();
    const old = {
      version: 1,
      id: 'pabcdef123456',
      name: 'Veterano',
      createdAt: 1_600_000_000_000,
      trophies: 420,
      bestTrophies: 500,
      history: [
        {
          at: 1_600_000_100_000,
          mode: 'online',
          opponentName: 'Ana',
          outcome: 'win',
          reason: 'checkmate',
          trophiesDelta: 30,
          plies: 40,
          durationMs: 90_000,
          timeControl: 'turbo',
        },
      ],
    };
    storage.setItem('reyes-de-neon:perfil', JSON.stringify(old));
    const store = newStore(storage);
    const p = store.get();
    expect(p.trophies).toBe(420);
    expect(p.elo).toEqual({ rating: 1500, rd: 350, vol: 0.06, games: 0, peak: 0, lastAt: 0 });
    expect(p.history[0].ratingDelta).toBeUndefined();
    expect(profileProblems(p)).toEqual([]);
    expect(store.elo().provisional).toBe(true);
  });

  it('applyMatch devuelve el delta de Elo junto a los trofeos y lo guarda en el historial', () => {
    const store = newStore();
    const rewards = store.applyMatch(matchInput({ outcome: 'win', opponent: { name: 'Ana', trophies: 0, rating: 1500, ratingRd: 350 } }));
    expect(rewards.trophiesDelta).toBeGreaterThan(0);
    expect(rewards.elo).not.toBeNull();
    expect(rewards.elo!.before).toBe(1500);
    expect(rewards.elo!.delta).toBeGreaterThan(0);
    expect(rewards.elo!.after).toBe(1500 + rewards.elo!.delta);
    const h = store.get().history[0];
    expect(h.ratingBefore).toBe(1500);
    expect(h.ratingAfter).toBe(rewards.elo!.after);
    expect(h.ratingDelta).toBe(rewards.elo!.delta);
    expect(store.get().elo.games).toBe(1);
    expect(store.playerInfo().rating).toBe(rewards.elo!.after);
  });

  it('el Elo sobrevive a guardar y cargar', () => {
    const storage = new MemoryStorage();
    const a = newStore(storage);
    a.applyMatch(matchInput({ outcome: 'loss' }));
    const b = newStore(storage);
    expect(b.get().elo).toEqual(a.get().elo);
    expect(JSON.stringify(b.get())).toBe(JSON.stringify(a.get()));
  });

  it(`una partida con menos de ${MIN_RATED_PLIES} medias jugadas no cuenta para el Elo (sí para lo demás)`, () => {
    const store = newStore();
    const rewards = store.applyMatch(matchInput({ outcome: 'win', reason: 'abandon', plies: 1 }));
    expect(rewards.elo).toBeNull();
    expect(store.get().elo.games).toBe(0);
    expect(store.get().elo.rating).toBe(1500);
    expect(store.get().stats.games).toBe(1);
    expect('ratingDelta' in store.get().history[0]).toBe(false);
  });

  it('contra el bot se usa su Elo nominal (y el del plan B si Stockfish no cargó)', () => {
    const a = newStore();
    const vs5 = a.applyMatch(matchInput({ mode: 'bot', botLevel: 5, outcome: 'loss' }));
    const expected5 = rateGame({ rating: 1500, rd: 350, vol: 0.06 }, { rating: BOT_ELO[5], rd: BOT_RD }, 0);
    expect(vs5.elo!.after).toBe(Math.round(expected5.rating));

    const b = newStore();
    const vsFallback = b.applyMatch(matchInput({ mode: 'bot', botLevel: 5, botEloLevel: 4, outcome: 'loss' }));
    const expected4 = rateGame({ rating: 1500, rd: 350, vol: 0.06 }, { rating: BOT_ELO[4], rd: BOT_RD }, 0);
    expect(vsFallback.elo!.after).toBe(Math.round(expected4.rating));
  });

  it('un rival online sin Elo (versión antigua) cuenta como 1500 con RD 350; uno con basura, igual', () => {
    const a = newStore();
    const b = newStore();
    const c = newStore();
    const plain = a.applyMatch(matchInput({ outcome: 'win', opponent: { name: 'Viejo', trophies: 10 } }));
    const junk = b.applyMatch(
      matchInput({ outcome: 'win', opponent: { name: 'Raro', trophies: 10, rating: Number.NaN, ratingRd: -4 } }),
    );
    const explicit = c.applyMatch(matchInput({ outcome: 'win', opponent: { name: 'Nuevo', trophies: 10, rating: 1500, ratingRd: 350 } }));
    expect(plain.elo).toEqual(explicit.elo);
    expect(junk.elo).toEqual(explicit.elo);
  });

  it('dos amigos: el ganador sube y el perdedor baja aproximadamente lo mismo', () => {
    const ana = newStore();
    const beto = newStore();
    // Unas partidas para asentar a los dos.
    for (let i = 0; i < 12; i++) {
      const anaInfo = ana.playerInfo();
      const betoInfo = beto.playerInfo();
      const anaWins = i % 2 === 0;
      ana.applyMatch(matchInput({ outcome: anaWins ? 'win' : 'loss', opponent: betoInfo }));
      beto.applyMatch(matchInput({ outcome: anaWins ? 'loss' : 'win', opponent: anaInfo }));
    }
    const anaInfo = ana.playerInfo();
    const betoInfo = beto.playerInfo();
    const up = ana.applyMatch(matchInput({ outcome: 'win', opponent: betoInfo })).elo!;
    const down = beto.applyMatch(matchInput({ outcome: 'loss', opponent: anaInfo })).elo!;
    expect(up.delta).toBeGreaterThan(0);
    expect(down.delta).toBeLessThan(0);
    expect(Math.abs(up.delta + down.delta)).toBeLessThanOrEqual(3);
  });
});
