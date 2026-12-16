/**
 * Utilidades de color para el canvas. Los colores «de verdad» salen siempre de
 * src/shared/themes.ts; aquí solo se DERIVAN tonos (mezclas, transparencias) a partir de ellos.
 */

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Neutros para mezclar (aclarar / oscurecer) y para el destello de impacto. No son colores de tema. */
export const WHITE = '#ffffff';
export const BLACK = '#000000';

const cache = new Map<string, RGBA>();

/** Admite '#rgb', '#rrggbb', '#rrggbbaa', 'rgb(r,g,b)' y 'rgba(r,g,b,a)'. */
export function parseColor(css: string): RGBA {
  const hit = cache.get(css);
  if (hit) return hit;
  let out: RGBA = { r: 255, g: 255, b: 255, a: 1 };
  const s = css.trim();
  if (s.startsWith('#')) {
    const h = s.slice(1);
    if (h.length === 3) {
      out = {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
        a: 1,
      };
    } else if (h.length >= 6) {
      out = {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
      };
    }
  } else {
    const m = /rgba?\(([^)]+)\)/.exec(s);
    if (m) {
      const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      out = { r: parts[0] ?? 255, g: parts[1] ?? 255, b: parts[2] ?? 255, a: parts[3] ?? 1 };
    }
  }
  cache.set(css, out);
  return out;
}

/** El mismo color con otra opacidad (multiplica la que ya tuviera). */
export function withAlpha(css: string, alpha: number): string {
  const c = parseColor(css);
  return `rgba(${c.r},${c.g},${c.b},${+(c.a * alpha).toFixed(3)})`;
}

/** Mezcla lineal de dos colores: t = 0 → a, t = 1 → b. */
export function mix(a: string, b: string, t: number): string {
  const ca = parseColor(a);
  const cb = parseColor(b);
  const r = Math.round(ca.r + (cb.r - ca.r) * t);
  const g = Math.round(ca.g + (cb.g - ca.g) * t);
  const bl = Math.round(ca.b + (cb.b - ca.b) * t);
  const al = ca.a + (cb.a - ca.a) * t;
  if (al >= 0.999) return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
  return `rgba(${r},${g},${bl},${+al.toFixed(3)})`;
}

export function lighten(css: string, t: number): string {
  return mix(css, WHITE, t);
}

export function darken(css: string, t: number): string {
  return mix(css, BLACK, t);
}
