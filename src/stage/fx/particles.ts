/**
 * Partículas con POOL: capacidad fija en arrays tipados; emitir y morir no reserva memoria.
 * Viven en coordenadas de efecto (tablero + altura `h`, ver board/view.ts): girar el tablero no
 * las descoloca y la gravedad las tira hacia el suelo (los pies, h = FEET_H), donde rebotan.
 * Lógica pura: el dibujo está en `fx/draw.ts`.
 */
import { FEET_H } from '../board/view';
import { Rng } from '../util/math';

export const enum PKind {
  /** Chispa: trazo aditivo a lo largo de su velocidad. */
  Spark = 0,
  /** Esquirla: triángulo con el color de la víctima que gira y rebota. */
  Shard = 1,
  /** Polvo: mancha blanda que crece y se desvanece. */
  Dust = 2,
  /** Brillo: punto de luz aditivo que se encoge (estelas, destellos). */
  Glow = 3,
}

export interface EmitOptions {
  /** Velocidad (casillas/s): mínimo y máximo. */
  speed?: readonly [number, number];
  /** Dirección media en el plano de la pantalla (radianes, 0 = derecha, −π/2 = arriba) y abertura. */
  angle?: number;
  spread?: number;
  /** Vida (ms): mínimo y máximo. */
  life?: readonly [number, number];
  /** Tamaño (casillas): mínimo y máximo. */
  size?: readonly [number, number];
  /** Gravedad (casillas/s², hacia abajo). */
  gravity?: number;
  /** Rozamiento (1/s). */
  drag?: number;
  /** Dispersión de la posición inicial (casillas). */
  jitter?: number;
}

export class Particles {
  readonly capacity: number;
  count = 0;
  readonly bx: Float32Array;
  readonly by: Float32Array;
  readonly h: Float32Array;
  /** Velocidad EN PANTALLA (u hacia la derecha, w hacia arriba), en casillas/s. */
  readonly vu: Float32Array;
  readonly vw: Float32Array;
  readonly life: Float32Array;
  readonly max: Float32Array;
  readonly size: Float32Array;
  readonly rot: Float32Array;
  readonly vrot: Float32Array;
  readonly grav: Float32Array;
  readonly drag: Float32Array;
  readonly kind: Uint8Array;
  readonly color: Uint16Array;
  /** Tabla de colores CSS (los índices de `color` apuntan aquí). */
  readonly colors: string[] = [];
  private readonly colorIdx = new Map<string, number>();
  /** +1 si la u de pantalla coincide con la bx del tablero (lo fija la Stage según la orientación). */
  signX = 1;
  /** Ídem para la profundidad: +1 si subir en pantalla es avanzar en by. */
  signY = 1;
  private readonly rng = new Rng(0xc0ffee);

  constructor(capacity = 900) {
    this.capacity = capacity;
    this.bx = new Float32Array(capacity);
    this.by = new Float32Array(capacity);
    this.h = new Float32Array(capacity);
    this.vu = new Float32Array(capacity);
    this.vw = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.max = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.rot = new Float32Array(capacity);
    this.vrot = new Float32Array(capacity);
    this.grav = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.kind = new Uint8Array(capacity);
    this.color = new Uint16Array(capacity);
  }

  colorIndex(css: string): number {
    let i = this.colorIdx.get(css);
    if (i === undefined) {
      i = this.colors.length;
      this.colors.push(css);
      this.colorIdx.set(css, i);
    }
    return i;
  }

  /** Emite `n` partículas desde un punto de efecto. Si el pool está lleno, se descartan las sobrantes. */
  emit(kind: PKind, bx: number, by: number, h: number, color: string, n: number, o: EmitOptions = {}): void {
    const ci = this.colorIndex(color);
    const rng = this.rng;
    const [s0, s1] = o.speed ?? [0.6, 2.2];
    const [l0, l1] = o.life ?? [260, 520];
    const [z0, z1] = o.size ?? [0.03, 0.07];
    const angle = o.angle ?? -Math.PI / 2;
    const spread = o.spread ?? Math.PI * 2;
    const jitter = o.jitter ?? 0.04;
    for (let k = 0; k < n && this.count < this.capacity; k++) {
      const i = this.count++;
      const a = angle + (rng.next() - 0.5) * spread;
      const sp = rng.range(s0, s1);
      this.bx[i] = bx + (rng.next() - 0.5) * jitter * 2;
      this.by[i] = by;
      this.h[i] = h + (rng.next() - 0.5) * jitter * 2;
      this.vu[i] = Math.cos(a) * sp;
      this.vw[i] = -Math.sin(a) * sp;
      this.life[i] = 0;
      this.max[i] = rng.range(l0, l1);
      this.size[i] = rng.range(z0, z1);
      this.rot[i] = rng.next() * Math.PI * 2;
      this.vrot[i] = (rng.next() - 0.5) * 22;
      this.grav[i] = o.gravity ?? (kind === PKind.Shard ? 9 : kind === PKind.Spark ? 4 : 0);
      this.drag[i] = o.drag ?? (kind === PKind.Dust ? 4 : 1.5);
      this.kind[i] = kind;
      this.color[i] = ci;
    }
  }

  update(dtMs: number): void {
    const dt = dtMs / 1000;
    let i = 0;
    while (i < this.count) {
      const life = this.life[i] + dtMs;
      if (life >= this.max[i]) {
        this.kill(i);
        continue;
      }
      this.life[i] = life;
      const damp = Math.exp(-this.drag[i] * dt);
      this.vu[i] *= damp;
      this.vw[i] = this.vw[i] * damp - this.grav[i] * dt;
      this.bx[i] += this.vu[i] * dt * this.signX;
      this.h[i] += this.vw[i] * dt;
      if (this.h[i] < FEET_H && this.grav[i] > 0) {
        // Rebote contra el suelo, perdiendo energía.
        this.h[i] = FEET_H;
        this.vw[i] = Math.abs(this.vw[i]) * 0.35;
        this.vu[i] *= 0.6;
        this.vrot[i] *= 0.5;
      }
      this.rot[i] += this.vrot[i] * dt;
      i++;
    }
  }

  /** Borra la i-ésima copiando encima la última (sin reservar memoria). */
  private kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    this.bx[i] = this.bx[last];
    this.by[i] = this.by[last];
    this.h[i] = this.h[last];
    this.vu[i] = this.vu[last];
    this.vw[i] = this.vw[last];
    this.life[i] = this.life[last];
    this.max[i] = this.max[last];
    this.size[i] = this.size[last];
    this.rot[i] = this.rot[last];
    this.vrot[i] = this.vrot[last];
    this.grav[i] = this.grav[last];
    this.drag[i] = this.drag[last];
    this.kind[i] = this.kind[last];
    this.color[i] = this.color[last];
  }

  clear(): void {
    this.count = 0;
  }
}
