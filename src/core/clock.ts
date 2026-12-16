/**
 * Reloj de ajedrez con el tiempo inyectado.
 *
 * No usa temporizadores: guarda cuánto le quedaba a cada bando en un instante y calcula el resto
 * cuando se le pregunta. Así es exacto aunque la pestaña se duerma, y en los tests el tiempo se simula.
 *
 * Los tiempos son milisegundos con decimales (los de `performance.now()`); quien los pinte, que redondee.
 */
import { opposite } from '../shared/types';
import type { Color, TimeControl } from '../shared/types';

const systemNow = (): number => performance.now();

export class Clock {
  /** Lo que le quedaba a cada bando en el instante `since` (nunca negativo). */
  private readonly left: Record<Color, number>;
  /** Tiempo consumido ya con la bandera caída. Solo sirve para saber cuánto hace que cayó. */
  private readonly past: Record<Color, number> = { w: 0, b: 0 };
  private readonly incMs: number;
  private readonly now: () => number;
  private active: Color | null = null;
  private since = 0;

  /** @throws RangeError si el ritmo no tiene sentido (tiempos negativos o NaN). */
  constructor(tc: TimeControl, now: () => number = systemNow) {
    if (!(tc.baseMs >= 0) || !(tc.incMs >= 0)) {
      throw new RangeError(`Ritmo de juego no válido: base ${tc.baseMs} ms, incremento ${tc.incMs} ms`);
    }
    this.left = { w: tc.baseMs, b: tc.baseMs };
    this.incMs = tc.incMs;
    this.now = now;
  }

  /** Bando cuyo reloj corre ahora, o null si están los dos parados. */
  get running(): Color | null {
    return this.active;
  }

  /** Empieza a correr el reloj de `color` (y se detiene el del otro, si corría). */
  start(color: Color): void {
    const t = this.now();
    this.settle(t);
    this.active = color;
    this.since = t;
  }

  /**
   * `color` termina su jugada: suma su incremento y arranca el reloj del rival. Devuelve su tiempo restante.
   * Si el reloj de `color` no es el que corre, no hace nada. Una bandera caída no se levanta: sin tiempo no hay incremento.
   */
  press(color: Color): number {
    const t = this.now();
    if (this.active !== color) return this.remainingAt(color, t);
    this.settle(t);
    if (this.left[color] > 0) this.left[color] += this.incMs;
    this.active = opposite(color);
    this.since = t;
    return this.left[color];
  }

  /** Detiene los dos relojes (fin de partida). */
  stop(): void {
    this.settle(this.now());
    this.active = null;
  }

  /** Milisegundos que le quedan a `color` AHORA. Nunca negativo. */
  remaining(color: Color): number {
    return this.remainingAt(color, this.now());
  }

  /** Fija el tiempo de `color` (sincronización de red). Si su reloj corre, sigue corriendo desde ese valor. */
  set(color: Color, ms: number): void {
    if (Number.isNaN(ms)) return;
    const t = this.now();
    this.settle(t);
    this.left[color] = ms > 0 ? ms : 0;
    this.past[color] = 0;
  }

  isFlagged(color: Color): boolean {
    return this.remaining(color) <= 0;
  }

  /** Milisegundos que el reloj de `color` ha seguido corriendo con la bandera ya caída (0 si no ha caído). */
  overtime(color: Color): number {
    if (color !== this.active) return this.past[color];
    const debt = this.elapsed(this.now()) - this.left[color];
    return this.past[color] + (debt > 0 ? debt : 0);
  }

  // ── Interno ───────────────────────────────────────────────────────────────

  /** Tiempo corrido desde `since`. Nunca negativo, aunque el reloj inyectado retroceda o devuelva basura. */
  private elapsed(t: number): number {
    const d = t - this.since;
    return Number.isFinite(d) && d > 0 ? d : 0;
  }

  private remainingAt(color: Color, t: number): number {
    if (color !== this.active) return this.left[color];
    const rest = this.left[color] - this.elapsed(t);
    return rest > 0 ? rest : 0;
  }

  /** Descuenta al reloj que corre lo transcurrido hasta `t` y pone el contador a cero. */
  private settle(t: number): void {
    const color = this.active;
    if (color) {
      const rest = this.left[color] - this.elapsed(t);
      if (rest > 0) {
        this.left[color] = rest;
      } else {
        this.past[color] -= rest;
        this.left[color] = 0;
      }
    }
    if (Number.isFinite(t)) this.since = t;
  }
}
