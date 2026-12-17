import { describe, expect, it } from 'vitest';
import {
  expectedScore,
  GLICKO_DEFAULT,
  GLICKO_MAX_RATING,
  GLICKO_MAX_RD,
  GLICKO_MIN_RATING,
  GLICKO_MIN_RD,
  glickoUpdate,
  inflateRd,
  rateGame,
  sanitizeGlicko,
} from './glicko';
import type { GlickoRating } from './glicko';
import { applyEloGame, createElo, currentRd, eloView, formatElo, normalizeElo, PROVISIONAL_RD, sanitizeOpponentElo } from './elo';

const DAY = 24 * 60 * 60 * 1000;

describe('Glicko-2: ejemplo del paper de Glickman', () => {
  it('1500/200/0,06 contra 1400/30 (gana), 1550/100 (pierde), 1700/300 (pierde) con τ = 0,5', () => {
    const next = glickoUpdate(
      { rating: 1500, rd: 200, vol: 0.06 },
      [
        { opponent: { rating: 1400, rd: 30 }, score: 1 },
        { opponent: { rating: 1550, rd: 100 }, score: 0 },
        { opponent: { rating: 1700, rd: 300 }, score: 0 },
      ],
      { tau: 0.5 },
    );
    expect(next.rating).toBeCloseTo(1464.06, 1);
    expect(next.rd).toBeCloseTo(151.52, 1);
    expect(next.vol).toBeCloseTo(0.05999, 4); // el paper trunca: 0,059996
  });

  it('sin partidas solo crece el RD', () => {
    const next = glickoUpdate({ rating: 1500, rd: 200, vol: 0.06 }, []);
    expect(next.rating).toBe(1500);
    expect(next.rd).toBeGreaterThan(200);
    expect(next.vol).toBe(0.06);
  });
});

describe('Glicko-2: propiedades', () => {
  const me: GlickoRating = { ...GLICKO_DEFAULT };
  const opp = { rating: 1500, rd: 350 };

  it('ganar sube, perder baja, tablas contra un igual casi no mueve', () => {
    expect(rateGame(me, opp, 1).rating).toBeGreaterThan(1500);
    expect(rateGame(me, opp, 0).rating).toBeLessThan(1500);
    expect(Math.abs(rateGame(me, opp, 0.5).rating - 1500)).toBeLessThan(1e-6);
  });

  it('un jugador nuevo se mueve mucho (como en Lichess: ~±160–190 la primera partida)', () => {
    const win = rateGame(me, opp, 1).rating - 1500;
    expect(win).toBeGreaterThan(120);
    expect(win).toBeLessThan(220);
  });

  it('jugar baja el RD', () => {
    expect(rateGame(me, opp, 1).rd).toBeLessThan(350);
    let p = me;
    for (let i = 0; i < 40; i++) p = rateGame(p, { rating: 1500, rd: 60 }, i % 2);
    expect(p.rd).toBeLessThan(PROVISIONAL_RD);
    expect(p.rd).toBeGreaterThanOrEqual(GLICKO_MIN_RD);
  });

  it('ganar a alguien más fuerte da más que ganar a alguien más flojo', () => {
    const settled = { rating: 1500, rd: 80, vol: 0.06 };
    const vsStrong = rateGame(settled, { rating: 1800, rd: 80 }, 1).rating - 1500;
    const vsWeak = rateGame(settled, { rating: 1200, rd: 80 }, 1).rating - 1500;
    expect(vsStrong).toBeGreaterThan(vsWeak);
    expect(vsWeak).toBeGreaterThan(0);
  });

  it('simetría aproximada: lo que gana uno ≈ lo que pierde el otro con RD iguales', () => {
    const a = { rating: 1600, rd: 90, vol: 0.06 };
    const b = { rating: 1450, rd: 90, vol: 0.06 };
    const gainA = rateGame(a, b, 1).rating - a.rating;
    const lossB = rateGame(b, a, 0).rating - b.rating;
    expect(Math.abs(gainA + lossB)).toBeLessThan(0.5);
  });

  it('la puntuación esperada es complementaria con RD iguales', () => {
    const a = { rating: 1700, rd: 100 };
    const b = { rating: 1500, rd: 100 };
    expect(expectedScore(a, b) + expectedScore(b, a)).toBeCloseTo(1, 10);
    expect(expectedScore(a, b)).toBeGreaterThan(0.5);
  });

  it('nunca NaN y siempre dentro de los límites, ni con basura ni con extremos', () => {
    const weird = [NaN, Infinity, -Infinity, -5, 0, 1e9, 4000, 100];
    const n = weird.length;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        for (const score of [0, 0.5, 1, NaN, 7]) {
          const opponent = { rating: weird[(i + j) % n], rd: weird[(3 * i + j) % n] };
          const r = rateGame({ rating: weird[i], rd: weird[j], vol: 0.06 }, opponent, score);
          for (const v of [r.rating, r.rd, r.vol]) expect(Number.isFinite(v)).toBe(true);
          expect(r.rating).toBeGreaterThanOrEqual(GLICKO_MIN_RATING);
          expect(r.rating).toBeLessThanOrEqual(GLICKO_MAX_RATING);
          expect(r.rd).toBeGreaterThanOrEqual(GLICKO_MIN_RD);
          expect(r.rd).toBeLessThanOrEqual(GLICKO_MAX_RD);
        }
      }
    }
  });

  it('los límites 100–4000 aguantan rachas absurdas', () => {
    let top = { ...GLICKO_DEFAULT };
    let bottom = { ...GLICKO_DEFAULT };
    for (let i = 0; i < 500; i++) {
      top = rateGame(top, { rating: 4000, rd: 30 }, 1);
      bottom = rateGame(bottom, { rating: 100, rd: 30 }, 0);
    }
    expect(top.rating).toBeLessThanOrEqual(4000);
    expect(bottom.rating).toBeGreaterThanOrEqual(100);
  });

  it('sanitizeGlicko rellena lo que falte', () => {
    expect(sanitizeGlicko(null)).toEqual(GLICKO_DEFAULT);
    expect(sanitizeGlicko({ rating: NaN, rd: 9999, vol: -1 })).toEqual({ rating: 1500, rd: 350, vol: 0.01 });
  });
});

