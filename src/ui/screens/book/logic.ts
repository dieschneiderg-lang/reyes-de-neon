// Lógica pura del Libro de tácticas (sin DOM).
import { MASTERY_NAMES, MASTERY_THRESHOLDS, masteryFor, type Mastery } from '../../../meta';
import { CATEGORY_NAMES, TACTIC_INFO, type TacticCategory, type TacticId, type TacticInfo } from '../../../shared/tactics';

export type BookFilter = 'all' | 'found' | 'missing';

export interface MasteryView {
  level: Mastery;
  name: string;
  /** Avance 0–1 hacia el siguiente nivel; 1 si ya es oro. */
  progress: number;
  /** Texto del avance («3/10 para Plata») o «Maestría máxima». */
  label: string;
}

export function masteryView(count: number): MasteryView {
  const safe = count > 0 ? Math.floor(count) : 0;
  const level = masteryFor(safe);
  if (level >= 3) return { level, name: MASTERY_NAMES[level], progress: 1, label: 'Maestría máxima' };
  const from = MASTERY_THRESHOLDS[level];
  const to = MASTERY_THRESHOLDS[(level + 1) as 1 | 2 | 3];
  return {
    level,
    name: MASTERY_NAMES[level],
    progress: Math.max(0, Math.min(1, (safe - from) / (to - from))),
    label: `${safe}/${to} para ${MASTERY_NAMES[(level + 1) as 1 | 2 | 3]}`,
  };
}

export interface BookGroup {
  category: TacticCategory;
  name: string;
  /** Tácticas de la categoría que pasan el filtro. */
  items: TacticInfo[];
  found: number;
  total: number;
}

export function isFound(counts: Partial<Record<TacticId, number>>, id: TacticId): boolean {
  return (counts[id] ?? 0) > 0;
}

/** Agrupa el catálogo por categoría (en el orden de CATEGORY_NAMES) y aplica el filtro. */
export function groupTactics(counts: Partial<Record<TacticId, number>>, filter: BookFilter): BookGroup[] {
  const groups: BookGroup[] = [];
  for (const category of Object.keys(CATEGORY_NAMES) as TacticCategory[]) {
    const all = Object.values(TACTIC_INFO).filter((t) => t.category === category);
    const found = all.filter((t) => isFound(counts, t.id)).length;
    const items = all.filter((t) => (filter === 'all' ? true : filter === 'found' ? isFound(counts, t.id) : !isFound(counts, t.id)));
    if (items.length > 0) groups.push({ category, name: CATEGORY_NAMES[category], items, found, total: all.length });
  }
  return groups;
}

export interface BookSummary {
  found: number;
  total: number;
  bronze: number;
  silver: number;
  gold: number;
}

export function summarize(counts: Partial<Record<TacticId, number>>): BookSummary {
  const all = Object.keys(TACTIC_INFO) as TacticId[];
  const s: BookSummary = { found: 0, total: all.length, bronze: 0, silver: 0, gold: 0 };
  for (const id of all) {
    const m = masteryFor(counts[id] ?? 0);
    if (m > 0) s.found++;
    if (m === 1) s.bronze++;
    else if (m === 2) s.silver++;
    else if (m === 3) s.gold++;
  }
  return s;
}
