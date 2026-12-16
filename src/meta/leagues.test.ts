import { describe, expect, it } from 'vitest';
import { BOARD_THEME_IDS, BOARD_THEMES } from '../shared/themes';
import { TACTIC_IDS } from '../shared/tactics';
import { EMOTE_IDS } from '../shared/types';
import { leagueFor, LEAGUES, nextLeague } from './leagues';
import { MASTERY_NAMES, MASTERY_THRESHOLDS, masteryFor } from './mastery';
import { ProfileStore } from './store';
import { matchInput } from './test-helpers';
import { EMOTE_NAMES, nextUnlock, STARTER_EMOTES, STARTER_THEMES, UNLOCKS } from './unlocks';

describe('ligas', () => {
  it('son las seis acordadas, de menor a mayor', () => {
    expect(LEAGUES.map((league) => [league.name, league.minTrophies])).toEqual([
      ['Callejón de Peones', 0],
      ['Patio de Caballos', 150],
      ['Galería de Alfiles', 350],
      ['Muralla de Torres', 600],
      ['Corte de la Dama', 900],
      ['Trono de Neón', 1300],
    ]);
    expect(new Set(LEAGUES.map((league) => league.id)).size).toBe(6);
    expect(new Set(LEAGUES.map((league) => league.accent)).size).toBe(6);
    for (let i = 1; i < LEAGUES.length; i++) expect(LEAGUES[i].minTrophies).toBeGreaterThan(LEAGUES[i - 1].minTrophies);
  });

  it('leagueFor y nextLeague cambian justo en cada umbral', () => {
    LEAGUES.forEach((league, i) => {
      expect(leagueFor(league.minTrophies)).toBe(league);
      expect(leagueFor(league.minTrophies + 1)).toBe(league);
      if (i > 0) {
        expect(leagueFor(league.minTrophies - 1)).toBe(LEAGUES[i - 1]);
        expect(nextLeague(league.minTrophies - 1)).toBe(league);
      }
      expect(nextLeague(league.minTrophies)).toBe(LEAGUES[i + 1] ?? null);
    });
    expect(leagueFor(99_999).id).toBe('trono');
    expect(nextLeague(99_999)).toBeNull();
    expect(nextLeague(1300)).toBeNull();
    expect(nextLeague(1299)?.id).toBe('trono');
  });

  it('con números imposibles devuelven la primera liga, sin lanzar', () => {
    for (const weird of [-1, -1e9, Number.NaN, Number.NEGATIVE_INFINITY, undefined as unknown as number, 'abc' as unknown as number]) {
      expect(leagueFor(weird)).toBe(LEAGUES[0]);
      expect(nextLeague(weird)).toBe(LEAGUES[1]);
    }
    expect(leagueFor(Number.POSITIVE_INFINITY)).toBe(LEAGUES[5]);
  });

  it('las ligas son inmutables', () => {
    expect(Object.isFrozen(LEAGUES)).toBe(true);
    expect(LEAGUES.every((league) => Object.isFrozen(league))).toBe(true);
  });
});

describe('ascensos y descensos', () => {
  it('ganar cruzando un umbral asciende; perder cruzándolo hacia abajo desciende', () => {
    const store = new ProfileStore({ storage: null });
    // 4 victorias online contra un igual: 120 trofeos, aún en la primera liga.
    for (let i = 0; i < 4; i++) {
      const r = store.applyMatch(matchInput({ opponent: { name: 'x', trophies: store.get().trophies } }));
      expect(r.promoted).toBe(false);
      expect(r.demoted).toBe(false);
      expect(r.leagueBefore).toBe(LEAGUES[0]);
      expect(r.leagueAfter).toBe(LEAGUES[0]);
    }
    expect(store.get().trophies).toBe(120);

    // La quinta (150) asciende a «Patio de Caballos».
    const up = store.applyMatch(matchInput({ opponent: { name: 'x', trophies: 120 } }));
    expect(up.trophiesAfter).toBe(150);
    expect([up.promoted, up.demoted]).toEqual([true, false]);
    expect(up.leagueBefore.id).toBe('callejon');
    expect(up.leagueAfter.id).toBe('patio');

    // Una derrota (130) desciende.
    const down = store.applyMatch(matchInput({ outcome: 'loss', reason: 'timeout', opponent: { name: 'x', trophies: 150 } }));
    expect(down.trophiesAfter).toBe(130);
    expect([down.promoted, down.demoted]).toEqual([false, true]);
    expect(down.leagueBefore.id).toBe('patio');
    expect(down.leagueAfter.id).toBe('callejon');

    // Unas tablas contra un igual no mueven nada.
    const draw = store.applyMatch(matchInput({ outcome: 'draw', reason: 'stalemate', opponent: { name: 'x', trophies: 130 } }));
    expect([draw.trophiesDelta, draw.promoted, draw.demoted]).toEqual([0, false, false]);

    // Y volver a subir vuelve a contar como ascenso.
    const again = store.applyMatch(matchInput({ opponent: { name: 'x', trophies: 130 } }));
    expect(again.trophiesAfter).toBe(160);
    expect(again.promoted).toBe(true);
  });

  it('se pasa por todas las ligas en orden y promoted/demoted cuadran siempre con las ligas', () => {
    const store = new ProfileStore({ storage: null });
    const visited: string[] = [leagueFor(0).id];
    while (store.get().trophies < 1400) {
      const r = store.applyMatch(matchInput({ mode: 'bot', botLevel: 4 }));
      expect(r.leagueBefore).toBe(leagueFor(r.trophiesBefore));
      expect(r.leagueAfter).toBe(leagueFor(r.trophiesAfter));
      expect(r.promoted).toBe(r.leagueAfter.minTrophies > r.leagueBefore.minTrophies);
      expect(r.demoted).toBe(false);
      if (r.promoted) visited.push(r.leagueAfter.id);
    }
    expect(visited).toEqual(LEAGUES.map((league) => league.id));

    const lost: string[] = [];
    while (store.get().trophies > 0) {
      const r = store.applyMatch(matchInput({ mode: 'bot', botLevel: 4, outcome: 'loss', reason: 'checkmate' }));
      expect(r.promoted).toBe(false);
      expect(r.demoted).toBe(r.leagueAfter.minTrophies < r.leagueBefore.minTrophies);
      if (r.demoted) lost.push(r.leagueAfter.id);
    }
    expect(lost).toEqual(LEAGUES.map((league) => league.id).reverse().slice(1));
    // Bajar no quita el máximo histórico.
    expect(store.get().bestTrophies).toBeGreaterThanOrEqual(1400);
  });
});

