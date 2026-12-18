/**
 * Progreso de los finales (localStorage, clave propia y versionada).
 *
 *   { v: 1, items: { [id]: [intentos, éxitos, racha, dominada(0|1)] }, rev: [id, caja, vence, …] }
 *
 *  - Dominada: 2 éxitos seguidos (MASTERY_STREAK). Un fallo posterior no quita la medalla, pero sí la racha.
 *  - Repaso espaciado igual que en los ejercicios (src/practice/srs.ts): un fallo mete el final en la cola
 *    (vuelve mañana); cada éxito en repaso lo pasa a 3, 7, 16 y 35 días y luego sale.
 */
import { dayNumber, srsDecode, srsDue, srsDueCount, srsEncode, srsRecord, type SrsChange, type SrsEntry } from '../../practice/srs';
import { VersionedStore, int, isRecord, type VersionedStoreOptions } from '../storage';

export const ENDGAME_STORAGE_KEY = 'reyes-de-neon:finales';
export const ENDGAME_PROGRESS_VERSION = 1;
export const MASTERY_STREAK = 2;
const MAX_ITEMS = 1000;
const MAX_QUEUE = 300;
const ID_RE = /^[a-z0-9-]{1,48}$/;

export interface EndgameItemStats {
  attempts: number;
  successes: number;
  /** Éxitos seguidos ahora mismo. */
  streak: number;
  mastered: boolean;
}

export interface EndgameProgressState {
  items: Record<string, EndgameItemStats>;
  review: SrsEntry<string>[];
}

const isId = (x: unknown): x is string => typeof x === 'string' && ID_RE.test(x);

export function loadEndgameProgress(raw: string | null): EndgameProgressState {
  const base: EndgameProgressState = { items: {}, review: [] };
  if (!raw) return base;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return base;
  }
  if (!isRecord(data)) return base;
  const items: Record<string, EndgameItemStats> = {};
  if (isRecord(data.items)) {
    let n = 0;
    for (const [id, v] of Object.entries(data.items)) {
      if (!isId(id) || !Array.isArray(v) || ++n > MAX_ITEMS) continue;
      const attempts = int(v[0], 0);
      const successes = Math.min(attempts, int(v[1], 0));
      items[id] = { attempts, successes, streak: Math.min(successes, int(v[2], 0)), mastered: v[3] === 1 };
    }
  }
  return { items, review: srsDecode(data.rev, isId, MAX_QUEUE) };
}

export function serializeEndgameProgress(s: EndgameProgressState): string {
  const items: Record<string, [number, number, number, 0 | 1]> = {};
  for (const [id, v] of Object.entries(s.items)) items[id] = [v.attempts, v.successes, v.streak, v.mastered ? 1 : 0];
  return JSON.stringify({ v: ENDGAME_PROGRESS_VERSION, items, rev: srsEncode(s.review) });
}

export interface EndgameRecordResult {
  stats: EndgameItemStats;
  /** true si este intento la convierte en dominada. */
  newlyMastered: boolean;
  srs: SrsChange<string>;
}

export function applyEndgameResult(
  s: EndgameProgressState,
  id: string,
  success: boolean,
  now: number,
  review = false,
): { state: EndgameProgressState; result: EndgameRecordResult } {
  const prev = s.items[id] ?? { attempts: 0, successes: 0, streak: 0, mastered: false };
  const streak = success ? prev.streak + 1 : 0;
  const mastered = prev.mastered || streak >= MASTERY_STREAK;
  const stats: EndgameItemStats = {
    attempts: prev.attempts + 1,
    successes: prev.successes + (success ? 1 : 0),
    streak,
    mastered,
  };
  const srs = srsRecord(s.review, id, success, dayNumber(now), { review, max: MAX_QUEUE });
  return {
    state: { items: { ...s.items, [id]: stats }, review: srs.queue },
    result: { stats, newlyMastered: mastered && !prev.mastered, srs: srs.change },
  };
}

export class EndgameProgressStore extends VersionedStore<EndgameProgressState> {
  constructor(opts: VersionedStoreOptions = {}) {
    super(ENDGAME_STORAGE_KEY, (raw) => loadEndgameProgress(raw), serializeEndgameProgress, opts);
  }

  stats(id: string): EndgameItemStats {
    return this.state.items[id] ?? { attempts: 0, successes: 0, streak: 0, mastered: false };
  }

  /** Registra un intento terminado. `review`: si se sirvió como repaso de la cola. */
  record(id: string, success: boolean, review = false): EndgameRecordResult {
    if (!isId(id)) return { stats: this.stats(id), newlyMastered: false, srs: { kind: 'none', key: id } };
    let result!: EndgameRecordResult;
    this.update((s) => {
      const r = applyEndgameResult(s, id, success, this.now(), review);
      result = r.result;
      return r.state;
    });
    return result;
  }

  dueCount(): number {
    return srsDueCount(this.state.review, dayNumber(this.now()));
  }

  /** Ids vencidos hoy, los más atrasados primero. */
  dueIds(): string[] {
    return srsDue(this.state.review, dayNumber(this.now())).map((e) => e.key);
  }

  masteredCount(ids?: readonly string[]): number {
    const list = ids ?? Object.keys(this.state.items);
    return list.filter((id) => this.state.items[id]?.mastered).length;
  }
}
