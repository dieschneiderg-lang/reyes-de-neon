/**
 * Brillos pre-renderizados. En canvas el `shadowBlur` por fotograma es carísimo en móvil, así que
 * cada color de brillo se hornea UNA vez como un degradado radial en un canvas pequeño y luego se
 * estampa con `drawImage` (normalmente con globalCompositeOperation = 'lighter').
 */
import { parseColor } from '../util/color';

const SIZE = 64;

export type GlowKind = 'halo' | 'soft' | 'ring';

/** Perfiles de caída (posición, opacidad). */
const PROFILES: Record<GlowKind, ReadonlyArray<readonly [number, number]>> = {
  // Núcleo intenso que cae rápido: ojos, filos, chispas.
  halo: [
    [0, 1],
    [0.18, 0.62],
    [0.45, 0.2],
    [0.75, 0.05],
    [1, 0],
  ],
  // Mancha blanda y uniforme: sombras de contacto, polvo, luz de suelo.
  soft: [
    [0, 0.85],
    [0.5, 0.55],
    [0.85, 0.12],
    [1, 0],
  ],
  // Aro difuso: ondas de choque.
  ring: [
    [0, 0],
    [0.55, 0],
    [0.8, 0.9],
    [0.9, 0.35],
    [1, 0],
  ],
};

export class GlowAtlas {
  // Un mapa por perfil: buscar un sprite no concatena cadenas (se llama cientos de veces por fotograma).
  private sprites: Record<GlowKind, Map<string, HTMLCanvasElement>> = { halo: new Map(), soft: new Map(), ring: new Map() };

  /** Sprite cuadrado (64 px) del brillo de ese color. Centro en el centro del sprite. */
  get(color: string, kind: GlowKind = 'halo'): HTMLCanvasElement {
    const byColor = this.sprites[kind];
    let sprite = byColor.get(color);
    if (!sprite) {
      sprite = document.createElement('canvas');
      sprite.width = sprite.height = SIZE;
      const ctx = sprite.getContext('2d');
      if (ctx) {
        const c = parseColor(color);
        const half = SIZE / 2;
        const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
        for (const [pos, a] of PROFILES[kind]) grad.addColorStop(pos, `rgba(${c.r},${c.g},${c.b},${a * c.a})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, SIZE, SIZE);
      }
      byColor.set(color, sprite);
    }
    return sprite;
  }

  clear(): void {
    this.sprites.halo.clear();
    this.sprites.soft.clear();
    this.sprites.ring.clear();
  }
}

/** Atlas compartido por la arena y los retratos. */
export const glowAtlas = new GlowAtlas();
