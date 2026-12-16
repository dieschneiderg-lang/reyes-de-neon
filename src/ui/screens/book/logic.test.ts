import { describe, expect, it } from 'vitest';
import { TACTIC_IDS } from '../../../shared/tactics';
import { groupTactics, masteryView, summarize } from './logic';

describe('masteryView', () => {
  it('sin lograr, bronce, plata y oro', () => {
    expect(masteryView(0)).toMatchObject({ level: 0, progress: 0, label: '0/1 para Bronce' });
    expect(masteryView(1)).toMatchObject({ level: 1, name: 'Bronce', label: '1/10 para Plata' });
    expect(masteryView(10)).toMatchObject({ level: 2, progress: 0, label: '10/50 para Oro' });
    expect(masteryView(30).progress).toBeCloseTo(0.5);
    expect(masteryView(50)).toMatchObject({ level: 3, progress: 1, label: 'Maestría máxima' });
  });
  it('valores raros no rompen', () => {
    expect(masteryView(NaN).level).toBe(0);
    expect(masteryView(-3).level).toBe(0);
  });
});

describe('groupTactics', () => {
  it('sin filtro están las 50, sin repetir', () => {
    const ids = groupTactics({}, 'all').flatMap((g) => g.items.map((i) => i.id));
    expect(ids).toHaveLength(TACTIC_IDS.length);
    expect(new Set(ids).size).toBe(TACTIC_IDS.length);
  });
  it('found y missing son complementarios', () => {
    const counts = { jaque: 3, mate: 1, tenedor: 12 };
    const f = groupTactics(counts, 'found').flatMap((g) => g.items.map((i) => i.id));
    const m = groupTactics(counts, 'missing').flatMap((g) => g.items.map((i) => i.id));
    expect(f.sort()).toEqual(['jaque', 'mate', 'tenedor']);
    expect(f.length + m.length).toBe(TACTIC_IDS.length);
  });
  it('las categorías vacías se ocultan pero found/total siguen siendo de la categoría', () => {
    const g = groupTactics({ jaque: 1 }, 'found');
    expect(g).toHaveLength(1);
    expect(g[0].found).toBe(1);
    expect(g[0].total).toBeGreaterThan(1);
  });
});

describe('summarize', () => {
  it('cuenta medallas', () => {
    expect(summarize({ jaque: 1, mate: 10, tenedor: 50, pincho: 2 })).toMatchObject({ found: 4, total: 50, bronze: 2, silver: 1, gold: 1 });
  });
});