describe('crecimiento del RD por inactividad', () => {
  it('crece con los días y tiene tope', () => {
    expect(inflateRd(60, 0.06, 0)).toBe(60);
    expect(inflateRd(60, 0.06, -DAY)).toBe(60);
    expect(inflateRd(60, 0.06, NaN)).toBe(60);
    const month = inflateRd(60, 0.06, 30 * DAY);
    const year = inflateRd(60, 0.06, 365 * DAY);
    expect(month).toBeGreaterThan(60);
    expect(year).toBeGreaterThan(month);
    expect(inflateRd(60, 0.06, 1000 * 365 * DAY)).toBe(350);
  });
});

describe('Elo del perfil', () => {
  it('normaliza perfiles antiguos o rotos al valor inicial', () => {
    expect(normalizeElo(undefined)).toEqual(createElo());
    expect(normalizeElo('1500')).toEqual(createElo());
    const odd = normalizeElo({ rating: 99999, rd: 'x', vol: null, games: -3, peak: 1e9, lastAt: -1 });
    expect(odd).toEqual({ rating: 4000, rd: 350, vol: 0.06, games: 0, peak: 4000, lastAt: 0 });
  });

  it('applyEloGame devuelve delta redondeado coherente y cuenta la partida', () => {
    const { state, change } = applyEloGame(createElo(), { rating: 1500, rd: 350 }, 'win', 1_000);
    expect(change.before).toBe(1500);
    expect(change.after).toBe(Math.round(state.rating));
    expect(change.delta).toBe(change.after - change.before);
    expect(change.delta).toBeGreaterThan(0);
    expect(change.provisional).toBe(true);
    expect(state.games).toBe(1);
    expect(state.lastAt).toBe(1_000);
    // El pico solo cuenta con el rating asentado.
    expect(state.peak).toBe(0);
  });

  it('el pico aparece al asentarse y nunca baja', () => {
    let s = createElo();
    let t = 1;
    for (let i = 0; i < 30; i++) s = applyEloGame(s, { rating: 1500, rd: 50 }, i % 3 === 0 ? 'loss' : 'win', t++).state;
    expect(s.rd).toBeLessThanOrEqual(PROVISIONAL_RD);
    expect(s.peak).toBeGreaterThanOrEqual(Math.round(s.rating));
    const peak = s.peak;
    for (let i = 0; i < 10; i++) s = applyEloGame(s, { rating: 1500, rd: 50 }, 'loss', t++).state;
    expect(s.peak).toBe(peak);
  });

  it('el RD de hoy crece si llevas tiempo sin jugar, y la vista lo refleja', () => {
    const s = { ...createElo(), rd: 60, lastAt: 1 };
    expect(currentRd(s, 1)).toBe(60);
    expect(currentRd(s, 1 + 400 * DAY)).toBeGreaterThan(PROVISIONAL_RD);
    expect(eloView(s, 1 + 400 * DAY).provisional).toBe(true);
    expect(eloView(s, 1).provisional).toBe(false);
  });

  it('formatElo marca el provisional con «?»', () => {
    expect(formatElo(1500.4, true)).toBe('1500?');
    expect(formatElo(1612.6, false)).toBe('1613');
  });

  it('el Elo del rival por la red se valida y satura', () => {
    expect(sanitizeOpponentElo(undefined, undefined)).toEqual({ rating: 1500, rd: 350 });
    expect(sanitizeOpponentElo('1800', 60)).toEqual({ rating: 1500, rd: 350 });
    expect(sanitizeOpponentElo(NaN, 60)).toEqual({ rating: 1500, rd: 350 });
    expect(sanitizeOpponentElo(99999, 1)).toEqual({ rating: 4000, rd: 30 });
    expect(sanitizeOpponentElo(-50, 9999)).toEqual({ rating: 100, rd: 350 });
    expect(sanitizeOpponentElo(1700, Infinity)).toEqual({ rating: 1700, rd: 350 });
  });
});