describe('desbloqueos: el reparto', () => {
  it('se empieza con el tema neon y los emotes risa, pulgar, uy y gg', () => {
    expect([...STARTER_THEMES]).toEqual(['neon']);
    expect([...STARTER_EMOTES].sort()).toEqual(['gg', 'pulgar', 'risa', 'uy']);
    const fresh = new ProfileStore({ storage: null }).get();
    expect(fresh.unlocked.themes).toEqual(['neon']);
    expect([...fresh.unlocked.emotes].sort()).toEqual(['gg', 'pulgar', 'risa', 'uy']);
    expect(fresh.equipped.theme).toBe('neon');
  });

  it('reparte exactamente los otros 5 temas y los otros 4 emotes, una vez cada uno', () => {
    const themes = UNLOCKS.filter((rule) => rule.item.kind === 'theme').map((rule) => rule.item.id);
    const emotes = UNLOCKS.filter((rule) => rule.item.kind === 'emote').map((rule) => rule.item.id);
    expect([...themes].sort()).toEqual(BOARD_THEME_IDS.filter((id) => !STARTER_THEMES.includes(id)).sort());
    expect([...emotes].sort()).toEqual(EMOTE_IDS.filter((id) => !STARTER_EMOTES.includes(id)).sort());
    expect(UNLOCKS).toHaveLength(9);
  });

  it('van de menor a mayor, con umbrales distintos y positivos, y el tema trono es el último', () => {
    for (let i = 1; i < UNLOCKS.length; i++) expect(UNLOCKS[i].minTrophies).toBeGreaterThan(UNLOCKS[i - 1].minTrophies);
    expect(UNLOCKS[0].minTrophies).toBeGreaterThan(0);
    const last = UNLOCKS[UNLOCKS.length - 1];
    expect(last.item).toEqual({ kind: 'theme', id: 'trono', name: 'Trono' });
    // …y llega con la última liga.
    expect(last.minTrophies).toBe(LEAGUES[LEAGUES.length - 1].minTrophies);
  });

  it('el primer premio cae en la primera victoria online', () => {
    expect(UNLOCKS[0].minTrophies).toBeLessThanOrEqual(30);
  });

  it('siempre hay algo cerca: un premio (desbloqueo o ascenso) a 200 trofeos o menos, y un desbloqueo a 350 o menos', () => {
    const top = LEAGUES[LEAGUES.length - 1].minTrophies;
    for (let trophies = 0; trophies < top; trophies++) {
      const unlock = nextUnlock(trophies);
      const league = nextLeague(trophies);
      expect(unlock).not.toBeNull();
      expect(league).not.toBeNull();
      const toUnlock = unlock!.minTrophies - trophies;
      const toLeague = league!.minTrophies - trophies;
      expect(toUnlock).toBeGreaterThan(0);
      expect(toUnlock).toBeLessThanOrEqual(350);
      expect(Math.min(toUnlock, toLeague)).toBeLessThanOrEqual(200);
    }
    expect(nextUnlock(top)).toBeNull();
    expect(nextUnlock(0)).toBe(UNLOCKS[0]);
    expect(nextUnlock(Number.NaN)).toBe(UNLOCKS[0]);
  });

  it('los nombres visibles salen del tema y de la tabla de emotes', () => {
    for (const rule of UNLOCKS) {
      expect(rule.item.name.length).toBeGreaterThan(0);
      if (rule.item.kind === 'theme') expect(rule.item.name).toBe(BOARD_THEMES[rule.item.id].name);
      else expect(rule.item.name).toBe(EMOTE_NAMES[rule.item.id]);
    }
    expect(Object.keys(EMOTE_NAMES).sort()).toEqual([...EMOTE_IDS].sort());
  });
});

describe('maestría de tácticas', () => {
  it('sin lograr · bronce (1) · plata (10) · oro (50)', () => {
    expect([...MASTERY_THRESHOLDS]).toEqual([0, 1, 10, 50]);
    expect(MASTERY_NAMES).toHaveLength(4);
    const cases: Array<[number, number]> = [
      [0, 0],
      [1, 1],
      [2, 1],
      [9, 1],
      [10, 2],
      [11, 2],
      [49, 2],
      [50, 3],
      [51, 3],
      [1_000_000, 3],
    ];
    for (const [count, mastery] of cases) expect([count, masteryFor(count)]).toEqual([count, mastery]);
  });

  it('con contadores imposibles devuelve «sin lograr»', () => {
    for (const weird of [-1, -50, Number.NaN, undefined as unknown as number, null as unknown as number, 'x' as unknown as number]) {
      expect(masteryFor(weird)).toBe(0);
    }
    expect(masteryFor(Number.POSITIVE_INFINITY)).toBe(3);
    expect(masteryFor(0.5)).toBe(0);
  });

  it('el catálogo tiene las 50 tácticas que cuenta el Libro', () => {
    expect(TACTIC_IDS).toHaveLength(50);
  });
});
