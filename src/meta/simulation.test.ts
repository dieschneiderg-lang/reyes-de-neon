/**
 * Simulaciones de progreso: ¿cuántas partidas cuesta llegar a cada liga?
 * No prueban una función concreta sino que el conjunto de números (trofeos, ligas, topes) da un
 * ritmo razonable: la última liga tiene que quedar a unos cientos de partidas, no a 20 ni a 5000.
 * Cada test imprime su tabla (se ve con `npx vitest run src/meta --reporter=default --silent=false`).
 */
import { describe, expect, it } from 'vitest';
import type { BotLevel } from '../shared/types';
import { LEAGUES } from './leagues';
import { ProfileStore } from './store';
import { matchInput, seededRandom } from './test-helpers';
import { BOT_TROPHY_CAPS } from './trophies';

const TARGETS = LEAGUES.slice(1); // las cinco ligas a las que se asciende
const RUNS = 200;

interface Summary {
  /** Por liga: mediana, percentil 10 y percentil 90 de partidas hasta alcanzarla (Infinity = no se llegó). */
  median: number[];
  p10: number[];
  p90: number[];
  /** Fracción de simulaciones que llegaron a la última liga. */
  reachedTop: number;
}

function summarize(runs: number[][]): Summary {
  const percentile = (values: number[], q: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  };
  const column = (i: number): number[] => runs.map((run) => run[i]);
  return {
    median: TARGETS.map((_, i) => percentile(column(i), 0.5)),
    p10: TARGETS.map((_, i) => percentile(column(i), 0.1)),
    p90: TARGETS.map((_, i) => percentile(column(i), 0.9)),
    reachedTop: runs.filter((run) => Number.isFinite(run[TARGETS.length - 1])).length / runs.length,
  };
}

function report(title: string, summary: Summary): void {
  const lines = TARGETS.map((league, i) => {
    const show = (n: number): string => (Number.isFinite(n) ? String(n) : '—');
    return `  ${league.name.padEnd(20)} (${String(league.minTrophies).padStart(4)}): ${show(summary.median[i]).padStart(5)} partidas  [p10 ${show(summary.p10[i])} – p90 ${show(summary.p90[i])}]`;
  });
  console.log(`${title}\n${lines.join('\n')}\n  llegan a la última liga: ${Math.round(summary.reachedTop * 100)} %`);
}

/** Juega hasta la última liga (o hasta `maxGames`) y devuelve en qué partida se alcanzó cada liga por primera vez. */
function climb(play: (store: ProfileStore, random: () => number) => void, seed: number, maxGames: number): number[] {
  const random = seededRandom(seed);
  const store = new ProfileStore({ storage: null, random });
  const reachedAt = TARGETS.map(() => Number.POSITIVE_INFINITY);
  const top = TARGETS[TARGETS.length - 1].minTrophies;
  for (let game = 1; game <= maxGames && store.get().bestTrophies < top; game++) {
    play(store, random);
    TARGETS.forEach((league, i) => {
      if (reachedAt[i] === Number.POSITIVE_INFINITY && store.get().trophies >= league.minTrophies) reachedAt[i] = game;
    });
  }
  return reachedAt;
}

/** Online contra rivales de trofeos parecidos (±150), ganando una fracción fija de las partidas. */
function onlineVsSimilar(winRate: number, maxGames: number): Summary {
  const runs = Array.from({ length: RUNS }, (_, run) =>
    climb(
      (store, random) => {
        const mine = store.get().trophies;
        const rival = Math.max(0, Math.round(mine + (random() * 2 - 1) * 150));
        const won = random() < winRate;
        store.applyMatch(matchInput({ outcome: won ? 'win' : 'loss', reason: won ? 'checkmate' : 'timeout', opponent: { name: 'Rival', trophies: rival } }));
      },
      1000 + run,
      maxGames,
    ),
  );
  return summarize(runs);
}

