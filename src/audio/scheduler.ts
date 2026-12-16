/**
 * Planificador de pasos del secuenciador. Lógica pura: recibe la hora por parámetro.
 *
 * Patrón de planificación adelantada: un temporizador impreciso (setInterval) llama a `advance`
 * cada pocas decenas de milisegundos y este devuelve los pasos que caen dentro de la ventana
 * [ahora, ahora + lookahead). Cada paso lleva su hora exacta en el reloj de audio, así que el
 * ritmo lo marca el reloj de audio y no el temporizador.
 *
 * Los pasos van en una rejilla fija: hora(n) = origen + n × stepDur. No hay deriva acumulada.
 * Si el temporizador se atasca (pestaña en segundo plano, hilo ocupado), los pasos que ya han
 * pasado se saltan en vez de dispararse todos de golpe, y la rejilla conserva la fase.
 */

export interface StepSchedulerOptions {
  /** Hora del paso 0, en el reloj de audio (segundos). */
  origin: number;
  /** Duración de un paso en segundos. */
  stepDur: number;
  /** Ventana de planificación adelantada, en segundos. */
  lookahead: number;
  /** Retraso máximo con el que todavía se programa un paso ya vencido. Por defecto, 30 ms. */
  lateTolerance?: number;
  /** Número total de pasos (para secuencias que terminan). Por defecto, infinito. */
  totalSteps?: number;
}

export class StepScheduler {
  readonly origin: number;
  readonly stepDur: number;
  readonly lookahead: number;
  readonly lateTolerance: number;
  readonly totalSteps: number;
  private next = 0;
  private skipped = 0;

  constructor(o: StepSchedulerOptions) {
    if (!(o.stepDur > 0)) throw new Error('[audio] stepDur debe ser positivo');
    if (!(o.lookahead > 0)) throw new Error('[audio] lookahead debe ser positivo');
    this.origin = o.origin;
    this.stepDur = o.stepDur;
    this.lookahead = o.lookahead;
    this.lateTolerance = o.lateTolerance ?? 0.03;
    this.totalSteps = o.totalSteps ?? Infinity;
  }

  /** Índice del próximo paso que se programará. */
  get nextStep(): number {
    return this.next;
  }

  /** Hora del próximo paso que se programará. */
  get nextTime(): number {
    return this.timeOf(this.next);
  }

  /** Pasos saltados por llegar tarde desde que se creó. */
  get skippedSteps(): number {
    return this.skipped;
  }

  /** true cuando una secuencia finita ha programado todos sus pasos. */
  get done(): boolean {
    return this.next >= this.totalSteps;
  }

  /** Hora exacta del paso `step`. */
  timeOf(step: number): number {
    return this.origin + step * this.stepDur;
  }

  /** Hora en la que termina la secuencia (el final de su último paso). */
  get endTime(): number {
    return this.timeOf(this.totalSteps);
  }

  /**
   * Programa lo que toca: llama a `onStep(paso, hora)` para cada paso con hora < `now` + lookahead
   * (y, si se indica, < `limit`). Devuelve cuántos pasos ha emitido.
   */
  advance(now: number, onStep: (step: number, time: number) => void, limit = Infinity): number {
    // Lo que ya ha pasado no se recupera: se salta hasta el primer paso que aún puede sonar a tiempo.
    const earliest = now - this.lateTolerance;
    if (this.nextTime < earliest) {
      const target = Math.min(this.totalSteps, Math.ceil((earliest - this.origin) / this.stepDur - 1e-9));
      if (target > this.next) {
        this.skipped += target - this.next;
        this.next = target;
      }
    }
    const horizon = Math.min(now + this.lookahead, limit);
    let emitted = 0;
    while (this.next < this.totalSteps) {
      const time = this.nextTime;
      if (time >= horizon) break;
      const step = this.next;
      this.next = step + 1;
      onStep(step, time);
      emitted++;
    }
    return emitted;
  }
}
