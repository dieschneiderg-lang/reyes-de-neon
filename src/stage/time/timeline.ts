/**
 * Motor de tiempo de la arena: tweens, líneas de tiempo y un planificador.
 *
 * Ideas clave:
 *  - NO usa el reloj real: alguien (la Stage, un test) llama a `advance(dtMs)` / `Scheduler.update(dtMs)`.
 *  - Una Timeline es una lista plana de dos tipos de elementos colocados en el tiempo (ms):
 *      · llamadas   → `at(ms, fn)`: se ejecutan UNA vez cuando el tiempo llega a `ms`.
 *      · tweens     → `tween(ms, dur, apply, ease)`: llaman a `apply(k)` con k de 0 a 1 mientras duran
 *                     y SIEMPRE terminan con `apply(1)` exacto.
 *  - `finish()` salta al final de forma DETERMINISTA: ejecuta todo lo pendiente en orden de instante
 *    final (y, a igualdad, de inserción) — el mismo orden en que habría ocurrido reproduciéndola
 *    fotograma a fotograma. Así el estado final es idéntico se reproduzca o se salte.
 *    Las llamadas reciben `skipped = true` para que puedan ahorrarse lo decorativo (partículas, sonido).
 *  - `cancel()` (en el TimelineHandle) corta en seco sin aplicar nada más.
 *
 * Construcción, dos estilos que se pueden mezclar:
 *    const tl = new Timeline();
 *    tl.at(0, () => puppet.play('attack'))                       // tiempos absolutos
 *      .tween(0, 200, (k) => (e.x = lerp(a, b, k)), outCubic)
 *      .to(200, e, { scale: 1.2 }, 80, outBack)                  // desde el valor que tenga a los 200 ms
 *      .add(120, otraTimeline);                                  // anida (copia sus elementos desplazados)
 *    tl.moveCursor(300).thenTween(100, …).wait(50).then(fn);     // con cursor: secuencias cómodas
 *    tl.parallel(a, b, c);                                       // tramos en paralelo desde el cursor
 */
import { linear, type Easing } from './easing';

export type TweenApply = (k: number) => void;
export type TimelineCall = (skipped: boolean) => void;

interface Item {
  start: number;
  end: number;
  idx: number;
  call: TimelineCall | null;
  apply: TweenApply | null;
  onStart: (() => void) | null;
  ease: Easing;
  started: boolean;
  done: boolean;
  /** Quién lo programó (p. ej. el id de una táctica); null = la jugada base. */
  tag: string | null;
}

type NumericKeys<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];
export type NumericProps<T> = Partial<Record<NumericKeys<T>, number>>;

export class Timeline {
  private items: Item[] = [];
  private byEnd: Item[] = [];
  private tweensByStart: Item[] = [];
  private sorted = true;
  private endPtr = 0;
  private maxEnd = 0;
  private _cursor = 0;
  private _time = 0;
  private _done = false;

  /**
   * Etiqueta que reciben los elementos que se añadan a partir de ahora (p. ej. el id de la táctica
   * cuya coreografía los programa). Mientras se ejecuta un elemento etiquetado, vale su etiqueta: lo
   * que este añada en caliente hereda la misma.
   */
  tag: string | null = null;
  /**
   * Cortafuegos: si se define, un fallo (excepción) de una llamada o tween ETIQUETADO no se propaga;
   * se avisa aquí, el elemento se da por terminado y la línea de tiempo sigue. Los elementos sin
   * etiqueta (la jugada base) se ejecutan sin red, como siempre.
   */
  onError: ((err: unknown, tag: string) => void) | null = null;

  /** Tiempo transcurrido (ms). */
  get time(): number {
    return this._time;
  }

  /** Duración total: el final del último elemento (o el cursor, si se dejó una espera al final). */
  get duration(): number {
    return Math.max(this.maxEnd, this._cursor);
  }

  get done(): boolean {
    return this._done;
  }

  get cursor(): number {
    return this._cursor;
  }

  // ── Construcción con tiempos absolutos ────────────────────────────────────

  /** Ejecuta `fn` una vez cuando el tiempo llega a `ms`. */
  at(ms: number, fn: TimelineCall): this {
    this.push(ms, ms, fn, null, null, linear);
    return this;
  }

  /** Tween genérico: `apply(k)` con k = ease(progreso). Termina siempre con `apply(1)`. */
  tween(ms: number, duration: number, apply: TweenApply, ease: Easing = linear, onStart?: () => void): this {
    this.push(ms, ms + Math.max(0, duration), null, apply, onStart ?? null, ease);
    return this;
  }