describe('simulación: jugador online', () => {
  const at55 = onlineVsSimilar(0.55, 5000);

  it('ganando el 55 % llega a la última liga en unos cientos de partidas', () => {
    report(`Online · gana el 55 % · rivales de trofeos parecidos (±150) · ${RUNS} simulaciones`, at55);
    expect(at55.reachedTop).toBe(1);
    const top = at55.median[at55.median.length - 1];
    expect(top).toBeGreaterThan(100);
    expect(top).toBeLessThan(400);
    // Ni con mala suerte (p90) se va de madre, ni con buena (p10) se regala.
    expect(at55.p90[at55.p90.length - 1]).toBeLessThan(600);
    expect(at55.p10[at55.p10.length - 1]).toBeGreaterThan(80);
    // El primer ascenso llega en la primera o segunda sesión; cada liga cuesta más que la anterior.
    expect(at55.median[0]).toBeGreaterThanOrEqual(5);
    expect(at55.median[0]).toBeLessThanOrEqual(40);
    const steps = at55.median.map((games, i) => games - (i === 0 ? 0 : at55.median[i - 1]));
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
  });

  it('el ritmo depende de lo que ganes: 60 % más rápido, 50 % y 45 % más lento, 35 % no llega', () => {
    const at60 = onlineVsSimilar(0.6, 5000);
    const at50 = onlineVsSimilar(0.5, 5000);
    const at45 = onlineVsSimilar(0.45, 5000);
    const at35 = onlineVsSimilar(0.35, 1500);
    report('Online · gana el 60 %', at60);
    report('Online · gana el 50 %', at50);
    report('Online · gana el 45 %', at45);
    report('Online · gana el 35 % (tope de 1500 partidas)', at35);
    const top = (summary: Summary): number => summary.median[summary.median.length - 1];
    expect(top(at60)).toBeLessThan(top(at55));
    expect(top(at55)).toBeLessThan(top(at50));
    expect(top(at50)).toBeLessThan(top(at45));
    // Quien pierde algo más de lo que gana también llega, tarde pero sin eternizarse…
    expect(at45.reachedTop).toBe(1);
    expect(top(at45)).toBeLessThan(1500);
    // …pero por debajo del punto de equilibrio (40 %) uno se queda abajo: los trofeos no se regalan.
    expect(at35.reachedTop).toBeLessThan(0.05); // (alguna racha de suerte extrema puede colarse)
    expect(at35.median[2]).toBe(Number.POSITIVE_INFINITY); // la mayoría ni pisa la cuarta liga
  });

  it('jugando siempre contra el mismo amigo (uno gana el 55 %, el otro el 45 %) suben los dos', () => {
    const friendTrophiesAtEnd: number[] = [];
    const runs = Array.from({ length: RUNS }, (_, run) => {
      const friend = new ProfileStore({ storage: null, random: seededRandom(5000 + run) });
      const result = climb(
        (store, random) => {
          const me = store.playerInfo();
          const them = friend.playerInfo();
          const won = random() < 0.55;
          store.applyMatch(matchInput({ outcome: won ? 'win' : 'loss', reason: 'checkmate', opponent: them }));
          friend.applyMatch(matchInput({ outcome: won ? 'loss' : 'win', reason: 'checkmate', opponent: me }));
        },
        3000 + run,
        5000,
      );
      friendTrophiesAtEnd.push(friend.get().trophies);
      return result;
    });
    const summary = summarize(runs);
    const friendMedian = [...friendTrophiesAtEnd].sort((a, b) => a - b)[Math.floor(RUNS / 2)];
    report('Online · siempre contra el mismo amigo · gana el 55 %', summary);
    console.log(`  cuando el del 55 % llega arriba, su amigo (45 %) va por ${friendMedian} trofeos (mediana)`);
    expect(summary.reachedTop).toBe(1);
    const top = summary.median[summary.median.length - 1];
    expect(top).toBeGreaterThan(120);
    expect(top).toBeLessThan(600);
    // El que pierde un poco más no se queda descolgado: sigue a una o dos ligas de distancia.
    expect(friendMedian).toBeGreaterThan(600);
    expect(friendMedian).toBeLessThan(1300);
  });
});

describe('simulación: solo contra el bot', () => {
  it('subiendo de nivel según se agotan los topes, la última liga queda a unos cientos de partidas', () => {
    // Un jugador que mejora: arrasa al nivel 1, gana con holgura al 2, sufre con el 3 y pierde más de lo que gana con el 4.
    const winRate: Partial<Record<BotLevel, number>> = { 1: 0.9, 2: 0.7, 3: 0.55, 4: 0.4, 5: 0.02 };
    const levelUsed = new Map<BotLevel, number>();
    const runs = Array.from({ length: RUNS }, (_, run) =>
      climb(
        (store, random) => {
          // Juega contra el nivel más bajo que todavía da trofeos.
          const level = ([1, 2, 3, 4] as const).find((candidate) => store.get().trophies < BOT_TROPHY_CAPS[candidate]) ?? 4;
          levelUsed.set(level, (levelUsed.get(level) ?? 0) + 1);
          const won = random() < (winRate[level] ?? 0);
          store.applyMatch(matchInput({ mode: 'bot', botLevel: level, outcome: won ? 'win' : 'loss', reason: 'checkmate', opponent: { name: 'Bot', trophies: 0 } }));
        },
        9000 + run,
        5000,
      ),
    );
    const summary = summarize(runs);
    report('Bot · nivel más bajo que aún da trofeos · gana 90/70/55/40 % según el nivel', summary);
    console.log(`  partidas por nivel (media): ${[1, 2, 3, 4].map((level) => `N${level} ${Math.round((levelUsed.get(level as BotLevel) ?? 0) / RUNS)}`).join(' · ')}`);
    expect(summary.reachedTop).toBe(1);
    const top = summary.median[summary.median.length - 1];
    expect(top).toBeGreaterThan(150);
    expect(top).toBeLessThan(800);
    expect(summary.median[0]).toBeLessThanOrEqual(50);
  });

  it('los topes obligan a subir de nivel: solo con el nivel 1 no se pasa de la segunda liga', () => {
    const store = new ProfileStore({ storage: null, random: seededRandom(1) });
    for (let i = 0; i < 2000; i++) store.applyMatch(matchInput({ mode: 'bot', botLevel: 1 }));
    expect(store.get().trophies).toBe(150);
    expect(store.get().bestTrophies).toBe(150);
  });
});
