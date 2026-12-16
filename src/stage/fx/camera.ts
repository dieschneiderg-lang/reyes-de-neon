/**
 * Cámara de la arena: sacudida por «trauma» (sube con cada golpe y decae sola; la amplitud va con
 * el cuadrado del trauma) y golpe de zoom breve. Lógica pura: la Stage lee `offsetX/offsetY/zoom`.
 * Con `enabled = false` (movimiento reducido) no hace nada.
 */
import { clamp, wobble } from '../util/math';

export class Camera {
  enabled = true;
  /** 0–1. */
  trauma = 0;
  /** Desplazamiento en CASILLAS y giro en radianes del fotograma actual. */
  offsetX = 0;
  offsetY = 0;
  angle = 0;
  /** Escala extra (1 = normal) y su centro en coordenadas de efecto (tablero). */
  zoom = 1;
  focusBx = 4;
  focusBy = 4;

  private time = 0;
  private punchAmp = 0;
  private punchT = 1;
  private punchDur = 1;

  /** Añade trauma (0–1). Golpe flojo ≈ 0.25, fuerte ≈ 0.5, brutal ≈ 0.8. */
  shake(amount: number): void {
    if (!this.enabled) return;
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  /** Golpe de zoom: `amount` 0.03–0.1 hacia el punto dado, durante `ms`. */
  punch(amount: number, bx = 4, by = 4, ms = 260): void {
    if (!this.enabled) return;
    this.punchAmp = Math.max(amount, this.punchAmp * (1 - this.punchT));
    this.punchT = 0;
    this.punchDur = Math.max(1, ms);
    this.focusBx = bx;
    this.focusBy = by;
  }

  /** ¿Sigue moviéndose? */
  get busy(): boolean {
    return this.trauma > 0 || this.punchT < 1;
  }

  reset(): void {
    this.trauma = 0;
    this.punchT = 1;
    this.offsetX = this.offsetY = this.angle = 0;
    this.zoom = 1;
  }

  update(dtMs: number): void {
    if (!this.enabled) {
      this.reset();
      return;
    }
    this.time += dtMs / 1000;
    this.trauma = Math.max(0, this.trauma - (dtMs / 1000) * 1.7);
    const s = this.trauma * this.trauma;
    const t = this.time * 22;
    this.offsetX = 0.11 * s * wobble(t, 1);
    this.offsetY = 0.11 * s * wobble(t, 2);
    this.angle = 0.018 * s * wobble(t, 3);
    if (this.punchT < 1) {
      this.punchT = Math.min(1, this.punchT + dtMs / this.punchDur);
      // Entra rápido (primer 20 %) y vuelve suave.
      const p = this.punchT;
      const env = p < 0.2 ? p / 0.2 : 1 - (p - 0.2) / 0.8;
      this.zoom = 1 + this.punchAmp * env * env * (3 - 2 * env);
    } else {
      this.zoom = 1;
    }
  }
}