  /**
   * Tween de propiedades numéricas de un objeto, DESDE el valor que tengan cuando empiece
   * HASTA los valores dados. Al terminar deja exactamente los valores finales.
   */
  to<T extends object>(ms: number, target: T, props: NumericProps<T>, duration: number, ease: Easing = linear): this {
    const bag = target as unknown as Record<string, number>;
    const goal = props as unknown as Record<string, number>;
    const keys = Object.keys(goal);
    const from: number[] = new Array<number>(keys.length).fill(0);
    return this.tween(
      ms,
      duration,
      (k) => {
        for (let i = 0; i < keys.length; i++) {
          const end = goal[keys[i]];
          bag[keys[i]] = k === 1 ? end : from[i] + (end - from[i]) * k;
        }
      },
      ease,
      () => {
        for (let i = 0; i < keys.length; i++) from[i] = bag[keys[i]];
      },
    );
  }

  /** Asigna propiedades de golpe en el instante `ms`. */
  set<T extends object>(ms: number, target: T, props: Partial<T>): this {
    return this.at(ms, () => {
      Object.assign(target, props);
    });
  }

  /**
   * Anida otra línea de tiempo a partir de `ms`. Se COPIAN sus elementos (desplazados): añade la
   * hija cuando ya esté completa y no la reproduzcas por separado.
   */
  add(ms: number, child: Timeline): this {
    for (const it of child.items) {
      this.push(ms + it.start, ms + it.end, it.call, it.apply, it.onStart, it.ease, it.tag ?? this.tag);
    }
    // Respeta también una espera final de la hija.
    this.maxEnd = Math.max(this.maxEnd, ms + child.duration);
    return this;
  }

  // ── Construcción con cursor (secuencias) ──────────────────────────────────

  /** Coloca el cursor en un instante absoluto. */
  moveCursor(ms: number): this {
    this._cursor = Math.max(0, ms);
    return this;
  }

  /** Avanza el cursor: una pausa. */
  wait(ms: number): this {
    this._cursor += Math.max(0, ms);
    return this;
  }

  /** Llamada en el cursor (no lo mueve). */
  then(fn: TimelineCall): this {
    return this.at(this._cursor, fn);
  }

  /** Tween en el cursor; el cursor avanza hasta su final. */
  thenTween(duration: number, apply: TweenApply, ease: Easing = linear, onStart?: () => void): this {
    this.tween(this._cursor, duration, apply, ease, onStart);
    this._cursor += Math.max(0, duration);
    return this;
  }

  /** Tween de propiedades en el cursor; el cursor avanza hasta su final. */
  thenTo<T extends object>(target: T, props: NumericProps<T>, duration: number, ease: Easing = linear): this {
    this.to(this._cursor, target, props, duration, ease);
    this._cursor += Math.max(0, duration);
    return this;
  }

  /** Añade otra línea de tiempo en el cursor y avanza hasta su final (secuencia). */
  append(child: Timeline): this {
    this.add(this._cursor, child);
    this._cursor += child.duration;
    return this;
  }

  /** Añade varias líneas de tiempo que empiezan a la vez en el cursor; avanza hasta que acabe la más larga. */
  parallel(...children: Timeline[]): this {
    let longest = 0;
    for (const child of children) {
      this.add(this._cursor, child);
      longest = Math.max(longest, child.duration);
    }
    this._cursor += longest;
    return this;
  }

  // ── Reproducción ──────────────────────────────────────────────────────────

  /** Avanza `dtMs`. Devuelve true cuando ha terminado. */
  advance(dtMs: number): boolean {
    if (this._done) return true;
    this.ensureSorted();
    const t = this._time + Math.max(0, dtMs);
    this._time = t;

    // 1) Todo lo que TERMINA en este paso, por orden de final.
    this.runEnded(t, false);

    // 2) Tweens en curso, por orden de comienzo.
    const tweens = this.tweensByStart;
    for (let i = 0; i < tweens.length; i++) {
      const it = tweens[i];
      if (it.done) continue;
      if (it.start > t) break;
      this.runTween(it, it.ease((t - it.start) / (it.end - it.start)));
    }

    if (t >= this.duration && this.endPtr >= this.byEnd.length && this.sorted) this._done = true;
    return this._done;
  }

  /** Salta al final: ejecuta todo lo pendiente (llamadas con `skipped = true`, tweens con `apply(1)`). */
  finish(): void {
    if (this._done) return;
    // Una llamada puede añadir elementos; se repite hasta que no quede nada.
    do {
      this.ensureSorted();
      this.runEnded(Infinity, true);
    } while (!this.sorted);
    this._time = this.duration;
    this._done = true;
  }

  private runEnded(t: number, skipped: boolean): void {
    while (this.sorted && this.endPtr < this.byEnd.length) {
      const it = this.byEnd[this.endPtr];
      if (it.end > t) break;
      this.endPtr++;
      if (it.done) continue;
      it.done = true;
      if (it.call) this.runCall(it, skipped);
      else this.runTween(it, 1);
    }
  }

