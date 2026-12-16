import { describe, expect, it } from 'vitest';
import { TACTIC_IDS } from '../../src/shared/tactics';
import { CASES, COMBOS, resolveCase } from './cases';

describe('galería de tácticas: casos reales', () => {
  it.each([...TACTIC_IDS])('%s: el caso produce la táctica', (id) => {
    const r = resolveCase(CASES[id]);
    expect(r.events.map((e) => e.id)).toContain(id);
  });

  it('el combo de la Ópera trae al menos tres tácticas', () => {
    const r = resolveCase(COMBOS.opera);
    expect(r.events.length).toBeGreaterThanOrEqual(3);
  });
});
