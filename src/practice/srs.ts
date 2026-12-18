/**
 * Repetición espaciada (Leitner simplificado), genérica: la usan los ejercicios de táctica, los finales
 * teóricos y el entrenador de aperturas.
 *
 *   caja:       0    1    2    3     4
 *   intervalo:  1 d  3 d  7 d  16 d  35 d   → acierto en la caja 4: «aprendido», sale de la cola.
 *
 *  - Un fallo (o pista / ver la solución) mete el elemento en la caja 0: vuelve mañana.
 *  - Un acierto en un repaso lo sube una caja; un fallo en un repaso lo devuelve a la caja 0.
 *  - Los días son días LOCALES (el repaso «de mañana» es mañana en el calendario del teléfono, aunque falte
 *    una hora): se guardan como número de día (`dayNumber`), compacto y sin husos.
 *
 * Todo puro: el estado es un array inmutable; cada operación devuelve uno nuevo.
 */

/** Intervalos (días) de cada caja. */
export const SRS_INTERVALS: readonly number[] = [1, 3, 7, 16, 35];
/** Número de cajas. */
export const SRS_BOXES = SRS_INTERVALS.length;

export interface SrsEntry<K> {
  key: K;
  /** Caja actual (0 … SRS_BOXES-1). */
  box: number;
  /** Día (número de día local, ver dayNumber) en que vence. */
  due: number;
}

/** Número de día local: 0 = 1-ene-1970 en el calendario del teléfono. */
export function dayNumber(ms: number): number {
  const d = new Date(ms);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

export type SrsChange<K> =
  | { kind: 'added'; key: K; box: 0; due: number }
  | { kind: 'reset'; key: K; box: 0; due: number }
  | { kind: 'promoted'; key: K; box: number; due: number }
  | { kind: 'graduated'; key: K }
  | { kind: 'none'; key: K };

function clampBox(b: number): number {
  return Math.max(0, Math.min(SRS_BOXES - 1, Math.trunc(b)));
}

export function srsFind<K>(queue: readonly SrsEntry<K>[], key: K): SrsEntry<K> | undefined {
  return queue.find((e) => e.key === key);
}

/** Vencidos hoy (o antes), en orden: los más atrasados primero; a igualdad, la caja más baja. */
export function srsDue<K>(queue: readonly SrsEntry<K>[], today: number): SrsEntry<K>[] {
  return queue.filter((e) => e.due <= today).sort((a, b) => a.due - b.due || a.box - b.box);
}

export function srsDueCount<K>(queue: readonly SrsEntry<K>[], today: number): number {
  let n = 0;
  for (const e of queue) if (e.due <= today) n++;
  return n;
}

/**
 * Recorta la cola a `max` elementos: se descartan primero los más aprendidos (caja alta) y, a igualdad
 * de caja, los más antiguos (vencen antes / entraron antes). Así nunca se pierde lo que acabas de fallar.
 */
export function srsCap<K>(queue: readonly SrsEntry<K>[], max: number): SrsEntry<K>[] {
  if (queue.length <= max) return queue.slice();
  const keep = queue
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.box - b.e.box || b.e.due - a.e.due || b.i - a.i)
    .slice(0, Math.max(0, max))
    .sort((a, b) => a.i - b.i);
  return keep.map((x) => x.e);
}

/**
 * Registra un resultado.
 *  - `review`: true si era un repaso (el elemento se sirvió porque estaba en la cola). Un acierto fuera de
 *    repaso no cambia nada; un acierto en repaso de algo que no está en la cola tampoco.
 *  - Fallo (repaso o no): caja 0, vence mañana.
 */
export function srsRecord<K>(
  queue: readonly SrsEntry<K>[],
  key: K,
  success: boolean,
  today: number,
  opts: { review?: boolean; max?: number } = {},
): { queue: SrsEntry<K>[]; change: SrsChange<K> } {
  const idx = queue.findIndex((e) => e.key === key);
  if (!success) {
    const entry: SrsEntry<K> = { key, box: 0, due: today + SRS_INTERVALS[0] };
    const next = idx < 0 ? [...queue, entry] : queue.map((e, i) => (i === idx ? entry : e));
    const capped = opts.max !== undefined ? srsCap(next, opts.max) : next;
    return { queue: capped, change: { kind: idx < 0 ? 'added' : 'reset', key, box: 0, due: entry.due } };
  }
  if (idx < 0 || !opts.review) return { queue: queue.slice(), change: { kind: 'none', key } };
  const cur = queue[idx];
  // Repaso adelantado (aún no vencía): cuenta como acierto pero no sube de caja, para no saltarse intervalos.
  if (cur.due > today) return { queue: queue.slice(), change: { kind: 'none', key } };
  const box = clampBox(cur.box) + 1;
  if (box >= SRS_BOXES) {
    return { queue: queue.filter((_, i) => i !== idx), change: { kind: 'graduated', key } };
  }
  const entry: SrsEntry<K> = { key, box, due: today + SRS_INTERVALS[box] };
  return { queue: queue.map((e, i) => (i === idx ? entry : e)), change: { kind: 'promoted', key, box, due: entry.due } };
}

/**
 * Mete un elemento NUEVO directamente en una caja (lo usa el entrenador de aperturas: una posición
 * acertada a la primera empieza en la caja 1). Si ya está, no cambia nada.
 */
export function srsInsert<K>(queue: readonly SrsEntry<K>[], key: K, box: number, today: number, max?: number): SrsEntry<K>[] {
  if (queue.some((e) => e.key === key)) return queue.slice();
  const b = clampBox(box);
  const next = [...queue, { key, box: b, due: today + SRS_INTERVALS[b] }];
  return max !== undefined ? srsCap(next, max) : next;
}

// ── Serialización compacta: [clave, caja, vence, clave, caja, vence, …] ─────────────

export function srsEncode<K extends string | number>(queue: readonly SrsEntry<K>[]): (K | number)[] {
  const out: (K | number)[] = [];
  for (const e of queue) out.push(e.key, e.box, e.due);
  return out;
}

/** Lee lo guardado. Nunca lanza; descarta lo que no cuadre, claves repetidas incluidas. */
export function srsDecode<K>(raw: unknown, isKey: (x: unknown) => x is K, max: number): SrsEntry<K>[] {
  if (!Array.isArray(raw)) return [];
  const out: SrsEntry<K>[] = [];
  const seen = new Set<unknown>();
  for (let i = 0; i + 2 < raw.length; i += 3) {
    const key = raw[i];
    const box = raw[i + 1];
    const due = raw[i + 2];
    if (!isKey(key) || seen.has(key)) continue;
    if (typeof box !== 'number' || !Number.isFinite(box) || typeof due !== 'number' || !Number.isFinite(due)) continue;
    // Días plausibles: 2000-01-01 … 2200-01-01.
    if (due < 10_957 || due > 84_006) continue;
    seen.add(key);
    out.push({ key, box: clampBox(box), due: Math.trunc(due) });
  }
  return srsCap(out, max);
}