  private runCall(it: Item, skipped: boolean): void {
    if (it.tag === null || !this.onError) {
      it.call!(skipped);
      return;
    }
    const prev = this.tag;
    this.tag = it.tag;
    try {
      it.call!(skipped);
    } catch (err) {
      this.onError(err, it.tag);
    } finally {
      this.tag = prev;
    }
  }

  private runTween(it: Item, k: number): void {
    if (it.tag === null || !this.onError) {
      if (!it.started) {
        it.started = true;
        if (it.onStart) it.onStart();
      }
      it.apply!(k);
      return;
    }
    const prev = this.tag;
    this.tag = it.tag;
    try {
      if (!it.started) {
        it.started = true;
        if (it.onStart) it.onStart();
      }
      it.apply!(k);
    } catch (err) {
      // Un tween que falla no se vuelve a llamar (ni fotograma a fotograma ni al saltar).
      it.done = true;
      this.onError(err, it.tag);
    } finally {
      this.tag = prev;
    }
  }

  private push(
    start: number,
    end: number,
    call: TimelineCall | null,
    apply: TweenApply | null,
    onStart: (() => void) | null,
    ease: Easing,
    tag: string | null = this.tag,
  ): void {
    const s = Math.max(0, start);
    const e = Math.max(s, end);
    this.items.push({ start: s, end: e, idx: this.items.length, call, apply, onStart, ease, started: false, done: false, tag });
    if (e > this.maxEnd) this.maxEnd = e;
    this.sorted = false;
    this._done = false;
  }

  private ensureSorted(): void {
    if (this.sorted) return;
    this.byEnd = this.items.filter((it) => !it.done).sort((a, b) => a.end - b.end || a.idx - b.idx);
    this.tweensByStart = this.items
      .filter((it) => !it.done && it.apply !== null)
      .sort((a, b) => a.start - b.start || a.idx - b.idx);
    this.endPtr = 0;
    this.sorted = true;
  }
}

export type HandleState = 'running' | 'done' | 'skipped' | 'cancelled';

/** Control de una línea de tiempo en reproducción. */
export class TimelineHandle {
  /** Se resuelve cuando termina, se salta o se cancela (nunca rechaza). */
  readonly finished: Promise<void>;
  state: HandleState = 'running';
  private resolve!: () => void;

  constructor(
    readonly timeline: Timeline,
    public timeScale = 1,
  ) {
    this.finished = new Promise<void>((res) => {
      this.resolve = res;
    });
  }

  get running(): boolean {
    return this.state === 'running';
  }

  /** Salta al final: deja todo en su estado final. */
  finish(): void {
    if (!this.running) return;
    this.state = 'skipped';
    this.timeline.finish();
    this.resolve();
  }

  /** Corta en seco: no aplica nada más. */
  cancel(): void {
    if (!this.running) return;
    this.state = 'cancelled';
    this.resolve();
  }

  /** Uso interno del planificador. */
  tick(dtMs: number): void {
    if (!this.running) return;
    if (this.timeline.advance(dtMs * this.timeScale) && this.running) {
      this.state = 'done';
      this.resolve();
    }
  }
}

/** Reproduce líneas de tiempo. Se le da cuerda con `update(dtMs)`. */
export class Scheduler {
  private handles: TimelineHandle[] = [];

  /** Empieza a reproducir. `timeScale` > 1 = más deprisa. */
  play(timeline: Timeline, timeScale = 1): TimelineHandle {
    const handle = new TimelineHandle(timeline, timeScale);
    this.handles.push(handle);
    return handle;
  }

  /** Atajo: un tween suelto. */
  tween(duration: number, apply: TweenApply, ease: Easing = linear): TimelineHandle {
    return this.play(new Timeline().tween(0, duration, apply, ease));
  }

  /** Atajo: una llamada con retraso. */
  delay(ms: number, fn: TimelineCall): TimelineHandle {
    return this.play(new Timeline().at(ms, fn));
  }

  get busy(): boolean {
    for (const h of this.handles) if (h.running) return true;
    return false;
  }

  update(dtMs: number): void {
    const list = this.handles;
    // Las que se añadan durante este paso empiezan en el siguiente.
    const n = list.length;
    for (let i = 0; i < n; i++) list[i].tick(dtMs);
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      if (list[i].running) list[w++] = list[i];
    }
    list.length = w;
  }

  finishAll(): void {
    // Copia: saltar una puede lanzar otras.
    for (const h of [...this.handles]) h.finish();
    this.handles = this.handles.filter((h) => h.running);
  }

  cancelAll(): void {
    for (const h of this.handles) h.cancel();
    this.handles.length = 0;
  }
}
