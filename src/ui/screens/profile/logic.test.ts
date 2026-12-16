import { describe, expect, it } from 'vitest';
import { LEAGUES, UNLOCKS } from '../../../meta';
import { leagueProgress, shortReason, themeRequirement, timeAgo, unlocksInLeague, winRate } from './logic';

describe('timeAgo', () => {
  const now = 1_000_000_000_000;
  it('escala de minutos a meses', () => {
    expect(timeAgo(now - 5_000, now)).toBe('ahora mismo');
    expect(timeAgo(now + 5_000, now)).toBe('ahora mismo');
    expect(timeAgo(now - 5 * 60_000, now)).toBe('hace 5 min');
    expect(timeAgo(now - 3 * 3_600_000, now)).toBe('hace 3 h');
    expect(timeAgo(now - 30 * 3_600_000, now)).toBe('ayer');
    expect(timeAgo(now - 4 * 86_400_000, now)).toBe('hace 4 días');
    expect(timeAgo(now - 65 * 86_400_000, now)).toBe('hace 2 meses');
    expect(timeAgo(now - 400 * 86_400_000, now)).toBe('hace más de un año');
  });
  it('NaN no rompe', () => {
    expect(timeAgo(NaN, now)).toBe('ahora mismo');
  });
});

describe('shortReason', () => {
  it('depende de quién ganó', () => {
    expect(shortReason('resign', 'win')).toBe('El rival se rindió');
    expect(shortReason('resign', 'loss')).toBe('Te rendiste');
    expect(shortReason('stalemate', 'draw')).toBe('Rey ahogado');
  });
});

describe('winRate', () => {
  it('sin partidas es null', () => {
    expect(winRate(0, 0)).toBeNull();
    expect(winRate(1, 3)).toBe(33);
    expect(winRate(2, 3)).toBe(67);
  });
});

describe('camino de trofeos', () => {
  it('cada premio cae en exactamente una liga', () => {
    const all = LEAGUES.flatMap((_, i) => unlocksInLeague(i));
    expect(all).toHaveLength(UNLOCKS.length);
    expect(new Set(all).size).toBe(UNLOCKS.length);
  });
  it('requisito de tema', () => {
    expect(themeRequirement('neon')).toBe(0);
    expect(themeRequirement('plasma')).toBe(150);
  });
  it('progreso dentro de la liga', () => {
    expect(leagueProgress(0, 0)).toBe(0);
    expect(leagueProgress(75, 0)).toBe(0.5);
    expect(leagueProgress(5000, LEAGUES.length - 1)).toBe(1);
    expect(leagueProgress(-10, 0)).toBe(0);
  });
});
