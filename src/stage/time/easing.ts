/**
 * Curvas de aceleración. Todas reciben t en [0, 1] y devuelven el progreso (que puede salirse
 * un poco de [0, 1] en las que rebotan: outBack, outElastic…).
 *
 * Los clips de los rigs las referencian por NOMBRE (EasingName), para que un rig sea solo datos.
 */
export type Easing = (t: number) => number;

const c1 = 1.70158;
const c3 = c1 + 1;
const c2 = c1 * 1.525;

export const linear: Easing = (t) => t;
export const inQuad: Easing = (t) => t * t;
export const outQuad: Easing = (t) => 1 - (1 - t) * (1 - t);
export const inOutQuad: Easing = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
export const inCubic: Easing = (t) => t * t * t;
export const outCubic: Easing = (t) => 1 - (1 - t) ** 3;
export const inOutCubic: Easing = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const inQuart: Easing = (t) => t * t * t * t;
export const outQuart: Easing = (t) => 1 - (1 - t) ** 4;
export const outQuint: Easing = (t) => 1 - (1 - t) ** 5;
export const inSine: Easing = (t) => 1 - Math.cos((t * Math.PI) / 2);
export const outSine: Easing = (t) => Math.sin((t * Math.PI) / 2);
export const inOutSine: Easing = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
export const inBack: Easing = (t) => c3 * t * t * t - c1 * t * t;
export const outBack: Easing = (t) => 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
export const inOutBack: Easing = (t) =>
  t < 0.5
    ? ((2 * t) ** 2 * ((c2 + 1) * 2 * t - c2)) / 2
    : ((2 * t - 2) ** 2 * ((c2 + 1) * (t * 2 - 2) + c2) + 2) / 2;
/** Muelle que se pasa y vuelve varias veces: para apariciones y rebotes exagerados. */
export const outElastic: Easing = (t) => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 2 ** (-10 * t) * Math.sin(((t * 10 - 0.75) * (2 * Math.PI)) / 3) + 1;
};
/** Rebote contra el suelo (no se pasa de 1). */
export const outBounce: Easing = (t) => {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
  return n1 * (t -= 2.625 / d1) * t + 0.984375;
};
/** Salto brusco: mantiene el valor anterior hasta el final del tramo. */
export const hold: Easing = (t) => (t < 1 ? 0 : 1);

export const EASINGS = {
  linear,
  inQuad,
  outQuad,
  inOutQuad,
  inCubic,
  outCubic,
  inOutCubic,
  inQuart,
  outQuart,
  outQuint,
  inSine,
  outSine,
  inOutSine,
  inBack,
  outBack,
  inOutBack,
  outElastic,
  outBounce,
  hold,
} as const satisfies Record<string, Easing>;

export type EasingName = keyof typeof EASINGS;

export function easing(name: EasingName | undefined): Easing {
  return name ? EASINGS[name] : linear;
}
