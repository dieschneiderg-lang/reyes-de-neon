import { describe, expect, it } from 'vitest';
import { TACTIC_IDS } from '../../src/shared/tactics';
import { CASES, COMBOS, resolveCase } from './cases';

describe('galería de tácticas: casos reales', () => {
  it.each([...TACTIC_IDS])('%s: el caso produce la táctica', (id) => {
    const r = resolveCase(CASES[id]);
    expect(r.events.map((e) => e.id)).toContain(id);
  });

  it.each(Object.keys(COMBOS).filter((k) => k !== 'opera'))('combo %s: trae al menos dos tácticas', (k) => {
    const r = resolveCase(COMBOS[k]);
    expect(r.events.length).toBeGreaterThanOrEqual(2);
  });

  it('el combo de la Ópera trae al menos tres tácticas', () => {
    const r = resolveCase(COMBOS.opera);
    expect(r.events.length).toBeGreaterThanOrEqual(3);
  });
});
